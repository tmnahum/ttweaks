// Exercise both toolbar actions in a temporary Chromium profile. Use local
// fixtures and disable DNS for new tabs opened before Playwright attaches.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = process.cwd();
const id = require("node:crypto").createHash("sha256").update(path).digest("hex")
  .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const settings = "chrome-extension://" + id + "/settings/";

async function testOverlay(page, popup) {
  const toggle = popup.getByRole("switch", { name: "Behind the Overlay" });
  const remove = popup.locator("#website").getByRole("button", { name: "Remove overlay" });
  const click = async (message = "Overlay removed") => {
    await popup.getByRole("status").evaluate(node => node.textContent = "");
    await remove.click();
    await popup.getByRole("status").getByText(message).waitFor();
  };
  await page.setContent(`<!doctype html>
    <style>.rpl-scroll-lock { overflow: hidden; touch-action: none; }
      main { height: 2200px; filter: blur(4px); pointer-events: none; }</style>
    <body class="rpl-scroll-lock">
      <main inert aria-hidden="true"><button onclick="this.textContent='Read'">Post</button></main>
      <desktop-dynamic-upsell-modal><rpl-dialog-sheet id="desktop-dynamic-upsell"></rpl-dialog-sheet>
      </desktop-dynamic-upsell-modal>
      <script>
        const root = document.querySelector("rpl-dialog-sheet").attachShadow({ mode: "closed" });
        root.innerHTML = '<dialog id="desktop-dynamic-upsell-dialog">Join Reddit</dialog>';
        root.querySelector("dialog").showModal();
      </script>`);
  assert(!await remove.isVisible());
  await popup.bringToFront();
  await toggle.check();
  await remove.waitFor();
  assert.equal(await page.locator("desktop-dynamic-upsell-modal").count(), 1);
  await click();
  assert.equal(await page.locator("desktop-dynamic-upsell-modal").count(), 0);
  await page.getByRole("button", { name: "Post" }).click();
  assert.equal(await page.locator("button").innerText(), "Read");
  assert(await page.evaluate(() => getComputedStyle(document.querySelector("main")).filter === "none" &&
    getComputedStyle(document.body).overflowY !== "hidden" && getComputedStyle(document.body).touchAction === "auto"));

  await page.setViewportSize({ width: 390, height: 780 });
  const touch = await page.context().newCDPSession(page);
  await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.setContent(`<!doctype html>
    <style>.scroll-is-blocked { overflow: hidden; touch-action: none }
      .rpl-bottom-sheet { position: fixed; inset: auto 0 0; height: 35vh; background: white }
      .backdrop { position: fixed; inset: 0; background: #2229 }</style>
    <body class="scroll-is-blocked" style="position:fixed;top:-240px;width:100%">
    <main style="height:2400px">Comments</main>
    <div class="backdrop"></div>
    <div id="app-upsell-blocking-bottom-sheet-direct" class="rpl-bottom-sheet">Get the app</div>
    <script>
      const observer = new MutationObserver(() => {
        if (!document.querySelector(".rpl-bottom-sheet")) {
          observer.disconnect();
          document.body.classList.add("scroll-is-blocked");
          document.body.insertAdjacentHTML("beforeend", '<div id="blocking-modal">Get Reddit</div>');
        }
      });
      observer.observe(document.body, { childList: true });
      document.addEventListener("touchmove", event => {
        window.receivedMove = true;
        event.preventDefault();
      }, { passive: false });
    </script>`);
  await click();
  await page.waitForFunction(() => !document.querySelector(".rpl-bottom-sheet, .backdrop, #blocking-modal") &&
    !document.body.classList.contains("scroll-is-blocked") && scrollY === 240);
  await page.bringToFront();
  const swipe = (type, y, x = 170) => touch.send("Input.dispatchTouchEvent", {
    type, touchPoints: y ? [{ x, y }] : []
  });
  await swipe("touchStart", 400, 280);
  await swipe("touchMove", 400, 120);
  await swipe("touchEnd");
  assert(await page.evaluate(() => window.receivedMove), "horizontal gestures reach the site");
  await swipe("touchStart", 550);
  await swipe("touchMove", 400);
  await swipe("touchMove", 200);
  await swipe("touchEnd");
  await page.waitForFunction(() => scrollY > 240);
  await touch.detach();
  await popup.bringToFront();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("https://articles.test/");
  await page.setContent(`<!doctype html>
    <style>body { overflow: hidden } header { position: fixed; top: 0; z-index: 500 }
      #dim { position: fixed; inset: 0; background: #0008 }
      .box { position: fixed; inset: 25%; background: white }</style>
    <header>Menu</header><main><article>Article</article><video></video></main>
    <div id="dim"></div><section class="box" role="dialog">Subscribe</section>`);
  await click();
  await page.waitForFunction(() => !document.querySelector("#dim, .box"));
  assert.equal(await page.locator("header, main, article, video").count(), 4);

  await page.evaluate(() => {
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    dialog.showModal();
  });
  await click();
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  await click("No overlay found");
  assert.equal(await page.locator("header, main, article, video").count(), 4);
  await page.setContent(`<!doctype html>
    <div id="feed" style="position:fixed;inset:0;overflow:auto">
      <div style="position:relative;height:100vh">
        <div class="image-overlay" style="position:absolute;inset:0">Image caption</div>
      </div>
      <div style="height:2000px">Feed</div>
    </div>`);
  await click("No overlay found");
  assert.equal(await page.locator("#feed .image-overlay").innerText(), "Image caption");
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend",
    '<div style="position:fixed;inset:0;background:#3338">Unlabelled popup</div>'));
  await click();
  assert.equal(await page.getByText("Unlabelled popup").count(), 0);
  assert.equal(await page.locator("#feed .image-overlay").innerText(), "Image caption");
  await toggle.uncheck();
  await popup.locator("#website").waitFor({ state: "hidden" });
  console.log("Desktop and mobile Reddit prompts, scrolling, native dialogs and backdrops passed");
}

async function testOpenIn(browser, page, popup) {
  const section = popup.locator("#website");
  const on = popup.getByRole("switch", { name: "Open in", exact: true });
  const button = name => section.getByRole("button", { name: "Open in " + name, exact: true });
  const visit = async url => {
    await page.goto(url);
    await page.bringToFront();
    await popup.reload();
    await popup.locator("#toggle-all:enabled").waitFor();
    await popup.bringToFront();
  };
  const checkNewTab = async (name, url) => {
    await popup.evaluate(() => {
      window.created = new Promise(resolve => {
        function opened(tab) {
          chrome.tabs.onCreated.removeListener(opened);
          resolve(tab.pendingUrl || tab.url);
        }
        chrome.tabs.onCreated.addListener(opened);
      });
    });
    const opened = browser.waitForEvent("page");
    await button(name).click();
    const destination = await opened;
    assert.equal(await popup.evaluate(() => window.created), url);
    await destination.close();
    await popup.bringToFront();
  };

  await visit("https://www.reddit.com/r/test/");
  await on.check();
  await button("Wayback Machine").waitFor();
  const path = "/r/test/comments/one/a%20word?sort=new&lang=fr#two";
  const source = "https://www.reddit.com" + path;
  await page.evaluate(path => history.pushState({}, "", path), path);
  await checkNewTab("Wayback Machine", "https://web.archive.org/web/*/" + source);
  assert.equal(page.url(), source);

  const opened = browser.waitForEvent("page");
  await popup.getByRole("link", { name: "Manage buttons" }).click();
  const manager = await opened;
  await manager.waitForURL(settings + "open-in/index.html");
  await manager.locator("#save:enabled").waitFor();
  const preset = manager.getByLabel("Preset");
  const name = manager.getByLabel("Button name");
  const template = manager.getByLabel("URL template");
  const domains = manager.getByLabel("Show on domains");
  const automatic = manager.getByLabel("Redirect automatically");
  const power = manager.getByRole("switch", { name: "Enabled", exact: true });
  const row = value => manager.getByRole("listitem").filter({ hasText: "Open in " + value });
  const save = async () => {
    await manager.locator("#save").click();
    await manager.waitForFunction(() => !document.querySelector("#name").value);
  };
  assert(await power.isChecked());
  for (const label of ["archive.ph", "Old Reddit", "shitter.privacy2026.st"]) {
    await preset.selectOption({ label });
    assert.equal(await name.inputValue(), label);
    assert(!await automatic.isChecked());
    await save();
    await row(label).waitFor();
  }
  await button("Old Reddit").waitFor();
  assert.equal(await section.getByRole("button").count(), 3);
  await checkNewTab("archive.ph", "https://archive.ph/" + source);
  await checkNewTab("Old Reddit", "https://old.reddit.com" + path);
  await visit("https://mobile.twitter.com/author/status/123?lang=en#tweet");
  await checkNewTab("shitter.privacy2026.st", "https://shitter.privacy2026.st/author/status/123?lang=en#tweet");
  await visit("https://x.com/author/status/456");
  await checkNewTab("shitter.privacy2026.st", "https://shitter.privacy2026.st/author/status/456");
  await manager.bringToFront();
  for (const label of ["Google Translate", "github.dev"]) {
    await preset.selectOption({ label });
    await save();
  }
  await visit("https://github.com/example/repo/blob/main/index.js#L20");
  await checkNewTab("github.dev", "https://github.dev/example/repo/blob/main/index.js#L20");
  await checkNewTab("Google Translate", "https://translate.google.com/translate?sl=auto&tl=en&u=" +
    encodeURIComponent(page.url()));
  await visit("https://notreddit.com/");
  assert(!await button("github.dev").isVisible());
  assert(!await button("Old Reddit").isVisible());
  await visit("https://old.reddit.com/test");
  assert(!await button("Old Reddit").isVisible());
  await visit("https://www.reddit.com.evil.test/");
  assert(!await button("Old Reddit").isVisible());
  await visit(source);
  await manager.bringToFront();
  await name.fill("Lookup");
  for (const invalid of ["javascript:alert('%s')", "file:///%s", "https://%h/%s", "https://user@host.test/%p",
    "https://reader.test/no-placeholder"]) {
    await template.fill(invalid);
    assert(!await template.evaluate(field => field.checkValidity()));
  }
  await template.fill("https://reader.test/%h?address=%u");
  await domains.fill("https://reddit.com/path");
  assert(!await domains.evaluate(field => field.checkValidity()));
  await domains.fill("REDDIT.com, news.test, reddit.com");
  await save();
  await button("Lookup").waitFor();
  await checkNewTab("Lookup", "https://reader.test/www.reddit.com?address=" + encodeURIComponent(source));
  await manager.bringToFront();
  await row("Lookup").getByText("Edit").click();
  assert.equal(await domains.inputValue(), "reddit.com, news.test");
  await name.fill("Reader");
  await save();
  await row("Reader").getByRole("switch").uncheck();
  await button("Reader").waitFor({ state: "hidden" });
  await manager.reload();
  await row("Reader").getByRole("switch").check();
  await button("Reader").waitFor();
  await manager.getByRole("button", { name: "Move archive.ph up" }).click();
  await section.getByRole("button").first().getByText("Open in archive.ph").waitFor();
  await row("Reader").getByText("Delete").click();
  await button("Reader").waitFor({ state: "hidden" });
  await manager.getByRole("button", { name: "Undo" }).click();
  await button("Reader").waitFor();
  await row("Reader").getByText("Delete").click();
  await button("Reader").waitFor({ state: "hidden" });
  await manager.setViewportSize({ width: 320, height: 700 });
  assert(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await manager.setViewportSize({ width: 1024, height: 820 });
  console.log("Preset and custom URLs, domain boundaries, button management and persistence passed");

  await row("Old Reddit").getByText("Edit").click();
  await automatic.check();
  await domains.fill("");
  assert(!await domains.evaluate(field => field.checkValidity()));
  await domains.fill("reddit.com");
  await save();
  await row("Old Reddit").getByText("Automatic", { exact: false }).waitFor();
  assert.equal(page.url(), source, "editing a rule leaves existing pages alone");
  await page.goto("https://articles.test/");
  const frame = await page.evaluateHandle(url => {
    const node = document.createElement("iframe");
    node.src = url;
    document.body.append(node);
    return node;
  }, source);
  await (await frame.asElement().contentFrame()).waitForURL(source);
  assert.equal(page.frames()[1].url(), source);
  await page.goto(source, { waitUntil: "commit" });
  await page.waitForURL("https://old.reddit.com" + path);
  await page.goBack();
  await page.waitForURL("https://articles.test/");
  await power.uncheck();
  await section.waitFor({ state: "hidden" });
  await visit(source);
  assert(!await on.isChecked());
  await manager.bringToFront();
  await power.check();
  await button("Old Reddit").waitFor();
  assert.equal(page.url(), source);

  for (const [from, to] of [["alpha", "beta"], ["alpha", "gamma"], ["beta", "alpha"]]) {
    await name.fill(to);
    await template.fill("https://" + to + ".test%p");
    await domains.fill(from + ".test");
    await automatic.check();
    await save();
  }
  const hosts = [];
  page.on("framenavigated", frame => {
    if (frame === page.mainFrame()) hosts.push(new URL(frame.url()).hostname);
  });
  await page.goto("https://alpha.test/one", { waitUntil: "commit" });
  await page.waitForURL("https://beta.test/one");
  await page.waitForTimeout(350);
  assert.deepEqual(hosts, ["alpha.test", "beta.test"], "first match wins and reverse rule cannot loop");
  await page.goto("https://alpha.test/two", { waitUntil: "commit" });
  await page.waitForURL("https://beta.test/two");
  await manager.close();
  console.log("Automatic redirects, frame isolation, history, priority and loop prevention passed");
}

async function test() {
  const browser = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROME_PATH, channel: "chromium",
    args: ["--disable-extensions-except=" + path, "--load-extension=" + path, "--host-resolver-rules=MAP * ~NOTFOUND"],
    ignoreDefaultArgs: ["--disable-extensions"]
  });
  try {
    browser.setDefaultTimeout(5000);
    const popup = await browser.newPage();
    const page = await browser.newPage();
    await browser.route("https://**/*", route => route.fulfill({
      contentType: "text/html", body: "<!doctype html><title>Test</title><main>Page</main>"
    }));
    await page.goto("https://www.reddit.com/r/firefox/");
    await page.bringToFront();
    await popup.setViewportSize({ width: 364, height: 600 });
    await popup.goto(settings + "index.html");
    await popup.locator("#toggle-all:enabled").waitFor();
    assert(!await popup.locator("#website").isVisible());
    await testOverlay(page, popup);
    await testOpenIn(browser, page, popup);
  } finally {
    await browser.close();
  }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
