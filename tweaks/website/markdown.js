(() => {
  // Build an inert copy so resolving links can't change the live page or load images.
  const doc = document.implementation.createHTMLDocument();
  const skip = "script, style, noscript, template, iframe, svg, canvas, input, textarea, select, button, [hidden], [aria-hidden=true]";
  function copyChildren(source, target) {
    for (const node of source.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        target.append(node.data);
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches(skip)) continue;
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const copy = doc.importNode(node, false);
      const attr = node.matches("a[href]") ? "href" : node.matches("img[src]") ? "src" : null;
      if (attr) {
        const url = URL.parse(node.getAttribute(attr), node.baseURI);
        if (url && ["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) {
          copy.setAttribute(attr, url.href);
        } else {
          copy.removeAttribute(attr);
        }
      }
      target.append(copy);
      copyChildren(node, copy);
    }
  }
  copyChildren(document.body, doc.body);
  const converter = new TurndownService({
    headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-"
  });
  return converter.turndown(doc.body);
})();
