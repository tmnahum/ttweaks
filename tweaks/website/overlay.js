// Injected only on a toolbar click. Return whether we found anything to fix.
(() => {
  const { body, documentElement: html } = document;
  if (!body) return false;
  const { reddit, upsells, dialogs, snapshot, shadow, restore } = globalThis.ttweaksOverlay;
  const state = snapshot();
  const { locked } = state;
  const width = innerWidth, height = innerHeight;
  const roots = new Set([document]);
  const hits = new Set();
  const coversContent = new Set();
  const remove = new Set();

  // Follow the hit stack through web components, including Reddit's dialog
  // sheets. A second sample near the bottom catches mobile app prompts.
  for (const root of roots) {
    for (const y of [height / 2, height * .9]) {
      const stack = root.elementsFromPoint(width / 2, y).filter(item =>
        item !== html && item !== body && item.getRootNode() === root);
      for (const [index, item] of stack.entries()) {
        if (stack.slice(index + 1).some(under => !under.contains(item) && !item.contains(under))) {
          coversContent.add(item);
        }
        const inner = shadow(item);
        if (inner) roots.add(inner);
        for (let node = item; node && node !== body && node !== html; node = node.parentElement) {
          hits.add(node);
        }
      }
    }
    for (const node of root.querySelectorAll(dialogs)) {
      const rect = node.getBoundingClientRect();
      if (node.matches("dialog:modal") || hits.has(node) ||
          (rect.width && rect.height && rect.bottom > 0 && rect.top < height && rect.right > 0 &&
           rect.left < width && getComputedStyle(node).visibility === "visible")) remove.add(node);
    }
  }

  // Also catch unlabelled panels and sibling backdrops. Avoid treating fixed
  // app layouts, media players, sticky navigation or inline content as popups.
  const hasDialog = remove.size > 0;
  for (const node of hits) {
    if (node.matches("header, footer, nav, main, article, video, canvas, svg, :fullscreen, #app, #root, [role=main]")) continue;
    const style = getComputedStyle(node);
    if (style.position !== "fixed" && style.position !== "absolute") continue;
    // An absolutely positioned overlay inside a card is often its caption
    // or player controls. Look for page-level obstructions instead.
    if (style.position === "absolute" && node.offsetParent && node.offsetParent !== body &&
        node.offsetParent !== html && getComputedStyle(node.offsetParent).position !== "fixed") continue;
    const rect = node.getBoundingClientRect();
    const named = /modal|overlay|backdrop|lightbox|popup|pop-up|scrim|interstitial|paywall/i
      .test(node.id + " " + node.getAttribute("class"));
    const centered = rect.top < height / 2 && rect.bottom > height / 2;
    const large = rect.width > width * .6 && rect.height > height * .6;
    const backdrop = hasDialog && !node.childElementCount && !node.textContent.trim();
    if (!named && !backdrop && !coversContent.has(node) && !locked && !node.querySelector(dialogs)) continue;
    if (!named && !(centered && (large || style.zIndex >= 100) &&
        (style.position === "fixed" || style.zIndex > 0))) continue;
    if (node.querySelector("main, [role=main], article, video, canvas, :fullscreen")) continue;
    remove.add(node);
  }

  if (!remove.size && !(reddit && locked)) return false;
  for (const node of remove) {
    if (node instanceof HTMLDialogElement) node.close();
    else node.remove();
  }

  restore(state);
  if (!reddit) return true;
  // Reddit may re-create its upsell or re-lock scrolling as the sheet unmounts.
  for (const delay of [100, 500, 1500]) setTimeout(() => {
    if (!body.isConnected) return;
    for (const node of document.querySelectorAll(upsells)) node.remove();
    for (const node of [html, body]) node.classList.remove("rpl-scroll-lock", "scroll-is-blocked");
  }, delay);

  return true;
})();
