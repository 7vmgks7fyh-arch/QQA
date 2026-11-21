/**
 * app.js —— 通话页
 *
 * 上行：麦克风 48k Float32 → 降采样成 16k 单声道 Int16 → 每 20ms 一帧二进制
 * 下行：48k 单声道 Int16 分片 → AudioBuffer 排队播放，按实际播完时间回执
 *
 * 回执是这个协议的关键：不回报"这段播完了"，模型就不知道该继续说什么。
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const elName = $('name');
  const elStatus = $('status');
  const elDot = $('dot');
  const elOrb = $('orb');
  const elHint = $('hint');
  const elMe = $('me');
  const elBot = $('bot');
  const elToggle = $('toggle');
  const elWarn = $('warn');

  const TARGET_RATE = 16000;
  const FRAME_SAMPLES = 320; // 20ms @ 16k

  let ws = null;
  let ctx = null;
  let micStream = null;
  let processor = null;
  let muteGain = null;
  let running = false;
  let streaming = false;
  let pending = new Int16Array(0);

  // 下行播放：response.audio.context 与紧随其后的二进制配对
  let lastContext = null;
  let nextPlayTime = 0;
  let playing = [];
  const runState = new Map();

  /* ── 界面 ─────────────────────────────────────────────────────────── */

  function setStatus(text, kind) {
    elStatus.textContent = text;
    elDot.className = 'dot' + (kind ? ' ' + kind : '');
  }

  function showWarn(text) {
    elWarn.textContent = text;
    elWarn.hidden = false;
  }

  function clearWarn() {
    elWarn.hidden = true;
  }

  /* ── 开始 / 结束 ───────────────────────────────────────────────────── */

  async function start() {
    elToggle.disabled = true;
    clearWarn();

    try {
      if (!window.isSecureContext) {
        throw new Error('当前不是 HTTPS，iOS 不会给麦克风权限。请用 https:// 地址打开（见 README）。');
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('这个浏览器不支持麦克风采集，换 Safari 或 Chrome。');
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      if (ctx.state === 'suspended') await ctx.resume();

      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        },
        video: false
      });

      const source = ctx.createMediaStreamSource(micStream);
      processor = ctx.createScriptProcessor(4096, 1, 1);
      muteGain = ctx.createGain();
      muteGain.gain.value = 0; // 必须接到 destination 才会跑，但增益 0 防止回授
      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(ctx.destination);
      processor.onaudioprocess = onMicFrame;

      running = true;
      elToggle.textContent = '挂断';
      setStatus('连接中…', 'busy');
      connect();
    } catch (err) {
      showWarn((err && err.message) || String(err));
      setStatus('未开始');
      cleanup();
    } finally {
      elToggle.disabled = false;
    }
  }

  function stop() {
    running = false;
    streaming = false;
    document.body.classList.remove('live', 'speaking');
    elToggle.textContent = '开始通话';
    setStatus('已结束');
    elHint.textContent = '点下方按钮开始通话，建议戴耳机';
    elMe.textContent = '';
    elBot.textContent = '';

    try {
      if (ws && ws.readyState <= 1) ws.close();
    } catch (err) {
      /* ignore */
    }
    ws = null;
    cleanup();
  }

  function cleanup() {
    playing = [];
    runState.clear();
    lastContext = null;
    nextPlayTime = 0;
    pending = new Int16Array(0);

    if (processor) {
      try {
        processor.disconnect();
      } catch (err) {
        /* ignore */
      }
      processor.onaudioprocess = null;
      processor = null;
    }
    if (muteGain) {
      try {
        muteGain.disconnect();
      } catch (err) {
        /* ignore */
      }
      muteGain = null;
    }
    if (micStream) {
      micStream.getTracks().forEach((track) => track.stop());
      micStream = null;
    }
    if (ctx) {
      try {
        ctx.close();
      } catch (err) {
        /* ignore */
      }
      ctx = null;
    }
  }

  /* ── WebSocket ────────────────────────────────────────────────────── */

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host + '/voice');
    ws.binaryType = 'arraybuffer';

    ws.onopen = () => setStatus('握手中…', 'busy');

    ws.onmessage = (evt) => {
      if (typeof evt.data !== 'string') {
        onRemoteAudio(evt.data);
        return;
      }
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch (err) {
        return;
      }
      onEvent(msg);
    };

    ws.onclose = () => {
      if (!running) return;
      setStatus('连接已断开', 'bad');
      stop();
    };

    ws.onerror = () => setStatus('连接出错', 'bad');
  }

  function sendJSON(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  }

  /* ── 服务端事件 ───────────────────────────────────────────────────── */

  function onEvent(msg) {
    const data = msg.data || {};

    switch (msg.action) {
      case 'session_ready':
        streaming = true;
        if (data.persona) elName.textContent = data.persona;
        document.body.classList.add('live');
        setStatus('通话中', 'ok');
        elHint.textContent = '直接说话就行，它可以被打断';
        break;

      case 'input.transcript.updated':
        elMe.textContent = data.text || '';
        break;

      case 'output.transcript.updated':
        elBot.textContent = data.text || '';
        document.body.classList.add('speaking');
        break;

      case 'output.transcript.done':
        if (data.text) elBot.textContent = data.text;
        break;

      case 'response.audio.context':
        lastContext = data;
        break;

      case 'response.audio.done': {
        const st = stateOf(data.run_id);
        st.done = true;
        if (st.pending === 0 && !st.completed) {
          st.completed = true;
          sendReceipt('playback.completed', data);
        }
        break;
      }

      case 'response.audio.stop':
        stopRun(data);
        break;

      case 'response.interrupted':
      case 'response.ended':
        document.body.classList.remove('speaking');
        break;

      case 'error':
        showWarn((data && data.error) || '出错了');
        setStatus('出错', 'bad');
        break;

      case 'upstream_closed':
        setStatus('对方已断开', 'bad');
        break;

      default:
        break;
    }
  }

  function stateOf(runId) {
    let st = runState.get(runId);
    if (!st) {
      st = { pending: 0, done: false, completed: false };
      runState.set(runId, st);
    }
    return st;
  }

  function sendReceipt(action, meta) {
    if (!meta || !ws || ws.readyState !== WebSocket.OPEN) return;
    const payload = { action: action, run_id: meta.run_id, turn_id: meta.turn_id };
    if (meta.chunk_id) payload.chunk_id = meta.chunk_id;
    if (action === 'playback.stopped' && typeof meta.played_audio_ms === 'number') {
      payload.played_audio_ms = meta.played_audio_ms;
    }
    ws.send(JSON.stringify(payload));
  }

  /* ── 下行音频：48k PCM S16LE ──────────────────────────────────────── */

  function onRemoteAudio(buffer) {
    if (!ctx || !lastContext) return;

    const meta = lastContext;
    lastContext = null;

    const int16 = new Int16Array(buffer);
    if (!int16.length) return;

    const audioBuffer = ctx.createBuffer(1, int16.length, 48000);
    const channel = audioBuffer.getChannelData(0);
    for (let i = 0; i < int16.length; i++) channel[i] = int16[i] / 32768;

    const node = ctx.createBufferSource();
    node.buffer = audioBuffer;
    node.connect(ctx.destination);

    const duration = audioBuffer.duration;
    const when = Math.max(ctx.currentTime + 0.08, nextPlayTime);
    nextPlayTime = when + duration;

    const entry = { node: node, meta: meta, when: when, duration: duration, stopped: false };
    playing.push(entry);

    const st = stateOf(meta.run_id);
    st.pending += 1;

    node.onended = () => {
      if (entry.stopped) return;
      const index = playing.indexOf(entry);
      if (index >= 0) playing.splice(index, 1);

      sendReceipt('playback.chunk.completed', meta);

      st.pending = Math.max(0, st.pending - 1);
      if (st.done && st.pending === 0 && !st.completed) {
        st.completed = true;
        sendReceipt('playback.completed', meta);
      }
      if (playing.length === 0) document.body.classList.remove('speaking');
    };

    node.start(when);
  }

  function stopRun(meta) {
    const now = ctx ? ctx.currentTime : 0;
    let playedMs = 0;

    for (const entry of playing) {
      if (entry.meta.run_id !== meta.run_id || entry.stopped) continue;
      if (now > entry.when) {
        playedMs = Math.max(playedMs, Math.min(entry.duration, now - entry.when) * 1000);
      }
      try {
        entry.node.onended = null;
        entry.node.stop();
      } catch (err) {
        /* ignore */
      }
      entry.stopped = true;
    }

    playing = playing.filter((entry) => entry.meta.run_id !== meta.run_id);
    nextPlayTime = now;
    runState.delete(meta.run_id);
    document.body.classList.remove('speaking');

    sendReceipt('playback.stopped', {
      run_id: meta.run_id,
      turn_id: meta.turn_id,
      played_audio_ms: Math.round(playedMs)
    });
  }

  /* ── 上行音频：降到 16k 再发 ──────────────────────────────────────── */

  function onMicFrame(evt) {
    if (!streaming || !ws || ws.readyState !== WebSocket.OPEN) return;

    const input = evt.inputBuffer.getChannelData(0);
    const frame = downsample(input, ctx.sampleRate, TARGET_RATE);

    let sum = 0;
    for (let i = 0; i < frame.length; i += 8) {
      const v = frame[i] / 32768;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / Math.max(1, frame.length / 8));
    elOrb.style.setProperty('--level', String(Math.min(1, rms * 6)));

    enqueue(frame);
  }

  function downsample(input, inRate, outRate) {
    if (inRate === outRate) {
      const out = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) out[i] = clamp16(input[i]);
      return out;
    }

    const ratio = inRate / outRate;
    const length = Math.floor(input.length / ratio);
    const out = new Int16Array(length);

    for (let i = 0; i < length; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(Math.floor((i + 1) * ratio), input.length);
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j];
      out[i] = clamp16(sum / Math.max(1, end - start));
    }

    return out;
  }

  function clamp16(value) {
    const v = value < -1 ? -1 : value > 1 ? 1 : value;
    return v < 0 ? v * 0x8000 : v * 0x7fff;
  }

  function enqueue(frame) {
    const merged = new Int16Array(pending.length + frame.length);
    merged.set(pending, 0);
    merged.set(frame, pending.length);

    let offset = 0;
    while (merged.length - offset >= FRAME_SAMPLES) {
      const slice = merged.slice(offset, offset + FRAME_SAMPLES);
      ws.send(slice.buffer);
      offset += FRAME_SAMPLES;
    }

    pending = merged.slice(offset);
  }

  /* ── 启动 ─────────────────────────────────────────────────────────── */

  elToggle.addEventListener('click', () => {
    if (running) stop();
    else start();
  });

  if (!window.isSecureContext) {
    showWarn('当前是 http 打开，iOS 不会给麦克风权限。请改用 https:// 地址（证书怎么装见 voice/README.md）。');
  }

  fetch('/health')
    .then((res) => res.json())
    .then((info) => {
      if (info && info.persona) elName.textContent = info.persona;
      if (info && !info.key) showWarn('服务端还没配置 MOSS API Key，通话会在握手时失败。');
    })
    .catch(() => {});

  window.addEventListener('pagehide', () => {
    if (running) stop();
  });
})();
