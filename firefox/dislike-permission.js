// Firefox exposes permissions in extension pages, not in content scripts.
// Preserve manual buttons if the user revokes browsing activity access.
async function disableAutomaticSharing() {
  const saved = await browser.storage.local.get("website.openIn.rules");
  const rules = saved["website.openIn.rules"];
  const changes = { "youtube.dislikes.enabled": false };
  if (rules?.some(rule => rule.automatic)) {
    changes["website.openIn.rules"] = rules.map(rule => ({ ...rule, automatic: false }));
  }
  await browser.storage.local.set(changes);
}

browser.runtime.onMessage.addListener(message => {
  if (message?.type === "youtube.dislikes.allowed") return browsingAllowed();
});

browser.permissions.onRemoved.addListener(removed => {
  if (removed.data_collection?.includes("browsingActivity")) disableAutomaticSharing();
});

browser.runtime.onInstalled.addListener(async () => {
  if (!await browsingAllowed()) disableAutomaticSharing();
});
