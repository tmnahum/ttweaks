(() => {
  const { runtime } = globalThis.browser ?? chrome;
  const connected = new WeakSet();
  let context, input, dry, boost, wet;

  // Approximate a doubling of perceived loudness with +10 dB.
  const amplitude = percent => percent === 0 ? 0 : 10 ** (Math.log2(percent / 100) / 2);
  const maxGain = amplitude(500);

  // Scale into the shaper's ±1 input range. Round off transient peaks
  // above 0.8 with about 1 dB of sample headroom at the output.
  function peakCurve() {
    return Float32Array.from({ length: 16385 }, (_, i) => {
      const x = (i / 8192 - 1) * maxGain;
      const magnitude = Math.abs(x);
      if (magnitude <= 0.8) return x;
      return Math.sign(x) * (0.8 + 0.09 * Math.tanh((magnitude - 0.8) / 0.09));
    });
  }

  let level = 100;
  let tabLevel = 100;
  let settings = { scope: "off" };

  function sync() {
    apply(settings.scope === "global" ? settings.level : settings.scope === "tab" ? tabLevel : 100);
  }
  ttweaks.observe("volume", values => {
    settings = values;
    sync();
  });

  function eligible(media) {
    // Protected media may play silently when routed through Web Audio.
    if (media.mediaKeys) return false;
    // Worker-backed MediaSource players can have an empty currentSrc.
    if (media.srcObject) return true;
    if (!media.currentSrc) return false;
    const url = new URL(media.currentSrc);
    return media.crossOrigin || url.origin === location.origin || url.protocol === "data:";
  }

  function prepare() {
    if (!context) {
      context = new AudioContext();
      input = context.createGain();
      const output = context.createGain();
      output.connect(context.destination);
      // Bypass processing at and below unity. Crossfade when moving
      // through the midpoint so high gain never feeds the dry path.
      dry = new GainNode(context, { gain: level <= 100 ? amplitude(level) : 0 });
      input.connect(dry).connect(output);
      boost = new GainNode(context, { gain: Math.max(1, amplitude(level)) });
      wet = new GainNode(context, { gain: level > 100 ? 1 : 0 });
      // Drive the compressor 1.25× and undo that below, so it starts
      // working at 0.8 without automatic makeup gain on quiet signals.
      const drive = new GainNode(context, { gain: 1.25 });
      const compressor = new DynamicsCompressorNode(context, {
        threshold: 0, knee: 0, ratio: 12, attack: 0.003, release: 0.15
      });
      const scale = new GainNode(context, { gain: 0.8 / maxGain });
      const peaks = new WaveShaperNode(context, { curve: peakCurve() });
      input.connect(boost).connect(drive).connect(compressor).connect(scale)
        .connect(peaks).connect(wet).connect(output);
      context.onstatechange = () => {
        if (context.state === "running") scan();
      };
    }
  }

  function attach(media) {
    if (connected.has(media)) {
      resume();
      return;
    }
    if (level === 100 || media.paused || !eligible(media)) return;
    prepare();
    if (context.state !== "running") {
      resume();
      return;
    }
    try {
      const source = context.createMediaElementSource(media);
      source.connect(input);
      connected.add(media);
    } catch {
      // The site's own Web Audio graph may already own this player.
    }
  }

  function scan() {
    if (level === 100) return;
    for (const media of document.querySelectorAll("video, audio")) attach(media);
  }

  function apply(next) {
    level = next;
    if (context) {
      const now = context.currentTime;
      const value = amplitude(level);
      dry.gain.setTargetAtTime(level <= 100 ? value : 0, now, 0.01);
      boost.gain.setTargetAtTime(Math.max(1, value), now, 0.01);
      wet.gain.setTargetAtTime(level > 100 ? 1 : 0, now, 0.01);
    }
    scan();
  }

  document.addEventListener("playing", event => attach(event.target), true);
  // A popup interaction may not grant autoplay to the page's audio context.
  function resume() {
    if (context?.state === "suspended") context.resume().catch(() => {});
  }
  document.addEventListener("click", resume, true);
  document.addEventListener("keydown", resume, true);
  let revision = 0;
  function setTabLevel(value) {
    revision++;
    tabLevel = value;
    sync();
  }
  // Called in the extension's isolated world during the popup gesture.
  // A later storage notification alone may leave Web Audio suspended.
  globalThis.ttweaksActivateVolume = () => {
    if (!context && [...document.querySelectorAll("video, audio")].some(eligible)) prepare();
    resume();
    return true;
  };
  function refresh() {
    const requested = revision;
    runtime.sendMessage({ type: "volume.get" }).then(value => {
      if (requested === revision) setTabLevel(value);
    }).catch(() => {});
  }
  runtime.onMessage.addListener(message => {
    if (message?.type === "volume.set") setTabLevel(message.level);
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) refresh();
  });
  refresh();
})();
