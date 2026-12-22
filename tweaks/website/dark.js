if (window === window.top) {
  ttweaks.register("website.dark", startDarkMode).finally(finishStartup);
} else {
  (globalThis.browser ?? chrome).runtime.sendMessage({ type: "website.topHost" }).then(host => {
    if (host) ttweaks.register("website.dark", startDarkMode, host);
  }).catch(console.error);
}

function finishStartup() {
  globalThis.ttweaksDarkReady = true;
  if (globalThis.ttweaksCover) {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== globalThis.ttweaksCover);
    delete globalThis.ttweaksCover;
  }
}

function startDarkMode() {
  finishStartup();
  const marker = "data-ttweaks-tone";
  const skip = "head, script, style, template, noscript, img, picture, video, audio, canvas, " +
    "iframe, embed, object, svg, math, [role=img], [role=graphics-document], input[type=image]";
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  const sheet = new CSSStyleSheet();
  sheet.media.mediaText = "screen and (forced-colors: none)";
  const roots = new WeakSet();
  const listeners = new AbortController();
  let ruleLimit = 512;
  const rules = new Map();
  const palette = new Map();
  const pending = new Set();
  const styleSheets = new WeakMap();
  const styleRoots = new WeakMap();
  const bright = new WeakSet();
  let frame, context;

  // Computed colors are usually sRGB. Convert modern CSS colors such as
  // oklch() to the same space using a single reusable pixel.
  function readColor(value) {
    if (value === "rgba(0, 0, 0, 0)") return null;
    if (palette.has(value)) return palette.get(value);
    let rgba;
    if (value.startsWith("rgb")) {
      rgba = value.match(/[\d.]+/g).map(Number);
    } else {
      if (!context) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        context = canvas.getContext("2d", { willReadFrequently: true });
      }
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      rgba = context.getImageData(0, 0, 1, 1).data;
      rgba = [rgba[0], rgba[1], rgba[2], rgba[3] / 255];
    }
    const [r, g, b, alpha = 1] = rgba;
    if (!alpha) return null;
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const color = { rgb: [r, g, b], light, spread, alpha };
    palette.set(value, color);
    return color;
  }

  // Retain the differences between color channels when shifting a tint.
  function shade({ rgb, light, alpha }, target, strength) {
    const channels = rgb.map((c, i) => Math.round(target[i] + (c - light) * strength));
    return `rgba(${channels.join(",")}, ${alpha})`;
  }

  function ink(color) {
    if (color.spread > 18) {
      // Mix toward white just enough to make dark link and accent colors legible.
      return shade(color, [172, 172, 172], 83 / (255 - color.light));
    }
    return shade(color, color.light < 76 ? [228, 228, 231] : [179, 185, 193], 0.5);
  }

  function recolor(node) {
    const style = getComputedStyle(node);
    // Reading styles after removing a tone can start a transition back to the
    // page's colors. Use its destination, without interrupting other animations.
    const target = {};
    if (style.transitionDuration !== "0s") {
      for (const animation of node.getAnimations()) {
        if (animation.transitionProperty?.endsWith("color") && !animation.effect.pseudoElement) {
          Object.assign(target, animation.effect.getKeyframes().at(-1));
        }
      }
    }
    const bg = readColor(target.backgroundColor ?? style.backgroundColor);
    const textColor = target.color ?? style.color;
    const fg = readColor(textColor);
    const declarations = [];
    let lightSurface = bright.has(node.parentElement || node.getRootNode().host);
    if (bg && bg.alpha >= 0.5) {
      // Leave dark panels and saturated buttons, badges and chart bars alone.
      const change = bg.light > 110 && bg.spread < 100 &&
        node.style.getPropertyPriority("background-color") !== "important";
      if (change) {
        const base = bg.light > 252 ? [24, 26, 27] : bg.light > 224 ? [34, 37, 39] : [47, 51, 55];
        declarations.push("background-color:" + shade(bg, base, 0.52));
      }
      lightSurface = !change && bg.light > 145;
    } else if (node === document.documentElement) {
      declarations.push("background-color:#181a1b");
    }
    // Darken the backdrop behind text without touching image URLs or icons.
    if (style.backgroundImage !== "none" && style.backgroundClip !== "text" &&
        (node === document.documentElement || node.textContent.trim())) {
      declarations.push("background-color:#393d40", "background-blend-mode:multiply");
      lightSurface = false;
    }
    if (lightSurface) {
      bright.add(node);
      // A newly inserted badge can inherit our light text from its parent.
      if (fg) declarations.push("color:" + (fg.light < 128 ? textColor : "#181a1b"));
    } else {
      bright.delete(node);
      if (fg && fg.light < 168) declarations.push("color:" + ink(fg));
    }
    for (const edge of ["Top", "Right", "Bottom", "Left"]) {
      if (style["border" + edge + "Style"] === "none") continue;
      const property = "border" + edge + "Color";
      const border = readColor(target[property] ?? style[property]);
      if (border && border.light > 115 && border.spread < 60) {
        declarations.push("border-" + edge.toLowerCase() + "-color:" + shade(border, [71, 77, 82], 0.5));
      }
    }
    return declarations.length ? declarations.join("!important;") + "!important" : "";
  }

  // Share a rule across elements with the same palette. Leave the site's
  // classes, inline styles and stylesheet rules intact.
  function apply(node, declarations) {
    if (!rules.has(declarations)) {
      const id = String(rules.size);
      // Match class:hover specificity even inside a shadow tree.
      sheet.insertRule(`[${marker}][${marker}="${id}"]{${declarations}}`, rules.size);
      rules.set(declarations, id);
    }
    node.setAttribute(marker, rules.get(declarations));
  }

  function paint(nodes) {
    // Read all original colors before writing any overrides. Interleaving
    // these steps would force a style recalculation for every element.
    for (const node of nodes) node.removeAttribute(marker);
    const colors = nodes.map(recolor);
    palette.clear();
    nodes.forEach((node, i) => {
      if (colors[i]) apply(node, colors[i]);
    });
    // Compact old colors in one pass, keeping enough room for the live page.
    if (rules.size > ruleLimit && document.documentElement) {
      ruleLimit = Infinity;
      rules.clear();
      sheet.replaceSync("");
      pending.clear();
      pending.add(document.documentElement);
      flush();
      ruleLimit = rules.size + 512;
    }
  }

  function collectTree(root, nodes) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, node =>
      node.matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
    for (let node = root; node; node = walker.nextNode()) {
      nodes.push(node);
      if (node.shadowRoot) {
        watch(node.shadowRoot);
        for (const child of node.shadowRoot.children) collectTree(child, nodes);
      }
    }
  }

  function flush() {
    frame = undefined;
    const nodes = [];
    for (const root of pending) {
      if (!root.isConnected || root.closest(skip)) continue;
      let parent = root.parentElement;
      while (parent && !pending.has(parent)) parent = parent.parentElement;
      if (parent) continue;
      collectTree(root, nodes);
    }
    pending.clear();
    paint(nodes);
  }

  function schedule() {
    if (pending.size) frame ??= requestAnimationFrame(flush);
  }

  function refresh() {
    if (document.documentElement) pending.add(document.documentElement);
    schedule();
  }

  // State selectors can change a whole control, including labels and icons.
  // Limit descendant work so entering a layout wrapper never scans the page.
  function interaction(event) {
    if (event instanceof KeyboardEvent) {
      if (!event.repeat && (event.key === " " || event.key === "Enter")) {
        // The browser applies keyboard activation after the key event.
        pending.add(event.target);
        schedule();
      }
      return;
    }
    const path = [];
    for (let node = event.target; node instanceof Element; node = node.parentElement) {
      if (node === document.body || node === document.documentElement) break;
      if (event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) break;
      if (!node.closest(skip)) path.push(node);
    }
    if (!path.length) return;
    const nodes = new Set(path.reverse());
    for (const root of path) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, node =>
        node.matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
      const children = [];
      while (children.length <= 64 && walker.nextNode()) children.push(walker.currentNode);
      if (children.length <= 64) {
        children.forEach(node => nodes.add(node));
        break;
      }
    }
    paint([...nodes]);
  }

  // A new tooltip can bring along several temporary stylesheets. Revisit
  // elements matched by the old and new rules instead of the entire page.
  function styleChanged(style) {
    const old = styleSheets.get(style);
    styleSheets.set(style, style.sheet);
    if (style.isConnected) styleRoots.set(style, style.getRootNode());
    if (pending.has(document.documentElement)) return;

    const selectors = new Set();
    function collect(list) {
      for (const rule of list) {
        if (rule.selectorText) selectors.add(rule.selectorText);
        else if (rule.cssRules) collect(rule.cssRules);
      }
    }
    try {
      if (old) collect(old.cssRules);
      if (style.sheet) collect(style.sheet.cssRules);
      if (!selectors.size) return;
      (styleRoots.get(style) || document).querySelectorAll([...selectors].join(",")).forEach(node => pending.add(node));
    } catch {
      // Some stylesheet selectors (e.g. namespace prefixes) aren't valid DOM queries.
      refresh();
    }
  }

  function loaded(event) {
    if (event.target.matches?.('link[rel~="stylesheet"]')) refresh();
  }
  const observer = new MutationObserver(records => {
    const styles = new Set();
    let inserted = false;
    for (const { type, target, addedNodes, removedNodes } of records) {
      if (target.nodeName === "STYLE") styles.add(target);
      else if (target.parentElement?.matches("style")) styles.add(target.parentElement);
      else if (type === "attributes") pending.add(target);
      else {
        for (const node of addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.matches("style")) styles.add(node);
          else {
            inserted = true;
            pending.add(node);
          }
        }
        for (const node of removedNodes) {
          if (node.matches?.("style")) styles.add(node);
          else if (node.matches?.("link[rel~=stylesheet]")) refresh();
        }
      }
    }
    styles.forEach(styleChanged);
    // Previews can mount inside an animation frame. Waiting for the next one
    // would paint the light card once before applying its dark colors.
    if (inserted && (document.readyState === "loading" || !pending.has(document.documentElement))) {
      cancelAnimationFrame(frame);
      flush();
    } else {
      schedule();
    }
  });
  function watch(root) {
    if (roots.has(root)) return;
    roots.add(root);
    root.adoptedStyleSheets.push(sheet);
    observer.observe(root, {
      subtree: true, childList: true, characterData: true,
      attributeFilter: ["class", "style", "dark", "data-theme", "data-color-mode"]
    });
    for (const style of root.querySelectorAll("style")) {
      styleSheets.set(style, style.sheet);
      styleRoots.set(style, root);
    }
    for (const type of ["mouseover", "mouseout", "focusin", "focusout", "mousedown", "mouseup", "keydown", "keyup"]) {
      root.addEventListener(type, interaction, { capture: true, signal: listeners.signal });
    }
  }

  function restore(root) {
    root.adoptedStyleSheets = root.adoptedStyleSheets.filter(other => other !== sheet);
    for (const node of root.querySelectorAll("*")) {
      node.removeAttribute(marker);
      if (node.shadowRoot && roots.has(node.shadowRoot)) restore(node.shadowRoot);
    }
  }

  watch(document);
  document.addEventListener("load", loaded, { capture: true, signal: listeners.signal });
  scheme.addEventListener("change", refresh, { signal: listeners.signal });
  // Start as soon as storage resolves, before the first scheduled frame.
  if (document.documentElement) {
    pending.add(document.documentElement);
    flush();
  }
  return () => {
    observer.disconnect();
    listeners.abort();
    cancelAnimationFrame(frame);
    sheet.replaceSync("");
    restore(document);
  };
}
