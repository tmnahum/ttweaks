// All toolbar rendering stays local. Bundled files are the sites' published
// favicons. A custom icon is requested only when saving an icon-only button.
const siteIcons = (() => {
  const files = new Map([
    ["genius.com", "genius.com.png"],
    ["web.archive.org", "web.archive.org.ico"], ["archive.ph", "archive.ph.ico"],
    ["old.reddit.com", "old.reddit.com.ico"], ["shitter.privacy2026.st", "shitter.privacy2026.st.png"],
    ["translate.google.com", "translate.google.com.ico"], ["translate.kagi.com", "translate.kagi.com.png"],
    ["www.youtube.com", "www.youtube.com.png"], ["github.dev", "github.dev.ico"],
    ["maps.apple.com", "maps.apple.com.png"], ["www.google.com", "www.google.com.ico"]
  ]);

  // Single-color paths share the toolbar's current theme and stroke style.
  const outlines = new Map([
    ["yandex.svg", "M16 21V3h-4a5 5 0 0 0 0 10h4m-5 0-5 8"],
    ["kagi.svg", "M5 3v18M18 3 5 15m6-5 8 11"],
    ["brave.svg", "M3 6l3-3 3 1h6l3-1 3 3-2 11-7 5-7-5zM7 9l3 1-1 4 3 2 3-2-1-4 3-1"],
    ["bing.svg", "M6 3l4 2v12l8-5-5-2-1-4 7 4v6l-9 5-4-3z"],
    ["duckduckgo.svg", "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 18l1-5a4 4 0 1 1 5-4l4 1-5 3 1 5M12 9h.1"],
    ["redlib.svg", "M4 10h16v10H4z M9 10l3-7 6 2 M8 14h1m6 0h1m-7 3h6"],
    ["invidious.svg", "M3 5h18v14H3z M10 9l5 3-5 3z"],
    ["genius.com.png", "M4 3h2.5v3A8 8 0 0 0 4 15Q-2 10 4 3ZM11.5 3H14q1.3 1.5 1.6 3.6h-1.2v2a2.8 2.8 0 0 1-5.6 0 3 3 0 0 0 2.7-3ZM19 3A11 11 0 0 1 3 18.5 12.5 12.5 0 0 0 19 3Z"],
    ["substack.svg", "M4 3h16M4 7h16M4 11h16v10l-8-5-8 5z"],
    ["wappalyzer.svg", "M2 5l5 14 5-11 5 11 5-14"],
    ["virustotal.svg", "M4 4h16v16H4l8-8z"],
    ["spotify.svg", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M6 9q6-2 12 1M7 12q5-2 10 1M8 15q4-1 8 1"],
    ["soundcloud.svg", "M2 13v3m3-6v7m3-9v9m3-10a6 6 0 0 1 9 5 3 3 0 0 1 0 6h-9z"],
    ["apple-music.svg", "M9 17V6l11-3v12M9 10l11-3M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0m11-2a3 3 0 1 1-6 0 3 3 0 1 1 6 0"],
    ["youtube-music.svg", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M10 8l6 4-6 4z"],
    ["deezer.svg", "M3 10v4m3-7v10m3-12v14m3-9v11m3-16v14m3-12v10m3-7v4"],
    ["tidal.svg", "M2 9l3-3 3 3-3 3zM9 9l3-3 3 3-3 3zM16 9l3-3 3 3-3 3zM9 16l3-3 3 3-3 3z"],
    ["amazon-music.svg", "M3 17q9 7 18 0m-4-1 4 1-1 4M14 11V3l5 2M14 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0"],
    ["bandcamp.svg", "M2 18 9 6h13l-7 12z"],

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

  function outline(path, solid) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("site-outline");
    const shape = document.createElementNS(svg.namespaceURI, "path");
    shape.setAttribute("d", path);
    if (solid) {
      shape.setAttribute("fill", "currentColor");
      shape.setAttribute("stroke", "none");
    }
    svg.append(shape);
    return svg;
  }

  const symbols = new Map([
    ["translate.yandex.com", "yandex"],
    ["kagi.com", "kagi"],
    ["search.brave.com", "brave"],
    ["www.bing.com", "bing"],
    ["duckduckgo.com", "duckduckgo"],
    ["workspace.wappalyzer.com", "wappalyzer"],
    ["www.virustotal.com", "virustotal"], ["open.spotify.com", "spotify"],
    ["soundcloud.com", "soundcloud"], ["music.apple.com", "apple-music"], ["music.youtube.com", "youtube-music"],
    ["deezer.com", "deezer"], ["tidal.com", "tidal"], ["music.amazon.com", "amazon-music"], ["bandcamp.com", "bandcamp"]
  ]);
  for (const [host, symbol] of symbols) files.set(host, symbol + ".svg");
  files.set("youtube.com", "www.youtube.com.png");
  for (const [name, hosts] of Object.entries(openIn.instances)) {
    for (const host of hosts) files.set(host, files.get(name) || name.toLowerCase() + ".svg");
  }

  function source(rule, cache) {
    if (rule.convert === "publication") return (globalThis.browser ?? chrome).runtime.getURL("settings/icons/sites/substack.svg");
    const origin = openIn.templateOrigin(rule.template);
    const file = rule.convert === "toGoogle" ? "google-maps.png" :
      rule.convert === "toApple" ? files.get("maps.apple.com") : origin && files.get(new URL(origin).hostname);
    if (file) return (globalThis.browser ?? chrome).runtime.getURL("settings/icons/sites/" + file);
    const data = cache[origin];
    return data?.startsWith("data:image/png;base64,") ? data : null;
  }

  function render(element, rule, cache, monochrome = false) {
    if (rule === openIn.markdownButton) {
      element.classList.add("icon-only");
      element.title = rule.name;
      element.setAttribute("aria-label", rule.name);
      element.replaceChildren(outline("M3 5h18q2 0 2 2v10q0 2-2 2H3q-2 0-2-2V7q0-2 2-2ZM5 15V9l3 4 3-4v6m6-6v6m-2-2 2 2 2-2"));
      return;
    }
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
    const file = src.split("/").pop();
    const path = monochrome && outlines.get(file);
    if (path) {
      element.replaceChildren(outline(path, file === "genius.com.png"));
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
