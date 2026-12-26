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
    browser.setDefaultTimeout(5000);
    const panel = await browser.newPage();
    await panel.goto("chrome-extension://" + id + "/settings/index.html");
    const opened = browser.waitForEvent("page");
    await panel.getByRole("link", { name: "Open dashboard" }).click();
    const page = await opened;
    await page.getByText(/Collection is off/).waitFor();
    const toggle = page.getByRole("switch");
    assert(!await toggle.isChecked());
    await toggle.check();
    await panel.waitForFunction(() => document.querySelector('[data-tweak="screentime"] input').checked);
    await toggle.uncheck();
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open("screentime");
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("totals", "readwrite");
        const store = tx.objectStore("totals");
        function add(day, hour, host, mode, state, minutes) {
          const date = new Date();
          date.setDate(date.getDate() - day);
          date.setHours(hour, 0, 0, 0);
          store.put(minutes * 60000, [+date, host, mode, state]);
        }
        add(0, 9, "news.test", "foreground", "active", 35);
        add(0, 9, "news.test", "foreground", "idle", 10);
        add(0, 11, "video.test", "foreground", "active", 15);
        add(0, 11, "video.test", "foreground", "locked", 5);
        add(0, 11, "video.test", "video", "active", 12);
        add(0, 12, "music.test", "backgroundVideo", "active", 22);
        add(0, 13, "video.test", "pip", "idle", 8);
        add(1, 11, "yesterday.test", "foreground", "active", 30);
        add(8, 11, "earlier.test", "foreground", "active", 40);
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        db.close();
      };
    }));
    await page.reload();
    const totals = page.locator("#metrics [data-mode=foreground] strong");
    await totals.first().filter({ hasText: "1h 5m" }).waitFor();
    assert.deepEqual(await page.locator("#metrics strong").allTextContents(),
      ["0m", "1h 5m", "0m", "12m", "22m", "8m"]);
    assert(await page.locator("#legacy").isVisible());
    assert.deepEqual(await page.locator("tbody tr:first-child td").allTextContents(),
      ["news.test", "35m", "10m", "0m", "45m"]);
    await page.getByRole("searchbox").fill("video");
    assert.equal(await page.locator("tbody tr").count(), 1);
    await page.getByRole("searchbox").fill("");
    await page.locator('[data-mode="pip"]').click();
    assert.equal(await page.locator("tbody td").first().textContent(), "video.test");
    assert.equal(await page.locator("tbody td").nth(2).textContent(), "8m");
    await page.locator('[data-mode="foreground"]').click();
    await page.locator("#prev").click();
    await totals.first().filter({ hasText: "30m" }).waitFor();
    await page.locator("#today").click();
    await totals.first().filter({ hasText: "1h 5m" }).waitFor();
    for (const [days, total] of [[7, "1h 35m"], [30, "2h 15m"]]) {
      await page.locator('[data-days="' + days + '"]').click();
      await totals.first().filter({ hasText: total }).waitFor();
      assert.equal(await page.locator(".column").count(), days);
    }
    await page.setViewportSize({ width: 375, height: 820 });
    await page.emulateMedia({ colorScheme: "dark" });
    assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    console.log("Dashboard opt-in, activity totals, search, dates and mobile layout passed");
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
