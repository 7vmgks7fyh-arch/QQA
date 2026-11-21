/* Original local procedural ambience: filtered noise and a slow wave envelope.
 * No recordings, voice, fetched assets, external URLs or generated speech.
 * Public API: StorySoundscape.sync({scene,running,audio,hidden,modalOpen,volume}),
 * StorySoundscape.unlock(trustedUserEvent), StorySoundscape.dispose().
 */
(function (root) {
  'use strict';
  const FADE_IN = 0.24;
  const FADE_OUT = 0.16;
  const GESTURES = new Set(['pointerdown', 'pointerup', 'click', 'touchend', 'keydown']);
  const PROFILES = {
    rain: { highpass: 150, lowpass: 1900, level: 0.22, depth: 0.018, rate: 0.14 },
    seaside: { highpass: 90, lowpass: 920, level: 0.24, depth: 0.19, rate: 0.085 }
  };
  let state = { scene: '', running: false, audio: false, hidden: false, modalOpen: false, volume: 0 };
  let unlocked = false;
  let disposed = false;
  let unavailable = false;
  let context = null;
  let graph = null;
  let profileName = '';
  let suspendTimer = null;
  let resumePending = false;
  let suspendPending = false;

  function wanted() {
    return !disposed && unlocked && state.running && state.audio && !state.hidden &&
      !state.modalOpen && state.volume > 0 && Boolean(PROFILES[state.scene]);
  }
  function ramp(param, value, seconds) {
    const now = context.currentTime;
    if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
    else {
      const held = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(held, now);
    }
    param.linearRampToValueAtTime(value, now + seconds);
  }
  function clearSuspendTimer() {
    if (suspendTimer !== null) root.clearTimeout(suspendTimer);
    suspendTimer = null;
  }
  function releaseGraph() {
    if (!graph) return;
    for (const source of [graph.noise, graph.wave]) {
      try { source.stop(); } catch (_) { /* A partially initialized source may not have started. */ }
    }
    for (const node of Object.values(graph)) {
      try { node.disconnect(); } catch (_) { /* Cleanup is best effort on closed contexts. */ }
    }
    if (graph.noise) graph.noise.buffer = null;
    graph = null;
  }
  function closeContext() {
    const old = context;
    context = null;
    if (!old) return;
    try {
      const closing = old.close();
      if (closing && typeof closing.catch === 'function') closing.catch(() => {});
    } catch (_) { /* Unsupported or already-closed contexts remain silent. */ }
  }
  function initialize() {
    if (context || unavailable || disposed || !unlocked) return Boolean(context);
    const AudioContext = root.AudioContext || root.webkitAudioContext;
    if (typeof AudioContext !== 'function') { unavailable = true; return false; }
    try {
      context = new AudioContext();
      graph = {};
      graph.noise = context.createBufferSource();
      graph.highpass = context.createBiquadFilter();
      graph.lowpass = context.createBiquadFilter();
      graph.envelope = context.createGain();
      graph.master = context.createGain();
      graph.wave = context.createOscillator();
      graph.depth = context.createGain();
      // A bounded four-second mono noise bed is synthesized once and looped forever.
      // The same source is reused for rain and surf; no source is created per scene.
      const buffer = context.createBuffer(1, Math.max(1, Math.floor(context.sampleRate * 4)), context.sampleRate);
      const samples = buffer.getChannelData(0);
      let seed = 0x62b7a913;
      for (let i = 0; i < samples.length; i += 1) {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        samples[i] = ((seed >>> 0) / 4294967296) * 2 - 1;
      }
      graph.noise.buffer = buffer;
      graph.noise.loop = true;
      graph.highpass.type = 'highpass';
      graph.lowpass.type = 'lowpass';
      graph.highpass.Q.value = 0.5;
      graph.lowpass.Q.value = 0.5;
      graph.envelope.gain.value = 0;
      graph.master.gain.value = 0;
      graph.depth.gain.value = 0;
      graph.wave.type = 'sine';
      graph.noise.connect(graph.highpass);
      graph.highpass.connect(graph.lowpass);
      graph.lowpass.connect(graph.envelope);
      graph.envelope.connect(graph.master);
      graph.master.connect(context.destination);
      graph.wave.connect(graph.depth);
      graph.depth.connect(graph.envelope.gain);
      graph.noise.start();
      graph.wave.start();
      return true;
    } catch (_) {
      // Do not repeatedly allocate after a platform initialization failure.
      unavailable = true;
      releaseGraph();
      closeContext();
      return false;
    }
  }
  function resume() {
    if (!context || resumePending || suspendPending || context.state === 'running' || context.state === 'closed') return;
    resumePending = true;
    const active = context;
    try {
      Promise.resolve(active.resume()).then(() => {
        resumePending = false;
        if (!disposed && context === active) reconcile();
      }, () => { resumePending = false; });
    } catch (_) { resumePending = false; }
  }
  function pauseAfterFade() {
    if (!context || suspendTimer !== null || suspendPending || context.state !== 'running') return;
    suspendTimer = root.setTimeout(() => {
      suspendTimer = null;
      if (!context || wanted() || disposed || context.state !== 'running') return;
      const active = context;
      suspendPending = true;
      try {
        Promise.resolve(active.suspend()).then(() => {
          suspendPending = false;
          // A user may have restored audio while suspend() was still pending.
          if (!disposed && context === active && wanted()) reconcile();
        }, () => { suspendPending = false; });
      } catch (_) { suspendPending = false; }
    }, Math.ceil(FADE_OUT * 1000) + 30);
  }
  function reconcile() {
    if (disposed) return;
    const audible = wanted();
    if (!context && (!audible || !initialize())) return;
    if (!graph || context.state === 'closed') return;
    if (audible) {
      clearSuspendTimer();
      const profile = PROFILES[state.scene];
      if (profileName !== state.scene) {
        profileName = state.scene;
        ramp(graph.highpass.frequency, profile.highpass, 0.8);
        ramp(graph.lowpass.frequency, profile.lowpass, 0.8);
        ramp(graph.envelope.gain, profile.level, 0.8);
        ramp(graph.depth.gain, profile.depth, 0.8);
        ramp(graph.wave.frequency, profile.rate, 0.8);
      }
      // Keep ambience deliberately behind the separate music channel.
      ramp(graph.master.gain, state.volume * 0.38, FADE_IN);
      resume();
    } else {
      ramp(graph.master.gain, 0, FADE_OUT);
      pauseAfterFade();
    }
  }
  function sync(next) {
    if (disposed) return;
    const input = next && typeof next === 'object' ? next : {};
    state = {
      scene: typeof input.scene === 'string' ? input.scene : '',
      running: input.running === true,
      audio: input.audio === true,
      hidden: input.hidden === true,
      modalOpen: input.modalOpen === true,
      volume: typeof input.volume === 'number' && Number.isFinite(input.volume) ? Math.max(0, Math.min(1, input.volume)) : 0
    };
    reconcile();
  }
  function unlock(event) {
    if (disposed || !event || event.isTrusted !== true || !GESTURES.has(event.type)) return;
    // Synthetic dispatchEvent() calls cannot unlock autoplay; held keys are ignored.
    if (event.type === 'keydown' && (event.repeat || event.isComposing)) return;
    unlocked = true;
    reconcile();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    clearSuspendTimer();
    releaseGraph();
    closeContext();
    profileName = '';
    unlocked = false;
  }
  root.StorySoundscape = Object.freeze({ sync, unlock, dispose });
})(window);
