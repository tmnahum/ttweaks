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
    this.reset = () => {
      this.session?.abort();
      this.session = new AbortController();
      this.queue = Promise.resolve();
      this.last = null;
      this.ownSeek = null;
      this.ownPause = false;
      this.interval = null;
      this.successor = null;
      this.measured = null;
      if (!video.paused) this.measurePlayback(this.session.signal);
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
        if (count >= 3) this.measured = interval;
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
    if (signal.aborted || !video.isConnected || !video.paused || video.seeking) return;
    const ranges = video.seekable;
    let start, end;
    for (let i = 0; i < ranges.length; i++) {
      if (video.currentTime >= ranges.start(i) && video.currentTime <= ranges.end(i)) {
        start = ranges.start(i);
        end = ranges.end(i);
        break;
      }
    }
    if (start === undefined || (direction > 0 && video.currentTime >= end)) return;

    if (direction > 0 && typeof video.seekToNextFrame === "function") {
      await video.seekToNextFrame();
      return;
    }

    // Stay just inside a frame to avoid rounding across a seek boundary.
    const epsilon = 0.0001;
    const seek = time => this.seek(Math.max(start, Math.min(end, time)), signal);
    if (this.useClock) {
      if (direction > 0 && this.measured) return seek(video.currentTime + this.measured);
      return this.findBoundary(direction, seek, start, end);
    }
    if (this.ownSeek !== null && this.ownSeek !== video.currentTime) {
      this.measured = null;
      this.interval = null;
      this.successor = null;
    }
    let frame = displayedFrame(video);
    if (!frame && this.ownSeek === video.currentTime) frame = this.last;
    if (!frame && video.currentTime === 0) frame = { time: 0 };
    if (!frame && video.requestVideoFrameCallback) {
      // Already paused at attachment, with no decoded timestamp available.
      frame = await seek(video.currentTime + 0.000001);
    }
    if (!frame) return;
    const origin = frame.time;

    if (direction < 0) {
      if (origin <= start) return;
      // WebM keyframes can round a sub-millisecond seek up to the
      // same keyframe. Retry just beyond the rounding window.
      let before = await seek(origin - epsilon);
      if (before.time >= origin) before = await seek(origin - 0.0011);
      if (before.time < origin) {
        this.interval = null;
        await seek(before.time + epsilon);
        this.successor = origin;
      }
      return;
    }

    // A backward step gives us the exact next timestamp. Otherwise allow
    // for millisecond rounding in the duration or measured cadence.
    const period = frame.duration || this.measured;
    let target = period ? origin + period + 0.0011 : null;
    if (this.successor !== null) target = this.successor + epsilon;
    this.successor = null;
    const next = await this.advance(seek, end, target, frame => frame.time > origin);
    if (!next) return;

    // Don't extrapolate from a single frame (e.g. a long still).
    const delta = next.time - origin;
    if (this.interval && Math.abs(delta - this.interval) <= 0.0015) {
      this.measured = delta;
    } else if (this.measured && Math.abs(delta - this.measured) > 0.0015) {
      this.measured = null;
    }
    this.interval = delta;
  }

  // Seeking back to verify a candidate visibly replays the original frame.
  // Only seek forward. When timing is unknown, use increments small enough
  // for 120 fps, even after a long still. Bound work on frozen players.
  async advance(seek, end, target, changed) {
    const increment = 0.008;
    const start = this.video.currentTime;
    if (target === null || target <= start) target = start + increment;
    target = Math.min(end, target);
    const limit = Math.min(end, target + 1);
    const deadline = performance.now() + 3000;
    while (true) {
      const previous = this.video.currentTime;
      const frame = await seek(target);
      if (changed(frame)) return frame;
      if (this.video.currentTime <= previous || target >= limit || performance.now() >= deadline) return;
      target = Math.min(limit, target + increment);
    }
  }

  // Keep pixel comparisons local to this keypress. Never retain images,
  // request a second copy of the media, or change CORS settings.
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
      // Gecko can hide both pixels and decoded timestamps on a cross-origin
      // player paused before its first frame callback. Use an estimate until
      // playback supplies a cadence instead of silently ignoring the key.
      return moveBy(this.measured ?? 1 / 30);
    }
    const changed = () => pixels().some((value, i) => value !== original[i]);
    if (direction > 0) {
      // A single frame in a variable-rate clip can last longer than 100 ms.
      // Use the same bounded search as the decoded-timestamp path.
      return this.advance(seek, end, null, changed);
    }
    const different = async distance => {
      await moveBy(distance);
      return changed();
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
