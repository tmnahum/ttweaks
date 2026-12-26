// Run from the extension root with playwright-core, CHROME_PATH and FFmpeg.
// All players, including those at YouTube URLs, are offline test fixtures.
const assert = require("node:assert/strict");
const { clip, player, startStream } = require("./media.cjs");
const testContent = require("./content.cjs");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const root = process.cwd();
const id = require("node:crypto").createHash("sha256").update(root).digest("hex")
  .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const settingsURL = "chrome-extension://" + id + "/settings/";

async function test(browser, folder) {
  const clips = new Map();
  const errors = [];
  browser.setDefaultTimeout(6000);
  browser.on("page", page => page.on("pageerror", error => errors.push(error.message)));
  await browser.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    const match = url.pathname.match(/^\/(30|60|120|film|variable|burst)\.webm$/);
    if (!match) return route.fulfill({ contentType: "text/html", body: player(url) });
    const name = match[1];
    if (!clips.has(name)) clips.set(name, clip(folder, name));
    const body = clips.get(name);
    const start = parseInt(route.request().headers().range?.split("=")[1], 10) || 0;
    return route.fulfill({
      status: 206,
      contentType: "video/webm",
      body: body.subarray(start),
      headers: { "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${body.length - 1}/${body.length}` }
    });
  });

  const popup = await browser.newPage();
  await popup.goto(settingsURL + "index.html");
  const switcher = popup.getByRole("switch", { name: "Video Speed Controller" });
  const showPip = popup.getByLabel("Show Picture-in-Picture button");
  await showPip.waitFor({ state: "hidden" });
  assert(!await switcher.isChecked());
  await switcher.check();
  await popup.getByRole("switch", { name: "Video Speed Controller", checked: true }).waitFor();
  assert.equal(await popup.locator('[data-tweak="videospeed"] button').count(), 0);
  assert(await switcher.isChecked());
  await showPip.waitFor();
  assert(await showPip.isChecked());
  const opened = browser.waitForEvent("page");
  await popup.getByText("Controller settings").click();
  const options = await opened;
  await options.waitForURL(settingsURL + "videospeed/index.html");
  await options.locator(".customKey").first().waitFor();
  const save = async () => {
    await options.locator("#save").click();
    await options.getByText("Saved", { exact: true }).waitFor();
  };
  const menu = async action => {
    await options.locator("#split-toggle").click();
    await options.locator("#" + action).click();
  };
  const exportProfile = async () => {
    const file = options.waitForEvent("download");
    await menu("export");
    return JSON.parse(readFileSync(await (await file).path(), "utf8"));
  };
  const defaults = await exportProfile();
  assert.deepEqual(defaults.keyBindings.map(({ action, code, value }) => [action, code, value]), [
    ["slower", "KeyA", 0.1], ["faster", "KeyD", 0.1], ["rewind", "KeyZ", 10], ["advance", "KeyX", 10],
    ["reset", "KeyE", 1], ["fast", "KeyS", 1.8], ["display", "KeyW", 0], ["mark", "KeyQ", 0],
    ["jump", "KeyR", 0], ["previousFrame", "Comma", 0], ["nextFrame", "Period", 0],
    ["pause", "Backslash", 0], ["pause", "Backquote", 0], ["seekEnd", "KeyG", 0]
  ]);
  assert.deepEqual(defaults.siteRules.map(rule => [rule.pattern, rule.enabled]),
    [["imgur.com", true], ["teams.microsoft.com", false], ["meet.google.com", false]]);
  assert.equal(defaults.audioBoolean, true);
  assert.equal(defaults.rememberSpeed, true);
  assert.equal(defaults.speedScope, "site");
  assert.equal(defaults.youtubeSpeedByType, true);
  assert.equal(defaults.liveOnlyButton, true);
  assert.equal(defaults.visibilityScope, "site");
  assert.equal(defaults.startHidden, true);
  assert.equal(defaults.lastHidden, null);
  assert.equal(defaults.lastSpeed, null);
  for (const name of ["speedScope", "visibilityScope"]) {
    assert(await options.locator(`#${name} input[value="site"]`).isChecked());
  }
  assert(!("siteRevision" in defaults));
  assert.equal(defaults.exclusiveKeys, false);
  assert.equal(defaults.controllerButtonSize, 14);
  assert.equal(defaults.controllerOpacity, 0.3);
  assert(defaults.keyBindings.every(binding => binding.predefined));
  const original = structuredClone(defaults);
  for (const key of ["speedScope", "visibilityScope", "lastHidden", "youtubeSpeedByType", "liveOnlyButton"]) delete original[key];
  original.keyBindings.pop();
  for (const binding of original.keyBindings.slice(9)) binding.predefined = false;
  Object.assign(original.keyBindings[9], { action: "rewind", value: 0.01 });
  Object.assign(original.keyBindings[10], { action: "advance", value: 0.01 });
  const upload = profile => options.locator("#importFile").setInputFiles({
    name: "videospeed-settings.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(profile))
  });
  await options.evaluate(() => chrome.storage.local.set({ "youtube.related.mode": "both" }));
  await upload(original);
  await options.getByText("Settings imported").waitFor();
  assert.deepEqual(await exportProfile(), defaults);
  await upload({ keyBindings: [{ action: "invalid" }] });
  await options.locator("#status.error").waitFor();
  assert.deepEqual(await exportProfile(), defaults);
  for (const invalid of [{ speedScope: "everywhere" }, { visibilityScope: true }, { lastHidden: "false" },
    { youtubeSpeedByType: 1 }, { liveOnlyButton: "false" }]) {
    await upload({ ...defaults, ...invalid });
    await options.locator("#status.error").waitFor();
    assert.deepEqual(await exportProfile(), defaults);
  }
  console.log("Profile, separate settings tab and import/export passed");

  const rows = options.locator("#shortcuts-container .binding");
  const field = i => rows.nth(i).locator(".customKey");
  const reset = i => rows.nth(i).locator(".reset-binding").click();
  const arrows = rows.locator(".reset-binding:visible");
  const clear = i => rows.nth(i).locator(".clear-binding").click();
  assert.equal(await rows.locator("select:disabled").count(), 14);
  assert.equal(await arrows.count(), 0);
  assert.equal(await rows.locator(".clear-binding").count(), 14);
  assert.equal(await rows.locator(".remove").count(), 0);
  const amount = rows.first().locator(".customValue");
  await amount.fill("0.25");
  assert.equal(await arrows.count(), 1);
  assert.equal(await arrows.locator("svg").count(), 1);
  assert.equal((await arrows.textContent()).trim(), "");
  await amount.fill("0.10");
  assert.equal(await arrows.count(), 0);
  await field(0).press("Shift+KeyA");
  assert.equal(await arrows.count(), 1);
  await field(0).press("a");
  assert.equal(await arrows.count(), 0);
  await field(1).focus();
  await field(1).dispatchEvent("wheel", { deltaY: -120 });
  assert.equal(await arrows.count(), 1);
  await reset(1);
  assert.equal(await arrows.count(), 0);
  await save();
  // Simulate a 1.1.0 profile with an edited frame key, a deleted pause key
  // and an additional custom shortcut for an existing action.
  const legacy = structuredClone(defaults.keyBindings);
  legacy.pop();
  for (const binding of legacy.slice(9)) binding.predefined = false;
  Object.assign(legacy[9], { code: "KeyP", displayKey: "p", key: 80, keyCode: 80 });
  legacy.splice(11, 1);
  legacy.push({ ...legacy[0], predefined: false, code: "KeyB", displayKey: "b", key: 66, keyCode: 66 });
  await options.evaluate(keyBindings => chrome.storage.local.set({ "videospeed.keyBindings": keyBindings }), legacy);
  await rows.nth(14).waitFor();
  assert.equal(await arrows.count(), 2);
  assert.equal(await field(9).inputValue(), "P");
  assert.equal(await field(11).inputValue(), "");
  assert.equal(await field(12).inputValue(), "`");
  assert.equal(await field(14).inputValue(), "B");
  await rows.nth(14).locator(".remove").click();
  await reset(9);
  assert.equal(await arrows.count(), 1);
  await reset(11);
  assert.equal(await arrows.count(), 0);
  await field(0).press("Control+Shift+K");
  await rows.first().locator(".customValue").fill("0.35");
  await clear(0);
  assert.equal(await rows.first().locator(".customValue").inputValue(), "0.35");
  for (let i = 1; i < 14; i++) await clear(i);
  await save();
  await options.reload();
  await rows.nth(12).waitFor();
  assert(await options.locator("#unassignedVisibility").isVisible());
  assert.equal(await arrows.count(), 14);
  const cleared = await exportProfile();
  assert.equal(cleared.keyBindings.length, 14);
  for (const binding of cleared.keyBindings) {
    assert(binding.predefined);
    assert.equal(binding.code, null);
    assert.equal(binding.key, null);
    assert.equal(binding.keyCode, null);
    assert.equal(binding.displayKey, null);
    assert.equal(binding.modifiers, undefined);
  }
  assert.equal(cleared.keyBindings[0].value, 0.35);
  await reset(13);
  assert.equal(await arrows.count(), 13);
  assert.equal(await field(13).inputValue(), "G");
  assert.equal(await field(11).inputValue(), "");
  for (let i = 0; i < 13; i++) await reset(i);
  assert.equal(await arrows.count(), 0);
  await save();
  assert.deepEqual(await exportProfile(), defaults);
  console.log("Built-in shortcuts, upgrade, clear, save, reload and individual reset passed");

  const page = await browser.newPage();
  const media = page.locator("video").first();
  const controller = page.locator(".player vsc-controller");
  const indicator = controller.locator(".draggable");
  const endButton = controller.locator('button[data-action="seekEnd"]');
  const press = key => page.keyboard.press(key);
  const visit = async (path = "player.test/", enabled = true) => {
    await page.bringToFront();
    await page.goto("https://" + path);
    await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
    if (enabled) await indicator.waitFor({ state: "attached" });
  };
  const time = () => media.evaluate(video => video.currentTime);
  const speed = () => media.evaluate(video => video.playbackRate);
  const idle = async () => page.waitForFunction(() => !document.querySelector("video").seeking);
  const seek = async seconds => {
    await media.evaluate((video, position) => { video.currentTime = position; }, seconds);
    await idle();
  };
  const expectSpeed = async rate => {
    await page.waitForFunction(value => document.querySelector("video").playbackRate === value, rate);
    assert.equal(await indicator.textContent(), rate.toFixed(2));
  };
  const hidden = { state: "hidden" };
  const chooseScope = (name, value) => options.locator(`#${name} input[value="${value}"]`).check();
  const siteData = () => page.evaluate(() => ({ ...localStorage }));
  const extensionData = () => options.evaluate(() => chrome.storage.local.get(null));
  const beforeMemory = await extensionData();
  const feedback = async () => {
    await indicator.waitFor({ timeout: 500 });
    await indicator.waitFor({ ...hidden, timeout: 1500 });
  };
  await visit("first.test/watch");
  assert(await indicator.isHidden());
  assert.deepEqual(await siteData(), {});
  await press("d");
  await expectSpeed(1.1);
  await feedback();
  await press("w");
  await indicator.waitFor();
  await press("w");
  assert(await indicator.isHidden());
  // Explicitly hidden controllers must still acknowledge speed changes.
  await press("d");
  await expectSpeed(1.2);
  await feedback();
  await visit("first.test/another");
  await expectSpeed(1.2);
  assert(await indicator.isHidden());
  await press("s");
  await indicator.waitFor();
  // Toggling during feedback pins the controller, even on key repeat.
  await page.keyboard.down("w");
  await page.keyboard.down("w");
  await page.keyboard.up("w");
  await page.waitForTimeout(800);
  assert(await indicator.isVisible());
  await visit("second.test/");
  await expectSpeed(1);
  assert(await indicator.isHidden());
  assert.deepEqual(await siteData(), {});
  await press("w");
  await press("w");
  await press("a");
  const secondData = await siteData();
  assert.deepEqual(Object.keys(secondData).sort(), ["ttweaks.videospeed.lastHidden", "ttweaks.videospeed.lastSpeed"]);
  assert.equal(JSON.parse(secondData["ttweaks.videospeed.lastHidden"]).value, true);
  assert.equal(JSON.parse(secondData["ttweaks.videospeed.lastSpeed"]).value, 0.9);
  await visit("first.test/");
  await expectSpeed(1.8);
  assert(await indicator.isVisible());
  assert.deepEqual(await extensionData(), beforeMemory);
  assert.deepEqual(await exportProfile(), defaults);

  // Same-site tabs follow the visibility choice, but an active player's
  // speed and markers stay local until the next page load.
  const peer = await browser.newPage();
  await peer.goto("https://first.test/peer");
  const otherIndicator = peer.locator("vsc-controller .draggable");
  await otherIndicator.waitFor();
  await peer.keyboard.press("d");
  await peer.keyboard.press("w");
  await indicator.waitFor(hidden);
  await expectSpeed(1.8);
  await peer.close();
  await visit("first.test/");
  await expectSpeed(1.9);
  assert(await indicator.isHidden());
  await press("w");
  await options.bringToFront();
  await options.locator("#startHidden").uncheck();
  await save();
  await visit("second.test/");
  await expectSpeed(0.9);
  assert(await indicator.isHidden());
  await visit("new.test/");
  assert(await indicator.isVisible());
  assert.deepEqual(await siteData(), {});

  // Visibility can be global while speed remains per site.
  await options.bringToFront();
  await chooseScope("visibilityScope", "global");
  await field(6).press("Control+Shift+H");
  await save();
  assert.equal(await options.locator("#visibilityShortcut kbd").textContent(), "Ctrl + Shift + H");
  await page.bringToFront();
  await press("w");
  assert(await indicator.isVisible());
  await press("Control+Shift+H");
  await indicator.waitFor(hidden);
  assert.equal((await extensionData())["videospeed.lastHidden"], true);
  await visit("first.test/");
  await expectSpeed(1.9);
  assert(await indicator.isHidden());
  await press("s");
  await feedback();
  await options.bringToFront();
  await options.locator("#tab-advanced").click();
  await options.locator("#controllerOpacity").fill("0.65");
  await save();
  await page.bringToFront();
  await indicator.waitFor();
  assert.equal(await controller.locator("#controller").evaluate(node => getComputedStyle(node).opacity), "0.65");
  await feedback();
  await options.bringToFront();
  await options.locator("#tab-settings").click();
  await chooseScope("visibilityScope", "site");
  await chooseScope("speedScope", "global");
  assert(await options.locator("#youtubeSpeedByType").isDisabled());
  assert(await options.locator("#typeHint").isVisible());
  await reset(6);
  await save();
  await visit("first.test/");
  await expectSpeed(1);
  assert(await indicator.isVisible());
  await press("d");
  await visit("second.test/");
  await expectSpeed(1.1);
  assert(await indicator.isHidden());
  assert.deepEqual(await siteData(), secondData);
  const settings = await exportProfile();
  assert.equal(settings.speedScope, "global");
  assert.equal(settings.visibilityScope, "site");
  assert.equal(settings.lastSpeed, 1.1);
  assert.equal(settings.lastHidden, true);
  await options.locator("#rememberSpeed").uncheck();
  assert(await options.locator('#speedScope input[value="global"]').isDisabled());
  await save();
  await visit("second.test/");
  await expectSpeed(1);
  await press("a");
  await expectSpeed(0.9);
  await visit("second.test/");
  await expectSpeed(1);
  assert.deepEqual(await siteData(), secondData);
  assert.equal((await extensionData())["videospeed.lastSpeed"], 1.1);
  await options.bringToFront();
  await upload(settings);
  await options.getByText("Settings imported").waitFor();
  assert.deepEqual(await exportProfile(), settings);
  await chooseScope("speedScope", "site");
  assert(await options.locator("#youtubeSpeedByType").isEnabled());
  assert(await options.locator("#typeHint").isHidden());
  await save();
  await visit("second.test/");
  await expectSpeed(0.9);

  // Site scripts can clear or corrupt localStorage. Invalid choices
  // should never set a speed, force visibility or modify global storage.
  await page.evaluate(() => {
    localStorage.setItem("ttweaks.videospeed.lastHidden", "{bad");
    localStorage.setItem("ttweaks.videospeed.lastSpeed", JSON.stringify({ revision: 0, value: 999 }));
  });
  await visit("second.test/");
  await expectSpeed(1);
  assert(await indicator.isVisible());
  await options.bringToFront();
  await menu("restore");
  await options.getByText("Defaults restored").waitFor();
  assert.deepEqual(await exportProfile(), defaults);
  await visit("first.test/");
  await expectSpeed(1);
  assert(await indicator.isHidden());
  await page.evaluate(() => {
    const iframe = document.createElement("iframe");
    iframe.sandbox = "allow-scripts";
    iframe.src = "https://blocked.test/";
    document.body.append(iframe);
  });
  const blocked = page.frameLocator("iframe");
  const blockedMedia = blocked.locator("video");
  const blockedIndicator = blocked.locator("vsc-controller .draggable");
  await blockedIndicator.waitFor({ state: "attached" });
  assert(await blockedMedia.evaluate(() => {
    try { localStorage.getItem("test"); } catch (error) { return error.name === "SecurityError"; }
    return false;
  }));
  const beforeBlocked = await extensionData();
  await blockedMedia.press("d");
  await blockedIndicator.waitFor();
  assert.equal(await blockedMedia.evaluate(video => video.playbackRate), 1.1);
  await blockedIndicator.waitFor(hidden);
  await blockedMedia.press("w");
  await blockedIndicator.waitFor();
  assert.deepEqual(await extensionData(), beforeBlocked);
  console.log("Per-site storage, independent scopes, visibility shortcut, brief feedback and reset passed");

  const stream = async ({ finite = false, ...options } = {}) => {
    await page.evaluate(startStream, { finite, ...options });
    await page.waitForFunction(finite => video.readyState >= 3 && video.seekable.length &&
      video.seekable.end(0) === (finite ? 3600 : 2 ** 30), finite);
  };
  await visit("live.test/");
  assert(await endButton.isDisabled());
  // Explicit live indicators are local to a player, even on a page with
  // an ordinary recording and a DVR reporting the same finite duration.
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div class="video-js vjs-live"><video controls muted src="/30.webm"></video></div>
    <media-player><video controls muted src="/30.webm"></video></media-player>`));
  for (const selector of [".video-js", "media-player"]) {
    const button = page.locator(selector + ' vsc-controller button[data-action="seekEnd"]');
    await button.waitFor({ state: "attached" });
    if (selector === "media-player") {
      assert(await button.isDisabled());
      await page.locator(selector).evaluate(player => player.setAttribute("data-live", ""));
    }
    assert(await button.isEnabled());
    assert(await endButton.isDisabled());
    await page.locator(selector).evaluate(player => {
      player.classList.remove("vjs-live");
      player.removeAttribute("data-live");
    });
    assert(await button.isDisabled());
  }
  await page.evaluate(() => document.querySelectorAll(".video-js, media-player").forEach(node => node.remove()));
  await stream();
  assert(await endButton.isEnabled());
  await press("g");
  assert.equal(await speed(), 1);
  assert.equal(await time(), 0);
  await media.evaluate(video => video.play());
  await press("w");
  await indicator.hover();
  const beforeCatchUp = await siteData();
  await controller.locator('[data-action="seekEnd"] svg').click();
  await expectSpeed(4);
  await press("g");
  await press("Backslash");
  await expectSpeed(1);
  assert.deepEqual(await siteData(), beforeCatchUp);
  assert.equal(await page.evaluate(() => window.moves), 0);
  await media.evaluate(video => video.play());
  await press("g");
  await expectSpeed(4);
  await press("d");
  await expectSpeed(1.1);
  await press("a");
  await expectSpeed(1);
  const chosenSpeed = await siteData();

  // Once a delivery is overdue, a press must not spend the remaining
  // buffer on the assumption that more data is just about to arrive.
  await page.waitForFunction(() => window.refills.length >= 6);
  await page.evaluate(() => { window.hold = true; });
  await page.waitForTimeout(700);
  await press("g");
  await page.waitForTimeout(75);
  assert.equal(await speed(), 1);
  await page.evaluate(() => { window.hold = false; });
  await expectSpeed(4);
  await expectSpeed(1);
  assert.deepEqual(await siteData(), chosenSpeed);
  assert.equal(await page.evaluate(() => window.moves), 0);

  // A sustained regular cadence should let one press get close to the
  // next delivery without actually reaching the end of playable media.
  await visit("steady.test/");
  await stream();
  await media.evaluate(video => video.play());
  await page.waitForFunction(() => window.refills.length >= 4);
  await page.evaluate(() => {
    // A rate change can fire waiting and playing within the same frame.
    // Count waits that actually interrupt playback for at least one frame.
    window.interrupted = false;
    video.addEventListener("waiting", () => setTimeout(() => {
      if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) window.interrupted = true;
    }, 1000 / 30));
  });
  await press("g");
  await expectSpeed(4);
  await expectSpeed(1);
  await page.waitForFunction(() => window.refills.length >= 8);
  const lows = await page.evaluate(() => window.refills.slice(-3));
  assert(lows.every(value => value > 0 && value < 0.4), `Buffer before arrivals: ${lows}`);
  assert.equal(await page.evaluate(() => window.interrupted), false);
  assert.equal(await page.evaluate(() => window.moves), 0);

  // A multi-second delivery misses the prediction during a burst. Resume
  // only once new video is playable, then finish catching up.
  await visit("late.test/");
  await stream({ initial: 2.7, chunk: 2 });
  await page.evaluate(async () => {
    window.hold = true;
    await video.play();
    window.refill();
  });
  await page.waitForFunction(() => video.currentTime >= 1.9);
  await press("g");
  await expectSpeed(4);
  await expectSpeed(1);
  await page.evaluate(() => window.refill());
  await expectSpeed(4);
  await expectSpeed(1);
  assert.equal(await page.evaluate(() => window.moves), 0);

  // A manual rate change cancels even a pending catch-up. A stream that
  // finishes during a burst must also return to the user's selected rate.
  await visit("cancel.test/");
  await stream();
  await page.evaluate(async () => { window.hold = true; await video.play(); });
  await press("g");
  await press("d");
  await expectSpeed(1.1);
  await page.evaluate(() => { window.hold = false; });
  await page.waitForFunction(() => window.refills.length >= 2);
  assert.equal(await speed(), 1.1);
  await press("g");
  await expectSpeed(4);
  await page.evaluate(() => { window.liveSource.duration = 3600; });
  await expectSpeed(1.1);
  assert(await endButton.isDisabled());

  await visit("www.youtube.com/watch?v=live");
  await stream({ finite: true });
  await page.evaluate(async () => {
    const player = video.closest(".html5-video-player");
    player.insertAdjacentHTML("beforeend", `
      <span class="ytp-time-display ytp-live"></span>
      <button class="ytp-live-badge">Live</button>`);
    window.goLive = 0;
    player.querySelector(".ytp-live-badge").onclick = event => {
      window.goLive++;
      event.target.classList.add("ytp-live-badge-is-livehead");
      event.target.disabled = true;
    };
    await video.play();
  });
  await press("g");
  assert.equal(await page.evaluate(() => window.goLive), 1);
  await press("g");
  await expectSpeed(4);
  await media.evaluate(video => video.pause());
  await expectSpeed(1);
  assert.equal(await page.evaluate(() => window.moves), 0);
  console.log("Live buffer, temporary speed, pause, manual changes and YouTube live badge passed");

  await testContent({
    visit: address => visit(address.slice("https://".length)),
    run: (fn, arg) => page.evaluate(fn, arg),
    wait: (fn, arg) => page.waitForFunction(fn, arg),
    rate: expectSpeed, press
  });
  // A choice in another tab takes effect on the next Short, even when
  // YouTube reuses a player that has already seen both types.
  const shortsTab = await browser.newPage();
  await shortsTab.goto("https://www.youtube.com/shorts/peer");
  await shortsTab.locator("vsc-controller .draggable").waitFor({ state: "attached" });
  await shortsTab.keyboard.press("d");
  await shortsTab.waitForFunction(() => document.querySelector("video").playbackRate === 1);
  await shortsTab.close();
  await page.bringToFront();
  await expectSpeed(0.9);
  const navigateYouTube = path => page.evaluate(path => {
    history.pushState({}, "", path);
    document.dispatchEvent(new Event("yt-navigate-finish"));
  }, path);
  await navigateYouTube("/watch?v=next");
  await expectSpeed(1.8);
  await navigateYouTube("/shorts/next");
  await expectSpeed(1);
  await press("a");
  await expectSpeed(0.9);
  await options.bringToFront();
  await options.locator("#youtubeSpeedByType").uncheck();
  await save();
  await expectSpeed(1.8);
  await options.locator("#youtubeSpeedByType").check();
  await save();
  await expectSpeed(0.9);
  await options.locator("#rememberSpeed").uncheck();
  assert(await options.locator("#youtubeSpeedByType").isDisabled());
  assert(await options.locator("#liveOnlyButton").isEnabled());
  await save();
  const memory = await siteData();
  await visit("www.youtube.com/shorts/another");
  await expectSpeed(1);
  await press("d");
  await expectSpeed(1.1);
  assert.deepEqual(await siteData(), memory);
  await options.bringToFront();
  await options.locator("#rememberSpeed").check();
  await save();
  await expectSpeed(0.9);
  assert.deepEqual(await exportProfile(), defaults);
  await chooseScope("speedScope", "global");
  await save();
  await visit("www.youtube.com/shorts/global");
  await expectSpeed(1);
  await press("d");
  await expectSpeed(1.1);
  await visit("www.youtube.com/watch?v=global");
  await expectSpeed(1.1);
  assert.deepEqual(await siteData(), memory);
  await options.bringToFront();
  await chooseScope("speedScope", "site");
  await options.locator("#tab-advanced").click();
  await options.locator("#add-site-rule").click();
  await options.locator(".rulePattern").last().fill("youtube.com");
  await options.locator(".ruleSpeed").last().fill("1.35");
  await save();
  await visit("www.youtube.com/shorts/rule");
  await expectSpeed(1.35);
  assert.deepEqual(await siteData(), memory);
  await options.bringToFront();
  await options.locator("#tab-settings").click();
  await menu("restore");
  await options.getByText("Defaults restored").waitFor();
  await expectSpeed(1);

  await visit();
  await options.bringToFront();
  for (const index of [1, 10, 11]) await clear(index);
  await save();
  await page.bringToFront();
  for (const key of ["d", ".", "Backslash"]) await press(key);
  await page.waitForTimeout(100);
  assert.equal(await speed(), 1);
  assert.equal(await time(), 0);
  assert(await media.evaluate(video => video.paused));
  await options.bringToFront();
  for (const index of [1, 10, 11]) await reset(index);
  await save();
  await page.bringToFront();
  for (const [key, rate] of [["d", 1.1], ["a", 1], ["s", 1.8], ["e", 1], ["e", 1.8]]) {
    await press(key);
    await expectSpeed(rate);
  }
  await press("w");
  await indicator.waitFor();
  await indicator.hover();
  await controller.locator('button[data-action="faster"]').click();
  await expectSpeed(1.9);
  const pip = controller.getByRole("button", { name: "Toggle Picture-in-Picture" });
  await showPip.uncheck();
  await controller.locator('[data-action="pip"]').waitFor({ state: "hidden" });
  await controller.locator('[data-action="seekEnd"]').waitFor();
  await showPip.check();
  await pip.waitFor();
  const pipBox = await pip.boundingBox();
  const number = await indicator.boundingBox();
  let previous = pipBox;
  for (const action of ["seekEnd", "slower", "faster", "rewind", "advance"]) {
    const box = await controller.locator(`button[data-action="${action}"]`).boundingBox();
    assert(previous.x + previous.width <= box.x);
    if (action === "seekEnd") {
      assert.equal(box.width, pipBox.width);
      assert(box.x - pipBox.x - pipBox.width < 6);
    }
    if (action === "slower") {
      assert(box.x - previous.x - previous.width > pipBox.x - number.x - number.width);
    }
    previous = box;
    assert.equal(pipBox.height, box.height);
    assert.equal(pipBox.y, box.y);
  }
  await media.evaluate(video => { video.disablePictureInPicture = true; });
  await pip.click();
  await page.waitForFunction(() => document.pictureInPictureElement === document.querySelector("video"));
  assert.equal(await media.evaluate(video => video.disablePictureInPicture), false);
  await pip.click();
  await page.waitForFunction(() => !document.pictureInPictureElement);
  await indicator.dblclick();
  await expectSpeed(1);
  await press("Backslash");
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await press("Backquote");
  assert(await media.evaluate(video => video.paused));
  assert(await endButton.isDisabled());
  const pausedAt = await time();
  await endButton.evaluate(button => button.click());
  assert.equal(await time(), pausedAt);
  await options.bringToFront();
  await options.locator("#liveOnlyButton").uncheck();
  await save();
  await page.bringToFront();
  await indicator.hover();
  await endButton.click();
  await idle();
  assert.equal(await time(), 12.9);
  await seek(1);
  await press("g");
  await idle();
  assert.equal(await time(), 12.9);
  await seek(1.25);
  await press("q");
  await press("x");
  await idle();
  assert.equal(await time(), 11.25);
  await press("z");
  await idle();
  assert.equal(await time(), 1.25);
  await seek(3);
  const box = await indicator.boundingBox();
  await page.mouse.move(box.x + 10, box.y + 7);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 40);
  await page.mouse.up();
  assert.equal((await indicator.boundingBox()).x, box.x + 50);

  await options.bringToFront();
  await options.locator("#add").click();
  await options.locator(".customDo").last().selectOption("muted");
  await options.locator(".customKey").last().press("Control+Shift+V");
  await options.locator("#add").click();
  await options.locator(".customDo").last().selectOption("faster");
  const wheel = options.locator(".customKey").last();
  await wheel.focus();
  await wheel.dispatchEvent("wheel", { deltaY: -120 });
  await options.locator("#tab-advanced").click();
  await options.locator("#controllerOpacity").fill("0.6");
  await options.locator("#controllerButtonSize").fill("18");
  await options.locator("#controllerCSS").fill("vsc-controller { top: 12px !important; }");
  await save();
  await page.bringToFront();
  await page.waitForFunction(() => getComputedStyle(document.querySelector("vsc-controller")).top === "12px");
  assert.equal((await indicator.boundingBox()).x, box.x + 50);
  assert.equal(await indicator.evaluate(node => getComputedStyle(node).fontSize), "18px");
  assert.equal(await controller.locator("#controller").evaluate(node => node.style.opacity), "0.6");
  await press("r");
  await idle();
  assert.equal(await time(), 1.25);
  await press("Control+Shift+V");
  assert.equal(await media.evaluate(video => video.muted), false);
  await indicator.hover();
  await page.waitForTimeout(350);
  await page.mouse.wheel(0, -120);
  await expectSpeed(1.1);
  console.log("On-player controls, playback, markers, wheel, modifiers, drag and live editing passed");

  await options.bringToFront();
  await menu("restore");
  await options.getByText("Defaults restored").waitFor();
  assert.deepEqual(await exportProfile(), defaults);
  assert.equal(await options.evaluate(async () => (await chrome.storage.local.get())["youtube.related.mode"]), "both");
  await page.bringToFront();
  await page.evaluate(() => {
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = "/30.webm";
    const container = document.createElement("div");
    container.id = "audio";
    container.append(audio);
    document.body.append(container);
  });
  const audio = page.locator("#audio vsc-controller");
  await audio.waitFor({ state: "attached" });
  assert.equal(await audio.locator('[data-action="pip"]').count(), 0);
  await press("w");
  await indicator.waitFor();
  await audio.locator(".draggable").waitFor();
  await press("d");
  assert.equal(await page.locator("audio").evaluate(audio => audio.playbackRate), 1.2);
  await options.bringToFront();
  await options.locator("#tab-settings").click();
  await options.locator("#audioBoolean").uncheck();
  await chooseScope("speedScope", "global");
  await save();
  await page.bringToFront();
  await audio.waitFor({ state: "detached" });
  await press("d");
  await expectSpeed(1.3);
  assert.equal((await extensionData())["videospeed.lastSpeed"], 1.3);
  await visit("other.test/");
  await expectSpeed(1.3);
  await popup.bringToFront();
  await switcher.uncheck();
  await page.bringToFront();
  await controller.waitFor({ state: "detached" });
  await press("d");
  await press(".");
  await page.waitForTimeout(100);
  assert.equal(await speed(), 1.3);
  assert.equal(await time(), 0);
  assert.equal(await page.evaluate(() => document.adoptedStyleSheets.length), 0);
  await options.bringToFront();
  await options.locator("#enabled").check();
  await options.locator("#tab-advanced").click();
  await options.locator("#add-site-rule").click();
  await options.locator(".rulePattern").last().fill("other.test");
  await options.locator(".ruleSpeed").last().fill("1.75");
  await save();
  await page.bringToFront();
  await expectSpeed(1.75);
  await feedback();
  await visit("i.imgur.com/");
  await expectSpeed(1.3);
  for (const host of ["meet.google.com", "teams.microsoft.com"]) {
    await visit(host, false);
    await page.waitForTimeout(180);
    await press("d");
    assert.equal(await controller.count(), 0);
    assert.equal(await speed(), 1);
  }
  const embed = async () => {
    await page.evaluate(() => {
      const frame = document.createElement("iframe");
      frame.src = "https://embedded.test/";
      document.body.append(frame);
    });
    const frame = page.frameLocator("iframe");
    await frame.locator("video").waitFor();
    return frame;
  };
  const disabledEmbed = await embed();
  await page.waitForTimeout(200);
  assert.equal(await disabledEmbed.locator("vsc-controller").count(), 0);
  console.log("Audio, reset isolation, live toggle, site rules and remembered speed passed");

  await options.bringToFront();
  await menu("restore");
  await options.getByText("Defaults restored").waitFor();

  await visit();
  await page.evaluate(() => {
    const host = document.createElement("test-player");
    window.playerRoot = host.attachShadow({ mode: "open" });
    window.playerRoot.innerHTML = '<div><video controls preload="auto" src="/30.webm"></video></div>';
    document.body.append(host);
  });
  const nested = page.locator("test-player vsc-controller");
  await nested.locator(".draggable").waitFor({ state: "attached" });
  await press("w");
  await nested.locator(".draggable").waitFor();
  assert.equal(await nested.evaluate(node => getComputedStyle(node).position), "absolute");
  await press("d");
  assert.equal(await page.locator("test-player video").evaluate(video => video.playbackRate), 1.1);
  await page.locator("test-player").evaluate(node => node.remove());
  await page.waitForFunction(() => !window.playerRoot.querySelector("vsc-controller"));
  assert.equal(await page.evaluate(() => window.playerRoot.adoptedStyleSheets.length), 0);
  const frame = await embed();
  await frame.locator("vsc-controller .draggable").waitFor({ state: "attached" });
  await frame.locator("video").press("w");
  await frame.locator("vsc-controller .draggable").waitFor();
  await frame.locator("vsc-controller .draggable").hover();
  await frame.locator('vsc-controller button[data-action="faster"]').click();
  await expectSpeed(1.1);
  assert.equal(await frame.locator("video").evaluate(video => video.playbackRate), 1.1);
  console.log("Dynamic media, shadow roots and embedded players passed");

  if (await options.evaluate(() => chrome.extension.isAllowedFileSchemeAccess())) {
    const file = join(folder, "local.html");
    writeFileSync(file, '<div class="player"><video controls src="30.webm"></video></div>');
    await page.goto(pathToFileURL(file).href);
    await indicator.waitFor({ state: "attached" });
    await press("d");
    await expectSpeed(1.1);
    console.log("Local file playback passed");
  } else {
    console.log("The browser has file access disabled for unpacked extensions");
  }

  await options.bringToFront();
  await options.locator("#tab-settings").click();
  await options.locator("#rememberSpeed").uncheck();
  await save();
  // Compare the decoded presentation timestamp, not the requested seek time.
  const stepped = async (keys, milliseconds) => {
    for (const key of keys) await press(key);
    try {
      await page.waitForFunction(ms => {
        const video = document.querySelector("video");
        return !video.seeking && performance.now() - window.movedAt > 75 &&
          Math.round(window.pts * 1000) === ms;
      }, milliseconds);
    } catch (error) {
      console.error({ keys, milliseconds, actual: await page.evaluate(() => [window.pts, video.currentTime]) });
      throw error;
    }
  };
  for (const [name, pts] of [
    ["30", [0, 33, 67, 100, 133, 167, 200, 233, 267, 300]],
    ["60", [0, 17, 33, 50, 67, 83, 100, 117, 133, 150]],
    ["120", [0, 8, 17, 25, 33, 42, 50, 58, 67, 75]],
    ["film&cdn=1", [0, 42, 83, 125, 167, 209, 250, 292, 334, 375]],
    ["60&cdn=1", [0, 17, 33, 50, 67, 83, 100, 117, 133, 150]],
    ["120&cdn=1", [0, 8, 17, 25, 33, 42, 50, 58, 67, 75]],
    ["variable", [0, 17, 133, 142, 158, 200, 217, 333, 342, 358]],
    ["variable&cdn=1", [0, 17, 133, 142, 158, 200, 217, 333, 342, 358]],
    ["burst&cdn=1", [0, 650, 658, 667, 675, 683, 692, 700, 708, 717]]
  ]) {
    await visit("player.test/?clip=" + name);
    await press("s");
    await stepped(".", pts[1]);
    await stepped(".", pts[2]);
    const moves = await page.evaluate(() => window.moves);
    for (const ms of pts.slice(3)) await stepped(".", ms);
    // Check every presented frame, including transient reversals and skips
    // that a check of only the final timestamp would miss.
    assert.deepEqual(await page.evaluate(() => window.presentations), pts, name);
    if (name === "film&cdn=1") assert.equal(await page.evaluate(() => window.moves) - moves, 7);
    await stepped(",", pts[8]);
    await stepped(".", pts[9]);
    assert.deepEqual(await page.evaluate(() => window.presentations.slice(-3)), [pts[9], pts[8], pts[9]]);
    await stepped(",", pts[8]);
    await stepped(",,,,,,,,", pts[0]);
    await press(",");
    await page.waitForTimeout(70);
    assert.equal(Math.round(1000 * await time()), 0);
    assert.equal(await speed(), 1.8);
    assert(await media.evaluate(video => video.paused));
    console.log("Frame stepping passed for " + name);
  }

  // A cross-origin player can expose presentation timestamps without
  // granting access to VideoFrame or pixels. Learn its cadence in playback.
  await visit("player.test/?clip=film&cdn=1");
  await media.evaluate(video => video.play());
  await page.waitForFunction(() => video.currentTime > 0.4);
  await media.evaluate(video => video.pause());
  await seek(0.53);
  await page.waitForFunction(() => window.pts === 0.501);
  const initialMoves = await page.evaluate(() => {
    window.presentations = [501];
    return window.moves;
  });
  await stepped(".", 542);
  // One seek to read the unexposed starting frame, one to advance.
  assert.equal(await page.evaluate(() => window.moves) - initialMoves, 2);
  await stepped(".......", 834);
  assert.deepEqual(await page.evaluate(() => window.presentations),
    [501, 542, 584, 626, 667, 709, 751, 792, 834]);
  await stepped(",.,..", 876);
  console.log("Cross-origin playback timing and queued frame steps passed");

  await visit();
  await seek(1.234);
  await stepped(".", 1267);
  await stepped(",", 1233);
  await stepped(",", 1200);
  for (const target of ["input", "textarea"]) {
    await page.locator(target).focus();
    await press(".");
    await press("d");
    await page.waitForTimeout(70);
    assert.equal(await speed(), 1);
    assert.equal(await page.evaluate(() => window.pts), 1.2);
    await page.locator(target).blur();
  }
  await page.evaluate(() => {
    document.addEventListener("keydown", event => {
      if (event.code === "Period") event.preventDefault();
      if (event.code === "Comma") video.currentTime = 0.5;
    });
  });
  await press(".");
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.pts), 1.2);
  await press(",");
  await page.waitForTimeout(130);
  assert.equal(await time(), 0.5);
  await visit();
  await press("Backslash");
  await page.waitForFunction(() => video.currentTime > 0.1);
  await press(".");
  await page.waitForFunction(() => video.paused && window.moves > 0 && !video.seeking);
  const overlayHeight = () => page.evaluate(() => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = '<div class="video-wrapper"></div><div class="target">Example</div>';
    document.body.append(wrapper);
    return wrapper.lastChild.offsetHeight;
  });
  assert(await overlayHeight() > 0);
  await visit("player.vimeo.com/");
  assert.equal(await overlayHeight(), 0);
  await visit("www.netflix.com/watch/one", false);
  await page.locator("vsc-controller .draggable").waitFor({ state: "attached" });
  await page.evaluate(() => {
    window.seeks = [];
    const videoPlayer = {
      getAllPlayerSessionIds: () => ["player"],
      getCurrentTimeBySessionId: () => 20000,
      getVideoPlayerBySessionId: () => ({ seek: value => window.seeks.push(value) })
    };
    window.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer }) } } } };
    window.postMessage({ action: "videospeed-seek", seekMs: 1000 }, location.origin);
  });
  await press("x");
  await press("z");
  await page.waitForFunction(() => window.seeks.length >= 2);
  assert.deepEqual(await page.evaluate(() => window.seeks), [30000, 10000]);
  console.log("Pause before stepping, scoped site styles and Netflix seek adapter passed");
  await options.bringToFront();
  await options.locator("#tab-settings").click();
  await options.locator("#exclusiveKeys").check();
  await save();
  for (const address of ["www.youtube.com/watch?v=one", "www.youtube-nocookie.com/embed/one"]) {
    await visit(address);
    await page.evaluate(() => {
      window.keys = [];
      document.addEventListener("keydown", event => {
        if (!["Comma", "Period"].includes(event.code)) return;
        window.keys.push([event.code, event.defaultPrevented]);
        if (!event.shiftKey) video.currentTime += event.code === "Period" ? 1 / 30 : -1 / 30;
      });
    });
    await press(".");
    await page.waitForTimeout(140);
    assert(Math.abs(await time() - 1 / 30) < 0.000002);
    assert.equal(await page.evaluate(() => window.moves), 1);
    await press(",");
    await press("Shift+Period");
    await press("Shift+Comma");
    await page.waitForTimeout(140);
    assert.equal(await time(), 0);
    assert.deepEqual(await page.evaluate(() => window.keys), [
      ["Period", false], ["Comma", false], ["Period", false], ["Comma", false]
    ]);
    await press("d");
    await expectSpeed(1.1);
    await page.locator(".player").evaluate(player => player.classList.add("ytp-autohide"));
    await indicator.waitFor(hidden);
    await press("w");
    await indicator.waitFor();
    await press("w");
    assert(await indicator.isHidden());
    await press("s");
    await feedback();
  }
  assert.deepEqual(errors, []);
  console.log("Typing, native player handlers and YouTube shortcuts passed");
}

async function testPrivateMemory(browser) {
  // Grant access only in this test's temporary profile. Chromium reloads
  // the unpacked extension when this switch changes.
  const manager = await browser.newPage();
  await manager.goto("chrome://extensions/?id=" + id);
  const developer = manager.locator("extensions-toolbar #devMode");
  if (!await developer.evaluate(node => node.checked)) await developer.click();
  const reload = browser.waitForEvent("serviceworker");
  await manager.locator("#allow-incognito").click();
  await reload;
  const options = await browser.newPage();
  await options.goto(settingsURL + "videospeed/index.html");
  assert(await options.evaluate(() => chrome.extension.isAllowedIncognitoAccess()));
  const setScope = scope => options.evaluate(scope => chrome.storage.local.set({
    "videospeed.speedScope": scope, "videospeed.visibilityScope": scope,
    "videospeed.rememberSpeed": true, "videospeed.startHidden": true,
    "videospeed.lastSpeed": 1.45, "videospeed.lastHidden": false
  }), scope);
  const openWindow = async () => {
    const opened = browser.waitForEvent("page");
    const win = await options.evaluate(() => chrome.windows.create({ incognito: true, url: "about:blank" }));
    assert(win.incognito);
    return await opened;
  };
  const visit = async (tab, host, rate, shown) => {
    await tab.goto("https://" + host + "/");
    const indicator = tab.locator("vsc-controller .draggable");
    await indicator.waitFor({ state: "attached" });
    assert.equal(await tab.locator("video").evaluate(node => node.playbackRate), rate);
    assert.equal(await indicator.isVisible(), shown);
  };
  const session = () => options.evaluate(() => chrome.storage.session.get(null));
  await setScope("site");
  const normal = await browser.newPage();
  await visit(normal, "shared.test", 1, false);
  await normal.keyboard.press("d");
  await normal.keyboard.press("w");
  const first = await openWindow();
  await visit(first, "shared.test", 1, false);
  await first.keyboard.press("s");
  await first.keyboard.press("w");
  const second = await openWindow();
  await visit(second, "shared.test", 1.8, true);
  await visit(normal, "shared.test", 1.1, true);
  await visit(first, "www.youtube.com/shorts/private", 1, false);
  await first.keyboard.press("d");
  await visit(second, "www.youtube.com/shorts/second", 1.1, false);
  await visit(second, "www.youtube.com/watch?v=regular", 1, false);
  await visit(normal, "www.youtube.com/shorts/normal", 1, false);
  assert.deepEqual(await session(), {});

  await setScope("global");
  await visit(normal, "normal.test", 1.45, true);
  await visit(first, "private.test", 1, false);
  await first.keyboard.press("d");
  await first.keyboard.press("w");
  await second.locator("vsc-controller[data-vsc-visibility=show]").waitFor({ state: "attached" });
  await visit(second, "another.test", 1.1, true);
  assert.deepEqual(await session(), { "videospeed.lastSpeed": 1.1, "videospeed.lastHidden": false });
  assert.deepEqual(await first.evaluate(() => ({ ...localStorage })), {});
  await first.close();
  await second.keyboard.press("w");
  await visit(normal, "normal.test", 1.45, true);
  assert.equal((await session())["videospeed.lastHidden"], true);
  await second.close();
  for (let i = 0; i < 50 && Object.keys(await session()).length; i++) await options.waitForTimeout(50);
  assert.deepEqual(await session(), {});
  const fresh = await openWindow();
  await visit(fresh, "another.test", 1, false);
  await setScope("site");
  await visit(fresh, "shared.test", 1, false);
  await fresh.close();
  console.log("Private per-site and global choices are isolated and expire with the last private window");
}

async function run() {
  const folder = mkdtempSync(join(tmpdir(), "ttweaks-test-"));
  const browser = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROME_PATH,
    channel: "chromium",
    args: ["--disable-extensions-except=" + root, "--load-extension=" + root],
    ignoreDefaultArgs: ["--disable-extensions"]
  });
  try {
    await test(browser, folder);
    await testPrivateMemory(browser);
  } finally {
    await browser.close();
    rmSync(folder, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
