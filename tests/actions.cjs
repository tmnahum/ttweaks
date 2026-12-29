// Exercise both toolbar actions in a temporary Chromium profile. Use local
// fixtures and disable DNS for new tabs opened before Playwright attaches.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = process.cwd();
const id = require("node:crypto").createHash("sha256").update(path).digest("hex")
  .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const settings = "chrome-extension://" + id + "/settings/";
async function testNotes(page, popup) {
  const toggle = popup.getByRole("switch", { name: "Notes", exact: true });
  const add = popup.locator("#add-note");
  const editor = popup.locator("#page-note");
  const site = popup.locator("#website-note");
  const badge = visible => popup.waitForFunction(async ([expected, text]) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return await chrome.action.getTitle({ tabId: tab.id }) === expected &&
      await chrome.action.getBadgeText({ tabId: tab.id }) === text;
  }, visible ? ["ttweaks settings — Note saved", "N"] : ["ttweaks settings", ""]);
  await toggle.check();
  const qr = popup.getByRole("switch", { name: "QR code generator" });
  await qr.check();
  await popup.locator("#open-qr").waitFor();
  const button = await add.boundingBox();
  const shortcuts = await popup.locator("#shortcuts").boundingBox();
  assert.equal(button.width, shortcuts.width);
  assert(button.y + button.height <= shortcuts.y);
  await qr.uncheck();
  await popup.locator('[name="volume"][value="tab"]').check();
  await add.click();
  await popup.locator("#page #volume").waitFor();
  const volume = await popup.locator("#volume").boundingBox();
  const textbox = await editor.boundingBox();
  const scope = await popup.locator("#note-scope").boundingBox();
  assert(volume.y + volume.height <= textbox.y);
  assert(textbox.y + textbox.height <= scope.y);
  assert.equal(scope.x, textbox.x);
  await editor.fill("Site-wide");
  await popup.locator("#note-scope").focus();
  await popup.selectOption("#note-scope", "website");
  await site.waitFor();
  assert.equal((await popup.locator("#note-scope").boundingBox()).x, (await site.boundingBox()).x);
  await site.blur();
  await popup.locator('[name="volume"][value="off"]').check();
  await add.click();
  await editor.fill("Line one\nLine two");
  await badge(true);
  await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const color = await chrome.action.getBadgeBackgroundColor({ tabId: tab.id });
    if (color.join() !== "255,153,0,255")
      throw new Error("Note badge must be orange");
  });
  await page.evaluate(() => history.pushState(null, "", "?utm_source=test"));
  await popup.reload();
  await editor.waitFor();
  assert.equal(await editor.inputValue(), "Line one\nLine two");
  assert.equal(await site.inputValue(), "Site-wide");
  assert(!await add.isVisible());
  await page.evaluate(() => history.pushState(null, "", "?article=2"));
  await editor.waitFor({ state: "hidden" });
  await site.waitFor();
  await site.fill("");
  await badge(false);
  await page.evaluate(() => history.pushState(null, "", location.pathname));
  await badge(true);
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) {
      history.replaceState(null, "", "?article=2");
      history.replaceState(null, "", location.pathname);
    }
    history.replaceState(null, "", "?article=2");
  });
  await badge(false);
  await page.evaluate(() => history.replaceState(null, "", location.pathname));
  await badge(true);
  await editor.waitFor();
  await toggle.uncheck();
  await badge(false);
  await toggle.check();
  await editor.waitFor();
  const note = await editor.boundingBox();
  assert(note.y + note.height <= (await add.boundingBox()).y);
  await editor.fill("");
  await badge(false);
  await toggle.uncheck();
  await popup.locator("#page").waitFor({ state: "hidden" });
  const original = page.url();
  await page.goto(settings + "open-in/index.html");
  await popup.reload();
  await toggle.check();
  await add.click();
  assert(!await popup.locator("#note-scope").isVisible());
  await editor.fill("Extension page");
  await editor.blur();
  assert(!await add.isVisible());
  await badge(true);
  await page.goto(settings + "videospeed/index.html");
  await badge(false);
  await page.goto(settings + "open-in/index.html");
  await badge(true);
  await popup.reload();
  await editor.waitFor();
  assert.equal(await editor.inputValue(), "Extension page");
  await editor.fill("");
  await badge(false);
  await toggle.uncheck();
  await page.goto(original);
  await popup.reload();
  await popup.locator("#toggle-all:enabled").waitFor();
  console.log("Extension page notes and badge isolation passed");
  console.log("Note scopes, tracking parameters, navigation, deletion and badges passed");
}


async function testQR(page, popup) {
  const toggle = popup.getByRole("switch", { name: "QR code generator" });
  const button = popup.getByRole("button", { name: "Generate QR code" });
  await toggle.check();
  await button.waitFor();
  assert.equal(await button.evaluate(node => node.nextElementSibling.id), "open-vault");
  const original = page.url();
  await page.evaluate(() => history.replaceState(null, "", "?q=a%20b&more=%23#section"));
  const opened = popup.context().waitForEvent("page");
  await button.click();
  const qr = await opened;
  await qr.locator("canvas").waitFor();
  assert.equal(qr.url(), settings + "qr/index.html#" + encodeURIComponent(page.url()));
  assert.equal(await qr.getByRole("status").textContent(), page.url());
  await qr.setViewportSize({ width: 320, height: 600 });
  assert(await qr.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await qr.goto(settings + "qr/index.html#" + encodeURIComponent(original + "a".repeat(3000)));
  await qr.reload();
  await qr.getByText("This URL is too long for a QR code.").waitFor();
  await qr.close();
  await page.evaluate(url => history.replaceState(null, "", url), original);
  await toggle.uncheck();
  await popup.locator("#page").waitFor({ state: "hidden" });
  await page.bringToFront();
  console.log("QR code shortcut and URL handling passed");
}

async function testVolume(page, popup) {
  const mode = value => popup.locator('[name="volume"][value="' + value + '"]');
  const slider = popup.locator("#level");
  await mode("tab").check();
  await popup.locator("#page #level").waitFor();
  assert(!await popup.locator("#website").isVisible());
  assert.equal(await popup.locator("#page + #website").count(), 1);
  // Inspect the real gain node in the extension's isolated world.
  await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        if (this instanceof MediaElementAudioSourceNode) globalThis.inputGain = target;
        if (target === this.context.destination) {
          globalThis.meter = this.context.createAnalyser();
          connect.call(this, globalThis.meter);
        }
        return connect.call(this, target, ...args);
      };
    } });
  });
  await page.evaluate(async () => {
    // Generate a quiet tone and play it via worker MSE, where currentSrc is empty.
    const context = new AudioContext();
    const tone = context.createOscillator();
    const level = context.createGain();
    level.gain.value = 0.03;
    const output = context.createMediaStreamDestination();
    tone.connect(level).connect(output);
    tone.start();
    const recorder = new MediaRecorder(output.stream, { mimeType: "audio/webm;codecs=opus" });
    const recorded = new Promise(resolve => recorder.ondataavailable = e => resolve(e.data));
    recorder.start();
    await new Promise(resolve => setTimeout(resolve, 1000));
    recorder.stop();
    const bytes = await (await recorded).arrayBuffer();
    await context.close();

    const video = document.body.appendChild(document.createElement("video"));
    video.loop = true;
    const worker = new Worker(URL.createObjectURL(new Blob([`
      const source = new MediaSource();
      onmessage = event => {
        source.onsourceopen = () => {
          const buffer = source.addSourceBuffer('audio/webm;codecs="opus"');
          buffer.onupdateend = () => source.endOfStream();
          buffer.appendBuffer(event.data);
        };
        postMessage(source.handle, [source.handle]);
      };
    `], { type: "text/javascript" })));
    worker.onmessage = event => { video.srcObject = event.data; };
    // A player already owned by a site graph must keep its own volume.
    const owned = document.body.appendChild(document.createElement("audio"));
    owned.volume = 0.4;
    owned.loop = true;
    owned.src = URL.createObjectURL(new Blob([bytes], { type: "audio/webm" }));
    const site = new AudioContext();
    site.createMediaElementSource(owned).connect(site.destination);
    await owned.play();
    worker.postMessage(bytes);
    await new Promise(resolve => video.onloadedmetadata = resolve);
    await video.play();
    if (video.currentSrc) throw new Error("Expected a URL-less stream");
  });
  const ratios = { 0: 0, 25: 0.1, 50: 0.31623, 100: 1, 200: 3.16228, 300: 6.201, 400: 10, 500: 14.486 };
  let baseline;
  async function checkAmplitude(percent) {
    if (baseline == null) await page.waitForTimeout(350);
    const peak = await popup.waitForFunction(async expected => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const [value] = await chrome.scripting.executeScript({ target: { tabId: tab.id },
        func: () => {
          if (!globalThis.meter) return;
          const samples = new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(samples);
          return Math.max(...samples);
        } });
      const amplitude = value.result;
      if (expected == null ? amplitude > 0.02 : Math.abs(amplitude - expected) < expected * 0.12 + 0.0001)
        return { amplitude };
    }, baseline == null ? null : baseline * ratios[percent]);
    if (baseline == null) baseline = (await peak.jsonValue()).amplitude / ratios[percent];
  }
  for (const [position, percent] of [[125, 200], [100, 100], [175, 400], [200, 500], [25, 25], [50, 50], [0, 0], [100, 100]]) {
    await slider.fill(String(position));
    assert.equal(await slider.getAttribute("aria-valuetext"), percent + "%");
    await checkAmplitude(percent);
    const volumes = await page.evaluate(() => [...document.querySelectorAll("video, audio")].map(el => el.volume));
    assert.deepEqual(volumes, [1, 0.4], "extension gain must leave both player controls unchanged");
  }
  // Drive the output beyond full scale and measure after peak shaping.
  await slider.fill("200");
  await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
      const loud = inputGain.context.createOscillator();
      loud.connect(inputGain);
      loud.start();
      loud.stop(inputGain.context.currentTime + 1);
    } });
  });
  await page.waitForTimeout(250);
  const peak = await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
      const data = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(data);
      return Math.max(...data);
    } });
    return frame.result;
  });
  assert(peak > 0.7 && peak <= 0.891, "boosted peaks should stay within full scale");
  await slider.evaluate(input => {
    for (const position of [0, 200, 30, 175, 25, 150]) {
      input.value = position;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await checkAmplitude(300);
  await mode("global").check();
  await popup.locator("main #level").waitFor();
  await slider.fill("50");
  await checkAmplitude(50);
  await mode("off").check();
  await checkAmplitude(100);
  await mode("tab").check();
  await checkAmplitude(300);
  await popup.reload();
  await popup.getByText("300%", { exact: true }).waitFor();
  const other = await page.context().newPage();
  await other.route(page.url(), route => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
  await other.goto(page.url());
  await other.bringToFront();
  await popup.reload();
  await slider.waitFor();
  assert.equal(await slider.inputValue(), "100");
  await other.close();
  await page.bringToFront();
  await page.reload();
  await popup.reload();
  await popup.getByText("300%", { exact: true }).waitFor();
  await popup.locator("#volume button").click();
  assert.equal(await slider.inputValue(), "100");
  await mode("global").check();
  await popup.locator('main #level').waitFor();
  await slider.fill("125");
  await popup.reload();
  await popup.locator("main #volume").getByText("200%").waitFor();
  await mode("off").check();
  await slider.waitFor({ state: "detached" });
  await page.reload();
  console.log("Tab volume, live gain, popup persistence and reset passed");
}

async function testCodes(page, popup) {
  await page.setContent('<input autocomplete="one-time-code">');
  const toggle = popup.getByRole("switch", { name: "2FA codes" });
  const open = popup.getByRole("link", { name: "Open vault" });
  assert(!await open.isVisible());
  const shortcut = popup.getByRole("button", { name: "Open 2FA vault" });
  assert(!await shortcut.isVisible());
  await toggle.check();
  const openIn = popup.getByRole("switch", { name: "Open in", exact: true });
  await openIn.check();
  const icon = popup.locator("#destinations button").first();
  await icon.waitFor();
  const overlayToggle = popup.getByRole("switch", { name: "Behind the Overlay", exact: true });
  await overlayToggle.check();
  const remove = popup.getByRole("button", { name: "Remove overlay", exact: true });
  await remove.waitFor();
  const overlay = await remove.boundingBox();
  const key = await shortcut.boundingBox();
  assert.equal(overlay.width, key.width);
  assert.equal(overlay.height, key.height);
  assert.equal(overlay.y, key.y);
  assert(key.x + key.width < overlay.x);
  const row = await popup.locator("#shortcuts").boundingBox();
  assert(row.width > 314, "popup should widen for a crowded row");
  const last = await popup.locator("#destinations button").last().boundingBox();
  assert.equal(key.y, last.y);
  assert(key.x - last.x - last.width >= key.width);
  assert.equal(key.y, (await icon.boundingBox()).y);
  assert.equal(overlay.x + overlay.width, row.x + row.width);
  assert.equal(await shortcut.locator("svg").count(), 1);
  await popup.evaluate(() => chrome.storage.local.set({
    "website.openIn.rules": Array.from({ length: 20 }, (_, i) => ({
      ...openIn.presets[0], id: String(i), iconOnly: true
    }))
  }));
  await popup.locator("#destinations button").nth(20).waitFor();
  const wide = await popup.locator("#shortcuts").boundingBox();
  assert(wide.width > row.width && wide.width < 800);
  assert(wide.height > key.height);
  assert.equal((await shortcut.boundingBox()).y, wide.y);
  assert.equal((await remove.boundingBox()).y, wide.y);
  const right = (await shortcut.boundingBox()).x;
  assert(await popup.locator("#destinations button").evaluateAll((buttons, x) =>
    buttons.every(button => button.getBoundingClientRect().right <= x), right - key.width));
  await popup.evaluate(() => chrome.storage.local.remove("website.openIn.rules"));
  await overlayToggle.uncheck();
  await openIn.uncheck();
  await shortcut.click();
  await popup.locator("#password").fill("disposable test password");
  await popup.locator("#confirm").fill("disposable test password");
  await popup.locator("#unlock-button").click();
  await popup.locator("#add").click();
  await popup.locator("#name").fill("Test");
  await popup.locator("#secret").fill("JBSWY3DPEHPK3PXP");
  await popup.locator("#origin").fill(new URL(page.url()).origin);
  await popup.locator("#mode").selectOption("auto");
  await popup.locator("#save").click();
  await popup.locator(".code").waitFor();
  await page.waitForFunction(() => /^\d{6}$/.test(document.querySelector("input").value));
  const downloading = popup.waitForEvent("download");
  await popup.locator("#backup").click();
  const file = await (await downloading).path();
  const encrypted = require("node:fs").readFileSync(file, "utf8");
  assert(!encrypted.includes("JBSWY3DPEHPK3PXP"));
  assert(!encrypted.includes("reddit.com"));
  // Simulate a new installation in the disposable test profile.
  await popup.evaluate(async () => {
    await chrome.storage.session.remove("keymint.session");
    await chrome.storage.local.remove(["keymint.vault", "keymint.origins"]);
  });
  await popup.reload();
  await popup.locator("#restore").waitFor();
  await popup.goto(settings + "keymint/restore.html");
  await popup.locator('[type="file"]').setInputFiles(file);
  await popup.locator('[type="password"]').fill("wrong password");
  await popup.locator("button").click();
  await popup.getByText(/Incorrect password/).waitFor();
  await popup.locator('[type="password"]').fill("disposable test password");
  await popup.locator("button").click();
  await popup.locator(".code").waitFor();
  assert.equal(await popup.locator(".card select").inputValue(), "auto");
  assert.equal(await popup.locator(".site").textContent(), new URL(page.url()).origin);
  const importer = await popup.context().newPage();
  await importer.goto(settings + "keymint/import.html");
  const uri = "otpauth://totp/Test?secret=GEZDGNBVGY3TQOJQ&issuer=login.test";
  await importer.locator("#file").setInputFiles({
    name: "proton.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({version:1, entries:[{content:{uri}}, {content:{uri}}]}))
  });
  await importer.getByText("Review accounts").click();
  await importer.getByText("Import selected").click();
  await importer.getByText(/1 imported · 1 duplicates/).waitFor();
  await importer.route("https://login.test/", route => route.fulfill({
    contentType: "text/html", body: '<input autocomplete="one-time-code">'
  }));
  await importer.goto("https://login.test/");
  await importer.waitForFunction(() => /^\d{6}$/.test(document.querySelector("input").value));
  await importer.close();
  await page.bringToFront();
  await popup.evaluate(() => chrome.runtime.sendMessage({
    channel: "keymint", type: "import",
    accounts: [{ name: "Unlinked", secret: "JBSWY3DPEHPK3PXA", origin: "" }]
  }));
  await popup.reload();
  const dialog = popup.waitForEvent("dialog");
  const click = popup.getByRole("button", { name: "Set website" }).click();
  const prompt = await dialog;
  const suggestion = prompt.defaultValue();
  await prompt.dismiss();
  await click;
  assert.equal(suggestion, new URL(page.url()).origin);
  await popup.getByRole("link", { name: "Back to ttweaks" }).click();
  await toggle.uncheck();
  await popup.waitForFunction(async () => !(await chrome.storage.session.get("keymint.session"))["keymint.session"]);
  await toggle.check();
  await open.click();
  await popup.getByRole("button", { name: "Unlock vault" }).waitFor();
  await popup.getByRole("link", { name: "Back to ttweaks" }).click();
  await toggle.uncheck();
  await shortcut.waitFor({ state: "hidden" });
  console.log("2FA vault creation, live autofill and locking on disable passed");
}

async function testSignedInReddit(page) {
  const url = "https://www.reddit.com/r/signed-in/";
  await page.route(url, route => route.fulfill({ contentType: "text/html", body: `<!doctype html>
    <style>.rpl-scroll-lock { overflow: hidden } main { height: 3000px }</style>
    <body class="rpl-scroll-lock">
    <shreddit-app user-logged-in="true">
      <main>Feed</main>
      <aside role="dialog" aria-modal="false">Chat</aside>
      <div role="dialog" aria-hidden="true" style="opacity:0">Notifications</div>
      <button id="blocking-modal">Account</button>
      <dialog><div class="configured-xpromo configured-xpromo-bottom-sheet rpl-bottom-sheet">Get the app</div></dialog>
    </shreddit-app>
    <script>
      const dialog = document.querySelector("dialog");
      const block = event => event.preventDefault();
      document.addEventListener("wheel", block, { passive: false });
      dialog.addEventListener("close", () => document.removeEventListener("wheel", block));
      dialog.showModal();
    </script>` }), { times: 1 });
  await page.goto(url);
  await page.bringToFront();
  await page.locator(".configured-xpromo").waitFor({ state: "detached" });
  assert(await page.evaluate(() => !document.querySelector(":modal") &&
    getComputedStyle(document.body).overflowY !== "hidden"), "a chat panel must not keep the feed locked");
  assert.equal(await page.locator("aside, [aria-hidden=true], #blocking-modal").count(), 3);
  await page.mouse.move(320, 320);
  await page.mouse.wheel(0, 400);
  await page.waitForFunction(() => scrollY > 0);

  // A sheet can write a late inline lock during teardown, without a class change.
  await page.evaluate(() => document.documentElement.style.overflow = "hidden");
  await page.waitForFunction(() => getComputedStyle(document.documentElement).overflowY !== "hidden");
  await page.mouse.wheel(0, 400);
  await page.waitForFunction(() => scrollY > 400);

  // A real editor can take over the lock while the app prompt is unmounting.
  await page.evaluate(() => {
    const sheet = document.createElement("rpl-dialog-sheet");
    const root = sheet.attachShadow({ mode: "closed" });
    root.innerHTML = '<dialog><textarea>My draft</textarea><xpromo-app-selector></xpromo-app-selector></dialog>';
    document.body.append(sheet);
    root.querySelector("dialog").showModal();
    document.documentElement.classList.add("rpl-scroll-lock");
    document.body.insertAdjacentHTML("beforeend", '<div class="configured-xpromo-bottom-sheet">Get the app</div>');
  });
  await page.locator(".configured-xpromo-bottom-sheet").waitFor({ state: "detached" });
  assert.equal(await page.locator("rpl-dialog-sheet").count(), 1, "leave the editor in place");
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), "hidden",
    "a real modal still owns its scroll lock");
}

async function testOverlay(page, popup) {
  const toggle = popup.getByRole("switch", { name: "Behind the Overlay" });
  const automatic = popup.getByLabel("Auto-remove known popups");
  const remove = popup.locator("#page").getByRole("button", { name: "Remove overlay" });
  const click = async (message = "Overlay removed") => {
    await popup.getByRole("status").evaluate(node => node.textContent = "");
    await remove.click();
    await popup.getByRole("status").getByText(message).waitFor();
  };
  const desktop = `<!doctype html>
    <style>.rpl-scroll-lock { overflow: hidden; touch-action: none; }
      main { height: 2200px; filter: blur(4px); pointer-events: none; }</style>
    <body class="rpl-scroll-lock">
      <main inert aria-hidden="true"><button onclick="this.textContent='Read'">Post</button></main>
      <desktop-dynamic-upsell-modal><rpl-dialog-sheet id="desktop-dynamic-upsell"></rpl-dialog-sheet>
      </desktop-dynamic-upsell-modal>
      <script>
        const root = document.querySelector("rpl-dialog-sheet").attachShadow({ mode: "closed" });
        root.innerHTML = '<dialog id="desktop-dynamic-upsell-dialog">Join Reddit</dialog>';
        root.querySelector("dialog").addEventListener("close", () => window.promptClosed = true);
        root.querySelector("dialog").showModal();
      </script>`;
  await page.setContent(desktop);
  assert(!await remove.isVisible());
  assert(await automatic.isChecked() && await automatic.isDisabled());
  assert.equal(await page.locator("desktop-dynamic-upsell-modal").count(), 1);
  await popup.bringToFront();
  await toggle.check();
  await remove.waitFor();
  await page.locator("desktop-dynamic-upsell-modal").waitFor({ state: "detached" });
  await page.waitForFunction(() => window.promptClosed);
  await page.getByRole("button", { name: "Post" }).click();
  assert.equal(await page.locator("button").innerText(), "Read");
  assert(await page.evaluate(() => getComputedStyle(document.querySelector("main")).filter === "none" &&
    getComputedStyle(document.body).overflowY !== "hidden" && getComputedStyle(document.body).touchAction === "auto"));
  await page.evaluate(() => {
    history.pushState({}, "", "/r/another/");
    document.body.classList.add("rpl-scroll-lock");
    document.body.insertAdjacentHTML("beforeend", '<section><div data-testid="login-prompt-modal">Join</div></section>');
  });
  await page.waitForFunction(() => !document.querySelector("[data-testid=login-prompt-modal]") &&
    !document.body.classList.contains("rpl-scroll-lock"));
  await page.evaluate(() => document.body.classList.add("rpl-scroll-lock"));
  await page.waitForFunction(() => !document.body.classList.contains("rpl-scroll-lock"));
  await page.evaluate(() => {
    const host = document.createElement("rpl-dialog-sheet");
    const root = host.attachShadow({ mode: "closed" });
    document.body.append(host);
    setTimeout(() => {
      root.innerHTML = '<dialog id="desktop-dynamic-upsell-dialog" open>Sign up</dialog>';
    }, 20);
  });
  await page.locator("rpl-dialog-sheet").waitFor({ state: "detached" });
  await toggle.uncheck();
  await remove.waitFor({ state: "hidden" });
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", "<shreddit-signup-drawer>Join</shreddit-signup-drawer>"));
  await page.waitForTimeout(100);
  assert.equal(await page.locator("shreddit-signup-drawer").count(), 1, "switching off disconnects automatic removal");
  await toggle.check();
  await page.locator("shreddit-signup-drawer").waitFor({ state: "detached" });
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend",
      '<dialog><textarea>My post</textarea></dialog><div id="blocking-modal">Join</div>');
    document.querySelector("dialog").showModal();
    document.body.classList.add("rpl-scroll-lock");
  });
  await page.locator("#blocking-modal").waitFor({ state: "detached" });
  assert(await page.evaluate(() => document.querySelector("dialog").open && document.body.classList.contains("rpl-scroll-lock")));
  await testSignedInReddit(page);
  await popup.bringToFront();
  await automatic.uncheck();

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
  await automatic.check();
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
  await automatic.uncheck();
  await page.goto("https://www.reddit.com/r/another/");
  await page.setContent(desktop);
  await page.waitForTimeout(180);
  assert.equal(await page.locator("desktop-dynamic-upsell-modal").count(), 1);
  await click();
  assert.equal(await page.locator("desktop-dynamic-upsell-modal").count(), 0);
  await automatic.check();
  await page.goto("https://articles.test/");
  await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="credential_picker_container"><iframe src="https://accounts.google.com/gsi/iframe/select?client_id=test"></iframe></div>
    <iframe id="signin" src="https://accounts.google.com/gsi/button?client_id=test"></iframe>
    <button id="blocking-modal">Unrelated control</button>`));
  await page.locator("#credential_picker_container").waitFor({ state: "hidden" });
  assert(await page.locator("#signin").isVisible() && await page.locator("#blocking-modal").isVisible());
  await automatic.uncheck();
  await page.locator("#credential_picker_container").waitFor();
  await automatic.check();
  await page.locator("#credential_picker_container").waitFor({ state: "hidden" });
  await page.setContent(`<!doctype html>
    <style>body { overflow: hidden } header { position: fixed; top: 0; z-index: 500 }
      #dim { position: fixed; inset: 0; background: #0008 }
      .box { position: fixed; inset: 25%; background: white }</style>
    <header>Menu</header><main><article>Article</article><video></video></main>
    <div id="dim"></div><section id="blocking-modal" class="box" role="dialog">Subscribe</section>`);
  assert.equal(await page.locator("#blocking-modal").count(), 1);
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
  await popup.locator("#page").waitFor({ state: "hidden" });
  console.log("Automatic and manual Reddit prompts, scrolling, dialog safety, One Tap and backdrops passed");
}

async function testOpenIn(browser, page, popup) {
  const section = popup.locator("#page");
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
    const sourceId = await popup.evaluate(async url => {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      return tabs.find(tab => tab.url === url).id;
    }, page.url());
    await popup.evaluate(() => {
      window.created = new Promise(resolve => {
        function opened(tab) {
          chrome.tabs.onCreated.removeListener(opened);
          resolve({ id: tab.id, openerTabId: tab.openerTabId });
        }
        chrome.tabs.onCreated.addListener(opened);
      });
    });
    const opened = browser.waitForEvent("page");
    await page.bringToFront();
    await button(name).evaluate(button => button.click());
    const destination = await opened;
    const created = await popup.evaluate(() => window.created);
    assert.equal(created.openerTabId, sourceId);
    const tab = await popup.evaluate(id => chrome.tabs.get(id), created.id);
    assert.equal(tab.pendingUrl || tab.url, url);
    assert.equal(tab.active, false);
    await destination.close();
    await popup.bringToFront();
  };

  await visit("https://www.reddit.com/r/test/");
  await on.check();
  await button("Redlib").locator("svg").waitFor();
  assert.deepEqual(await popup.locator("#destinations button").evaluateAll(buttons =>
    buttons.map(button => button.ariaLabel)), ["Open in Redlib", "Open in archive.ph", "Open in Kagi Translate", "Open in Google discussions", "Copy page as Markdown"]);
  const monochrome = popup.getByLabel("Monochrome icons");
  assert(await monochrome.isChecked());
  assert.equal(await popup.locator("#destinations svg").count(), 5);
  const copy = popup.locator("#copy-markdown");
  assert((await copy.boundingBox()).x > (await button("Google discussions").boundingBox()).x);
  const labelSize = input => input.evaluate(node => getComputedStyle(node.parentElement).fontSize);
  assert.equal(await labelSize(popup.getByRole("checkbox", { name: "Copy page as Markdown" })), await labelSize(monochrome));
  await checkNewTab("Redlib", "https://redlib.catsarch.com/r/test/");
  await page.setContent(`<h1>Title</h1><p>Read <a href="/docs">this</a> <strong>now</strong>.</p>
    <div style="display:none">hidden</div><textarea>private</textarea><script>void 0</script>`);
  await popup.evaluate(() => { navigator.clipboard.writeText = async text => { window.copiedMarkdown = text; }; });
  await copy.click();
  await popup.getByText("Markdown copied").waitFor();
  assert.equal(await popup.evaluate(() => window.copiedMarkdown),
    "# Title\n\nRead [this](https://www.reddit.com/docs) **now**.");
  await popup.getByRole("checkbox", { name: "Copy page as Markdown" }).uncheck();
  await copy.waitFor({ state: "hidden" });
  await checkNewTab("Google discussions", "https://www.google.com/search?q=%22https%3A%2F%2Fwww.reddit.com%2Fr%2Ftest%2F%22");
  await monochrome.uncheck();
  await button("Redlib").locator("img").waitFor();
  await visit("https://www.reddit.com/r/test/");
  assert.equal(await monochrome.isChecked(), false);
  assert.match(await button("Redlib").locator("img").getAttribute("src"), /redlib\.svg$/);
  await popup.route("https://genius.com/api/search/song?*", route => {
    const query = new URL(route.request().url()).searchParams.get("q");
    if (query !== "Forss Flickermood") return route.fulfill({ status: 403 });
    const hits = ["Remix", "Flickermood"].map(title => ({ result: {
      primary_artist: { name: "Forss" }, title, url: "https://genius.com/Forss-" + title.toLowerCase() + "-lyrics"
    } }));
    return route.fulfill({ json: { response: { sections: [{ hits }] } } });
  });
  await page.route("https://www.youtube.com/watch?*", route => route.fulfill({
    contentType: "text/html", body: '<meta itemprop="genre" content="' +
      (route.request().url().endsWith("song") ? "Music" : "Education") + '"><title>Artist - Song (Official Music Video) - YouTube</title>'
  }));
  await visit("https://www.youtube.com/watch?v=song");
  await button("Genius").waitFor();
  await checkNewTab("Genius", "https://genius.com/search?q=Artist%20Song");
  await visit("https://www.youtube.com/watch?v=talk");
  await button("archive.ph").waitFor();
  assert(!await button("Genius").isVisible());
  await page.unroute("https://www.youtube.com/watch?*");
  for (const [url, body, query] of [
    ["https://soundcloud.com/forss/flickermood?si=abc",
      '<title>Stream Flickermood by Forss | Listen online for free on SoundCloud</title>' +
      '<meta property="og:title" content="Flickermood"><div class="soundTitle__username">Forss<svg><title>Verified</title></svg></div>',
      "https://genius.com/Forss-flickermood-lyrics"],
    ["https://open.spotify.com/track/current",
      '<meta property="og:title" content="Earlier"><meta property="og:url" content="https://open.spotify.com/track/old">' +
      '<div data-testid="track-page"><h1>One More Time</h1><a href="/artist/1">Daft Punk</a></div>',
      "Daft Punk One More Time"],
    ["https://music.youtube.com/watch?v=abc",
      '<ytmusic-player-bar><span class="title">A &amp; B</span><div class="byline"><a>Artist</a></div></ytmusic-player-bar>',
      "Artist A & B"]
  ]) {
    await page.route(url, route => route.fulfill({ contentType: "text/html", body }), { times: 1 });
    await visit(url);
    await button("Genius").waitFor();
    await checkNewTab("Genius", query.startsWith("https:") ? query : "https://genius.com/search?q=" + encodeURIComponent(query));
  }
  await visit("https://www.reddit.com/r/test/");
  await popup.evaluate(() => chrome.storage.local.set({
    "website.openIn.rules": [{ id: "publication", ...openIn.presets.find(rule => rule.convert === "publication") }]
  }));
  await popup.route("https://substack.com/api/v1/posts/by-id/123", route => route.fulfill({
    json: { post: { canonical_url: "https://journal.test/p/story" } }
  }));
  await visit("https://substack.com/home/post/p-123");
  await checkNewTab("Substack publication", "https://journal.test/p/story");
  await visit("https://www.reddit.com/r/test/");
  // Start the custom list tests with a single saved Wayback shortcut.
  await popup.evaluate(() => chrome.storage.local.set({
    "website.openIn.rules": [{ id: "wayback", ...openIn.presets[0], iconOnly: true }]
  }));
  await button("Wayback Machine").locator("img").waitFor();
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
  const iconOnly = manager.getByLabel("Favicon only");
  const template = manager.getByLabel("URL template");
  const domains = manager.getByLabel("Show on domains");
  const automatic = manager.getByLabel("Redirect automatically");
  const power = manager.getByRole("switch", { name: "Enabled", exact: true });
  const row = value => manager.getByRole("listitem").filter({
    has: manager.getByRole("heading", { name: value, exact: true })
  });
  const save = async () => {
    await manager.locator("#save").click();
    await manager.waitForFunction(() => !document.querySelector("#name").value);
  };
  assert(await power.isChecked());
  const markdown = row("Copy page as Markdown");
  assert.equal(await markdown.count(), 0);
  const markdownOption = popup.getByRole("checkbox", { name: "Copy page as Markdown" });
  await markdownOption.check();
  await markdown.getByRole("button", { name: "Move Copy page as Markdown up" }).click();
  await popup.locator("#destinations #copy-markdown:first-child").waitFor();
  await manager.reload();
  await manager.locator("#buttons li:first-child h3").getByText("Copy page as Markdown").waitFor();
  await markdownOption.uncheck();
  await markdown.waitFor({ state: "detached" });
  await manager.locator("#monochrome").check();
  await manager.locator("#buttons .site-outline").first().waitFor();
  await button("Wayback Machine").locator("svg").waitFor();
  await manager.locator("#monochrome").uncheck();
  await button("Wayback Machine").locator("img").waitFor();
  assert(await iconOnly.isChecked());
  assert(await manager.evaluate(async () => {
    for (const rule of openIn.presets) {
      const image = new Image();
      image.src = siteIcons.source(rule, {});
      await image.decode();
      if (!image.naturalWidth || !image.src.startsWith(chrome.runtime.getURL("/"))) return false;
    }
    return true;
  }), "every preset has an offline favicon");
  assert(await manager.evaluate(async () => {
    const original = window.fetch;
    let cancelled = false;
    try {
      window.fetch = async () => new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(256 * 1024 + 1)); },
        cancel() { cancelled = true; }
      }));
      return await siteIcons.download("https://oversized.test") === null && cancelled;
    } finally {
      window.fetch = original;
    }
  }), "a large response is cancelled even without Content-Length");
  await preset.selectOption("Find discussions");
  const engine = manager.getByLabel("Search engine");
  assert.equal(await engine.inputValue(), "Google discussions");
  await engine.selectOption({ label: "DuckDuckGo" });
  assert.equal(await template.inputValue(), "https://duckduckgo.com/?q=%22%u%22");
  await save();
  await row("DuckDuckGo discussions").getByText("Edit").click();
  assert.equal(await engine.inputValue(), "DuckDuckGo discussions");
  await manager.locator("#cancel").click();
  await row("DuckDuckGo discussions").locator(".delete").click();
  await row("DuckDuckGo discussions").waitFor({ state: "detached" });
  await preset.selectOption("Redlib");
  await manager.locator("#instance").selectOption("redlib.r4fo.com");
  assert.equal(await template.inputValue(), "https://redlib.r4fo.com%p");
  await preset.selectOption("Music streaming");
  await manager.locator("#service").selectOption("SoundCloud");
  assert.equal(await manager.locator("#sources input:checked").count(), 8);
  assert(!await manager.locator("#sources").getByText("SoundCloud").count());
  await manager.getByLabel("Spotify", { exact: true }).uncheck();
  await save();
  await row("SoundCloud").getByText("Edit").click();
  assert.equal(await manager.locator("#service").inputValue(), "SoundCloud");
  assert(!await manager.getByLabel("Spotify", { exact: true }).isChecked());
  await manager.locator("#cancel").click();
  await row("SoundCloud").locator(".delete").click();
  await row("SoundCloud").waitFor({ state: "detached" });
  for (const label of ["archive.ph", "Old Reddit", "shitter.privacy2026.st"]) {
    await preset.selectOption(label);
    assert.equal(await name.inputValue(), label);
    assert(!await automatic.isChecked());
    assert(await iconOnly.isChecked());
    if (label === "shitter.privacy2026.st") await iconOnly.uncheck();
    await save();
    await row(label).waitFor();
  }
  await button("Old Reddit").waitFor();
  assert.equal(await section.getByRole("button").count(), 3);
  const squares = await section.locator("#destinations .icon-only").evaluateAll(icons => icons.map(button => {
    const { width, height, y } = button.getBoundingClientRect();
    return { width, height, y, text: button.textContent, title: button.title };
  }));
  assert.equal(squares.length, 3);
  assert(squares.every(square => square.width === square.height && square.width >= 32 && square.text === ""));
  assert.equal(squares[0].y, squares[1].y);
  assert.match(squares[2].title, /Open in Old Reddit/);
  await checkNewTab("archive.ph", "https://archive.ph/" + source);
  await checkNewTab("Old Reddit", "https://old.reddit.com" + path);
  await visit("https://mobile.twitter.com/author/status/123?lang=en#tweet");
  await checkNewTab("shitter.privacy2026.st", "https://shitter.privacy2026.st/author/status/123?lang=en#tweet");
  await visit("https://x.com/author/status/456");
  assert.equal(await button("shitter.privacy2026.st").textContent(), "Open in shitter.privacy2026.st");
  await checkNewTab("shitter.privacy2026.st", "https://shitter.privacy2026.st/author/status/456");
  await manager.reload();
  await row("shitter.privacy2026.st").getByText("Edit").click();
  assert(!await iconOnly.isChecked());
  await manager.locator("#cancel").click();
  assert(await iconOnly.isChecked());
  await manager.bringToFront();
  for (const provider of ["Google Translate", "Yandex Translate", "Kagi Translate"]) {
    await preset.selectOption("Translate");
    assert.equal(await manager.locator("#service").inputValue(), "Kagi Translate");
    await manager.locator("#service").selectOption(provider);
    assert.equal(await name.inputValue(), provider);
    await save();
    await row(provider).getByText("Edit").click();
    assert.equal(await preset.inputValue(), "Translate");
    assert.equal(await manager.locator("#service").inputValue(), provider);
    await manager.locator("#cancel").click();
  }
  await preset.selectOption("github.dev");
  await save();
  await visit("https://github.com/example/repo/blob/main/index.js#L20");
  await checkNewTab("github.dev", "https://github.dev/example/repo/blob/main/index.js#L20");
  await checkNewTab("Google Translate", "https://translate.google.com/translate?sl=auto&tl=en&u=" +
    encodeURIComponent(page.url()));
  await checkNewTab("Yandex Translate", "https://translate.yandex.com/translate?lang=en&url=" +
    encodeURIComponent(page.url()));
  await checkNewTab("Kagi Translate", "https://translate.kagi.com/" + page.url());
  await visit("https://notreddit.com/");
  assert(!await button("github.dev").isVisible());
  assert(!await button("Old Reddit").isVisible());
  await visit("https://old.reddit.com/test");
  assert(!await button("Old Reddit").isVisible());
  await visit("https://www.reddit.com.evil.test/");
  assert(!await button("Old Reddit").isVisible());
  await visit(source);
  await manager.bringToFront();
  const iconRequests = [];
  await browser.addCookies([{ name: "login", value: "private", url: "https://reader.test/" }]);
  // Playwright's route handler silently cancels /favicon.ico. Intercept the
  // editor's actual requests directly through Chromium's debugging protocol.
  const requests = await browser.newCDPSession(manager);
  await requests.send("Fetch.enable", { patterns: [{ urlPattern: "https://*/*" }] });
  requests.on("Fetch.requestPaused", async ({ requestId, request }) => {
    iconRequests.push(request);
    await requests.send("Fetch.fulfillRequest", {
      requestId, responseCode: request.url.includes("missing.test") ? 404 : 200,
      responseHeaders: [{ name: "Content-Type", value: "image/png" }],
      body: require("node:fs").readFileSync("settings/icons/t-32.png").toString("base64")
    });
  });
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
  assert(await iconOnly.isChecked());
  assert.equal(iconRequests.length, 0, "editing a button never contacts its destination");
  await save();
  await button("Lookup").waitFor();
  assert.equal(iconRequests.length, 1);
  assert.equal(iconRequests[0].url, "https://reader.test/favicon.ico");
  assert(!Object.entries(iconRequests[0].headers).some(([name, value]) => /^(cookie|referer)$/i.test(name) && value));
  assert.match(await button("Lookup").locator("img").getAttribute("src"), /^data:image\/png;base64,/);
  await checkNewTab("Lookup", "https://reader.test/www.reddit.com?address=" + encodeURIComponent(source));
  await manager.bringToFront();
  await row("Lookup").getByText("Edit").click();
  assert(await iconOnly.isChecked());
  assert.equal(await domains.inputValue(), "reddit.com, news.test");
  await name.fill("Reader");
  await save();
  await row("Reader").getByRole("switch").uncheck();
  await button("Reader").waitFor({ state: "hidden" });
  await manager.reload();
  await row("Reader").getByRole("switch").check();
  await button("Reader").waitFor();
  assert.equal(iconRequests.length, 1, "a rename, toggle and reload reuse the cached icon");
  await manager.getByRole("button", { name: "Move archive.ph up" }).click();
  await popup.waitForFunction(() => document.querySelector("#destinations button").ariaLabel === "Open in archive.ph");
  await row("Reader").getByRole("button", { name: "Delete Reader" }).click();
  await button("Reader").waitFor({ state: "hidden" });
  await manager.getByRole("button", { name: "Undo" }).click();
  await button("Reader").locator("img").waitFor();
  await row("Reader").getByRole("button", { name: "Delete Reader" }).click();
  await button("Reader").waitFor({ state: "hidden" });
  assert.deepEqual(await manager.evaluate(async () =>
    (await chrome.storage.local.get("website.openIn.icons"))["website.openIn.icons"]), {});
  await name.fill("Fallback");
  await template.fill("https://missing.test/%s");
  assert(await iconOnly.isChecked());
  await save();
  assert.equal(await button("Fallback").innerText(), "F");
  assert.equal(iconRequests[1].url, "https://missing.test/favicon.ico");
  await requests.detach();
  await checkNewTab("Fallback", "https://missing.test/" + source);
  await row("Fallback").getByRole("button", { name: "Delete Fallback" }).click();
  await manager.setViewportSize({ width: 320, height: 700 });
  assert(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await manager.setViewportSize({ width: 1024, height: 820 });
  console.log("Favicon layout, privacy, fallback, presets, domain boundaries, button management and persistence passed");

  const pattern = manager.getByLabel("Source pattern");
  const carry = manager.getByLabel("Keep extra query parameters");
  const sample = manager.getByLabel("Test URL");
  const result = manager.locator("output");
  const short = "https://www.youtube.com/shorts/abc-_123456?t=12&v=wrong&list=one#time";
  const watch = "https://www.youtube.com/watch?v=abc-_123456&t=12&list=one#time";
  await preset.selectOption({ label: "YouTube Shorts → regular video" });
  assert.equal(await pattern.inputValue(), "/shorts/{id}");
  assert(await carry.isChecked());
  await manager.locator("#example summary").click();
  await sample.fill(short);
  assert.equal(await result.innerText(), watch);
  await sample.fill(watch);
  assert.match(await result.innerText(), /won’t appear/);
  await save();
  assert(!await manager.evaluate(async () => JSON.stringify(await chrome.storage.local.get()).includes("abc-_123456")));
  await visit(watch);
  assert(!await button("YouTube player").isVisible());
  await page.evaluate(url => history.pushState({}, "", url), short);
  await button("YouTube player").waitFor();
  await checkNewTab("YouTube player", watch);
  await page.evaluate(url => history.replaceState({}, "", url), watch);
  await button("YouTube player").waitFor({ state: "hidden" });

  await manager.bringToFront();
  const location = "https://www.google.com/maps/place/Union+Square/@42,-71,12z/data=!3d40.735!4d-73.99";
  const apple = "https://maps.apple.com/place?coordinate=40.735%2C-73.99&name=Union+Square";
  await preset.selectOption({ label: "Maps" });
  assert(!await template.isVisible());
  await manager.locator("#example summary").click();
  await domains.fill("google.co.uk");
  assert.match(await sample.getAttribute("placeholder"), /^https:\/\/google\.co\.uk\/maps\//);
  assert.match(await result.innerText(), /^https:\/\/maps\.apple\.com\/search/);
  await domains.fill("google.com, google.co.uk");
  await sample.fill(location);
  assert.equal(await result.innerText(), apple);
  await save();
  await preset.selectOption({ label: "Maps" });
  await manager.locator("#service").selectOption("Google Maps");
  await save();
  await visit("https://www.google.com/search?q=Union+Square");
  assert(!await button("Apple Maps").isVisible());
  await visit("https://www.google.co.uk/maps?q=London");
  await checkNewTab("Apple Maps", "https://maps.apple.com/search?query=London");
  await visit(location);
  await checkNewTab("Apple Maps", apple);
  await visit(apple);
  await checkNewTab("Google Maps", "https://www.google.com/maps/search/?api=1&query=40.735%2C-73.99");
  await manager.bringToFront();
  await manager.locator("#matching summary").click();
  await iconOnly.uncheck();
  await name.fill("Article");
  await domains.fill("news.test");
  await pattern.fill("/story/{bad");
  assert(!await pattern.evaluate(input => input.checkValidity()));
  await pattern.fill("/story/{author}?post={id}");
  await template.fill("https://reader.test/{unknown}");
  assert(!await template.evaluate(input => input.checkValidity()));
  await template.fill("https://reader.test/{author}/{id}");
  await carry.check();
  const story = "https://news.test/story/anne?lang=en&post=4%2F2#heading";
  const reader = "https://reader.test/anne/4%2F2?lang=en#heading";
  await manager.locator("#example summary").click();
  await sample.fill(story);
  assert.equal(await result.innerText(), reader);
  await save();
  await manager.reload();
  await row("Article").getByText("Edit").click();
  assert.equal(await pattern.inputValue(), "/story/{author}?post={id}");
  assert(await carry.isChecked());
  assert.equal(await sample.inputValue(), "");
  await manager.locator("#cancel").click();
  await visit(story);
  await checkNewTab("Article", reader);
  console.log("Translator buttons, local previews, custom captures, Shorts and both Maps presets passed");

  await manager.bringToFront();
  for (const label of ["YouTube player", "Apple Maps", "Google Maps"]) {
    await row(label).getByText("Edit").click();
    assert.equal(await preset.inputValue(), label.endsWith(" Maps") ? "Maps" : label);
    if (label.endsWith(" Maps")) assert.equal(await manager.locator("#service").inputValue(), label);
    await automatic.check();
    await save();
  }
  await page.goto(short, { waitUntil: "commit" });
  await page.waitForURL(watch);
  await page.evaluate(() => history.pushState({}, "", "/shorts/ZYX98765432?start=13"));
  await page.waitForURL("https://www.youtube.com/watch?v=ZYX98765432&start=13");
  await row("YouTube player").getByRole("switch").uncheck();
  await page.evaluate(url => history.pushState({}, "", url), short);
  await page.waitForTimeout(200);
  assert.equal(page.url(), short, "disabling a rule stops in-page redirects");
  await page.goto(location, { waitUntil: "commit" });
  await page.waitForURL(apple);
  await page.waitForTimeout(200);
  assert.equal(page.url(), apple, "opposite Maps presets cannot bounce back");
  console.log("Same-site redirects on page loads and history changes, disabling and Maps loop prevention passed");

  await visit(source);
  await manager.bringToFront();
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
    await iconOnly.uncheck();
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
    await page.route("https://**/*", route => route.fulfill({
      contentType: "text/html", body: "<!doctype html><title>Test</title><main>Page</main>"
    }));
    await page.goto("https://www.reddit.com/r/firefox/");
    await page.bringToFront();
    await popup.setViewportSize({ width: 364, height: 600 });
    await popup.goto(settings + "index.html");
    await popup.locator("#toggle-all:enabled").waitFor();
    assert(!await popup.locator("#page").isVisible());
    await testNotes(page, popup);
    await testQR(page, popup);
    await testVolume(page, popup);
    await testCodes(page, popup);
    await testOverlay(page, popup);
    await testOpenIn(browser, page, popup);
  } finally {
    await browser.close();
  }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
