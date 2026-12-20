// Netflix's seek API is only available in the page world. Keep the rest of
// Video Speed Controller, including all settings, in the isolated world.
window.addEventListener("message", event => {
  const { action, seekMs } = event.data ?? {};
  if (event.origin !== location.origin || event.source !== window ||
      action !== "ttweaks-videospeed-seek" || !Number.isFinite(seekMs) ||
      !document.querySelector("vsc-controller")) return;
  const api = window.netflix?.appContext?.state?.playerApp?.getAPI()?.videoPlayer;
  const id = api?.getAllPlayerSessionIds()[0];
  if (id) api.getVideoPlayerBySessionId(id).seek(api.getCurrentTimeBySessionId(id) + seekMs);
});
