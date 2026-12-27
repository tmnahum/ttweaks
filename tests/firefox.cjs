// Run ./package.sh first. This suite installs the actual downloadable ZIP
// in a temporary profile and serves only fixtures for web and API requests.
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { setTimeout: delay } = require("node:timers/promises");
const { clip, player, startStream } = require("./media.cjs");
const testContent = require("./content.cjs");
const withFirefox = require("./firefox-driver.cjs");

const folder = mkdtempSync(join(tmpdir(), "ttweaks-firefox-"));
const videos = new Map();
const lookups = [];
const faviconRequests = [];
const watch = "https://www.youtube.com/watch?v=abc-_123456";
const votes = `<segmented-like-dislike-button-view-model style="display:inline-flex">
  <like-button-view-model><button>Like</button></like-button-view-model>
  <dislike-button-view-model><button aria-pressed="false" aria-describedby="original"
    onclick="this.setAttribute('aria-pressed', 'true')">Dislike</button></dislike-button-view-model>
  </segmented-like-dislike-button-view-model>`;

function route(url, request) {
  if (url.hostname === "reader.test") {
    faviconRequests.push(request);
    return { type: "image/png", body: readFileSync("settings/icons/t-32.png") };
  }
  if (url.pathname === "/favicon.ico") return { status: 404, body: "" };
  if (url.hostname === "accounts.google.com") return { body: "<!doctype html><p>Login</p>" };
  if (url.hostname === "returnyoutubedislikeapi.com") {
    lookups.push(request);
    return { type: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ id: url.searchParams.get("videoId"), likes: 100, dislikes: 25 }) };
  }
  if (url.hostname === "mail.test") {
    return { headers: { "Content-Security-Policy": "style-src 'none'" },
      body: `<!doctype html><title>(8) Inbox</title><main>Inbox</main>
      <section></section><script>
      window.pageSheet = new CSSStyleSheet();
      window.pageSheet.replaceSync('main, div {padding-top: 13px; background: white; color: black}');
      document.adoptedStyleSheets.push(window.pageSheet);
      const shadow = document.querySelector("section").attachShadow({mode:"open"});
      shadow.innerHTML = '<div>Contacts</div>';
      shadow.adoptedStyleSheets.push(window.pageSheet);
      </script><iframe src="https://widget.test/"></iframe>` };
  }
  if (url.hostname === "widget.test") return { body: "<!doctype html><p>Embedded page</p>" };
  if (url.hostname === "maps.apple.com" || url.hostname === "www.google.com") {
    return { body: '<!doctype html><link rel="icon" href="data:,"><main>Maps</main>' };
  }
  if (url.hostname === "old.reddit.com") return { body: "<!doctype html><main>Old Reddit</main>" };
  if (url.hostname === "www.reddit.com") {
    return { body: `<!doctype html><style>.rpl-scroll-lock { overflow:hidden }</style>
      <body class="rpl-scroll-lock"><main inert style="height:2000px">Comments</main>
      <rpl-dialog-sheet id="desktop-dynamic-upsell"></rpl-dialog-sheet>
      <script>
        const root = document.querySelector("rpl-dialog-sheet").attachShadow({mode:"closed"});
        root.innerHTML = '<dialog id="desktop-dynamic-upsell-dialog">Join Reddit</dialog>';
        root.querySelector("dialog").showModal();
      </script>` };
  }
  if (url.href.startsWith(watch)) {
    return { body: `<!doctype html><link rel="icon" href="data:,"><title>(3) YouTube</title>
      <ytd-notification-topbar-button-renderer>Bell <span id="notification-count">3</span></ytd-notification-topbar-button-renderer>
      <ytd-watch-flexy><ytd-watch-metadata>${votes}</ytd-watch-metadata>
      <div id="movie_player"><div class="ytp-endscreen-content">Recommendations</div>
        <div class="ytp-videowall-still">Next video</div><button>Replay</button></div>
      <div id="related"><div id="chips"><button role="tab">All</button></div><div id="list">Videos</div></div>
      </ytd-watch-flexy>` };
  }
  if (url.pathname === "/tone.wav") {
    const body = execFileSync(process.env.FFMPEG || "ffmpeg", [
      "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=2", "-f", "wav", "pipe:1"
    ]);
    return { type: "audio/wav", body };
  }
  if (url.pathname.endsWith(".webm")) {
    const name = url.pathname.slice(1, -5);
    if (!videos.has(name)) videos.set(name, clip(folder, name));
    const body = videos.get(name);
    const range = request.headers.find(h => h.name.toLowerCase() === "range")?.value.value;
    const start = Number(range?.match(/\d+/)?.[0] ?? 0);
    return { status: 206, type: "video/webm", body: body.subarray(start), headers: {
      "Accept-Ranges": "bytes", "Content-Length": String(body.length - start),
      "Content-Range": `bytes ${start}-${body.length - 1}/${body.length}`
    } };
  }
  return { body: player(url) };
}

async function test(ff) {
  const { go, run, wait, call, click, key, settings, elementId, version } = ff;
  const focus = handle => call("/window", { handle });
  let panel = await call("/window");
  const loadPanel = async () => {
    await go(settings + "index.html");
    await wait(() => document.querySelector("#toggle-all:enabled"));
  };
  await loadPanel();
  const originalTabs = await call("/window/handles");
  await click("#backups");
  await wait(() => browser.extension.getViews({ type: "tab" }).some(view =>
    view.document.querySelector("#server-form")));
  const backupTab = (await call("/window/handles")).find(handle => !originalTabs.includes(handle));
  await focus(backupTab);
  assert.equal(await call("/url"), settings + "backups.html");
  assert.equal(await run(() => document.querySelector("#automatic").hidden), true);
  await run(() => {
    const input = document.querySelector("input");
    const transfer = new DataTransfer();
    const data = { format: "ttweaks-1", notes: { "note.website.backup.test": "portable" }, totals: [] };
    transfer.items.add(new File([JSON.stringify(data)], "backup.json"));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
  });
  await wait(() => document.querySelector("#merge:enabled")?.offsetWidth);
  await click("#merge");
  await wait(async () => (await browser.storage.local.get("note.website.backup.test"))["note.website.backup.test"] === "portable");
  await run(() => browser.storage.local.remove("note.website.backup.test"));
  await call("/window", "DELETE");
  await focus(panel);
  console.log("Firefox Backups button, extension URL and file restore passed");
  await loadPanel();
  assert.equal(await run(() => document.querySelectorAll("main article").length), 12);
  assert.equal(await run(() => document.querySelectorAll('[role="switch"]:checked').length), 0);
  assert.deepEqual(await run(async () => (await browser.permissions.getAll()).data_collection), []);
  const screentime = '[data-tweak="screentime"] input';
  await click(screentime);
  await wait(async () => (await browser.storage.session.get("screentime")).screentime?.state);
  await click(screentime);
  await wait(async () => !(await browser.storage.session.get("screentime")).screentime);

  await go(settings + "screentime/index.html");
  await wait(() => document.querySelector("#empty")?.textContent.includes("Collection is off"));
  await click('[data-days="7"]');
  await wait(() => document.querySelector("#title").textContent === "Screen time by day");
  await loadPanel();

  async function consent(accept) {
    // This is the browser's native consent UI, outside the extension page.
    await call("/moz/context", { context: "chrome" });
    try {
      await wait(() => window.PopupNotifications.panel.state === "open" &&
        document.querySelector("#addon-webext-permissions-notification"));
      await run(accept => {
        const prompt = document.querySelector("#addon-webext-permissions-notification");
        (accept ? prompt.button : prompt.secondaryButton).click();
      }, accept);
    } finally {
      await call("/moz/context", { context: "content" });
    }
  }

  const dislikeSwitch = '[data-tweak="youtube.dislikes"] input';
  await click(dislikeSwitch);
  await consent(false);
  await wait(selector => !document.querySelector(selector).checked, dislikeSwitch);
  await click("#toggle-all");
  await consent(false);
  await wait(() => document.querySelector("#toggle-all").textContent === "Disable all");
  assert.equal(await run(() => document.querySelectorAll('main [role="switch"]:checked').length), 8);
  await loadPanel();
  await click("#toggle-all");
  await wait(() => document.querySelector("#toggle-all").textContent === "Enable all");
  assert.equal(await run(() => document.querySelectorAll('main [role="switch"]:checked').length), 0);
  await click("#toggle-all");
  await consent(true);
  await wait(() => document.querySelector("#toggle-all").textContent === "Disable all");
  assert.equal(await run(() => document.querySelectorAll('main [role="switch"]:checked').length), 9);
  const tab = (await call("/window/new", { type: "tab" })).handle;
  const save = async changes => {
    await focus(panel);
    await run(values => browser.storage.local.set(values), changes);
    await focus(tab);
  };
  await focus(tab);
  await go("https://mail.test/");
  assert.equal(await run(() => document.title), "(8) Inbox");

  // Load the panel in a background tab while mail.test is the active site.
  await focus(panel);
  const websitePanel = await run(async () => {
    const [site] = (await browser.tabs.query({})).filter(tab => tab.url?.startsWith("https://mail.test/"));
    await browser.tabs.update(site.id, { active: true });
    return (await browser.tabs.create({ active: false, url: browser.runtime.getURL("settings/index.html") })).id;
  });
  await wait(() => browser.extension.getViews({ type: "tab" }).some(view =>
    view.document.querySelector('#website input[aria-label="Dark mode on mail.test"]:enabled')));
  await run(() => {
    const { document: doc } = browser.extension.getViews({ type: "tab" }).find(view =>
      view.document.querySelector('#website input[aria-label="Dark mode on mail.test"]'));
    for (const toggle of doc.querySelectorAll("#website input")) toggle.click();
    doc.querySelector("#add-note").click();
    const note = doc.querySelector("#page-note");
    note.value = "Inbox reminder";
    note.dispatchEvent(new Event("input"));
  });
  await wait(async () => {
    const [site] = await browser.tabs.query({ url: "https://mail.test/*" });
    return await browser.action.getTitle({ tabId: site.id }) === "ttweaks settings — Note saved" &&
      await browser.action.getBadgeText({ tabId: site.id }) === "N";
  });
  await wait(async () => (await browser.scripting.getRegisteredContentScripts({ ids: ["ttweaks-dark-start"] }))
    .some(script => script.matches.includes("*://mail.test/*")));
  await run(id => browser.tabs.remove(id), websitePanel);
  await focus(tab);
  await wait(() => document.title === "Inbox" && getComputedStyle(document.querySelector("main")).backgroundColor === "rgb(24, 26, 27)");
  assert.equal(await run(() => getComputedStyle(document.querySelector("section").shadowRoot.firstChild).backgroundColor), "rgb(24, 26, 27)");
  await call("/frame", { id: 0 });
  await wait(() => getComputedStyle(document.documentElement).backgroundColor === "rgb(24, 26, 27)");
  await call("/frame", { id: null });
  await call("/refresh", {});
  await wait(() => document.title === "Inbox" && document.querySelector("main[data-ttweaks-tone]"));
  const siteStylesIntact = () => [document, document.querySelector("section").shadowRoot].every(root =>
    root.adoptedStyleSheets.includes(window.pageSheet) &&
    getComputedStyle(root.querySelector("main, div")).paddingTop === "13px");
  assert(await run(siteStylesIntact));
  await run(() => {
    document.title = "(15) Updated (2)";
    const aside = document.createElement("aside");
    aside.style.background = "white";
    document.body.append(aside);
  });
  await wait(() => document.title === "Updated (2)" && document.querySelector("aside[data-ttweaks-tone]"));
  await focus(panel);
  await click("#toggle-all");
  await wait(() => document.querySelector("#toggle-all").textContent === "Enable all");
  await focus(tab);
  await wait(() => document.title === "(15) Updated (2)" && !document.querySelector("[data-ttweaks-tone]"));
  assert(await run(siteStylesIntact));
  await wait(() => [document, document.querySelector("section").shadowRoot].every(root =>
    root.adoptedStyleSheets.length === 1 && !root.querySelector("style")));
  console.log("Settings, consent, site choices, dark mode, shadow roots, frames and title restoration passed");

  await go(watch + "&list=private&t=12");
  const endScreen = visible => wait(expected => {
    const player = document.getElementById("movie_player");
    return player.querySelector("button").offsetWidth &&
      Boolean(player.querySelector(".ytp-endscreen-content").offsetWidth) === expected &&
      Boolean(player.querySelector(".ytp-videowall-still").offsetWidth) === expected;
  }, visible);
  await endScreen(true);
  await save({ "youtube.related.enabled": true });
  await wait(() => document.title === "YouTube" && document.querySelector("#related.ytrc-closed"));
  await endScreen(false);
  await click(".ytrc-toggle");
  await wait(() => !document.querySelector("#list").offsetWidth && !document.querySelector("#notification-count").offsetWidth);
  await endScreen(false);
  await click('#chips [role="tab"]');
  await wait(() => document.title === "(3) YouTube" && document.querySelector("#list").offsetWidth);
  await endScreen(true);
  await click(".ytrc-none");
  await endScreen(false);
  await save({ "youtube.related.mode": "pill", "youtube.related.initial": "expanded" });
  await wait(() => !document.querySelector(".ytrc-toggle") && document.querySelector("#list").offsetWidth);
  await endScreen(true);
  await save({ "youtube.related.mode": "toggle" });
  await wait(() => !document.querySelector(".ytrc-none") && document.querySelector(".ytrc-toggle"));
  await click(".ytrc-toggle");
  await endScreen(false);
  await click(".ytrc-toggle");
  await endScreen(true);
  console.log("YouTube end-screen grid and replay controls passed");
  assert.equal(lookups.length, 0);
  await focus(panel);
  await click(dislikeSwitch);
  await focus(tab);
  await wait(() => document.querySelector("#ttweaks-dislikes")?.textContent === "25");
  assert.equal(await run(() => document.querySelector(".tt-ryd-bar").style.getPropertyValue("--tt-liked")), "80%");
  await click("#ttweaks-dislikes");
  await wait(() => document.querySelector("#ttweaks-dislikes").textContent === "26");
  await run(votes => {
    history.pushState({}, "", "/shorts/ZYX98765432");
    document.body.innerHTML = "<ytd-shorts><ytd-reel-video-renderer is-active>" + votes + "</ytd-reel-video-renderer></ytd-shorts>";
    window.dispatchEvent(new Event("yt-navigate-finish"));
  }, votes);
  await wait(() => document.querySelector("ytd-shorts #ttweaks-dislikes")?.textContent === "25");
  assert.deepEqual(lookups.map(request => request.url),
    ["abc-_123456", "ZYX98765432"].map(id => "https://returnyoutubedislikeapi.com/votes?videoId=" + id));
  for (const request of lookups) {
    assert.equal(request.method, "GET");
    assert(!request.headers.some(h => /^(referer|cookie)$/i.test(h.name)));
  }
  await focus(panel);
  await run(() => browser.permissions.remove({ data_collection: ["browsingActivity"] }));
  await wait(selector => !document.querySelector(selector).checked, dislikeSwitch);
  await focus(tab);
  await wait(() => !document.querySelector("#ttweaks-dislikes"));
  await save({ "youtube.dislikes.enabled": true }); // simulate a pre-consent profile
  await go(watch);
  await wait(() => document.querySelector(".ytrc-toggle"));
  await delay(250);
  assert.equal(lookups.length, 2);
  await save({ "youtube.dislikes.enabled": false, "youtube.related.enabled": false });
  console.log("YouTube filters, bell, title, dislike counts, Shorts, request privacy and revocation passed");

  // Saving a redirect is a separate opt-in. Denying or revoking the
  // optional permission must still leave manual website actions usable.
  const reddit = "https://www.reddit.com/r/test/?sort=new#comments";
  await focus(panel);
  await go(settings + "open-in/index.html");
  await wait(() => document.querySelector("#save:enabled"));
  assert.deepEqual(await run(() => [...document.querySelectorAll("#buttons h3")].map(h => h.textContent)),
    ["Redlib", "Genius", "shitter.privacy2026.st", "Apple Maps", "archive.ph", "Kagi Translate", "Google discussions", "Copy page as Markdown"]);
  await run(() => browser.storage.local.set({
    "website.openIn.rules": [{ id: "wayback", name: "Wayback Machine", domains: [],
      template: "https://web.archive.org/web/*/%s", iconOnly: true }]
  }));
  await wait(() => document.querySelectorAll("#buttons li:has(.edit)").length === 1);
  await click("#enabled");
  const selectPreset = value => run(value => {
    const preset = document.querySelector("#preset");
    preset.value = value;
    preset.dispatchEvent(new Event("change"));
  }, value);
  await selectPreset("Old Reddit");
  assert(await run(() => document.querySelector("#icon-only").checked));
  await wait(() => !!document.querySelector("#button-preview svg"));
  await click("#automatic");
  await click("#save");
  await consent(false);
  await wait(() => document.querySelector(".feedback .error"));
  assert.equal(await run(() => document.querySelectorAll("#buttons li:has(.edit)").length), 1);
  await click("#save");
  await consent(true);
  await wait(() => document.querySelectorAll("#buttons li:has(.edit)").length === 2);
  await selectPreset("Maps");
  assert.equal(await run(() => document.querySelector("output").textContent),
    "https://maps.apple.com/search?query=coffee&center=40.75%2C-73.98");
  await click("#automatic");
  await click("#save");
  await wait(() => document.querySelectorAll("#buttons li:has(.edit)").length === 3);
  await selectPreset("Maps");
  await run(() => { const service = document.querySelector("#service"); service.value = "Google Maps"; service.dispatchEvent(new Event("change")); });
  await click("#automatic");
  await click("#save");
  await wait(() => document.querySelectorAll("#buttons li:has(.edit)").length === 4);
  await selectPreset("YouTube player");
  await click("#automatic");
  await click("#save");
  await wait(() => document.querySelectorAll("#buttons li:has(.edit)").length === 5);
  await focus(tab);
  await go("https://maps.apple.com/directions?destination=Park&waypoint=Cafe&waypoint=Museum&mode=walking");
  await wait(() => location.hostname === "www.google.com" && document.querySelector("main")?.textContent === "Maps");
  assert.equal(await call("/url"),
    "https://www.google.com/maps/dir/?api=1&destination=Park&waypoints=Cafe%7CMuseum&travelmode=walking");
  await go(watch);
  await run(() => history.pushState({}, "", "/shorts/abc-_123456?t=15"));
  await wait(url => location.href === url, watch + "&t=15");
  await go(reddit);
  await wait(() => document.querySelector("main")?.textContent === "Old Reddit");
  assert.equal(await call("/url"), reddit.replace("www.", "old."));
  await focus(panel);
  await run(() => browser.permissions.remove({ data_collection: ["browsingActivity"] }));
  await wait(() => !document.querySelector("#buttons").textContent.includes("Automatic"));
  await run(() => {
    document.querySelector("#name").value = "Reader";
    document.querySelector("#template").value = "https://reader.test/path?article=%u";
    document.querySelector("#template").dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert(await run(() => document.querySelector("#icon-only").checked));
  assert.equal(faviconRequests.length, 0);
  await click("#save");
  await wait(() => document.querySelector("#buttons li:has(.edit):nth-last-child(2) img")?.src.startsWith("data:image/png;"));
  assert.deepEqual(faviconRequests.map(request => request.url), ["https://reader.test/favicon.ico"]);
  assert(!faviconRequests[0].headers.some(h => /^(referer|cookie)$/i.test(h.name)));
  await save({ "website.overlay.enabled": true });
  await run(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="credential_picker_container"><iframe src="https://accounts.google.com/gsi/iframe/select?client_id=test"></iframe></div>
    <iframe id="signin" src="https://accounts.google.com/gsi/button?client_id=test"></iframe>`));
  await wait(() => document.querySelector("#signin").offsetWidth &&
    !document.querySelector("#credential_picker_container").offsetWidth);
  await go(reddit);
  await wait(() => location.hostname === "www.reddit.com" && document.querySelector("main")?.inert === false &&
    !document.querySelector("rpl-dialog-sheet") && getComputedStyle(document.body).overflowY !== "hidden");
  await run(() => {
    document.body.classList.add("rpl-scroll-lock");
    document.body.insertAdjacentHTML("beforeend", '<div id="app-upsell-blocking-bottom-sheet-seo">Join</div>');
  });
  await wait(() => !document.querySelector("#app-upsell-blocking-bottom-sheet-seo") &&
    !document.body.classList.contains("rpl-scroll-lock"));
  await run(() => {
    document.body.insertAdjacentHTML("beforeend", `<shreddit-app user-logged-in="true">
      <aside role="dialog" aria-modal="false">Chat</aside><div id="blocking-modal">Account</div>
      <dialog class="configured-xpromo-bottom-sheet">Get the app</dialog>
    </shreddit-app>`);
    const dialog = document.querySelector("dialog");
    dialog.addEventListener("close", () => document.body.dataset.closed = "true");
    dialog.showModal();
    document.body.classList.add("rpl-scroll-lock");
  });
  await wait(() => document.body.dataset.closed && !document.querySelector("dialog") &&
    getComputedStyle(document.body).overflowY !== "hidden");
  assert(await run(() => document.querySelector("#blocking-modal")?.textContent === "Account" &&
    document.querySelector("aside")?.textContent === "Chat"));
  await key("\uE00F"); // Page Down
  await wait(() => scrollY > 0);
  await save({ "website.overlay.autoRemove": false });
  await go("https://www.reddit.com/r/manual/");
  await wait(() => document.querySelector("main")?.inert);
  await focus(panel);
  const redditPanel = await run(async url => {
    const [site] = await browser.tabs.query({ url });
    await browser.tabs.update(site.id, { active: true });
    return (await browser.tabs.create({ active: false, url: browser.runtime.getURL("settings/index.html") })).id;
  }, "https://www.reddit.com/*");
  const icon = '#destinations button[aria-label="Open in Old Reddit"] svg';
  await wait(icon => browser.extension.getViews({ type: "tab" }).some(view =>
    !!view.document.querySelector(icon)), icon);
  await run(icon => browser.extension.getViews({ type: "tab" }).find(view =>
    view.document.querySelector(icon)).document.querySelector("#remove-overlay").click(), icon);
  await wait(() => browser.extension.getViews({ type: "tab" }).some(view =>
    view.document.querySelector('[role="status"]')?.textContent === "Overlay removed"));
  await run(icon => {
    const view = browser.extension.getViews({ type: "tab" }).find(view => view.document.querySelector(icon));
    // The test panel is a background tab, so it can't access the real clipboard.
    view.navigator.clipboard.writeText = async text => { view.copiedMarkdown = text; };
    view.document.querySelector("#copy-markdown").click();
  }, icon);
  await wait(() => browser.extension.getViews({ type: "tab" }).some(view => view.copiedMarkdown === "Comments"));
  await run(id => browser.tabs.remove(id), redditPanel);
  await save({ "website.openIn.enabled": false, "website.overlay.enabled": false });
  assert(await run(() => !document.querySelector("rpl-dialog-sheet") && !document.querySelector("main").inert &&
    getComputedStyle(document.body).overflowY !== "hidden"));
  console.log("Firefox consent, Maps, Shorts, favicon buttons, manual and automatic Reddit overlays passed");

  // Use Firefox's real permissions UI in the disposable profile.
  await go("about:addons");
  const addon = 'addon-card[addon-id="ttweaks@local"] .addon-name-link';
  await wait(selector => document.querySelector(selector), addon);
  await click(addon);
  await wait(() => document.querySelector('input[name="private-browsing"]'));
  await click('input[name="private-browsing"][value="1"]');
  await wait(() => document.querySelector('input[name="private-browsing"][value="1"]:checked'));
  if (version >= 153) {
    await click("button[name=permissions]");
    await wait(() => document.querySelector('moz-toggle[permission-type=file_scheme_access]')?.offsetWidth);
    await click('moz-toggle[permission-type=file_scheme_access]');
    await wait(() => document.querySelector('moz-toggle[permission-type=file_scheme_access][pressed]'));
  }
  // Firefox reloads the extension and closes its old settings tabs when
  // private access changes. Open the panel again in a fresh tab.
  panel = (await call("/window/new", { type: "tab" })).handle;
  await focus(panel);
  await loadPanel();
  assert(await run(() => browser.extension.isAllowedIncognitoAccess()));
  if (version >= 153) assert(await run(() => browser.extension.isAllowedFileSchemeAccess()));
  await click('[data-tweak="videospeed"] input');
  await go(settings + "videospeed/index.html");
  await wait(() => document.querySelectorAll(".customKey").length === 14);
  const menu = async item => {
    await click("#split-toggle");
    await click("#" + item);
  };
  await menu("export");
  const profile = join(folder, "videospeed-settings.json");
  for (let i = 0; i < 100 && !existsSync(profile); i++) await delay(30);
  const defaults = JSON.parse(readFileSync(profile, "utf8"));
  assert.equal(defaults.keyBindings.length, 14);
  assert.equal(defaults.startHidden, true);
  assert.equal(defaults.enabled, true);
  const firstKey = "#shortcuts-container .binding:first-child";
  await click(firstKey + " .clear-binding");
  await click("#save");
  await wait(() => document.querySelector("#status").textContent === "Saved");
  await call("/refresh", {});
  await wait(() => document.querySelector(".customKey")?.value === "");
  await click(firstKey + " .reset-binding");
  await wait(() => document.querySelector(".customKey").value === "A");
  const fileInput = await run(() => document.querySelector("#importFile"));
  await call("/element/" + elementId(fileInput) + "/value", { text: profile });
  await wait(() => document.querySelector("#status").textContent === "Settings imported");
  const addShortcut = async action => {
    await click("#add");
    await run(action => {
      const select = document.querySelector("#shortcuts-container .binding:last-child select");
      select.value = action;
      select.dispatchEvent(new Event("change"));
    }, action);
    await click("#shortcuts-container .binding:last-child .customKey");
  };
  const mute = () => key("\uE009", "\uE008", "v"); // Ctrl+Shift+V
  await addShortcut("muted");
  await mute();
  await addShortcut("faster");
  await run(() => document.activeElement.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 })));
  await click("#tab-advanced");
  await run(() => {
    document.querySelector("#controllerOpacity").value = "0.7";
    document.querySelector("#controllerButtonSize").value = "18";
    document.querySelector("#controllerCSS").value = "vsc-controller { top: 20px !important; }";
  });
  await click("#save");
  await wait(() => document.querySelector("#status").textContent === "Saved");
  console.log("Firefox file and private permissions, settings, shortcut editing and profile round trip passed");

  await run(() => browser.storage.local.set({ "screentime.enabled": true }));
  await focus(tab);
  const video = "https://player.test/video";
  const visit = async url => {
    await go(url);
    await wait(() => document.querySelector("vsc-controller")?.shadowRoot.querySelector(".draggable"));
  };
  const rate = speed => wait(value => document.querySelector("video").playbackRate === value &&
    document.querySelector("vsc-controller").shadowRoot.querySelector(".draggable").textContent === value.toFixed(2), speed);
  const at = value => wait(time => {
    const media = document.querySelector("video");
    return !media.seeking && Math.abs(media.currentTime - time) < 0.002;
  }, value);
  const shown = visible => wait(value =>
    !!document.querySelector("vsc-controller").shadowRoot.querySelector(".draggable").offsetWidth === value, visible);
  const press = async (value, speed) => {
    await key(value);
    if (speed) await rate(speed);
  };
  await visit(video);
  await run(() => document.querySelector("video").play());
  await focus(panel);
  await wait(async () => (await browser.storage.session.get("screentime")).screentime?.media
    .some(source => source.host === "player.test" && source.video && !source.pip));
  await focus(tab);
  await run(() => {
    const player = document.querySelector("video");
    player.pause();
    player.currentTime = 0;
  });
  await shown(false);
  await press("d", 1.1);
  await shown(true);
  await press("w");
  await shown(true);
  assert.equal(await run(() => getComputedStyle(document.querySelector("vsc-controller")).top), "20px");
  assert.equal(await run(() => getComputedStyle(document.querySelector("vsc-controller").shadowRoot.querySelector(".draggable")).fontSize), "18px");
  await press("a", 1);
  await press("s", 1.8);
  await visit(video + "?next");
  await shown(true);
  await rate(1.8);
  await press("e", 1);
  await press("x");
  await at(10);
  await press("q");
  await press("z");
  await at(0);
  await press("r");
  await at(10);
  await press("g");
  await at(12.9);
  await run(() => { document.querySelector("video").currentTime = 0; });
  await at(0);
  await press(".");
  await wait(() => window.moves > 1 && document.querySelector("video").currentTime >= 0.033);
  await press(".");
  await wait(() => !document.querySelector("video").seeking && document.querySelector("video").currentTime >= 0.067);
  await press(",");
  await wait(() => !document.querySelector("video").seeking && document.querySelector("video").currentTime < 0.067);
  await press("\\");
  await wait(() => !document.querySelector("video").paused);
  await press("`");
  await wait(() => document.querySelector("video").paused);
  const indicator = await run(() => document.querySelector("vsc-controller").shadowRoot.querySelector(".draggable"));
  const pointer = (...actions) => call("/actions", { actions: [{ type: "pointer", id: "mouse", actions }] });
  const hover = { type: "pointerMove", origin: indicator, x: 0, y: 0 };
  const down = { type: "pointerDown", button: 0 };
  const up = { type: "pointerUp", button: 0 };
  await pointer(hover);
  const control = name => run(action => document.querySelector("vsc-controller").shadowRoot.querySelector(
    '[data-action="' + action + '"]'), name);
  await click(await control("faster"));
  await rate(1.1);
  await pointer(hover, down, up, down, up);
  await rate(1);
  const left = await run(node => node.getBoundingClientRect().left, indicator);
  await pointer(hover, down, { type: "pointerMove", origin: "pointer", x: 50, y: 32 }, up);
  assert.equal(await run(node => node.getBoundingClientRect().left, indicator), left + 50);
  await mute();
  await wait(() => !document.querySelector("video").muted);
  await pointer(hover);
  await delay(350); // The controller ignores wheel events during the first 300 ms of hover.
  await call("/actions", { actions: [{ type: "wheel", id: "wheel", actions: [
    { type: "scroll", origin: indicator, x: 0, y: 0, deltaX: 0, deltaY: -120 }
  ] }] });
  await rate(1.1);
  assert(await run(button => button.disabled, await control("seekEnd")));
  await run(button => button.click(), await control("seekEnd"));
  assert(await run(() => document.querySelector("video").currentTime < 1));
  console.log("On-player controls, double-click, drag, custom keyboard and wheel shortcuts passed");
  if (await run(() => typeof document.querySelector("video").requestPictureInPicture === "function")) {
    await run(() => { document.querySelector("video").disablePictureInPicture = true; });
    await click(await control("pip"));
    await wait(() => document.pictureInPictureElement === document.querySelector("video"));
    await focus(panel);
    await wait(async () => (await browser.storage.session.get("screentime")).screentime?.media.find(source => source.pip)?.host === "player.test");
    await focus(tab);
    // The floating window takes focus and hides hover controls in headless Firefox.
    await run(button => button.click(), await control("pip"));
    await wait(() => !document.pictureInPictureElement);
    console.log("Firefox Picture-in-Picture opened and closed");
  }
  await focus(panel);
  await wait(async () => !(await browser.storage.session.get("screentime")).screentime?.media.some(source => source.pip));
  await run(() => browser.storage.local.set({ "screentime.enabled": false }));
  await menu("restore");
  await wait(() => document.querySelector("#status").textContent === "Defaults restored");
  await focus(tab);
  await visit(video);
  await rate(1);
  await shown(false);
  console.log("Playback, seek, markers, frame steps, appearance and remembered choices passed");

  await run(() => {
    document.body.insertAdjacentHTML("beforeend", '<section><audio controls src="/tone.wav"></audio></section><article></article>');
    document.querySelector("article").attachShadow({ mode: "open" }).innerHTML =
      '<div><video controls src="/30.webm"></video></div>';
  });
  await wait(() => document.querySelector("section vsc-controller") &&
    document.querySelector("article").shadowRoot.querySelector("vsc-controller"));
  await press("d", 1.1);
  assert.deepEqual(await run(() => [document.querySelector("audio").playbackRate,
    document.querySelector("article").shadowRoot.querySelector("video").playbackRate]), [1.1, 1.1]);
  await save({ "videospeed.audioBoolean": false });
  await wait(() => !document.querySelector("section vsc-controller"));
  await run(() => document.body.insertAdjacentHTML("beforeend", '<iframe src="https://embedded.test/"></iframe>'));
  await call("/frame", { id: 0 });
  await wait(() => document.querySelector("vsc-controller"));
  await click("video");
  await press("s", 1.8);
  await call("/frame", { id: null });
  await rate(1.1);
  await save({ "videospeed.enabled": false });
  await wait(() => !document.querySelector("vsc-controller") && !document.adoptedStyleSheets.length);
  await press("s");
  assert.equal(await run(() => document.querySelector("video").playbackRate), 1.1);
  await save({ "videospeed.enabled": true });
  await wait(() => document.querySelector("vsc-controller"));
  await go("https://meet.google.com/meeting");
  await wait(() => document.querySelector("video")?.readyState >= 2);
  await delay(200);
  assert(!await run(() => document.querySelector("vsc-controller")));
  await save({ "videospeed.siteRules": [{ pattern: "custom.test", enabled: true, speed: 1.75 }] });
  await visit("https://custom.test/");
  await rate(1.75);
  const local = join(folder, "local.html");
  writeFileSync(local, '<div><video controls src="30.webm"></video></div>');
  await visit(pathToFileURL(local).href);
  await press("d", 1.1);
  console.log("Dynamic audio, shadow players, frames, disabling, site rules and local files passed");

  for (const host of ["player.test", "player.vimeo.com"]) {
    await visit("https://" + host + "/");
    const visible = await run(() => {
      const wrapper = document.createElement("div");
      wrapper.innerHTML = '<div class="video-wrapper"></div><div class="target">Example</div>';
      document.body.append(wrapper);
      return Boolean(wrapper.lastChild.offsetHeight);
    });
    assert.equal(visible, host === "player.test");
  }
  await visit("https://www.netflix.com/watch/one");
  await run(() => {
    window.seeks = [];
    const videoPlayer = {
      getAllPlayerSessionIds: () => ["player"],
      getCurrentTimeBySessionId: () => 20000,
      getVideoPlayerBySessionId: () => ({ seek: value => window.seeks.push(value) })
    };
    window.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer }) } } } };
  });
  await press("x");
  await press("z");
  await wait(() => window.seeks.length === 2);
  assert.deepEqual(await run(() => window.seeks), [30000, 10000]);
  console.log("Vimeo style scoping and Netflix main-world seek adapter passed");

  await visit("https://frames.test/?clip=30&cdn=1");
  await press(".");
  await at(1 / 30);
  await press(",");
  await at(0);
  for (const [name, fps] of [["film", 24000 / 1001], ["60", 60], ["120", 120]]) {
    // With no cross-origin pixel access, stepping depends on the cadence
    // measured during playback, including frames dropped by a slow display.
    await visit("https://frames.test/?clip=" + name + "&cdn=1");
    await run(() => document.querySelector("video").play());
    await wait(() => document.querySelector("video").currentTime > 0.48);
    await run(() => {
      const video = document.querySelector("video");
      video.pause();
      video.currentTime = 0.51;
    });
    await at(0.51);
    await press(".");
    await press(".");
    await at(0.51 + 2 / fps);
    await press(",");
    await at(0.51 + 1 / fps);
  }
  await visit("https://frames.test/?clip=variable");
  await press(".");
  await wait(() => !document.querySelector("video").seeking && document.querySelector("video").currentTime >= 0.017);
  await press(".");
  // The second frame lasts 116 ms. Stop on the next frame, not in the middle of the old one.
  await wait(() => !document.querySelector("video").seeking && document.querySelector("video").currentTime >= 0.133);
  assert(await run(() => document.querySelector("video").currentTime < 0.142));
  await click("input");
  await press("d", 1);
  await press(".");
  await delay(100);
  assert(await run(() => document.querySelector("video").currentTime < 0.142));
  console.log("Cross-origin and variable-rate frame steps and typing safeguards passed");

  const stream = async (url, options = {}) => {
    await visit(url);
    await run(startStream, options);
    await wait(finite => {
      const video = document.querySelector("video");
      return video.duration === (finite ? 3600 : Infinity) && video.readyState >= 3 && !!window.refill;
    }, Boolean(options.finite));
  };
  const play = () => run(() => document.querySelector("video").play());
  await stream("https://live.test/");
  await press("g", 1);
  await play();
  await press("g", 4);
  await press("d", 1.1);
  await press("g", 4);
  await run(() => document.querySelector("video").pause());
  await rate(1.1);
  assert.equal(await run(() => JSON.parse(localStorage.getItem("ttweaks.videospeed.lastSpeed")).value), 1.1);

  // Regular half-second chunks should leave a small playable margin.
  await stream("https://steady.test/");
  await play();
  await wait(() => window.refills.length >= 4);
  await press("g", 4);
  await rate(1);
  await wait(() => window.refills.length >= 8);
  const lows = await run(() => window.refills.slice(-3));
  assert(lows.every(value => value > 0 && value < 0.4), `Buffer before arrivals: ${lows}`);
  assert.equal(await run(() => window.moves), 0);

  // A press during a delivery gap must wait for video to arrive. No seek
  // or temporary speed should escape into the player's saved choices.
  await stream("https://overdue.test/");
  await play();
  await wait(() => window.refills.length >= 4);
  await run(() => { window.hold = true; });
  await delay(700);
  await press("g");
  await delay(80);
  assert.equal(await run(() => document.querySelector("video").playbackRate), 1);
  await run(() => { window.hold = false; });
  await rate(4);
  await rate(1);
  assert.equal(await run(() => window.moves), 0);
  assert.equal(await run(() => localStorage.getItem("ttweaks.videospeed.lastSpeed")), null);

  // Miss a prediction by less than half a second, then retry once.
  await stream("https://late.test/", { initial: 2.7, chunk: 2 });
  await run(async () => {
    window.hold = true;
    await document.querySelector("video").play();
    window.refill();
  });
  await wait(() => document.querySelector("video").currentTime >= 1.9);
  await press("g", 4);
  await rate(1);
  await run(() => window.refill());
  await rate(4);
  await rate(1);
  assert.equal(await run(() => window.moves), 0);

  // Manual control cancels a pending request. A change from live to a
  // recording also restores the chosen speed during a burst.
  await stream("https://cancel.test/");
  await run(() => { window.hold = true; });
  await play();
  await press("g");
  await press("d", 1.1);
  await run(() => { window.hold = false; });
  await wait(() => window.refills.length >= 2);
  assert.equal(await run(() => document.querySelector("video").playbackRate), 1.1);
  await press("g", 4);
  await run(() => { window.liveSource.duration = 3600; });
  await rate(1.1);
  console.log("Adaptive live catch-up, delayed refills, retry and speed restoration passed");

  await save({ "videospeed.exclusiveKeys": true });
  await stream("https://www.youtube.com/watch?v=live", { finite: true });
  await run(() => {
    window.nativeKeys = [];
    document.addEventListener("keydown", event => window.nativeKeys.push([event.code, event.defaultPrevented]));
    document.querySelector(".player").insertAdjacentHTML("beforeend",
      '<div class="ytp-live ytp-time-display"></div><button class="ytp-live-badge" onclick="this.disabled=true">Live</button>');
  });
  await press(".");
  await press(",");
  assert.deepEqual(await run(() => window.nativeKeys), [["Period", false], ["Comma", false]]);
  await at(0);
  await play();
  await press("g");
  await wait(() => document.querySelector(".ytp-live-badge").disabled);
  await press("g", 4);
  await run(() => document.querySelector("video").pause());
  await rate(1);
  assert.equal(await run(() => window.moves), 0);
  console.log("Live catch-up, temporary speed, manual override and native YouTube controls passed");

  await testContent({ visit, run, wait, rate, press });

  const openPrivate = async () => {
    await focus(panel);
    const handles = await call("/window/handles");
    const win = await run(() => browser.windows.create({ incognito: true, url: "about:blank" }));
    assert(win.incognito);
    const handle = (await call("/window/handles")).find(item => !handles.includes(item));
    await focus(handle);
    return { id: win.id, handle };
  };
  const normal = "https://memory.test/";
  await visit(normal);
  await press("d", 1.1);
  await press("w");
  const first = await openPrivate();
  await visit(normal);
  await rate(1);
  await shown(false);
  await press("s", 1.8);
  await press("w");
  const second = await openPrivate();
  await visit(normal);
  await rate(1.8);
  await shown(true);
  await focus(tab);
  await visit(normal);
  await rate(1.1);
  await shown(true);
  await save({
    "videospeed.speedScope": "global", "videospeed.visibilityScope": "global",
    "videospeed.lastSpeed": 1.45, "videospeed.lastHidden": false
  });
  await visit(normal);
  await rate(1.45);
  await focus(first.handle);
  await visit("https://private.test/");
  await rate(1);
  await shown(false);
  await press("d", 1.1);
  await press("w");
  await focus(second.handle);
  await shown(true);
  await visit("https://other-private.test/");
  await rate(1.1);
  await shown(true);
  await focus(panel);
  assert.deepEqual(await run(() => browser.storage.session.get(null)),
    { "videospeed.lastSpeed": 1.1, "videospeed.lastHidden": false });
  await run(id => browser.windows.remove(id), first.id);
  await run(id => browser.windows.remove(id), second.id);
  await wait(async () => !Object.keys(await browser.storage.session.get(null)).length);
  await openPrivate();
  await visit(normal);
  await rate(1);
  await shown(false);
  console.log("Private-window isolation, shared private choices and last-window cleanup passed");
}

withFirefox(folder, route, test).catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => rmSync(folder, { recursive: true, force: true }));
