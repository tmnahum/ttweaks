// Exercise the same page-world metadata and isolated controller in both
// browsers. Reuse the media element as YouTube does on in-page navigation.
const assert = require("node:assert/strict");

module.exports = async function testContent({ visit, run, wait, rate, press }) {
  const navigate = (path, format = {}, details = {}) => run(({ path, format, details }) => {
    history.pushState({}, "", path);
    const videoId = new URLSearchParams(location.search).get("v") || path.split("/").at(-1);
    document.querySelector(".player").getPlayerResponse = () => ({
      videoDetails: { videoId, ...details },
      microformat: { playerMicroformatRenderer: format }
    });
    document.dispatchEvent(new Event("yt-navigate-finish"));
  }, { path, format, details });
  const buttonEnabled = enabled => wait(value =>
    document.querySelector("vsc-controller").shadowRoot.querySelector('[data-action="seekEnd"]').disabled !== value, enabled);
  const stored = () => run(() => Object.fromEntries(Object.entries(localStorage)
    .filter(([key]) => key.startsWith("ttweaks.videospeed.lastSpeed"))
    .map(([key, raw]) => [key, JSON.parse(raw).value])));

  const music = { category: "Music" };
  const live = { ...music, liveBroadcastDetails: { isLiveNow: true } };
  await visit("https://www.youtube.com/watch?v=regular");
  await press("s");
  await rate(1.8);
  await navigate("/watch?v=song", music);
  await rate(1);
  assert.equal(await run(() => document.querySelector("vsc-controller").shadowRoot.querySelector(".draggable").title),
    "YouTube · Music videos");
  // Choosing a rate from the site's own menu uses the same memory as a
  // controller shortcut. A temporary catch-up or a restore must not write it.
  await run(() => {
    const button = document.createElement("button");
    button.onclick = () => { document.querySelector("video").playbackRate = 1.25; };
    document.querySelector(".player").append(button);
    button.click();
  });
  await rate(1.25);
  await navigate("/shorts/reel", music);
  await rate(1);
  await press("a");
  await rate(0.9);
  await navigate("/watch?v=broadcast", live, { isLiveContent: true });
  await buttonEnabled(true);
  await rate(1);
  await press("d");
  await press("d");
  await rate(1.2);
  const choices = await stored();
  assert.deepEqual(choices, {
    "ttweaks.videospeed.lastSpeed": 1.8,
    "ttweaks.videospeed.lastSpeed.music": 1.25,
    "ttweaks.videospeed.lastSpeed.shorts": 0.9,
    "ttweaks.videospeed.lastSpeed.live": 1.2
  });

  // A rewatch can still have a /live URL and a broadcast flag.
  await run(() => document.querySelector(".player").insertAdjacentHTML("beforeend",
    '<span class="ytp-time-display ytp-live"></span>'));
  await navigate("/live/archive", { liveBroadcastDetails: { isLiveNow: false, endTimestamp: "2026-05-20" } },
    { isLiveContent: true, isPostLiveDvr: true });
  await buttonEnabled(false);
  await rate(1.8);
  await run(() => document.querySelector(".ytp-time-display").remove());
  await navigate("/watch?v=musicShort", { ...music, isShortsEligible: true });
  await rate(0.9);
  await navigate("/watch?v=track", {}, { musicVideoType: "MUSIC_VIDEO_TYPE_ATV" });
  await rate(1.25);
  await navigate("/watch?v=liveAgain", music, { isLive: true });
  await rate(1.2);
  await buttonEnabled(true);
  await run(() => {
    history.pushState({}, "", "/watch?v=newVideo");
    // Player data from liveAgain is now stale.
    window.dispatchEvent(new Event("yt-page-data-updated"));
  });
  await rate(1.8);
  await buttonEnabled(false);

  // The fallback genre may arrive late. It must match the current video.
  await run(() => document.head.insertAdjacentHTML("beforeend",
    '<meta itemprop="identifier" content="newVideo"><meta itemprop="genre" content="Music">'));
  await rate(1.25);
  await run(() => document.querySelector('[itemprop="identifier"]').content = "oldVideo");
  await rate(1.8);
  // Live controls can change without navigation or another durationchange.
  await run(() => document.querySelector(".player").insertAdjacentHTML("beforeend",
    '<span class="ytp-time-display ytp-live"></span>'));
  await buttonEnabled(true);
  await rate(1.2);
  await run(() => document.querySelector(".ytp-time-display").classList.remove("ytp-live"));
  await buttonEnabled(false);
  await rate(1.8);
  await visit("https://www.youtube.com/watch?v=reload");
  await rate(1.8);
  await navigate("/watch?v=broadcast", live);
  await rate(1.2);
  await navigate("/watch?v=song", music);
  await rate(1.25);
  await run(() => document.body.insertAdjacentHTML("beforeend", `
    <ytd-reel-video-renderer is-active video-id="short">
      <div class="html5-video-player"><div><video controls muted src="/30.webm"></video></div></div>
    </ytd-reel-video-renderer>`));
  await wait(() => document.querySelector("ytd-reel-video-renderer vsc-controller") &&
    document.querySelector("ytd-reel-video-renderer video").playbackRate === 0.9);
  await press("d");
  await wait(() => document.querySelector("ytd-reel-video-renderer video").playbackRate === 1);
  await rate(1.25);
  await press("a");
  await wait(() => document.querySelector("ytd-reel-video-renderer video").playbackRate === 0.9);
  await visit("https://www.youtube.com/shorts/reload");
  await rate(0.9);
  assert.deepEqual(await stored(), choices);
  console.log("YouTube video, music, Shorts, livestream and replay speed memory passed");
};
