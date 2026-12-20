// Both controls operate on the same list. Use one observer and one visibility
// state so neither control can leave the other hidden or out of sync.
{
  let toggleOptions, filterOptions, stop;
  function configure() {
    stop?.();
    stop = toggleOptions || filterOptions
      ? watchRelated(toggleOptions, filterOptions)
      : undefined;
  }
  ttweaks.observe("youtube.related", options => {
    toggleOptions = options.enabled ? options : null;
    configure();
  }).catch(console.error);
  ttweaks.observe("youtube.none", options => {
    filterOptions = options.enabled ? options : null;
    configure();
  }).catch(console.error);
}

function watchRelated(toggle, filter) {
  const bars = [
    "yt-related-chip-cloud-renderer", "ytd-related-chip-cloud-renderer", "ytd-feed-filter-chip-bar-renderer",
    "yt-chip-cloud-renderer", "yt-chip-cloud-view-model", "yt-chip-bar-view-model",
    "chip-bar-view-model", ".ytChipBarViewModelHost", ".ytChipBarViewModelChipBar", "#chips"
  ].join(",");
  const chips = [
    "yt-chip-cloud-chip-renderer", "yt-chip-view-model", "chip-view-model",
    ".ytChipViewModelHost", ".ytChipShapeChip", "[role=tab]", "[role=option]"
  ].join(",");
  let video, root, bar, frame, expanded;
  const button = makeButton("toggle", "", () => show(!expanded));
  const none = makeButton("none", "None", () => show(false));
  const all = makeButton("all", "All", () => show(true));
  const fallback = document.createElement("div");
  fallback.className = "ytrc-fallback";
  fallback.append(all);
  button.setAttribute("aria-controls", "related");

  function makeButton(name, label, click) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "ytrc-" + name;
    node.textContent = label;
    node.addEventListener("click", click);
    return node;
  }

  function show(value) {
    expanded = value;
    root.classList.toggle("ytrc-collapsed", !expanded);
    const label = expanded ? "Hide related videos" : "Show related videos";
    if (button.textContent !== label) button.textContent = label;
    button.setAttribute("aria-expanded", String(expanded));
    none.setAttribute("aria-pressed", String(!expanded));
    all.setAttribute("aria-pressed", String(expanded));
  }

  function nativeClick(event) {
    if (!none.contains(event.target) && event.target.closest(chips)) show(true);
  }

  function setBar(next) {
    if (bar === next) return;
    bar?.classList.remove("ytrc-bar");
    bar?.removeEventListener("click", nativeClick, true);
    bar = next;
    bar?.classList.add("ytrc-bar");
    bar?.addEventListener("click", nativeClick, true);
  }

  function detach() {
    root?.classList.remove("ytrc-collapsed");
    setBar(null);
    button.remove();
    none.remove();
    fallback.remove();
    root = null;
  }

  function placeFilter() {
    for (const candidate of root.querySelectorAll(bars)) {
      if (candidate.closest("[hidden]")) continue;
      const first = candidate.querySelector(chips);
      if (!first) continue;
      setBar(candidate);
      if (none.nextElementSibling !== first) first.before(none);
      fallback.remove();
      return;
    }
    // Some watch pages omit chips entirely or populate them asynchronously.
    setBar(fallback);
    if (none.parentNode !== fallback) fallback.prepend(none);
    if (fallback.parentNode !== root) root.prepend(fallback);
  }

  function update() {
    frame = null;
    const next = location.pathname === "/watch" && new URLSearchParams(location.search).get("v");
    const changed = video !== next;
    if (changed) {
      video = next;
      expanded = (filter || toggle).initial === "expanded";
    }
    const active = next && [...document.querySelectorAll("ytd-watch-flexy #related")]
      .find(node => node.offsetWidth && !node.closest("[hidden]"));
    if (!active) {
      if (root) detach();
      return;
    }
    const replaced = active !== root;
    if (replaced) {
      detach();
      root = active;
    }
    if (filter) placeFilter();
    if (toggle && root.firstElementChild !== button) root.prepend(button);
    if (changed || replaced) show(expanded);
  }

  function schedule() {
    if (frame == null) frame = requestAnimationFrame(update);
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document, {childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"]});
  const events = ["yt-navigate-finish", "popstate", "resize"];
  for (const event of events) window.addEventListener(event, schedule);
  schedule();
  return () => {
    observer.disconnect();
    for (const event of events) window.removeEventListener(event, schedule);
    if (frame != null) cancelAnimationFrame(frame);
    detach();
  };
}
