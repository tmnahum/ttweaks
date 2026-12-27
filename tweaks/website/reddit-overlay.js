// Only Reddit's known prompts qualify. Leave ordinary dialogs (login, post
// editors, confirmations) and the generic overlay heuristics to a manual click.
ttweaks.register("website.overlay", ({ autoRemove }) => {
  if (!autoRemove) return;
  const { appPrompts, upsells, snapshot, shadow, restore } = globalThis.ttweaksOverlay;
  const signedInPrompts = appPrompts + ", dialog#desktop-dynamic-upsell-dialog[open]";
  const sheets = "rpl-dialog-sheet, rpl-bottom-sheet, faceplate-modal, faceplate-bottom-sheet";
  const candidates = upsells + ", " + sheets;
  const protectedContent = "main, [role=main], article, shreddit-post, form input[type=password], textarea, [contenteditable=true]";
  const pending = new Set();
  const observed = new WeakSet();
  const options = {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["id", "class", "data-testid", "open", "hidden"]
  };
  let swipe, timer, relocked = false, lastDismissal = -Infinity;

  function inspect(node) {
    if (node.matches(upsells)) pending.add(node);
    if (node.matches(sheets)) {
      // A sheet can create its dialog in a closed shadow root.
      const root = shadow(node);
      if (root && !observed.has(root)) {
        observed.add(root);
        observer.observe(root, options);
        scan(root);
      }
    }
  }

  function scan(root) {
    if (root.nodeType === Node.ELEMENT_NODE) inspect(root);
    if (root.childElementCount) {
      for (const node of root.querySelectorAll(candidates)) inspect(node);
    }
  }

  function promptFor(node, selector) {
    if (!node.isConnected || !node.matches(selector) || node.closest("[hidden], dialog:not([open])")) return;
    const host = node.getRootNode().host;
    const container = host?.matches(sheets) ? host : node.closest(sheets) || node;
    const sheet = container.closest("desktop-dynamic-upsell-modal") || container;
    if (sheet.closest("[hidden], dialog:not([open])") ||
        sheet.matches("html, body, main, [role=main], shreddit-app, #app, #root")) return;
    // Removing just the contents of a modal leaves the rest of the page inert.
    if (sheet.matches("dialog > :only-child") && sheet.parentElement.textContent.trim() === sheet.textContent.trim()) {
      return sheet.parentElement;
    }
    return sheet;
  }

  function removePrompt(node, roots) {
    // Let the site's close handlers release their wheel and touch listeners.
    if (node.matches("dialog[open]")) node.close();
    for (const root of roots) {
      for (const dialog of root.querySelectorAll("dialog[open]")) dialog.close();
    }
    node.remove();
  }

  function hasModal() {
    if (document.querySelector("dialog:modal")) return true;
    for (const sheet of document.querySelectorAll(sheets)) {
      if (shadow(sheet)?.querySelector("dialog:modal")) return true;
    }
    // Nonmodal chat panels and hidden menus can stay mounted on a signed-in feed.
    for (const node of document.querySelectorAll('[aria-modal=true], [role=dialog], [role=alertdialog], rpl-dialog-sheet[open]')) {
      if (node.matches("[aria-modal=false]") || node.closest("[hidden], [inert], [aria-hidden=true]")) continue;
      if (node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return true;
    }
    return false;
  }

  function dismiss() {
    timer = undefined;
    if (!document.body) return;
    // Signed-in pages can reuse generic modal IDs and keep sign-up components
    // mounted. Only handle app prompts and explicitly open upsell dialogs there.
    const signedIn = document.querySelector('shreddit-app[user-logged-in="true"], body.loggedin');
    const matches = new Map();
    for (const node of pending) {
      const prompt = promptFor(node, signedIn ? signedInPrompts : upsells);
      if (!prompt || matches.has(prompt)) continue;
      const roots = [prompt, shadow(prompt), ...Array.from(prompt.querySelectorAll(sheets), shadow)].filter(Boolean);
      if (!roots.some(root => root.querySelector(protectedContent))) matches.set(prompt, roots);
    }
    pending.clear();
    if (!matches.size && !relocked) return;
    relocked = false;
    const state = snapshot();
    for (const [node, roots] of matches) removePrompt(node, roots);

    if (hasModal()) return;
    if (matches.size) {
      lastDismissal = performance.now();
      // Watch inline locks only on the two scroll roots, not on the whole feed.
      for (const node of [document.documentElement, document.body]) {
        observer.observe(node, { attributes: true, attributeFilter: ["style"] });
      }
    }
    for (const node of document.querySelectorAll(".backdrop, .modal-backdrop, .rpl-overlay, .rpl-backdrop")) {
      if (!node.childElementCount && !node.textContent.trim() && getComputedStyle(node).position === "fixed") {
        node.remove();
      }
    }
    swipe = restore(state, true) || swipe;
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      const node = record.target;
      if (record.type === "childList") {
        for (const child of record.addedNodes) if (child.nodeType === Node.ELEMENT_NODE) scan(child);
      } else if (node === document.body || node === document.documentElement) {
        // Some prompts restore the lock as their component unmounts.
        if (performance.now() - lastDismissal < 1500 && (node.matches(".rpl-scroll-lock, .scroll-is-blocked") ||
            (record.attributeName === "style" && ["hidden", "clip"].includes(node.style.overflowY)))) {
          relocked = true;
        }
      } else if ((record.attributeName === "hidden" && !node.hidden) ||
                 (record.attributeName === "open" && node.matches("dialog[open]"))) {
        scan(node);
      } else {
        inspect(node);
      }
    }
    // Let the site finish constructing the prompt first. Removing it inside
    // the observer can also cause a site that re-inserts it to starve the UI.
    if (pending.size || relocked) timer ??= setTimeout(dismiss, 16);
  });
  observer.observe(document, options);
  scan(document);
  dismiss();
  return () => {
    observer.disconnect();
    clearTimeout(timer);
    swipe?.abort();
  };
});
