// The popup only needs the hostname of the tab where this script is running.
(globalThis.browser ?? chrome).runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === "website.hostname") respond(location.hostname);
});

let titleEnabled = false;
let notificationsHidden = false;
let restoreTitle;

function syncTitle() {
  if (titleEnabled || notificationsHidden) {
    restoreTitle ??= hideTitleCount();
  } else {
    restoreTitle?.();
    restoreTitle = undefined;
  }
}

ttweaks.setNotificationsHidden = hidden => {
  notificationsHidden = hidden;
  syncTitle();
};

ttweaks.register("website.title", () => {
  titleEnabled = true;
  syncTitle();
  return () => {
    titleEnabled = false;
    syncTitle();
  };
});

function hideTitleCount() {
  let head, edited, original, cleaned;
  const observer = new MutationObserver(update);
  function update(records) {
    if (!document.documentElement) return;
    if (head !== document.head) {
      head = document.head;
      observer.disconnect();
      observer.observe(document.documentElement, { childList: true });
      if (head) observer.observe(head, { childList: true, characterData: true, subtree: true });
    }
    const title = head?.querySelector(":scope > title");
    if (title && title === edited && !records.some(record => title.contains(record.target))) return;
    edited = null;
    if (!title) return;
    original = title.textContent;
    cleaned = original.replace(/^\s*\(\d+\)\s*/, "");
    if (cleaned === original) return;
    edited = title;
    title.textContent = cleaned;
    // Ignore our own edit, but notice if the site later writes the same text.
    observer.takeRecords();
  }

  // At document_start the parser may not have created the root or head yet.
  if (!document.documentElement) observer.observe(document, { childList: true });
  else update([]);
  return () => {
    observer.disconnect();
    if (edited?.isConnected && edited.textContent === cleaned) edited.textContent = original;
  };
}
