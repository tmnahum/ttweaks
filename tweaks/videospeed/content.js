const videoContent = (() => {
  const youtube = /(^|\.)youtube(?:-nocookie)?\.com$/.test(location.hostname);
  const playerSelector = ".html5-video-player, #movie_player";
  const streamPlayer = ".video-js, video-js, media-player, [data-media-player]";
  const labels = { video: "Regular videos", shorts: "Shorts", music: "Music videos", live: "Livestreams" };

  function typeOf(video) {
    if (!youtube || video.tagName !== "VIDEO") {
      if (video.duration === Infinity) return "live";
      // Video.js and Vidstack also mark their players when a live DVR
      // exposes a finite timeline. Ignore unrelated page-wide live labels.
      const player = video.closest(streamPlayer);
      return player?.matches('.vjs-live, [data-live]:not([data-live="false"])') ? "live" : "video";
    }

    // YouTube's DVR can have a finite duration far beyond the live edge.
    const player = video.closest(playerSelector);
    const live = video.duration === Infinity || player?.querySelector(".ytp-time-display.ytp-live, .ytp-live-badge-is-livehead");
    const fallback = live ? "live" : location.pathname.startsWith("/shorts/") ? "shorts" : "video";
    let type;
    const receive = event => { type = event.detail; };
    video.addEventListener("ttweaks-videospeed-type", receive, { once: true });
    video.dispatchEvent(new CustomEvent("ttweaks-videospeed-query", { composed: true, detail: fallback }));
    video.removeEventListener("ttweaks-videospeed-type", receive);
    // The page can send arbitrary events. Only accept known storage suffixes.
    return typeof type === "string" && Object.hasOwn(labels, type) ? type : fallback;
  }

  function liveButton(video) {
    const badge = youtube && video.closest(playerSelector)?.querySelector("button.ytp-live-badge");
    return badge && !badge.disabled && !badge.classList.contains("ytp-live-badge-is-livehead") ? badge : null;
  }

  // A shortcut should not change a hidden watch player behind a Short, or
  // let a preloaded reel overwrite the active player's chosen speed.
  function activePlayer(videos) {
    const visible = videos.filter(video => !video.closest("[hidden]") && video.getClientRects().length);
    return visible.find(video => video.closest("ytd-reel-video-renderer[is-active]")) ??
      visible.find(video => !video.paused && !video.ended) ??
      visible.find(video => video.closest("#movie_player")) ?? visible[0] ??
      videos.find(video => !video.paused && !video.ended);
  }

  function observe(video, refresh, options) {
    for (const type of ["loadedmetadata", "durationchange", "playing", "emptied"]) {
      video.addEventListener(type, refresh, options);
    }
    if (!youtube || video.tagName !== "VIDEO") {
      const player = video.closest(streamPlayer);
      if (player) {
        const observer = new MutationObserver(() => refresh());
        observer.observe(player, { attributeFilter: ["class", "data-live"] });
        options.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
      }
      return;
    }
    for (const type of ["yt-navigate-finish", "yt-page-data-updated", "yt-player-updated", "popstate"]) {
      window.addEventListener(type, refresh, { ...options, capture: true });
    }

    // The Live button can appear after playback has started. Ignore clock
    // ticks, progress bars and unrelated UI changes within the player.
    const controls = ".ytp-time-display, .ytp-live-badge";
    const metadata = 'meta[itemprop="genre"], meta[itemprop="identifier"]';
    const relevant = controls + ", " + metadata;
    const changed = node => node.nodeType === 1 && (node.matches(relevant) || node.querySelector(relevant));
    const observer = new MutationObserver(changes => {
      if (changes.some(change => change.type === "attributes" ? change.target.matches(relevant)
        : [...change.addedNodes, ...change.removedNodes].some(changed))) refresh();
    });
    const player = video.closest(playerSelector);
    if (player) observer.observe(player, { childList: true, subtree: true, attributeFilter: ["class"] });
    for (const root of [document.head, document.getElementById("watch7-content")]) {
      if (root) observer.observe(root, { childList: true, subtree: true, attributeFilter: ["content"] });
    }
    options.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  }

  return { youtube, labels, typeOf, liveButton, activePlayer, observe };
})();
