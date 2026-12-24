// All toolbar rendering stays local. Bundled files are the sites' published
// favicons. A custom icon is requested only when saving an icon-only button.
const siteIcons = (() => {
  const files = new Map([
    ["web.archive.org", "web.archive.org.ico"], ["archive.ph", "archive.ph.ico"],
    ["old.reddit.com", "old.reddit.com.png"], ["shitter.privacy2026.st", "shitter.privacy2026.st.png"],
    ["translate.google.com", "translate.google.com.ico"], ["translate.kagi.com", "translate.kagi.com.png"],
    ["www.youtube.com", "www.youtube.com.png"], ["github.dev", "github.dev.ico"],
    ["maps.apple.com", "maps.apple.com.png"], ["www.google.com", "www.google.com.ico"]
  ]);

  function source(rule, cache) {
    const origin = openIn.templateOrigin(rule.template);
    const file = rule.convert === "toGoogle" ? "google-maps.png" :
      rule.convert === "toApple" ? files.get("maps.apple.com") : origin && files.get(new URL(origin).hostname);
    if (file) return (globalThis.browser ?? chrome).runtime.getURL("settings/icons/sites/" + file);
    const data = cache[origin];
    return data?.startsWith("data:image/png;base64,") ? data : null;
  }

  function render(element, rule, cache) {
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
    const image = new Image(22, 22);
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
