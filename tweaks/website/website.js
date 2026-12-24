(globalThis.browser ?? chrome).runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === "website.hostname") respond(location.hostname);
  if (message?.type === "website.url") respond(location.href);
});

// A top-level page can change its path without loading a new document, as
// YouTube does when opening a Short. Editing settings isn't a navigation.
let firstVisit = true;
let navigationWatch;
ttweaks.observe("website.openIn", ({ enabled, rules }) => {
  navigationWatch?.abort();
  const current = new URL(location.href);
  let checked = firstVisit ? null : current.href;
  firstVisit = false;
  if (!enabled || !Array.isArray(rules)) return;
  const active = rules.filter(rule => rule?.automatic && rule.domains?.length && openIn.applies(rule, current));
  if (!active.length) return;

  navigationWatch = new AbortController();
  const { signal } = navigationWatch;
  async function redirect() {
    if (signal.aborted || checked === location.href) return;
    const page = new URL(location.href);
    checked = page.href;
    for (const rule of active) {
      const target = openIn.destination(rule, page);
      if (!target) continue;
      const allowed = await (globalThis.browser ?? chrome).runtime.sendMessage({
        type: "website.redirect", source: page.href, destination: target.href
      });
      if (allowed && !signal.aborted && location.href === page.href) location.replace(target.href);
      return;
    }
  }

  const check = () => redirect().catch(console.error);
  if (window.navigation) {
    window.navigation.addEventListener("currententrychange", check, { signal });
  } else {
    // Older Firefox versions have no event for history.pushState.
    window.addEventListener("yt-navigate-finish", check, { signal });
    window.addEventListener("popstate", check, { signal });
    const timer = setInterval(check, 500);
    signal.addEventListener("abort", () => clearInterval(timer));
  }
  check();
}, { rules: [] }).catch(console.error);

// Embedded One Tap prompts can appear on many sites. Only match the
// account picker, leaving ordinary sign-in buttons and login pages intact.
ttweaks.register("website.overlay", ({ autoRemove }) => {
  if (!autoRemove) return;
  const sheet = new TweakStyleSheet();
  const picker = 'iframe[src^="https://accounts.google.com/gsi/iframe/select?"]';
  sheet.replaceSync(`
    ${picker},
    :is(#credential_picker_container, #credentials_picker_container, #credentials-picker-container):has(> ${picker}) {
      display: none !important;
    }
  `);
  sheet.attach(document);
  return () => sheet.detach(document);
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
