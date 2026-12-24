// The isolated controller can't read YouTube's player objects. Answer its
// synchronous query with a category only. No video IDs or settings cross
// between worlds, and the player can be reused without a page reload.
(() => {
  function isMusic(details) {
    return details?.isMusicVideo === true || /^MUSIC_VIDEO_TYPE_(ATV|OMV|UGC|OFFICIAL_SOURCE_MUSIC)$/.test(details?.musicVideoType);
  }

  function youtubeType(video, fallback) {
    const player = video.closest(".html5-video-player, #movie_player");
    const watch = video.closest("ytd-watch-flexy");
    const reel = video.closest("ytd-reel-video-renderer, ytd-shorts");
    const path = location.pathname;
    const routeId = path === "/watch" ? new URLSearchParams(location.search).get("v")
      : path.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1];
    let data, response;
    try {
      response = player?.getPlayerResponse?.();
      data = player?.getVideoData?.();
    } catch {
      // The player API can be unavailable while YouTube replaces the player.
    }
    const id = reel?.getAttribute("video-id") || routeId || data?.video_id ||
      watch?.getAttribute("video-id") || response?.videoDetails?.videoId;
    // Initial page data and the outgoing player can both outlive navigation.
    const current = videoId => !id || !videoId || id === videoId;
    if (!current(data?.video_id)) data = null;
    let details, format;
    for (const source of [response, watch?.playerData, window.ytInitialPlayerResponse]) {
      const meta = source?.microformat?.playerMicroformatRenderer;
      if (!current(source?.videoDetails?.videoId) || !current(meta?.externalVideoId)) continue;
      details ??= source?.videoDetails;
      format ??= meta;
    }
    const broadcast = format?.liveBroadcastDetails;
    // isLiveContent and the isLiveBroadcast meta tag also appear on replays.
    if (!broadcast?.endTimestamp && !details?.isPostLiveDvr && !details?.isUpcoming &&
        (broadcast?.isLiveNow ?? details?.isLive ?? data?.isLive ?? (fallback === "live"))) return "live";
    if (reel || path.startsWith("/shorts/") || format?.isShortsEligible) return "shorts";
    if (isMusic(details) || isMusic(data)) return "music";
    if (format?.category) return format.category === "Music" ? "music" : "video";

    const metaId = document.querySelector('meta[itemprop="identifier"]')?.content;
    if ((!id || !metaId || id === metaId) &&
        document.querySelector('meta[itemprop="genre"]')?.content === "Music") return "music";
    return "video";
  }

  document.addEventListener("ttweaks-videospeed-query", event => {
    const video = event.composedPath()[0];
    if (!(video instanceof HTMLVideoElement)) return;
    video.dispatchEvent(new CustomEvent("ttweaks-videospeed-type", { detail: youtubeType(video, event.detail) }));
  }, true);
})();
