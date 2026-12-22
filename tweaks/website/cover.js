// Registered only for enabled sites. Removed before sampling the page palette.
if (!globalThis.ttweaksDarkReady) {
  const cover = new CSSStyleSheet();
  cover.replaceSync(`@media screen and (forced-colors: none) {
    html, body { background-color: #181a1b !important; color: #e4e4e7 !important; }
  }`);
  globalThis.ttweaksCover = cover;
  document.adoptedStyleSheets.push(cover);
}
