// Real Chromium file handles with an isolated directory in place of the OS picker.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = process.cwd();
const id = require("node:crypto").createHash("sha256").update(path).digest("hex")
  .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));

(async () => {
  const launch = () => chromium.launchPersistentContext("", {
    executablePath: process.env.CHROME_PATH, channel: "chromium",
    args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
    ignoreDefaultArgs: ["--disable-extensions"]
  });
  const browser = await launch();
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
      // Start with a version-one database containing real history.
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("screentime", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("totals").put(2000, data.totals[0][0]);
        request.onsuccess = () => { request.result.close(); resolve(); };
        request.onerror = () => reject(request.error);
      });
      await chrome.storage.local.set({ "keymint.vault": "excluded", "keymint.persistentKey": "excluded" });
      await backups.restore({ ...data, totals: [] });
    }, data);
    // Upgrading a backup-only connection requires explicitly selecting the folder.
    await page.evaluate(async () => {
      const folder = await navigator.storage.getDirectory();
      await backups.connection({ folder, name: "ttweaks-legacy.json" });
      await backups.run("startup");
    });
    await page.reload();
    await page.waitForSelector("#save:visible");
    assert.match(await page.textContent("#location"), /Backup only/);
    await page.evaluate(() => window.showDirectoryPicker = () => navigator.storage.getDirectory());
    await page.click("#choose");
    await page.waitForFunction(() => document.querySelector("#location").textContent.includes("Sync enabled"));
    await page.reload();
    await page.waitForSelector("#disconnect");
    const read = async () => {
      const state = await backups.connection();
      const handle = await state.folder.getFileHandle(state.name);
      return JSON.parse(await (await handle.getFile()).text());
    };
    const { sync, ...saved } = await page.evaluate(read);
    assert.deepEqual(saved, data);
    assert.ok(sync);
    await assert.rejects(page.evaluate(data => backups.parse(JSON.stringify(data)),
      { ...data, sync: { ...sync, sources: {} } }), /Inconsistent/);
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
    await page.setInputFiles("input[type=file]", { name: "test.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
    await page.click("#merge");
    await page.waitForFunction(() => document.querySelector("[role=status]").textContent.includes("Restored 1"));
    data.notes["note.website.example.org"] = "edited";
    data.totals[0][1] = 4000;
    assert.deepEqual(await page.evaluate(() => backups.snapshot()), data);
    const download = page.waitForEvent("download");
    await page.click("#export");
    const exported = await (await download).path();
    const { sync: exportedSync, ...copy } = JSON.parse(require("node:fs").readFileSync(exported));
    assert.deepEqual(copy, data);
    assert.ok(exportedSync.sources);
    await assert.rejects(page.evaluate(() => backups.parse('{"format":"ttweaks-1","notes":{"keymint.vault":"bad"},"totals":[]}')));
    // Chromium isolates origin-private directories. Copy only the sender's
    // own file across to model two profiles seeing the same directory.
    const other = await launch();
    try {
      const peer = await other.newPage();
      await peer.goto(page.url());
      await peer.evaluate(async data => {
        data.notes = { "note.website.other.test": "peer" };
        data.totals[0][1] = 1500;
        await backups.restore(data);
      }, data);
      async function exchange(from, to) {
        const file = await from.evaluate(async () => {
          await backups.run("manual");
          const { folder, name, error } = await backups.connection();
          if (error) throw new Error(error);
          return { name, text: await (await (await folder.getFileHandle(name)).getFile()).text() };
        });
        return to.evaluate(async ({ name, text }) => {
          const folder = await navigator.storage.getDirectory();
          const stream = await (await folder.getFileHandle(name, { create: true })).createWritable();
          await stream.write(text);
          await stream.close();
          await backups.run("manual", folder);
          const { error } = await backups.connection();
          if (error) throw new Error(error);
          return backups.snapshot();
        }, file);
      }
      const combined = structuredClone(data);
      combined.notes["note.website.other.test"] = "peer";
      combined.totals[0][1] = 5500;
      assert.deepEqual(await exchange(page, peer), combined);
      assert.deepEqual(await exchange(peer, page), combined);
      await peer.evaluate(async () => {
        await chrome.storage.local.remove("note.website.example.org");
        await chrome.storage.local.set({ "note.page.about:blank": "updated" });
        const local = await backups.snapshot();
        local.totals[0][1] += 250;
        await backups.restore(local);
      });
      await page.evaluate(async () => {
        const local = await backups.snapshot();
        local.totals[0][1] += 500;
        await backups.restore(local);
      });
      delete combined.notes["note.website.example.org"];
      combined.notes["note.page.about:blank"] = "updated";
      combined.totals[0][1] = 6250;
      assert.deepEqual(await exchange(page, peer), combined);
      assert.deepEqual(await exchange(peer, page), combined);
      assert.deepEqual(await exchange(page, peer), combined);
      await page.evaluate(async () => {
        const { folder } = await backups.connection();
        await backups.run("disconnect");
        await backups.run("manual", folder);
      });
      assert.deepEqual(await page.evaluate(() => backups.snapshot()), combined);

      // Two 30-minute sessions overlap by 10 minutes. PiP and background
      // playback overlap one another and extend beyond the focused page.
      const hour = new Date().setHours(12, 0, 0, 0);
      const seed = (target, rows) => target.evaluate(async ({ hour, rows }) => {
        const id = crypto.randomUUID();
        const totals = rows.map(([host, mode, state, start, end]) =>
          [[hour, host, mode, state], (end - start) * 60000]);
        const intervals = totals.map(([key], i) =>
          [[...key, id], rows[i].slice(3).map(t => t * 60000)]);
        const observation = [crypto.randomUUID(), 0, rows[0][2], [rows[0][0], 1, 2], []];
        const timeline = [[[hour, id], [[...intervals[0][1], observation]]]];
        const sync = { sources: { [id]: totals }, versions: {}, intervals, timeline };
        const data = { format: "ttweaks-1", totals, notes: {}, sync };
        await backups.restore(backups.parse(JSON.stringify(data)));
        return data;
      }, { hour, rows });
      const first = await seed(page, [["idle.test", "foreground", "idle", 0, 30]]);
      first.sync.intervals[0][1][1] += 1;
      await assert.rejects(page.evaluate(data => backups.parse(JSON.stringify(data)), first), /exceed/);
      await seed(peer, [
        ["active.test", "foreground", "active", 20, 50],
        ["pip.test", "pip", "active", 30, 55],
        ["video.test", "backgroundVideo", "active", 40, 50]
      ]);
      await exchange(page, peer);
      await exchange(peer, page);
      await exchange(page, peer);
      for (const target of [page, peer]) {
        const copy = await target.evaluate(async () => backups.parse(JSON.stringify(await backups.exportCopy())));
        assert.equal(copy.sync.intervals.length, 4);
        assert.equal(copy.sync.timeline.length, 2);
        assert.deepEqual(copy.sync.timeline.map(([, rows]) => rows[0][2][3][0]).sort(),
          ["active.test", "idle.test"]);
        const dashboard = await target.context().newPage();
        await dashboard.goto(new URL("screentime/index.html", target.url()).href);
        await dashboard.locator('[data-mode="combined"] strong').filter({ hasText: "55m" }).waitFor();
        assert.deepEqual(await dashboard.locator("#metrics strong").allTextContents(),
          ["55m", "50m", "20m", "0m", "10m", "25m"]);
        assert.deepEqual(await dashboard.locator("#legend b").allTextContents(), ["35m", "20m", "0m"]);
        await dashboard.locator('[data-mode="alongside"]').click();
        assert.equal(await dashboard.locator("tbody td").first().textContent(), "pip.test");
        await dashboard.close();
      }
    } finally {
      await other.close();
    }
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
    await page.setInputFiles("input[type=file]", exported);
    await page.click("#merge");
    await page.waitForFunction(() => document.querySelector("[role=status]").textContent.includes("Restored 2"));
    assert.deepEqual(await page.evaluate(() => backups.snapshot()), data);
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get(null)), data.notes);
    await page.evaluate(async () => {
      const folder = await navigator.storage.getDirectory();
      await backups.run("manual", folder);
      if ((await backups.connection()).error) throw new Error("Reconnect failed");
    });
    assert.equal((await page.evaluate(() => backups.snapshot())).totals[0][1], 6250);
    console.log("Backup checks passed");
  } finally {
    await browser.close();
  }
})();
