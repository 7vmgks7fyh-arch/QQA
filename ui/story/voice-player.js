/* Local pre-generated voice playback. No network API, key, TTS fallback or remote URLs. */
(function () {
  'use strict';
  let audio = null;
  let nodeId = null;
  let revision = 0;
  let settled = true;
  let allowed = false;
  let disposed = false;
  let wake = null;
  let failed = false;
  let playPending = false;
  let loadWatchdog = null;
  function stop() {
    clearTimeout(loadWatchdog); loadWatchdog = null;
    revision += 1;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.onloadedmetadata = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    audio = null;
    settled = true;
    playPending = false;
  }
  function finish(error) {
    if (settled) return;
    clearTimeout(loadWatchdog); loadWatchdog = null;
    settled = true;
    failed = Boolean(error);
    if (error && audio) audio.pause();
    if (wake) wake();
  }
  function tryPlay() {
    if (!audio || settled || !allowed || disposed || !audio.paused || playPending) return;
    const active = audio;
    const ticket = revision;
    playPending = true;
    Promise.resolve(active.play()).catch(error => {
      if (ticket !== revision) return;
      // Autoplay rejection must not hang automatic story progression.
      if (error && error.name === 'NotAllowedError') finish(false);
      else if (!error || error.name !== 'AbortError') finish(true);
    }).finally(() => { if (ticket === revision) playPending = false; });
  }
  function sync(options) {
    wake = options.onSettled || wake;
    if (disposed) return;
    const node = options.node;
    const nextId = node ? String(node.id) : null;
    allowed = Boolean(options.running && options.enabled && !options.hidden && !options.modalOpen && !options.skipping);
    if (!options.running) {
      stop(); nodeId = null; return;
    }
    if (nodeId !== nextId) {
      stop(); nodeId = nextId; failed = false;
      const entry = window.STORY_VOICE_MANIFEST?.lines?.[nextId];
      // Text edits invalidate old recordings even when a node id is reused.
      if (node && node.type === 'line' && entry && entry.sourceText === node.text &&
          /^\/story\/assets\/voice\/zh-CN\/[A-Za-z0-9_-]+\.wav$/.test(entry.src) &&
          !options.skipping && options.enabled) {
        audio = new Audio();
        audio.preload = 'auto';
        audio.volume = 0.9;
        audio.src = entry.src;
        settled = false;
        audio.onended = () => finish(false);
        audio.onerror = () => finish(true);
        audio.onloadedmetadata = () => { clearTimeout(loadWatchdog); loadWatchdog = null; };
        loadWatchdog = setTimeout(() => finish(true), 20000);
      }
    }
    if (options.skipping || !options.enabled) {
      stop(); return;
    }
    if (audio && !allowed) audio.pause();
    else tryPlay();
  }
  function busy() { return Boolean(audio && !settled && allowed); }
  function inspect() { return { nodeId, busy: busy(), settled, failed, hasAudio: Boolean(audio) }; }
  window.StoryVoice = {
    sync, busy, inspect,
    dispose() { disposed = true; stop(); wake = null; }
  };
})();
