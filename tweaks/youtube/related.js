ttweaks.register("youtube.related", watchRelated);

function watchRelated({ mode, initial, hideBell }) {
  const toggle = mode !== "pill";
  const filter = mode !== "toggle";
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
    render();
  });
  const none = makeButton("none", "None", () => selectNone(true));
  const fallback = document.createElement("div");
  fallback.className = "ytrc-fallback";
  const related = makeButton("related", "Related", () => selectNone(false));
  fallback.append(related);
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
    if (hideBell && video) {
      document.documentElement.classList.toggle("ytrc-hide-bell", !open);
      document.documentElement.classList.toggle("ytrc-hide-badge", noneSelected);
      ttweaks.setNotificationsHidden(!open || noneSelected);
    }
    root.classList.toggle("ytrc-closed", !open);
    root.classList.toggle("ytrc-collapsed", Boolean(bar && noneSelected));
    const label = open ? "Hide related videos" : "Show related videos";
    if (button.textContent !== label) button.textContent = label;
    button.setAttribute("aria-expanded", String(open));
    related.setAttribute("aria-pressed", String(!noneSelected));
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

  function restoreBell() {
    ttweaks.setNotificationsHidden(false);
    document.documentElement.classList.remove("ytrc-hide-bell", "ytrc-hide-badge");
  }

  function detach() {
    restoreBell();
    root?.classList.remove("ytrc-closed", "ytrc-collapsed");
    setBar(null);
    fallback.remove();
    button.remove();
    none.remove();
    root = null;
  }

  function placeFilter() {
    for (const candidate of root.querySelectorAll(bars)) {
      if (candidate.closest("[hidden]")) continue;
      const first = candidate.querySelector(chips);
      if (!first || first.closest("[hidden]")) continue;
      fallback.remove();
      setBar(candidate);
      if (none.nextElementSibling !== first) first.before(none);
      return;
    }
    setBar(fallback);
    if (none.nextElementSibling !== related) related.before(none);
    const results = root.querySelector("ytd-watch-next-secondary-results-renderer #items") || root;
    const first = results.firstElementChild === button ? button.nextElementSibling : results.firstElementChild;
    if (first !== fallback) results.insertBefore(fallback, first);
  }

  function update() {
    frame = null;
    const next = location.pathname === "/watch" && new URLSearchParams(location.search).get("v");
    // YouTube changes the URL before hiding the outgoing watch page.
    if (!next) {
      if (video) restoreBell();
      video = null;
      if (root && (!root.offsetWidth || root.closest("[hidden]"))) detach();
      return;
    }
    const changed = video !== next;
    if (changed) {
      video = next;
      open = !toggle || initial === "expanded";
      noneSelected = filter && initial === "collapsed";
    }
    const active = [...document.querySelectorAll("ytd-watch-flexy #related")]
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
