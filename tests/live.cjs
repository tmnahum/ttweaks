// Deterministic tests of the content script's refill predictor. Run with
// node tests/live.cjs. All clocks and video timestamps below are in seconds.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const LiveBuffer = runInNewContext(readFileSync(require.resolve("../tweaks/videospeed/live.js"), "utf8") + "\nLiveBuffer");

const buffer = new LiveBuffer();
const video = {
  currentTime: 40,
  buffered: { length: 2, start: i => [39, 60][i], end: i => [41, 100][i] }
};
assert.equal(buffer.sample(video, 0), 1); // Never spend data beyond a gap.
assert.equal(buffer.expected, null);
video.currentTime += 0.6;
buffer.sample(video, 0.15);
assert.equal(buffer.arrived, null); // Advancing at 4× isn't a delivery.
video.buffered.end = i => [41.5, 100][i];
buffer.sample(video, 0.2);
assert.equal(buffer.arrived, 0.2);
video.currentTime = 42;
assert.equal(buffer.sample(video, 0.3), 0);
assert.equal(buffer.expected, null);

// Same stream, different click times. The extra data immediately after a
// refill must not be mistaken for extra latency that can be removed.
for (let i = 0; i <= 30; i++) buffer.observe(100 + i / 2, i / 2);
const gain = buffer.available(1.6, 15);
assert(Math.abs(gain - 1) < 0.02);
assert(Math.abs(buffer.available(1.2, 15.4) - gain) < 0.001);
assert(Math.abs(buffer.available(1.6, 15, 1.5) - 0.75) < 0.02);
assert.equal(buffer.available(0.6, 15), 0);
assert.equal(buffer.available(0.6, 15.55), 0); // Late, keep another interval.
assert.equal(buffer.available(10, 16.1), 0); // Missed two deliveries.
buffer.observe(115.5, 15.75);
buffer.observe(116, 16);
buffer.observe(116.5, 16.75);
buffer.observe(117, 17);
assert(buffer.available(1.6, 17) < 0.8); // Allow for measured jitter.
for (let i = 1; i <= 32; i++) buffer.observe(117 + i / 2, 17 + i / 2);
assert(Math.abs(buffer.available(1.6, 33) - gain) < 0.001); // Jitter ages out.
buffer.observe(1, 33);
assert.equal(buffer.expected, null); // Source timeline changed.

// The long segment has already played when a short one arrives. Holding
// another 1.8 seconds here would leave most of the avoidable delay intact.
for (let i = 0; i < 15; i++) {
  buffer.observe(2 * i + 2.8, 33 + 2 * i);
  buffer.observe(2 * i + 3, 33 + 2 * i + 1.8);
}
assert(Math.abs(buffer.available(1.3, 62.8) - 1) < 0.02);

// A startup download fetched two seconds of video in 320 ms. Once the
// stream is feeding normally we can remove that initial backlog.
buffer.reset();
for (let i = 0; i <= 4; i++) buffer.observe(0.5 + i / 2, i * 0.08);
assert.equal(buffer.expected, null);
buffer.observe(3, 0.82);
buffer.observe(3.5, 1.32);
assert(buffer.available(2.18, 1.32) > 1.5);

// Replay a stream with varying network delays. Poll every 40 ms during
// regular playback and every 10 ms during a single 4× burst. Measure the
// minimum playable time over several refills after restoring normal speed.
function replay(chunk, delays, lag, click) {
  const live = new LiveBuffer();
  let media = 0, end = lag, delivery = 0, rate = 1;
  let restored = false, minimum = Infinity;
  for (let ms = 0; ms <= click + 15000; ms += 10) {
    media += ms ? rate * 0.01 : 0;
    // Check the last instant before each append, including during the burst.
    assert(media < end, `Out of video at ${ms} ms`);
    if (restored) minimum = Math.min(minimum, end - media);
    if (ms >= delivery * chunk + delays[delivery % delays.length]) {
      end += chunk / 1000;
      delivery++;
    }
    const now = ms / 1000;
    if (ms % 40 === 0 || ms >= click) live.observe(end, now);
    const ahead = end - media;
    if (ms < click) continue;
    if (!restored && (rate === 4 || now < live.expected)) {
      if (live.available(ahead, now) < 0.015) {
        assert.equal(rate, 4);
        rate = 1;
        restored = true;
      } else {
        rate = 4;
      }
    }
  }
  return minimum;
}

for (const [chunk, delays, lag] of [
  [60, [0, 10, 25, 5, 20], 1.5],
  [500, [0, 80, 30, 140, 0, 40], 2],
  [500, [...Array(19).fill(0), 220], 2], // Occasional late chunk.
  [5000, [0, 120, 30, 250, 60], 10]
]) {
  for (const offset of [0, 40, 150, 320, 490, 1170, 3430]) {
    const low = replay(chunk, delays, lag, 30000 + offset);
    assert(low > 0 && low < 1, `Chunk ${chunk} ms, offset ${offset} ms: ${low}s left`);
  }
}
console.log("Live delivery cadence, jitter, gaps and catch-up replays passed");
