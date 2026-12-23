// Firefox exposes permissions in extension pages, not in content scripts.
// Check again before each lookup, including for profiles upgraded with the
// old switch already enabled, and stop active observers if consent is revoked.
const dislikePermission = { data_collection: ["browsingActivity"] };
const canLookUpDislikes = () => browser.permissions.contains(dislikePermission);
const disableDislikes = () => browser.storage.local.set({ "youtube.dislikes.enabled": false });

browser.runtime.onMessage.addListener(message => {
  if (message?.type === "youtube.dislikes.allowed") return canLookUpDislikes();
});

browser.permissions.onRemoved.addListener(removed => {
  if (removed.data_collection?.includes("browsingActivity")) disableDislikes();
});

browser.runtime.onInstalled.addListener(async () => {
  if (!await canLookUpDislikes()) disableDislikes();
});
