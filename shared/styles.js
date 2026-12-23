// This also runs in the dynamically registered document-start cover, which
// can load before or after the ordinary content scripts.
globalThis.TweakStyleSheet ??= class {
  constructor(media = "") {
    this.sheet = new CSSStyleSheet({ media });
    this.media = media;
    this.nodes = new Set();
    this.byRoot = new WeakMap();
  }

  get length() {
    return this.sheet.cssRules.length;
  }

  attach(root) {
    if (typeof root.adoptedStyleSheets?.push === "function") {
      root.adoptedStyleSheets.push(this.sheet);
      return;
    }
    // Older Firefox Xray wrappers cannot read the page's adoptedStyleSheets.
    // Replacing that array would discard the site's sheets. Give each root
    // its own style element and keep only weak references to detached trees.
    if (root === document && !document.documentElement) {
      this.startup = new MutationObserver(() => {
        if (document.documentElement) {
          this.startup.disconnect();
          this.attach(document);
        }
      });
      this.startup.observe(document, { childList: true });
      return;
    }
    const node = document.createElement("style");
    node.media = this.media;
    node.textContent = this.text();
    (root === document ? document.head || document.documentElement : root).append(node);
    const ref = new WeakRef(node);
    this.nodes.add(ref);
    this.byRoot.set(root, ref);
  }

  detach(root) {
    if (root === document) this.startup?.disconnect();
    const ref = this.byRoot.get(root);
    if (ref) {
      ref.deref()?.remove();
      this.nodes.delete(ref);
      this.byRoot.delete(root);
    } else if (typeof root.adoptedStyleSheets?.filter === "function") {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(sheet => sheet !== this.sheet);
    }
  }

  *liveNodes() {
    for (const ref of this.nodes) {
      const node = ref.deref();
      if (node) yield node;
      else this.nodes.delete(ref);
    }
  }

  text() {
    return Array.from(this.sheet.cssRules, rule => rule.cssText).join("\n");
  }

  insertRule(rule) {
    this.sheet.insertRule(rule, this.length);
    for (const { sheet } of this.liveNodes()) {
      if (sheet) sheet.insertRule(rule, sheet.cssRules.length);
    }
  }

  replaceSync(css) {
    this.sheet.replaceSync(css);
    if (!this.nodes.size) return;
    const text = this.text();
    for (const node of this.liveNodes()) node.textContent = text;
  }
};
