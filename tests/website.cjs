// Run from the extension root with playwright-core and CHROME_PATH installed.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = process.cwd();
const id = require("node:crypto").createHash("sha256").update(path).digest("hex")
  .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));

async function test() {
  const browser = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROME_PATH,
    channel: "chromium",
    args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
    ignoreDefaultArgs: ["--disable-extensions"]
  });
  try {
    browser.setDefaultTimeout(4000);
    const popup = await browser.newPage();
    const page = await browser.newPage();
    const other = await browser.newPage();
    for (const tab of [page, other]) {
      await tab.route("**/*", route => route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>(12) Inbox</title>
          <style>body.dark { background: #171717; color: white; }
            .panel { background: #f3f4f5; border: 1px solid #ddd; color: #212121; }
            .panel a { color: #153bb8; }
            .panel.changed { background: #101020; color: #ddd; }
          </style>
          <body>Inbox <img width="40" height="40" style="background: red">
          <section class="panel">Messages <a href="#">Details</a></section>
          <pre style="background:#101720;color:#cfeede">code</pre>
          <button style="background:gold;color:black">Important</button>
          <svg><rect fill="#ff6470" width="40" height="40"></rect></svg>
          <video></video><canvas></canvas><iframe srcdoc="<title>(3) Frame</title>"></iframe>`
      }));
    }
    await page.goto("https://mail.test/inbox");
    await other.goto("https://other.mail.test/");
    // Load the panel in a background tab so the popup queries the real active tab.
    await page.bringToFront();
    await popup.setViewportSize({ width: 364, height: 600 });
    await popup.goto("chrome-extension://" + id + "/settings/index.html");
    const site = name => popup.getByRole("switch", { name: name + " on mail.test" });
    const scope = (feature, name) => popup.getByRole("radiogroup", { name: feature })
      .getByRole("radio", { name, exact: true });
    const section = popup.locator("#website");
    const enableAll = popup.getByRole("button", { name: "Enable all" });
    const disableAll = popup.getByRole("button", { name: "Disable all" });
    const title = (tab, expected) => tab.waitForFunction(value => document.title === value, expected);
    const dark = (tab, enabled) => tab.waitForFunction(value =>
      (getComputedStyle(document.documentElement).backgroundColor === "rgb(24, 26, 27)") === value, enabled);
    const css = (selector, property) => page.locator(selector).evaluate(
      (node, key) => getComputedStyle(node)[key], property);
    const waitColor = (selector, property, color) => page.waitForFunction(([selector, property, color]) =>
      getComputedStyle(document.querySelector(selector))[property] === color, [selector, property, color]);
    await popup.locator("#toggle-all:enabled").waitFor();
    assert(!await section.isVisible());
    assert(await scope("Dark mode", "Off").isChecked());
    assert(await scope("Hide tab counts", "Off").isChecked());
    assert(await popup.evaluate(() => document.querySelector("#toggle-all").getBoundingClientRect().right ===
      document.querySelector("header").getBoundingClientRect().right));
    assert.equal(await popup.locator("main article").first().getAttribute("data-tweak"), "videospeed");
    assert.equal(await popup.getByRole("switch", { checked: true }).count(), 0);
    await title(page, "(12) Inbox");
    await dark(page, false);

    // Enable all selects the mode without opting in the current website.
    await enableAll.click();
    await disableAll.waitFor();
    const screentime = popup.getByRole("switch", { name: "Collect screentime analytics" });
    assert(await screentime.isChecked());
    await screentime.click();
    await enableAll.waitFor();
    await enableAll.click();
    await disableAll.waitFor();
    assert(await screentime.isChecked());
    assert.equal(await section.getByRole("switch").count(), 2);
    assert(!await site("Dark mode").isChecked());
    assert(!await site("Hide tab counts").isChecked());
    await title(page, "(12) Inbox");
    await dark(page, false);
    await disableAll.click();
    await section.waitFor({ state: "hidden" });

    await scope("Dark mode", "Per website").check();
    await popup.getByText("mail.test", { exact: true }).waitFor();
    assert.equal(await section.getByRole("switch").count(), 1);
    assert(!await site("Dark mode").isChecked());
    await site("Dark mode").check();
    await dark(page, true);
    await dark(other, false);
    await popup.waitForFunction(async () => {
      const [cover] = await chrome.scripting.getRegisteredContentScripts({ ids: ["ttweaks-dark-start"] });
      return cover?.matches.join() === "*://mail.test/*";
    });
    for (const tag of ["html", "img", "video", "canvas", "iframe", "svg"]) {
      assert.equal(await css(tag, "filter"), "none");
    }
    assert.equal(await css("img", "backgroundColor"), "rgb(255, 0, 0)");
    assert.equal(await css("rect", "fill"), "rgb(255, 100, 112)");
    assert.equal(await css("body", "color"), "rgb(228, 228, 231)");
    assert.equal(await css(".panel", "backgroundColor"), "rgb(34, 37, 40)");
    assert.equal(await css(".panel", "borderLeftColor"), "rgb(71, 77, 82)");
    const [r, g, b] = (await css("a", "color")).match(/\d+/g).map(Number);
    assert(b > g && g > r && r > 100, "link stays blue and becomes lighter");
    assert.equal(await css("pre", "backgroundColor"), "rgb(16, 23, 32)");
    assert.equal(await css("pre", "color"), "rgb(207, 238, 222)");
    assert.equal(await css("button", "backgroundColor"), "rgb(255, 215, 0)");
    assert.equal(await css("button", "color"), "rgb(0, 0, 0)");
    await page.evaluate(() => document.querySelector(".panel").classList.add("changed"));
    await waitColor(".panel", "backgroundColor", "rgb(16, 16, 32)");
    await waitColor(".panel", "color", "rgb(221, 221, 221)");
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend",
      '<aside style="background:white;color:black">New message</aside>'));
    await waitColor("aside", "backgroundColor", "rgb(24, 26, 27)");
    await page.evaluate(() => document.querySelector("aside").style.background = "#eee");
    await waitColor("aside", "backgroundColor", "rgb(34, 37, 39)");
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend",
      '<span id="new-badge" style="background:gold">Alert</span>'));
    await waitColor("#new-badge", "color", "rgb(24, 26, 27)");
    await require("./dark-hover.cjs")(page);
    await require("./dark-surfaces.cjs")(page, site("Dark mode"));
    await site("Dark mode").uncheck();
    await dark(page, false);
    assert.equal(await css("aside", "backgroundColor"), "rgb(238, 238, 238)");
    assert.equal(await css(".panel", "backgroundColor"), "rgb(16, 16, 32)");
    await page.locator(".post a").first().hover();
    await waitColor(".post", "backgroundColor", "rgb(250, 250, 250)");
    await page.locator("#outside").hover();
    assert.equal(await page.locator("[data-ttweaks-tone]").count(), 0);
    await site("Dark mode").check();
    await dark(page, true);
    await section.locator("summary").click();
    await scope("Hide tab counts", "Per website").check();
    await site("Hide tab counts").check();
    assert.equal(await section.getByRole("switch").count(), 2);
    await title(page, "Inbox");
    await title(other, "(12) Inbox");
    await page.reload();
    await title(page, "Inbox");
    await dark(page, true);
    await popup.reload();
    await popup.locator("#toggle-all:enabled").waitFor();
    assert(await site("Dark mode").isChecked());
    assert(await site("Hide tab counts").isChecked());
    await page.evaluate(() => document.title = "(99)Next (2)");
    await title(page, "Next (2)");
    await page.evaluate(() => document.querySelector("title").firstChild.data = "(abc) Next (3)");
    await title(page, "(abc) Next (3)");
    await page.evaluate(() => document.querySelector("title").outerHTML = "<title>(5) New title</title>");
    await title(page, "New title");
    await site("Hide tab counts").uncheck();
    await title(page, "(5) New title");
    await site("Hide tab counts").check();
    await scope("Hide tab counts", "All").check();
    await title(other, "Inbox");
    await title(page, "New title");
    await page.evaluate(() => document.title = "New title");
    await scope("Hide tab counts", "Off").check();
    await title(other, "(12) Inbox");
    await title(page, "New title");
    await page.evaluate(() => document.title = "(5) New title");

    // Replace both All and Off with Per website, keeping the saved choices.
    await scope("Dark mode", "All").check();
    await dark(other, true);
    await enableAll.click();
    await disableAll.waitFor();
    await title(page, "New title");
    await title(other, "(12) Inbox");
    await dark(page, true);
    await dark(other, false);
    assert(await scope("Dark mode", "Per website").isChecked());
    assert(await scope("Hide tab counts", "Per website").isChecked());
    assert.equal(await section.getByRole("switch", { checked: true }).count(), 2);
    await scope("Dark mode", "All").check();
    await site("Dark mode").waitFor({ state: "hidden" });
    assert.equal(await section.getByRole("switch").count(), 1);
    await disableAll.waitFor();
    await dark(other, true);
    await scope("Dark mode", "Off").check();
    await enableAll.waitFor();
    await dark(page, false);
    await dark(other, false);
    await scope("Dark mode", "Per website").check();
    await dark(page, true);
    assert(await site("Dark mode").isChecked());
    await dark(other, false);
    await page.evaluate(() => document.body.classList.add("dark"));
    await waitColor("body", "backgroundColor", "rgb(23, 23, 23)");
    await waitColor("body", "color", "rgb(255, 255, 255)");
    assert.equal(await css(".panel", "backgroundColor"), "rgb(34, 37, 40)");
    await page.evaluate(() => document.body.classList.remove("dark"));
    await waitColor("body", "color", "rgb(228, 228, 231)");
    await disableAll.click();
    await dark(page, false);
    await section.waitFor({ state: "hidden" });
    await dark(other, false);
    await title(other, "(12) Inbox");
    await page.reload();
    await title(page, "(12) Inbox");
    await dark(page, false);
    assert.equal(await popup.getByRole("switch", { checked: true }).count(), 0);
    await enableAll.click();
    await disableAll.waitFor();
    await dark(page, true);
    await title(page, "Inbox");
    await dark(other, false);
    await title(other, "(12) Inbox");
    assert(await site("Dark mode").isChecked());
    assert(await site("Hide tab counts").isChecked());

    // The options tab has no website. Explain where to find the site switches.
    await popup.bringToFront();
    await popup.reload();
    await popup.locator("#toggle-all:enabled").waitFor();
    assert(await disableAll.isVisible());
    assert.match(await section.innerText(), /toolbar/);
    assert.equal(await section.getByRole("switch", { disabled: true }).count(), 2);

    // Upgrade both kinds of exception list from the previous panel.
    await popup.evaluate(async () => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set({
        "website.dark.enabled": false, "website.dark.exceptions": ["mail.test"],
        "website.title.enabled": true, "website.title.exceptions": ["mail.test"]
      });
    });
    await page.bringToFront();
    await popup.reload();
    await popup.locator("#toggle-all:enabled").waitFor();
    assert(await site("Dark mode").isChecked());
    assert(!await site("Hide tab counts").isChecked());
    await dark(page, true);
    await dark(other, false);
    await title(page, "(12) Inbox");
    await title(other, "Inbox");
    console.log("Per-website tests passed");
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
