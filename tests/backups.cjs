// Real Chromium file handles with an isolated directory in place of the OS picker.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = process.cwd();
const id = require("node:crypto").createHash("sha256").update(path).digest("hex")
  .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));

(async () => {
  const browser = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROME_PATH, channel: "chromium",
    args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
    ignoreDefaultArgs: ["--disable-extensions"]
  });
  try {
    browser.setDefaultTimeout(8000);
    const panel = await browser.newPage();
    await panel.goto("chrome-extension://" + id + "/settings/index.html");
    const opened = browser.waitForEvent("page");
    await panel.click("#backups");
    const page = await opened;
    await page.waitForURL("**/settings/backups.html");
    const data = {
      format: "ttweaks-1", notes: { "note.website.example.org": "first", "note.page.about:blank": "second" },
      totals: [[[3600000, "example.org", "foreground", "active"], 2000]]
    };
    await page.evaluate(async data => {
      window.showDirectoryPicker = () => navigator.storage.getDirectory();
      await chrome.storage.local.set({ "keymint.vault": "excluded" });
      await backups.restore(data);
    }, data);
    await page.click("#choose");
    await page.waitForFunction(() => document.querySelector("#location").textContent.includes("Last backup"));
    await page.reload();
    await page.waitForSelector("#disconnect");
    const read = async () => {
      const state = await backups.connection();
      const handle = await state.folder.getFileHandle(state.name);
      return JSON.parse(await (await handle.getFile()).text());
    };
    assert.deepEqual(await page.evaluate(read), data);
    await page.evaluate(() => chrome.storage.local.set({ "note.website.example.org": "edited" }));
    await page.waitForFunction(async () => {
      const { folder, name } = await backups.connection();
      const handle = await folder.getFileHandle(name);
      return (await (await handle.getFile()).text()).includes("edited");
    });
    await page.evaluate(async () => {
      const data = await backups.snapshot();
      data.totals[0][1] = 4000;
      await backups.restore(data);
      await chrome.alarms.create("ttweaks.backup", { when: Date.now() + 100, periodInMinutes: 5 });
    });
    await page.waitForFunction(async () => {
      const { folder, name } = await backups.connection();
      const handle = await folder.getFileHandle(name);
      return JSON.parse(await (await handle.getFile()).text()).totals[0][1] === 4000;
    });
    await page.evaluate(() => chrome.storage.local.remove("note.page.about:blank"));
    await page.setInputFiles("input", { name: "test.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
    await page.click("#merge");
    await page.waitForFunction(() => document.querySelector("[role=status]").textContent.includes("Restored 1"));
    data.notes["note.website.example.org"] = "edited";
    data.totals[0][1] = 4000;
    assert.deepEqual(await page.evaluate(() => backups.snapshot()), data);
    const download = page.waitForEvent("download");
    await page.click("#export");
    const exported = await (await download).path();
    assert.deepEqual(JSON.parse(require("node:fs").readFileSync(exported)), data);
    await assert.rejects(page.evaluate(() => backups.parse('{"format":"ttweaks-1","notes":{"keymint.vault":"bad"},"totals":[]}')));
    await page.click("#disconnect");
    await page.waitForSelector("#disconnect", { state: "hidden" });
    assert.equal(await page.evaluate(() => backups.connection()), undefined);
    assert.equal(await page.evaluate(() => chrome.alarms.get("ttweaks.backup")), undefined);
    // Simulate a clean installation and restore the exported file.
    await page.evaluate(async () => {
      await chrome.storage.local.clear();
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase("screentime");
        request.onsuccess = resolve;
        request.onerror = reject;
      });
    });
    await page.setInputFiles("input", exported);
    await page.click("#merge");
    await page.waitForFunction(() => document.querySelector("[role=status]").textContent.includes("Restored 2"));
    assert.deepEqual(await page.evaluate(() => backups.snapshot()), data);
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get(null)), data.notes);
    console.log("Backup checks passed");
  } finally {
    await browser.close();
  }
})();
