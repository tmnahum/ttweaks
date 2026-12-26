(() => {
  const { runtime, extension } = globalThis.browser ?? chrome;
  if (extension.inIncognitoContext) return;

  // Embedded players report their own state. Only the background knows
  // which top-level hostname should receive the time.
  ttweaks.register("screentime", () => {
    const pip = window.documentPictureInPicture;
    function playback() {
      const floating = document.pictureInPictureElement;
      const players = [];
      for (const player of document.querySelectorAll("video, audio")) {
        const playing = !player.paused && !player.ended && !player.seeking &&
          player.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA && player.playbackRate !== 0;
        if (!playing && player !== floating) continue;
        const kind = player === floating ? "pip" : player.localName;
        players.push([kind, playing ? player.playbackRate : 0, player.muted || player.volume === 0]);
      }
      return { pip: Boolean(floating || pip?.window), video: players.some(([kind]) => kind === "video"), players };
    }
    let last = { pip: false, video: false, players: [] };
    function report(state) {
      if (JSON.stringify(last) === JSON.stringify(state)) return;
      last = state;
      runtime.sendMessage({ type: "screentime.media", ...state }).catch(() => {});
    }
    function sync() {
      report(playback());
      pip?.window?.addEventListener("pagehide", closePip, { once: true });
    }
    function closePip() { report({ ...playback(), pip: false }); }
    function leave() { report({ pip: false, video: false, players: [] }); }
    function check(message, sender, respond) {
      if (message?.type !== "screentime.check") return;
      last = playback();
      respond(last);
    }
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    for (const event of ["playing", "pause", "ended", "waiting", "seeking", "seeked", "ratechange",
      "volumechange", "emptied", "enterpictureinpicture", "leavepictureinpicture"]) {
      document.addEventListener(event, sync, options);
    }
    pip?.addEventListener("enter", sync, options);
    window.addEventListener("pagehide", leave, options);
    window.addEventListener("pageshow", sync, options);
    runtime.onMessage.addListener(check);
    sync();
    return () => {
      controller.abort();
      pip?.window?.removeEventListener("pagehide", closePip);
      runtime.onMessage.removeListener(check);
    };
  });
})();
