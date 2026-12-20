// The outer button gates the entire sidebar. None gates only the results.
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
  let video, root, bar, frame, open, noneSelected;
  const button = makeButton("toggle", "", () => {
    open = !open;
    if (!open && filter) noneSelected = true;
    render();
  });
  const none = makeButton("none", "None", () => selectNone(true));
  button.setAttribute("aria-controls", "related");

  function makeButton(name, label, click) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "ytrc-" + name;
    node.textContent = label;
    node.addEventListener("click", click);
    return node;
  }

  function selectNone(selected) {
    noneSelected = selected;
    render();
  }

  function render() {
    // Leave results accessible if YouTube provides no native filter row.
    root.classList.toggle("ytrc-closed", !open);
    root.classList.toggle("ytrc-collapsed", Boolean(bar && noneSelected));
    const label = open ? "Hide related videos" : "Show related videos";
    if (button.textContent !== label) button.textContent = label;
    button.setAttribute("aria-expanded", String(open));
    none.setAttribute("aria-pressed", String(noneSelected));
  }

  function nativeClick(event) {
    if (!none.contains(event.target) && event.target.closest(chips)) selectNone(false);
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
    root?.classList.remove("ytrc-closed", "ytrc-collapsed");
    setBar(null);
    button.remove();
    none.remove();
    root = null;
  }

  function placeFilter() {
    for (const candidate of root.querySelectorAll(bars)) {
      if (candidate.closest("[hidden]")) continue;
      const first = candidate.querySelector(chips);
      if (!first || first.closest("[hidden]")) continue;
      setBar(candidate);
      if (none.nextElementSibling !== first) first.before(none);
      return;
    }
    setBar(null);
    none.remove();
  }

  function update() {
    frame = null;
    const next = location.pathname === "/watch" && new URLSearchParams(location.search).get("v");
    const changed = video !== next;
    if (changed) {
      video = next;
      open = !toggle || toggle.initial === "expanded";
      noneSelected = Boolean(filter && (!open || filter.initial === "collapsed"));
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
    const previousBar = bar;
    if (filter) placeFilter();
    if (toggle && root.firstElementChild !== button) root.prepend(button);
    if (changed || replaced || previousBar !== bar) render();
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
