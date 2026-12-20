ttweaks.register("youtube.related", options => watchRelated(options, false));
ttweaks.register("youtube.none", options => watchRelated(options, true));

function watchRelated({ initial }, usePill) {
  const RELATED_SELECTOR = "ytd-watch-flexy #related";
  const BUTTON_CLASS = "ytrc-toggle";
  const COLLAPSED_CLASS = "ytrc-collapsed";

  let currentVideo = null;
  let expanded = false;
  let frame = null;

  const chipSelector = "yt-chip-cloud-chip-renderer, yt-chip-view-model, chip-view-model, .ytChipShapeChip, [role=tab]";
  let pill, row, bar;
  const path = new Set();

  function clearPath() {
    for (const node of path) node.classList.remove("ytrc-path", "ytrc-bar");
    path.clear();
  }

  function selectFilter(event) {
    if (!event.target.closest(chipSelector)) return;
    expanded = true;
    clearPath();
    pill.setAttribute("aria-pressed", "false");
    // Let YouTube handle the filter, even if All was already selected.
  }

  function restore() {
    if (usePill) {
      clearPath();
      row?.removeEventListener("click", selectFilter, true);
      pill?.remove();
      pill = row = bar = null;
      return;
    }
    document.querySelectorAll(`.${BUTTON_CLASS}`).forEach(button => button.remove());
    document.querySelectorAll(`.${COLLAPSED_CLASS}`).forEach(el => el.classList.remove(COLLAPSED_CLASS));
  }

  function videoId() {
    if (location.pathname !== "/watch") return null;
    return new URL(location.href).searchParams.get("v");
  }

  function setButtonState(related, button) {
    related.classList.toggle(COLLAPSED_CLASS, !expanded);
    const label = expanded
      ? "Hide related videos"
      : "Show related videos";
    if (button.textContent !== label) button.textContent = label;

    const ariaExpanded = String(expanded);
    if (button.getAttribute("aria-expanded") !== ariaExpanded) {
      button.setAttribute("aria-expanded", ariaExpanded);
    }
  }

  function updatePill(related) {
    const nextBar = related?.querySelector(
      "yt-related-chip-cloud-renderer, ytd-feed-filter-chip-bar-renderer, yt-chip-cloud-renderer, yt-chip-cloud-view-model, #chips"
    );
    const first = nextBar?.querySelector(chipSelector);
    if (!first) return restore();

    if (row !== first.parentElement || bar !== nextBar) {
      restore();
      row = first.parentElement;
      bar = nextBar;
      pill = document.createElement("button");
      pill.type = "button";
      pill.className = "ytrc-none";
      pill.textContent = "None";
      pill.addEventListener("click", () => {
        expanded = false;
        updatePill(related);
      });
      row.addEventListener("click", selectFilter, true);
    }
    if (pill.nextElementSibling !== first) first.before(pill);
    pill.setAttribute("aria-pressed", String(!expanded));
    if (expanded) return;

    // Only hide siblings between the filter bar and #related. YouTube
    // sometimes nests the row inside a list header or replaces that list.
    if (!path.has(related) || [...path].some(node => !node.contains(bar))) {
      clearPath();
      for (let node = bar; node; node = node.parentElement) {
        path.add(node);
        node.classList.add("ytrc-path");
        if (node === related) break;
      }
      bar.classList.add("ytrc-bar");
    }
  }

  function addToggle() {
    frame = null;

    const nextVideo = videoId();
    if (!nextVideo) {
      if (currentVideo) restore();
      currentVideo = null;
      expanded = false;
      return;
    }

    if (nextVideo !== currentVideo) {
      restore();
      currentVideo = nextVideo;
      expanded = initial === "expanded";
    }

    const related = document.querySelector(RELATED_SELECTOR);
    if (usePill) return updatePill(related);
    if (!related) return;

    let button = related.querySelector(`:scope > .${BUTTON_CLASS}`);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = BUTTON_CLASS;
      button.setAttribute("aria-controls", "related");
      button.addEventListener("click", () => {
        expanded = !expanded;
        setButtonState(related, button);
      });
      related.prepend(button);
    }

    setButtonState(related, button);
  }

  function schedule() {
    if (frame === null) frame = requestAnimationFrame(addToggle);
  }

  // YouTube is a single-page app and may replace #related after navigation or
  // while recommendations load, so keep the enhancement attached.
  const observer = new MutationObserver(schedule);
  observer.observe(document, {
    childList: true,
    subtree: true
  });

  window.addEventListener("yt-navigate-finish", schedule);
  window.addEventListener("popstate", schedule);
  schedule();

  return () => {
    observer.disconnect();
    window.removeEventListener("yt-navigate-finish", schedule);
    window.removeEventListener("popstate", schedule);
    if (frame !== null) cancelAnimationFrame(frame);
    restore();
  };
}
