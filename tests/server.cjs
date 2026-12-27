// Point only at a disposable empty instance. Reads its password from stdin.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const password = require("node:fs").readFileSync(0, "utf8").trim();
const url = process.argv[2];
const path = process.cwd();
const id = require("node:crypto").createHash("sha256").update(path).digest("hex")
  .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
(async () => {
  const browsers = [];
  try {
    const pages = [];
    for (const name of ["first", "second"]) {
      const browser = await chromium.launchPersistentContext("", {
        executablePath: process.env.CHROME_PATH, channel: "chromium",
        args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
        ignoreDefaultArgs: ["--disable-extensions"]
      });
      browsers.push(browser);
      const page = await browser.newPage();
      pages.push(page);
      await page.goto("chrome-extension://" + id + "/settings/backups.html");
      await page.evaluate(name => chrome.storage.local.set({ ["note.website." + name]: name }), name);
      await page.fill("#address", url);
      if (name === "first") {
        await page.fill("#password", "incorrect");
        await page.click("#server-form button");
        await page.getByText(/rejected the password/).waitFor({ timeout: 5000 });
      }
    }
    await Promise.all(pages.map(async page => {
      await page.fill("#password", password);
      await page.click("#server-form button");
      await page.waitForSelector("#server-sync:visible", { timeout: 6000 });
    }));
    for (const page of pages) {
      await page.reload();
      await page.evaluate(() => backups.runServer());
      const notes = await page.evaluate(async () => (await backups.snapshot()).notes);
      assert.deepEqual(notes, { "note.website.first": "first", "note.website.second": "second" });
      await page.evaluate(() => backups.runServer("disconnect"));
      assert.equal(await page.evaluate(() => backups.server()), undefined);
    }
    console.log("Server login, concurrent sync, reconnect and disconnect passed");
  } finally {
    for (const browser of browsers) await browser.close();
  }
})();
