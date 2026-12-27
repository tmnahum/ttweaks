// Loaded in the isolated world for a manual click or a supported site's
// automatic handler. Keep shared page repairs independent of popup detection.
globalThis.ttweaksOverlay ??= (() => {
  const reddit = /(^|\.)reddit\.com\.?$/i.test(location.hostname);
  const appPrompts = '[id^="app-upsell-blocking-bottom-sheet"], .configured-xpromo-bottom-sheet, ' +
    ".configured-xpromo.rpl-bottom-sheet, xpromo-app-selector";
  const upsells = [
    "desktop-dynamic-upsell-modal", "#desktop-dynamic-upsell", "#desktop-dynamic-upsell-dialog",
    "#blocking-modal", ".configured-xpromo", appPrompts, "shreddit-signup-drawer", '[data-testid="login-prompt-modal"]'
  ].join(",");
  const dialogs = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]' +
    (reddit ? "," + upsells + ", rpl-dialog-sheet, rpl-modal-card, rpl-bottom-sheet, .rpl-bottom-sheet, .rpl-dialog, faceplate-modal" : "");
  const locks = ["rpl-scroll-lock", "scroll-is-blocked", "scroll-disabled", "scroll-lock",
    "modal-open", "no-scroll", "noscroll", "overflow-hidden"];

  function snapshot() {
    const { body, documentElement: html } = document;
    const locked = [html, body].some(node => locks.some(name => node.classList.contains(name)));
    const fixedTop = getComputedStyle(body).position === "fixed" ? parseFloat(getComputedStyle(body).top) : 0;
    return { locked, fixedTop };
  }

  function shadow(node) {
    return node.shadowRoot || node.openOrClosedShadowRoot ||
      (globalThis.browser ?? chrome).dom?.openOrClosedShadowRoot(node);
  }

  function unlock(node) {
    const { body, documentElement: html } = document;
    node.classList.remove(...locks);
    const style = getComputedStyle(node);
    const set = (key, value) => node.style.setProperty(key, value, "important");
    if (node === html || node === body) {
      if (style.position === "fixed") set("position", "static");
      // Clear Reddit's inline lock first so future dialogs can still lock via CSS.
      if (reddit && ["hidden", "clip"].includes(node.style.overflowY)) {
        node.style.removeProperty(node.style.overflowX === node.style.overflowY ? "overflow" : "overflow-y");
      }
      if (["hidden", "clip"].includes(style.overflowY)) set("overflow-y", "auto");
    }
    if (style.touchAction === "none") set("touch-action", "auto");
    if (style.pointerEvents === "none") set("pointer-events", "auto");
    if (style.filter.includes("blur(")) set("filter", style.filter.replace(/blur\([^)]+\)/g, "").trim() || "none");
    node.removeAttribute("inert");
    if (node.getAttribute("aria-hidden") === "true") node.removeAttribute("aria-hidden");
  }

  function restore({ locked, fixedTop }, automatic = false) {
    const { body, documentElement: html } = document;
    const width = innerWidth, height = innerHeight;
    unlock(html);
    unlock(body);
    const content = "main, [role=main], #main-content, #root, #app, shreddit-app, .sidebar-grid";
    for (const node of document.querySelectorAll(automatic ? content : content + ", body > div")) {
      const rect = node.getBoundingClientRect();
      if (node.matches(content) || (rect.width >= width / 3 && rect.height >= height / 3 &&
          rect.left < width && rect.right > 0 && rect.top < height && rect.bottom > 0)) unlock(node);
    }
    if (fixedTop < 0) scrollTo({ top: -fixedTop, behavior: "instant" });

    // Some mobile sheets leave a document touchmove listener that cancels
    // scrolling. Let vertical swipes reach the browser without reaching that
    // listener. Preserve taps, horizontal galleries, pinching and form controls.
    if (reddit && locked && navigator.maxTouchPoints) {
      globalThis.ttweaksSwipe?.abort();
      const controller = globalThis.ttweaksSwipe = new AbortController();
      const options = { passive: true, capture: true, signal: controller.signal };
      let start;
      addEventListener("touchstart", event => {
        start = event.touches.length === 1 ? event.touches[0] : null;
      }, options);
      addEventListener("touchmove", event => {
        if (!start || event.touches.length !== 1 || !event.cancelable) return;
        const touch = event.touches[0];
        if (Math.abs(touch.clientY - start.clientY) <= Math.abs(touch.clientX - start.clientX)) return;
        if (!event.target.closest("input, textarea, select, video, [contenteditable], " + dialogs)) event.stopPropagation();
      }, options);
      addEventListener("pagehide", () => controller.abort(), { once: true, signal: controller.signal });
      return controller;
    }
  }

  return { reddit, appPrompts, upsells, dialogs, snapshot, shadow, restore };
})();
