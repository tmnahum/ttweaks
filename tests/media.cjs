// Offline test videos and player shared by the Chromium and Firefox suites.
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

function clip(folder, name) {
  const path = join(folder, name + ".webm");
  const filter = {
    variable: "select='eq(mod(n,24),0)+eq(mod(n,24),2)+eq(mod(n,24),16)+eq(mod(n,24),17)+eq(mod(n,24),19)'",
    burst: "select='eq(n,0)+gte(n,78)'"
  }[name];
  const rate = filter ? 120 : name === "film" ? "24000/1001" : name;
  execFileSync(process.env.FFMPEG || "ffmpeg", [
    "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=160x96:rate=" + rate,
    ...(filter ? ["-filter:v", filter, "-fps_mode", "vfr"] : []),
    "-t", name === "30" ? "13" : "2", "-c:v", "libvpx", "-threads", "2", "-speed", "6", "-g", "8", path
  ]);
  return readFileSync(path);
}

function player(url) {
  const name = url.searchParams.get("clip") || "30";
  const src = (url.searchParams.get("cdn") ? "https://cdn.test" : "") + "/" + name + ".webm";
  return `<!doctype html>
    <style>body{margin:0} .player{position:relative}</style>
    <div class="player html5-video-player"><div class="html5-video-container">
      <video muted controls preload="auto" width="480" src="${src}">
    </video></div></div>
    <input><div id="editor"></div>
    <script>
      const video = document.querySelector("video");
      const editor = document.querySelector("#editor").attachShadow({mode: "open"});
      editor.innerHTML = "<textarea></textarea>";
      window.moves = 0;
      video.addEventListener("seeking", () => { window.moves++; window.movedAt = performance.now() });
      window.presentations = [];
      function frame(_, metadata) {
        window.pts = metadata.mediaTime;
        const ms = Math.round(window.pts * 1000);
        if (window.presentations.at(-1) !== ms) window.presentations.push(ms);
        video.requestVideoFrameCallback(frame);
      }
      video.requestVideoFrameCallback(frame);
    </script>`;
}

// Feed both browsers timed MSE deliveries. Twitch and Kick advertise a
// very large seekable range, while YouTube reports a finite duration.
async function startStream({ finite = false, initial = 2, chunk = 0.5 } = {}) {
  const video = document.querySelector("video");
  const clip = await (await fetch("/30.webm")).arrayBuffer();
  const source = new MediaSource();
  window.liveSource = source;
  window.refills = [];
  window.hold = false;
  source.onsourceopen = () => {
    URL.revokeObjectURL(video.src);
    const buffer = source.addSourceBuffer('video/webm; codecs="vp8"');
    let end = 0;
    function append(seconds) {
      buffer.timestampOffset = end;
      end += seconds;
      buffer.appendWindowEnd = end;
      buffer.appendBuffer(clip);
    }
    buffer.addEventListener("updateend", () => {
      source.duration = finite ? 3600 : Infinity;
      if (!finite) source.setLiveSeekableRange?.(0, 2 ** 30);
      window.refill = () => {
        window.refills.push(video.buffered.end(0) - video.currentTime);
        append(chunk);
      };
      const timer = setInterval(() => {
        if (source.readyState !== "open") return clearInterval(timer);
        if (video.paused || window.hold || buffer.updating) return;
        window.refill();
      }, chunk * 1000);
    }, { once: true });
    append(initial);
  };
  video.src = URL.createObjectURL(source);
}

module.exports = { clip, player, startStream };
