ttweaks.register("youtube.related", ({ initial }) => {
  const RELATED_SELECTOR = "ytd-watch-flexy #related";
  const BUTTON_CLASS = "ytrc-toggle";
  const COLLAPSED_CLASS = "ytrc-collapsed";

  let currentVideo = null;
  let expanded = false;
  let frame = null;

  function restore() {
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
      currentVideo = nextVideo;
      expanded = initial === "expanded";
    }

    const related = document.querySelector(RELATED_SELECTOR);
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
});
