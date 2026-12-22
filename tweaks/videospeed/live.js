// Times are in seconds. A "delivery" is a change to the end of the
// contiguous playable range, regardless of how the player fetched it.
class LiveBuffer {
  constructor() {
    this.reset();
  }

  reset() {
    this.end = null;
    this.arrived = null;
    this.added = 0;
    this.expected = null;
    this.offsets = [];
    this.starting = true;
  }

  sample(video, now) {
    const { currentTime, buffered } = video;
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= currentTime && currentTime < buffered.end(i)) {
        const end = buffered.end(i);
        if (Number.isFinite(end)) {
          this.observe(end, now);
          return end - currentTime;
        }
      }
    }
    this.reset();
    return 0;
  }

  observe(end, now) {
    if (end === this.end) return;
    if (this.end === null || end < this.end) {
      // The initial buffer could have arrived long before we started watching.
      this.reset();
      this.end = end;
      return;
    }

    // Players can prefetch several chunks back-to-back at startup. Once
    // deliveries slow to less than twice real time, keep the last of that
    // run as the starting point. A single quick refill can just be jitter.
    if (this.starting && this.arrived !== null && now - this.arrived >= this.added / 2) {
      if (this.offsets.length >= 3) this.offsets = this.offsets.slice(-1);
      this.starting = false;
    }

    // This refill arrived at "now" with video starting at the old end.
    // Map that media timestamp to the wall clock. A 500 ms chunk should
    // move the next refill 500 ms later even if the last chunk was 2 s.
    this.offsets.push(now - this.end);
    if (this.offsets.length > 32) this.offsets.shift();
    const late = Math.max(...this.offsets);
    const jitter = late - Math.min(...this.offsets);

    // Keep even an occasional late delivery in the estimate. Add a margin
    // for unseen jitter while learning. With just one refill this predicts
    // the new chunk's duration plus 10%.
    this.added = end - this.end;
    const uncertainty = (jitter + this.added * 0.1) / Math.sqrt(this.offsets.length);
    // A press during the initial download can wait for the live cadence.
    this.expected = this.starting && this.offsets.length >= 3 ? null : end + late + uncertainty;
    this.end = end;
    this.arrived = now;
  }

  // Extra video we can consume while leaving 100 ms at the predicted
  // refill. If it runs late mid-burst, keep an entire interval in reserve
  // and abandon the burst if that interval passes as well.
  available(ahead, now, speed = 1) {
    if (this.expected === null) return 0;
    const interval = this.expected - this.arrived;
    if (now >= this.expected + interval) return 0;
    const wait = now >= this.expected ? interval : this.expected - now;
    return Math.max(0, ahead - wait * speed - 0.1);
  }
}
