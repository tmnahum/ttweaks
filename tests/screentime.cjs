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
    const toggle = panel.getByRole("switch", { name: "Collect screentime analytics" });
    await panel.locator("#toggle-all:enabled").waitFor();
    assert(!await toggle.isChecked());
    const video = await browser.newPage();
    await browser.route("https://*.test/**", route => route.fulfill({
      contentType: "text/html", body: "<video muted></video>"
    }));
    await video.goto("https://video.test/private/path?secret=yes");
    const current = (host, pip, playing = false) => panel.waitForFunction(async ([host, pip, playing]) => {
      const { screentime } = await chrome.storage.session.get("screentime");
      return screentime?.host === host && (screentime.media.find(source => source.pip)?.host ?? null) === pip &&
        screentime.media.some(source => source.video) === playing;
    }, [host, pip, playing]);
    await toggle.check();
    await current("video.test", null);
    await video.evaluate(async () => {
      const canvas = document.createElement("canvas");
      const player = document.querySelector("video");
      player.srcObject = canvas.captureStream();
      canvas.getContext("2d").fillRect(0, 0, 100, 100);
      await player.play();
    });
    await current("video.test", null, true);
    await video.evaluate(() => document.querySelector("video").pause());
    await current("video.test", null);
    await video.evaluate(() => document.querySelector("video").play());
    await current("video.test", null, true);
    await video.evaluate(async () => { await document.querySelector("video").requestPictureInPicture(); });
    await current("video.test", "video.test");
    const other = await browser.newPage();
    await other.goto("https://other.test/");
    await current("other.test", "video.test");
    await video.evaluate(() => document.exitPictureInPicture());
    await current("other.test", null, true);
    await video.evaluate(() => document.querySelector("video").pause());
    await current("other.test", null);
    // Simulate an idle interval without waiting for system inactivity.
    await panel.evaluate(async () => {
      const { screentime } = await chrome.storage.session.get("screentime");
      await chrome.storage.session.set({ screentime: { ...screentime, state: "idle", at: Date.now() - 2000 } });
    });
    await toggle.uncheck();
    await panel.waitForFunction(async () => !(await chrome.storage.session.get("screentime")).screentime);
    await panel.waitForFunction(() => new Promise(resolve => {
      const request = indexedDB.open("screentime");
      request.onsuccess = () => {
        const db = request.result;
        const totals = db.transaction("totals").objectStore("totals");
        const keys = totals.getAllKeys();
        const values = totals.getAll();
        values.onsuccess = () => resolve(keys.result.some(([, host, mode, state], i) =>
          host === "other.test" && mode === "foreground" && state === "idle" && values.result[i] > 0) &&
          ["foreground", "video", "backgroundVideo", "pip"].every(expected => keys.result.some(([, host, mode]) =>
            host === "video.test" && mode === expected)));
        db.close();
      };
    }));
    const backup = await browser.newPage();
    await backup.goto("chrome-extension://" + id + "/settings/backups.html");
    const saved = await backup.evaluate(async () => backups.parse(JSON.stringify(await backups.exportCopy())));
    const observations = saved.sync.timeline.flatMap(([, rows]) => rows.map(([, , observation]) => observation));
    assert(observations.some(([, , , page, media]) => page?.[0] === "other.test" &&
      media.some(([host, , , , pip, , players]) => host === "video.test" && pip &&
        players.some(([kind, speed, muted]) => kind === "pip" && speed === 1 && muted))));
    assert(saved.sync.intervals.some(([[, host, mode]]) => host === "video.test" && mode === "pip"));
    assert(saved.sync.intervals.some(([[, host, mode]]) => host === "other.test" && mode === "foreground"));
    console.log("Screentime opt-in, foreground and background video, pause, PiP, idle counters and disabling passed");
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
