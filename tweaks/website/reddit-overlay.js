// Only Reddit's known prompts qualify. Leave ordinary dialogs (login, post
// editors, confirmations) and the generic overlay heuristics to a manual click.
ttweaks.register("website.overlay", ({ autoRemove }) => {
  if (!autoRemove) return;
  const { upsells, snapshot, shadow, restore } = globalThis.ttweaksOverlay;
  const sheets = "rpl-dialog-sheet, rpl-bottom-sheet, faceplate-modal, faceplate-bottom-sheet";
  const candidates = upsells + ", " + sheets;
  const pending = new Set();
  const observed = new WeakSet();
  const options = {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["id", "class", "data-testid", "open", "hidden"]
  };
  let swipe, timer, relocked = false, lastDismissal = -Infinity;

  function inspect(node) {
    if (node.matches(upsells)) {
      const host = node.getRootNode().host;
      pending.add(host?.matches(sheets) ? host : node.closest(sheets) || node);
    } else if (node.matches(sheets)) {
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

  function dismiss() {
    timer = undefined;
    if (!document.body) return;
    const matches = [...pending].filter(node => node.isConnected && !node.closest("[hidden]") &&
      !node.matches("html, body, main, [role=main], shreddit-app, #app, #root") &&
      !node.querySelector("main, [role=main], article, shreddit-post, form input[type=password], textarea, [contenteditable=true]"));
    pending.clear();
    if (!matches.length && !relocked) return;
    relocked = false;
    const state = snapshot();
    if (matches.length) lastDismissal = performance.now();
    for (const node of matches) node.remove();

    // A second dialog might still own the backdrop and scroll lock.
    for (const node of document.querySelectorAll('dialog[open], [aria-modal=true], [role=dialog], [role=alertdialog], rpl-dialog-sheet[open]')) {
      if (node.getClientRects().length && getComputedStyle(node).visibility !== "hidden") return;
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
        if (performance.now() - lastDismissal < 1500 && node.matches(".rpl-scroll-lock, .scroll-is-blocked")) {
          relocked = true;
        }
      } else if (record.attributeName === "hidden" && !node.hidden) {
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
