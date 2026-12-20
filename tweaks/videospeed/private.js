// Extension storage.local is shared with normal windows. Keep the two
// private Global choices in memory, accessible only to private players.
const { runtime, storage, windows, tabs } = globalThis.browser ?? chrome;
const keys = ["videospeed.lastSpeed", "videospeed.lastHidden"];

async function privateChoice({ name, value }) {
  if (!name) return storage.session.get(keys);
  if (name === "lastSpeed" && Number.isFinite(value)) {
    await storage.session.set({ "videospeed.lastSpeed": value });
  } else if (name === "lastHidden" && typeof value === "boolean") {
    await storage.session.set({ "videospeed.lastHidden": value });
    // Only look up tab IDs in private windows. Some internal pages have
    // no content script to receive the visibility update.
    for (const win of await windows.getAll()) {
      if (!win.incognito) continue;
      for (const { id } of await tabs.query({ windowId: win.id })) {
        tabs.sendMessage(id, { type: "videospeed.visibility", value }).catch(() => {});
      }
    }
  }
}

if (storage.session) {
  runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== "videospeed.private" || !sender.tab?.incognito) return;
    privateChoice(message).then(respond, () => respond(null));
    return true;
  });

  windows.onRemoved.addListener(async () => {
    if (!(await windows.getAll()).some(win => win.incognito)) await storage.session.remove(keys);
  });
}
