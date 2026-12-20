function isFrameAction(action) {
  return action === "previousFrame" || action === "nextFrame";
}

function nativeFrameKey(event) {
  // These players already implement both keys. Don't preventDefault, stop
  // propagation or seek, even when "Exclusive keyboard shortcuts" is on.
  const punctuation = event.code === "Comma" || event.code === "Period" ||
    event.keyCode === 188 || event.keyCode === 190;
  return punctuation && /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(location.hostname);
}

// A media clock can be anywhere inside the frame. Use presentation timestamps
// in seconds, independent of playbackRate, refresh rate and frames dropped
// during playback. VideoFrame is unavailable for some cross-origin media.
function displayedFrame(video) {
  if (typeof VideoFrame !== "function") return null;
  try {
    const frame = new VideoFrame(video);
    const info = { time: frame.timestamp / 1e6, duration: frame.duration / 1e6 };
    frame.close();
    return info;
  } catch {
    return null;
  }
}

class VideoFrameStepper {
  constructor(video) {
    this.video = video;
    // In Gecko, VideoFrame(video) can report whole seconds and a callback
    // following a seek reports the requested time, even inside a frame.
    this.useClock = "mozDecodedFrames" in video ||
      (!video.requestVideoFrameCallback && typeof VideoFrame !== "function");
    this.reset = event => {
      this.session?.abort();
      this.session = new AbortController();
      this.queue = Promise.resolve();
      this.last = null;
      this.ownSeek = null;
      this.ownPause = false;
      this.interval = null;
      if (event?.type !== "play") this.measured = null;
      if (this.useClock && !video.paused) this.measurePlayback(this.session.signal);
    };
    this.reset();
    for (const type of ["play", "emptied", "loadstart"]) video.addEventListener(type, this.reset);
  }

  destroy() {
    this.session.abort();
    for (const type of ["play", "emptied", "loadstart"]) this.video.removeEventListener(type, this.reset);
  }

  // Sample only a few frames during normal playback. presentedFrames counts
  // frames between callbacks, including on displays slower than the video.
  // This is also usable when cross-origin restrictions hide the pixels.
  measurePlayback(signal) {
    const video = this.video;
    if (!video.requestVideoFrameCallback) return;
    let first, handle, previous;
    const sample = (_, metadata) => {
      if (signal.aborted || video.paused || video.seeking) return;
      first ??= metadata;
      const count = metadata.presentedFrames - first.presentedFrames;
      const elapsed = metadata.mediaTime - first.mediaTime;
      if (count > 0 && elapsed > 0) {
        const interval = elapsed / count;
        const delta = metadata.mediaTime - previous.mediaTime;
        // A variable-rate recording has no single usable period. Don't
        // substitute an average for a long or short frame in it.
        if (Math.abs(delta - interval * (metadata.presentedFrames - previous.presentedFrames)) > 0.0015) {
          this.measured = null;
          return;
        }
        this.measured = interval;
      }
      previous = metadata;
      if (count < 24) handle = video.requestVideoFrameCallback(sample);
    };
    handle = video.requestVideoFrameCallback(sample);
    signal.addEventListener("abort", () => video.cancelVideoFrameCallback(handle), { once: true });
  }

  step(direction, event, exclusive) {
    const video = this.video;
    const { signal } = this.session;
    const { paused, currentTime } = video;
    const ownSeek = () => this.ownSeek !== null && Math.abs(video.currentTime - this.ownSeek) < 0.000002;
    if (video.seeking && !ownSeek()) return;
    const enqueue = () => {
      if (signal.aborted || !video.isConnected || !video.seekable.length) return;
      if (!video.paused) {
        this.ownPause = true;
        video.pause();
      }
      // A second keypress must start at the first seek's *decoded* frame.
      this.queue = this.queue.then(() => this.move(direction, signal)).catch(error => {
        if (error.name !== "AbortError") window.VSC.logger.warn(error.message);
      });
    };

    if (event.type !== "keydown") return enqueue();
    if (exclusive) {
      event.stopImmediatePropagation();
      return enqueue();
    }

    // VSC listens on capture. Give a site's own handlers the entire dispatch
    // (including bubbling and queued work) before deciding to take over.
    setTimeout(() => {
      if (event.defaultPrevented || (paused !== video.paused && !this.ownPause)) return;
      if (!ownSeek() && (video.seeking || (paused && currentTime !== video.currentTime))) return;
      enqueue();
    }, 20);
  }

  async move(direction, signal) {
    const video = this.video;
    if (signal.aborted || !video.isConnected || !video.paused) return;
    const ranges = video.seekable;
    let start, end;
    for (let i = 0; i < ranges.length; i++) {
      if (video.currentTime >= ranges.start(i) && video.currentTime <= ranges.end(i)) {
        start = ranges.start(i);
        end = ranges.end(i);
        break;
      }
    }
    if (start === undefined) return;

    if (direction > 0 && typeof video.seekToNextFrame === "function") {
      await video.seekToNextFrame();
      return;
    }

    // Stay just inside a frame to avoid rounding across a seek boundary.
    const epsilon = 0.0001;
    const seek = time => this.seek(Math.max(start, Math.min(end, time)), signal);
    if (this.useClock) return this.findBoundary(direction, seek, start, end);
    let frame = displayedFrame(video);
    if (!frame && this.ownSeek === video.currentTime) frame = this.last;
    if (!frame && video.currentTime === 0) frame = { time: 0 };
    if (!frame && video.requestVideoFrameCallback) {
      // Already paused at attachment, with no decoded timestamp available.
      frame = await seek(video.currentTime + 0.000001);
    }
    if (!frame) return;
    const origin = frame.time;

    // WebM keyframes can round a sub-millisecond seek up to that same
    // keyframe. In that case, try just beyond the rounding window.
    async function previous(time) {
      const result = await seek(time - epsilon);
      return result.time < time ? result : seek(time - 0.0011);
    }

    if (direction < 0) {
      if (origin <= start) return;
      // Just before this frame is the previous one, even at a variable rate.
      const before = await previous(origin);
      if (before && before.time < origin) {
        this.interval = origin - before.time;
        await seek(before.time + epsilon);
      }
      return;
    }

    // A container duration may be rounded (WebM), missing, or describe only
    // the nominal rate. Probe until the displayed timestamp actually changes.
    // The initial probe for an unknown duration is never assumed to be a frame.
    let width = frame.duration || Math.min(this.interval || 1 / 30, 0.1);
    let low = origin;
    for (let i = 0; i < 24 && low < end; i++) {
      const target = Math.min(end, low + width + epsilon);
      let next = await seek(target);
      if (!next) return;
      if (next.time <= origin) {
        if (target === end) return;
        low = target;
        width = i === 0 ? 0.001 : Math.max(width * 2, 0.004);
        continue;
      }

      // Verify adjacency when the duration was only a hint. A long still
      // can be followed by hundreds of short frames. Halve the remaining
      // search window after each miss instead of counting back one by one.
      const expected = frame.duration && Math.abs(next.time - origin - frame.duration) <= 0.0011;
      if (!expected && next.time - low > 0.0011) {
        while (next.time - low > 0.0011) {
          const before = await previous(next.time);
          if (before.time <= origin || before.time >= next.time) break;
          next = before;
          const middle = (low + next.time) / 2;
          const probe = await seek(middle);
          if (probe.time <= origin) low = middle;
          else if (probe.time < next.time) next = probe;
          else break;
        }
        await seek(next.time + epsilon);
      }
      this.interval = next.time - origin;
      return;
    }
  }

  // Without decoded timestamps, bracket the first visual change and bisect
  // towards it. Keep the comparison local to this keypress. Never retain
  // images, request a second copy of the media, or change CORS settings.
  async findBoundary(direction, seek, start, end) {
    const video = this.video;
    const origin = video.currentTime;
    const limit = direction > 0 ? end - origin : origin - start;
    if (limit <= 0) return;
    const moveBy = distance => seek(origin + direction * distance);
    let context, original;
    function pixels() {
      context.drawImage(video, 0, 0, 64, 36);
      return context.getImageData(0, 0, 64, 36).data;
    }
    try {
      context = new OffscreenCanvas(64, 36).getContext("2d", { willReadFrequently: true });
      original = pixels();
    } catch {
      if (this.measured) await moveBy(this.measured);
      return;
    }
    const different = async distance => {
      await moveBy(distance);
      return pixels().some((value, i) => value !== original[i]);
    };
    let low = 0;
    let high = Math.min(limit, this.measured ? this.measured + 0.0011 : 1 / 30);
    while (!await different(high)) {
      // Identical consecutive frames have no visual boundary. Prefer a
      // measured period when possible and bound probes on static scenes.
      if (this.measured) return moveBy(this.measured);
      if (high >= limit || high >= 1) return moveBy(0);
      low = high;
      high = Math.min(limit, high * 2);
    }
    while (high - low > 0.0001) {
      const middle = (low + high) / 2;
      if (await different(middle)) high = middle;
      else low = middle;
    }
    await moveBy(high);
  }

  seek(time, signal) {
    const video = this.video;
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      let callback, presented;
      const finish = frame => {
        clearTimeout(timer);
        video.removeEventListener("seeked", onSeeked);
        signal.removeEventListener("abort", cancel);
        if (callback !== undefined) video.cancelVideoFrameCallback(callback);
        if (frame) {
          this.last = frame;
          resolve(frame);
        } else {
          reject(new DOMException("Frame seek interrupted", "AbortError"));
        }
      };
      const cancel = () => finish(null);
      const onSeeked = () => {
        if (signal.aborted || Math.abs(video.currentTime - this.ownSeek) > 0.000002 || !video.paused) return cancel();
        this.ownSeek = video.currentTime;
        const frame = this.useClock ? { time: video.currentTime } : displayedFrame(video) ?? presented;
        if (frame || callback === undefined) finish(frame);
      };
      const timer = setTimeout(cancel, 1500);
      signal.addEventListener("abort", cancel, { once: true });
      video.addEventListener("seeked", onSeeked);
      if (!this.useClock) {
        callback = video.requestVideoFrameCallback?.((_, metadata) => {
          presented = { time: metadata.mediaTime };
          if (!video.seeking) onSeeked();
        });
      }
      video.currentTime = time;
      this.ownSeek = video.currentTime;
    });
  }
}
