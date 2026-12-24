// All toolbar rendering stays local. Bundled files are the sites' published
// favicons. A custom icon is requested only when saving an icon-only button.
const siteIcons = (() => {
  const files = new Map([
    ["web.archive.org", "web.archive.org.ico"], ["archive.ph", "archive.ph.ico"],
    ["old.reddit.com", "old.reddit.com.ico"], ["shitter.privacy2026.st", "shitter.privacy2026.st.png"],
    ["translate.google.com", "translate.google.com.ico"], ["translate.kagi.com", "translate.kagi.com.png"],
    ["www.youtube.com", "www.youtube.com.png"], ["github.dev", "github.dev.ico"],
    ["maps.apple.com", "maps.apple.com.png"], ["www.google.com", "www.google.com.ico"]
  ]);

  // Single-color paths share the toolbar's current theme and stroke style.
  const outlines = new Map([
    ["old.reddit.com.ico", "M12 8l2-5 4 1 M22 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M5 10C1 7 0 13 3 14 M19 10c4-3 5 3 2 4 M21 14.5a9 6.5 0 1 1-18 0 9 6.5 0 1 1 18 0 M8 13h.5m7 0h.5 M9 17q3 2 6 0"],
    ["shitter.privacy2026.st.png", "M6 20a3.5 3.5 0 0 1-1-7 3.5 3.5 0 0 1 3-5c0-2 4-2 3-6q6 1 5 6a3.5 3.5 0 0 1 3 5 3.5 3.5 0 0 1-1 7Z M9 12h.1m5.8 0h.1 M10 16q2 2 4 0"],
    ["maps.apple.com.png", "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v4m6 10v4 M7 12l10-4-4 9-1.5-4z"],
    ["archive.ph.ico", "M3 4h18v5H3z M5 9v11h14V9 M10 13h4"],
    ["translate.kagi.com.png", "M3 3v12m8-12-8 8m3-3 5 7 M13 21l4.5-12L22 21m-7-4h5"],
    ["translate.google.com.ico", "M2 6h12M8 3v3m3 0q-1 8-9 12M5 10l6 6m1 5 5-12 5 12m-8-4h6"],
    ["web.archive.org.ico", "M2 9l10-6 10 6H2z M5 12v6m5-6v6m4-6v6m5-6v6M3 21h18"],
    ["www.youtube.com.png", "M6 5h12q4 0 4 4v6q0 4-4 4H6q-4 0-4-4V9q0-4 4-4z M10 9l5 3-5 3z"],
    ["github.dev.ico", "M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"],
    ["google-maps.png", "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0"],
    ["www.google.com.ico", "M19 6a9 9 0 1 0 2 6h-8"]
  ]);

  function outline(path) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("site-outline");
    const shape = document.createElementNS(svg.namespaceURI, "path");
    shape.setAttribute("d", path);
    svg.append(shape);
    return svg;
  }

  function source(rule, cache) {
    const origin = openIn.templateOrigin(rule.template);
    const file = rule.convert === "toGoogle" ? "google-maps.png" :
      rule.convert === "toApple" ? files.get("maps.apple.com") : origin && files.get(new URL(origin).hostname);
    if (file) return (globalThis.browser ?? chrome).runtime.getURL("settings/icons/sites/" + file);
    const data = cache[origin];
    return data?.startsWith("data:image/png;base64,") ? data : null;
  }

  function render(element, rule, cache, monochrome = false) {
    const name = "Open in " + rule.name;
    element.classList.toggle("icon-only", !!rule.iconOnly);
    element.setAttribute("aria-label", name);
    element.title = name;
    if (!rule.iconOnly) {
      element.textContent = name;
      return;
    }
    const fallback = () => { element.textContent = Array.from(rule.name.trim())[0]?.toUpperCase() || "?"; };
    const src = source(rule, cache);
    if (!src) return fallback();
    const path = monochrome && outlines.get(src.split("/").pop());
    if (path) {
      element.replaceChildren(outline(path));
      return;
    }
    const image = new Image(22, 22);
    image.classList.toggle("monochrome", monochrome);
    image.alt = "";
    image.addEventListener("error", () => {
      if (image.parentNode === element) fallback();
    }, { once: true });
    image.src = src;
    element.replaceChildren(image);
  }

  async function readIcon(response) {
    // Content-Length may be missing or describe the compressed response.
    const limit = 256 * 1024;
    if (!response.ok || !response.body || Number(response.headers.get("Content-Length")) > limit) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return size && new Blob(chunks, { type: response.headers.get("Content-Type") || "image/x-icon" });
  }

  async function download(origin) {
    let objectURL;
    try {
      const response = await fetch(origin + "/favicon.ico", {
        credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
      const blob = await readIcon(response);
      if (!blob) return null;
      // Keep a small raster copy regardless of the site's original format.
      const image = new Image();
      objectURL = URL.createObjectURL(blob);
      image.src = objectURL;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 44;
      canvas.getContext("2d").drawImage(image, 0, 0, 44, 44);
      return canvas.toDataURL();
    } catch {
      return null;
    } finally {
      if (objectURL) URL.revokeObjectURL(objectURL);
    }
  }

  return { render, source, download };
})();
