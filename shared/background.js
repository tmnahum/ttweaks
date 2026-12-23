// Firefox loads the background scripts in manifest order.
if (typeof importScripts === "function") importScripts("../tweaks/videospeed/private.js");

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
