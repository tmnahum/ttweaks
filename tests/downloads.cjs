// Run after ./package.sh. Use loopback so both browsers can complete real downloads.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { createServer } = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { chromium, firefox } = require("playwright-core");

const builds = { chromium: "ttweaks.zip", firefox: "ttweaks-firefox.zip", crx: "ttweaks.crx" };

function checkArchives(root, test) {
  const manifests = {};
  for (const browser of ["chromium", "firefox"]) {
    const file = join(root, builds[browser]);
    const entries = execFileSync("unzip", ["-Z1", file], { encoding: "utf8" }).trim().split("\n");
    assert.equal(new Set(entries).size, entries.length);
    assert(!entries.some(name => /^(?:deploy|tests|tools|firefox)\/|\.(?:crx|zip|pem|key)$/.test(name)));
    assert.equal(entries.includes("dislike-permission.js"), browser === "firefox");
    for (const name of entries) {
      const specific = browser === "firefox" && ["manifest.json", "dislike-permission.js"].includes(name);
      const source = readFileSync(join(root, specific ? "firefox" : "", name));
      const packed = execFileSync("unzip", ["-p", file, name]);
      assert(packed.equals(source), "Stale " + name + " in " + file);
      if (browser === "firefox") assert(packed.equals(readFileSync(join(root, "build/firefox", name))));
    }
    const manifest = JSON.parse(execFileSync("unzip", ["-p", file, "manifest.json"]));
    manifests[browser] = manifest;
    assert.equal(manifest.name, test ? "ttweaks Dislike Test" : "ttweaks");
    for (const path of [
      ...Object.values(manifest.icons), manifest.action.default_popup, manifest.options_ui.page,
      ...Object.values(manifest.background).flat(),
      ...manifest.content_scripts.flatMap(script => [...script.js, ...(script.css ?? [])])
    ]) assert(entries.includes(path), "Missing " + path + " in " + file);
  }
  assert.equal(manifests.chromium.version, manifests.firefox.version);
  assert.deepEqual(manifests.chromium.content_scripts, manifests.firefox.content_scripts);
  assert.deepEqual(manifests.chromium.action, manifests.firefox.action);
  assert.deepEqual(manifests.chromium.options_ui, manifests.firefox.options_ui);
  assert.equal(manifests.chromium.background.service_worker, "shared/background.js");
  assert(!manifests.chromium.browser_specific_settings && !manifests.chromium.background.scripts);
  assert(!manifests.firefox.background.service_worker);
  assert.equal(manifests.firefox.background.scripts[0], "tweaks/videospeed/private.js");
  assert.equal(manifests.firefox.browser_specific_settings.gecko.id,
    test ? "ttweaks-dislike-test@local" : "ttweaks@local");
}

function serve(preview) {
  const files = new Map();
  for (const [prefix, root] of [["/", process.cwd()], ["/ryd-branch/", preview]]) {
    files.set(prefix, ["text/html; charset=utf-8", join(root, "deploy/index.html")]);
    files.set(prefix + "downloads.js", ["text/javascript", join(root, "deploy/downloads.js")]);
    for (const name of [builds.chromium, builds.firefox]) {
      const filename = root === preview ? name.replace("ttweaks", "ttweaks-dislike-test") : name;
      files.set(prefix + name, ["application/zip", join(root, name), filename]);
    }
  }
  return createServer((req, res) => {
    const file = files.get(req.url.split("?")[0]);
    if (!file) return res.writeHead(404).end();
    const [type, path, filename] = file;
    res.setHeader("Content-Type", type);
    if (filename) res.setHeader("Content-Disposition", "attachment; filename=" + filename);
    res.end(readFileSync(path));
  }).listen(0, "127.0.0.1");
}

async function checkPage(origin, browser, expected, options = {}, preview) {
  const page = await browser.newPage(options);
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message));
  try {
    const prefix = preview ? "/ryd-branch/" : "/";
    const root = preview || process.cwd();
    await page.goto(origin + prefix);
    const nav = page.locator("[data-downloads]");
    assert.equal(await nav.locator("a:visible").count(), 3);
    assert.equal(await nav.locator(".recommended").count(), expected ? 1 : 0);
    if (expected) {
      assert.equal(await nav.locator("a").first().getAttribute("data-build"), expected);
      assert(await nav.locator(".recommended").isVisible());
      if (!preview) {
        assert(await page.locator("#install-" + expected + "[open]").isVisible());
        assert(await page.locator('[data-tip="' + expected + '"]').isVisible());
      }
    }
    for (const [browser, name] of Object.entries(builds)) {
      const link = nav.locator('[data-build="' + browser + '"]');
      const url = new URL(await link.getAttribute("href"), page.url());
      assert.equal(url.pathname, prefix + name);
      if (!preview && browser !== "crx") assert.equal(url.searchParams.get("v"), require("../manifest.json").version);
      if (browser === "crx" || options.userAgent || options.javaScriptEnabled === false) continue;
      const downloaded = page.waitForEvent("download");
      await link.click();
      const download = await downloaded;
      assert.equal(download.suggestedFilename(), preview ? name.replace("ttweaks", "ttweaks-dislike-test") : name);
      assert.deepEqual(readFileSync(await download.path()), readFileSync(join(root, name)));
      if (!preview) assert(await page.locator("#install-" + browser + "[open]").isVisible());
    }
    if (preview) {
      await page.locator("#ttweaks-dislikes").waitFor();
    } else if (options.javaScriptEnabled !== false) {
      await page.locator("#toggle").click();
      assert(await page.locator("#related").isVisible());
      await page.locator('[data-step="1"]').click();
      assert.equal(await page.locator("#speed").textContent(), "1.10×");
      await page.locator("#dark").click();
      await page.locator("#hide-count").click();
      assert(await page.locator("#inbox.dark").isVisible());
      assert(await page.locator("#count").isHidden());
    }
    await page.setViewportSize({ width: 320, height: 700 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function main() {
  const preview = mkdtempSync(join(tmpdir(), "ttweaks-preview-"));
  let server;
  try {
    execFileSync("python3", ["deploy/test/prepare.py", preview]);
    execFileSync("sh", ["package.sh"], { cwd: preview });
    checkArchives(process.cwd(), false);
    checkArchives(preview, true);
    server = serve(preview);
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    for (const [type, expected, launch] of [
      [firefox, "firefox", {}],
      [chromium, "chromium", { executablePath: process.env.CHROME_PATH, channel: "chromium" }]
    ]) {
      const browser = await type.launch(launch);
      try {
        await checkPage(origin, browser, expected);
        await checkPage(origin, browser, expected, {}, preview);
        if (type === firefox) {
          for (const [userAgent, match] of [
            ["Mozilla/5.0 Firefox/140.0", "firefox"], ["Mozilla/5.0 Chrome/152.0 Edg/152.0", "chromium"],
            ["Mozilla/5.0 Chrome/152.0 Helium/1.0", "crx"], ["Mozilla/5.0 Version/18.0 Safari/605.1", null],
            ["Mozilla/5.0 (Android 14; Mobile) Firefox/145.0", null], ["Mozilla/5.0 (iPhone) FxiOS/140.0", null]
          ]) await checkPage(origin, browser, match, { userAgent });
          await checkPage(origin, browser, null, { javaScriptEnabled: false });
        }
        console.log(type.name() + " download recommendations, packages and demos passed");
      } finally {
        await browser.close();
      }
    }
  } finally {
    server?.close();
    rmSync(preview, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
