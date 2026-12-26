// Firefox loads the background scripts in manifest order.
if (typeof importScripts === "function") importScripts("notes.js", "screentime-db.js", "backup.js", "backup-worker.js", "screentime.js", "../tweaks/videospeed/private.js",
  "../tweaks/keymint/core.js", "../tweaks/keymint/background.js");

const browsingAllowed = () => !runtime.getManifest().browser_specific_settings?.gecko ||
  browser.permissions.contains({ data_collection: ["browsingActivity"] });

// Stop chained rules (A → B → A) and sites that immediately send visitors
// back. A different article on A should still work. Keep this only in memory.
const redirects = new Map();
async function allowRedirect(tabId, { source, destination }) {
  if (!await browsingAllowed()) return false;
  const recent = redirects.get(tabId);
  const from = new URL(source).hostname;
  const to = new URL(destination).hostname;
  if (recent && (recent.host === from || recent.destination === source || recent.source === source)) return false;
  // On a single host, block the two endpoints only. Opening a different
  // Short immediately after the first should still open its watch page.
  const entry = { source, destination, host: from === to ? null : to };
  redirects.set(tabId, entry);
  setTimeout(() => {
    if (redirects.get(tabId) === entry) redirects.delete(tabId);
  }, 5000);
  return true;
}
runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "website.redirect" || !sender.tab || sender.frameId !== 0) return;
  allowRedirect(sender.tab.id, message).then(respond, () => respond(false));
  return true;
});

// Route embedded documents to the top frame without requesting tab URLs.
runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "website.topHost" || !sender.tab) return;
  tabs.sendMessage(sender.tab.id, { type: "website.hostname" }, { frameId: 0 })
    .then(respond, () => respond(null));
  return true;
});

// Let the browser apply a dark canvas before asynchronous settings arrive.
// Only top-level documents can be matched by hostname here.
const { scripting } = globalThis.browser ?? chrome;
const coverId = "ttweaks-dark-start";
async function updateCover() {
  const settings = await storage.local.get({
    "website.dark.scope": "off", "website.dark.sites": [], "website.dark.siteDefault": false
  });
  const scope = settings["website.dark.scope"];
  const sites = settings["website.dark.sites"].map(host => "*://" + host + "/*");
  const everywhere = scope === "all" || (scope === "site" && settings["website.dark.siteDefault"]);
  const matches = everywhere ? ["*://*/*"] : scope === "site" ? sites : [];
  const filter = { ids: [coverId] };
  const installed = (await scripting.getRegisteredContentScripts(filter)).length;
  if (!matches.length) {
    if (installed) await scripting.unregisterContentScripts(filter);
    return;
  }
  const entry = {
    id: coverId, matches, excludeMatches: everywhere && scope === "site" ? sites : [],
    runAt: "document_start", js: ["shared/styles.js", "tweaks/website/cover.js"]
  };
  if (installed) await scripting.updateContentScripts([entry]);
  else await scripting.registerContentScripts([entry]);
}

// Serialize registration changes when settings switch in quick succession.
let pending = Promise.resolve();
function syncCover() {
  pending = pending.then(updateCover).catch(console.error);
}
runtime.onInstalled.addListener(syncCover);
runtime.onStartup.addListener(syncCover);
storage.onChanged.addListener((changes, area) => {
  if (area === "local" && Object.keys(changes).some(key => key.startsWith("website.dark."))) syncCover();
});

// Session storage survives background worker restarts and is private to
// trusted extension pages. Frames can only request their own tab's level.
runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "volume.get" || !sender.tab) return;
  const key = "volume." + sender.tab.id;
  storage.session.get(key).then(values => respond(values[key] ?? 100));
  return true;
});
tabs.onRemoved.addListener(id => storage.session.remove("volume." + id));
storage.onChanged.addListener((changes, area) => {
  if (area !== "session") return;
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith("volume.")) continue;
    const id = Number(key.slice(7));
    tabs.sendMessage(id, { type: "volume.set", level: change.newValue ?? 100 })
      .catch(() => {}); // Closed or navigating.
  }
});

const { action } = globalThis.browser ?? chrome;
// Draw the N in the icon so browser themes cannot recolor the badge.
const toolbarManifest = runtime.getManifest();
const noteIcons = Object.fromEntries([16, 20, 24, 32, 40, 48, 64].map(size =>
  [size, `settings/icons/t-note-${size}.png`]));
const badgeUpdates = new Map();
async function updateNoteBadge(tabId) {
  // Let an in-flight icon load finish before checking the next tab state.
  const request = { pending: badgeUpdates.get(tabId)?.pending };
  badgeUpdates.set(tabId, request);
  try {
    const tab = await tabs.get(tabId);
    const notes = noteKeys(tab.url);
    const names = notes ? Object.values(notes) : [];
    const saved = await storage.local.get(["website.notes.enabled", ...names]);
    await request.pending;
    if (badgeUpdates.get(tabId) !== request) return;
    const visible = saved["website.notes.enabled"] && names.some(name => saved[name]);
    const title = visible ? "ttweaks settings — Note saved" : toolbarManifest.action.default_title;
    if (await action.getTitle({ tabId }) === title || badgeUpdates.get(tabId) !== request) return;
    request.pending = action.setIcon({ tabId, path: visible ? noteIcons : toolbarManifest.icons })
      .then(() => action.setTitle({ tabId, title }));
    await request.pending;
  } catch {
    // A tab may close during the lookup.
  } finally {
    if (badgeUpdates.get(tabId) === request) badgeUpdates.delete(tabId);
  }
}

async function refreshNoteBadges() {
  for (const tab of await tabs.query({})) updateNoteBadge(tab.id);
}
const notePermissions = (globalThis.browser ?? chrome).permissions;
for (const event of [notePermissions.onAdded, notePermissions.onRemoved]) {
  event.addListener(change => {
    if (change.permissions?.includes("tabs")) refreshNoteBadges();
  });
}
runtime.onInstalled.addListener(refreshNoteBadges);
runtime.onStartup.addListener(refreshNoteBadges);
tabs.onActivated.addListener(({ tabId }) => updateNoteBadge(tabId));
tabs.onUpdated.addListener((id, change) => {
  if (change.url || change.status === "complete") updateNoteBadge(id);
});
storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  // Editing a nonempty note doesn't change any indicators.
  if (Object.entries(changes).some(([key, change]) =>
    (key === "website.notes.enabled" || key.startsWith("note.")) &&
    Boolean(change.oldValue) !== Boolean(change.newValue))) refreshNoteBadges();
});
