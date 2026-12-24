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
    const page = await browser.newPage();
    const settings = await browser.newPage();
    await page.route("**/*", route => route.fulfill({
      contentType: "text/html",
      body: `<title>(3) YouTube</title><ytd-notification-topbar-button-renderer><yt-icon-badge-shape class="ytSpecIconBadgeShapeHost ytSpecIconBadgeShapeTypeNotification">
          <span class="ytSpecIconBadgeShapeIcon">Bell</span><span class="ytSpecIconBadgeShapeBadge">3</span>
        </yt-icon-badge-shape></ytd-notification-topbar-button-renderer>
        <ytd-watch-flexy><div id="related" hidden></div><div id="chat">Chat</div><div id="queue">Queue</div>
        <div id="movie_player"><div class="ytp-endscreen-content">Recommendations</div><button>Replay</button></div>
        <div id="related" style="width:400px"><div id="promo">Stream the show</div><section><div id="list">Videos</div></section></div>
        </ytd-watch-flexy>`
    }));
    await page.goto("https://www.youtube.com/watch?v=one");
    const button = page.locator(".ytrc-toggle");
    const none = page.locator(".ytrc-none");
    const related = page.getByRole("button", { name: "Related", exact: true });
    const videos = page.locator("#list");
    const grid = page.locator(".ytp-endscreen-content");
    const promo = page.locator("#promo");
    const queue = page.locator("#queue");
    const hidden = { state: "hidden" };
    async function navigate(url) {
      await page.evaluate(url => {
        history.pushState({}, "", url);
        window.dispatchEvent(new Event("yt-navigate-finish"));
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      }, url);
    }
    await settings.goto("chrome-extension://" + id + "/settings/index.html");
    assert.deepEqual(await settings.locator("main details[open] summary").allTextContents(), ["All sites", "YouTube"]);
    await settings.getByText("YouTube", { exact: true }).click();
    assert.equal(await settings.getByRole("switch").count(), 3);
    await settings.getByText("YouTube", { exact: true }).click();
    const enabled = settings.getByRole("switch", { name: "Collapse related videos", exact: true });
    const initial = settings.getByLabel("When opening a video");
    const mode = settings.getByRole("combobox", { name: "Mode" });
    assert.equal(await enabled.count(), 1);
    await settings.locator('main input[role="switch"]:disabled').first().waitFor({ state: "detached" });
    assert.equal(await settings.locator('input[role="switch"]:checked').count(), 0);
    assert.equal(await button.count(), 0);
    assert.equal(await mode.inputValue(), "both");
    assert(await settings.getByLabel("Also collapse the notification bell").isChecked());
    const title = expected => page.waitForFunction(value => document.title === value, expected);
    await title("(3) YouTube");
    await enabled.check();
    await page.locator("ytd-notification-topbar-button-renderer").waitFor(hidden);
    await title("YouTube");
    await page.evaluate(() => document.title = "(5) Video");
    await title("Video");
    await mode.selectOption("toggle");
    await page.bringToFront();
    const box = await button.boundingBox();
    assert(Math.abs(box.x + box.width / 2 - 208) < 1);
    const bell = page.locator("ytd-notification-topbar-button-renderer");
    const badge = page.locator(".ytSpecIconBadgeShapeBadge");
    await settings.getByLabel("Also collapse the notification bell").uncheck();
    await badge.waitFor();
    await grid.waitFor(hidden);
    await page.getByText("Replay").waitFor();
    await title("(5) Video");
    await settings.getByLabel("Also collapse the notification bell").check();
    await bell.waitFor(hidden);
    await title("Video");
    await button.click();
    await grid.waitFor();
    await badge.waitFor();
    await title("(5) Video");
    await button.click();
    await bell.waitFor(hidden);
    await title("Video");
    await navigate("/");
    await badge.waitFor();
    assert(!await videos.isVisible());
    await page.locator("ytd-watch-flexy").evaluate(node => node.hidden = true);
    await button.waitFor({ state: "detached" });
    await navigate("/watch?v=one");
    await page.locator("ytd-watch-flexy").evaluate(node => node.hidden = false);
    await button.waitFor();
    assert.equal(await mode.inputValue(), "toggle");
    await initial.selectOption("expanded");
    await videos.waitFor();
    assert.equal(await none.count(), 0);
    await mode.selectOption("pill");
    await related.waitFor();
    assert.equal(await related.getAttribute("aria-pressed"), "true");
    await videos.waitFor();
    await initial.selectOption("collapsed");
    await button.waitFor(hidden);
    await none.waitFor();
    await videos.waitFor(hidden);
    await grid.waitFor(hidden);
    assert.equal(await related.getAttribute("aria-pressed"), "false");
    await bell.waitFor();
    await badge.waitFor(hidden);
    await title("Video");
    assert(await bell.locator(".ytSpecIconBadgeShapeIcon").isVisible());
    await related.click();
    await badge.waitFor();
    await videos.waitFor();
    assert.equal(await related.getAttribute("aria-pressed"), "true");
    await none.click();
    await videos.waitFor(hidden);
    assert.equal(await page.locator(".ytrc-all").count(), 0);
    await mode.selectOption("both");
    await button.click();
    await none.waitFor();
    await videos.waitFor(hidden);
    assert(await enabled.isChecked());
    await button.click();
    await videos.waitFor(hidden);
    assert.equal(await none.count(), 1);

    for (const [bar, chip] of [
      ["yt-related-chip-cloud-renderer", "yt-chip-cloud-chip-renderer"],
      ["yt-chip-bar-view-model", "yt-chip-view-model"]
    ]) {
      const surface = chip === "yt-chip-view-model"
        ? '<button class="ytChipShapeChip ytChipShapeActive" aria-selected="true">All</button>'
        : '<div id="chip-container">All</div>';
      await page.locator("section").evaluate((section, markup) => {
        section.innerHTML = markup;
        window.originalTag = section.querySelector("[selected]");
        window.originalTag.addEventListener("click", () => window.tagClicked = true);
        window.tagClicked = false;
      }, `<header><div id="offer">Watch now</div><${bar}><div id="chips"><${chip} selected>${surface}</${chip}>
        <${chip}><span>For you</span></${chip}></div></${bar}></header>
        <div id="list">Videos</div>`);
      await page.locator("#chips > .ytrc-none:first-child").waitFor({ state: "attached" });
      assert.equal(await page.locator(".ytrc-fallback").count(), 0);
      assert(!await none.isVisible());
      assert(!await promo.isVisible());
      assert(await queue.isVisible());
      await button.click();
      await none.waitFor();
      await videos.waitFor(hidden);
      assert.equal(await none.count(), 1);
      assert(await promo.isVisible());
      assert(await page.locator("#offer").isVisible());
      assert(await queue.isVisible());
      const original = page.locator("#chips [selected]");
      assert(await original.evaluate(tag => tag === window.originalTag));
      assert.equal(await original.evaluate(tag => getComputedStyle(tag).backgroundColor), "rgba(0, 0, 0, 0)");
      assert.equal(await none.getAttribute("aria-pressed"), "true");
      const native = original.locator("#chip-container, .ytChipShapeChip");
      await native.evaluate(tag => { tag.style.backgroundColor = "rgb(17, 17, 17)"; });
      const color = tag => tag.evaluate(node => getComputedStyle(node).backgroundColor);
      assert.equal(await color(none), "rgb(17, 17, 17)");
      assert.equal(await color(native), "rgb(238, 238, 238)");
      await page.evaluate(() => document.documentElement.setAttribute("dark", ""));
      assert.equal(await color(none), "rgb(241, 241, 241)");
      assert.equal(await color(native), "rgb(39, 39, 39)");
      await page.getByText("All", { exact: true }).click();
      assert.equal(await color(none), "rgb(39, 39, 39)");
      await page.evaluate(() => document.documentElement.removeAttribute("dark"));
      assert(await page.evaluate(() => window.tagClicked));
      assert.equal(await none.getAttribute("aria-pressed"), "false");
      assert.equal(await color(none), "rgb(238, 238, 238)");
      assert.equal(await color(native), "rgb(17, 17, 17)");
      await videos.waitFor();
      await none.click();
      await videos.waitFor(hidden);
      assert.equal(await none.getAttribute("aria-pressed"), "true");
      await page.getByText("For you").click();
      assert.equal(await none.getAttribute("aria-pressed"), "false");
      await videos.waitFor();
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      await button.click();
      await none.waitFor(hidden);
      await videos.waitFor(hidden);
      assert(!await promo.isVisible());
      assert(await queue.isVisible());
      await button.click();
      await videos.waitFor();
      assert.equal(await none.getAttribute("aria-pressed"), "false");
      await none.click();
      await videos.waitFor(hidden);
      assert(await promo.isVisible());
      await button.click();
      await none.waitFor(hidden);
      await button.click();
      await none.waitFor();
      assert.equal(await none.getAttribute("aria-pressed"), "true");
      assert(!await videos.isVisible());
      await button.click();
    }
    await initial.selectOption("expanded");
    await videos.waitFor();
    assert.equal(await none.getAttribute("aria-pressed"), "false");
    assert.equal(await button.getAttribute("aria-expanded"), "true");
    await mode.selectOption("pill");
    await button.waitFor(hidden);
    await initial.selectOption("collapsed");
    await videos.waitFor(hidden);
    await page.getByText("All", { exact: true }).click();
    await videos.waitFor();
    await page.evaluate(() => {
      history.pushState({}, "", "/watch?v=two");
      window.dispatchEvent(new Event("yt-navigate-finish"));
    });
    await videos.waitFor(hidden);
    await navigate("/");
    assert(!await videos.isVisible());
    await navigate("/watch?v=two");
    await page.locator("#chat").waitFor();
    await page.locator("header").evaluate(header => header.remove());
    await related.waitFor();
    await videos.waitFor(hidden);
    await related.click();
    await videos.waitFor();
    await none.click();
    await videos.waitFor(hidden);
    await enabled.uncheck();
    await related.waitFor(hidden);
    await videos.waitFor();
    assert.equal(await none.count(), 0);
    await page.goto("about:blank");
    await enabled.check();
    await settings.getByRole("button", { name: "Enable all" }).click();
    await settings.getByRole("button", { name: "Disable all" }).waitFor();
    assert.equal(await settings.getByRole("switch", { checked: true }).count(), 5);
    assert(await settings.locator('[name="website.title"][value="site"]').isChecked());
    assert(await settings.locator('[name="website.dark"][value="site"]').isChecked());
    await settings.getByRole("button", { name: "Disable all" }).click();
    await settings.locator('input[role="switch"]:checked').first().waitFor({ state: "detached" });
    console.log("YouTube sidebar tests passed");
    await require("./dislikes.cjs")(page, settings, navigate);
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
