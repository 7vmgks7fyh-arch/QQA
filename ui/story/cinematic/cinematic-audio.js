/* 模型之间 · 电影模式 —— 声音（全部用 WebAudio 现场合成，不需要音频文件）
   · 环境：低声部的和弦铺底 + 房间底噪；早晨 / 夜晚 / CG 各一组和弦，换景时慢慢滑过去
   · 风声：滚动速度越快，风越大、越亮 —— 手上的动作直接变成声音
   · 字音：每个字升起时一声很轻的拨弦，音高按说话人走五声音阶（往回滚不出声）
   · 长按：一个持续音随进度升高一个八度，完成时开出一个和弦
   · 其余：吸附落定的轻响、选项悬停 / 选中、标题出现时的低频涌起
   浏览器要求在用户手势里启动声音，所以入口长按时才真正开始。 */
window.CineAudio = (() => {
  'use strict';
  let ctx = null, master = null, wet = null, on = true;
  let ambient = true;           // 正式剧情里由引擎放音乐和环境声，这里关掉和弦铺底与底噪
  let windGain, windFilter, padGain, padFilter, droneOsc, droneOsc2, droneGain, roomGain;
  let pad = [];
  let lastTick = 0, scene = null;
  const listeners = new Set();

  try { on = localStorage.getItem('cine-sound') !== 'off'; } catch (e) { /* 无痕模式等 */ }

  const CHORDS = {   // 半音（相对 A1 = 55Hz）
    night:     [0, 7, 15, 19, 26],      // A 小调加九
    morning:   [-4, 3, 7, 11, 16],      // F 大七
    'cg03-11': [5, 12, 16, 19, 26],     // D 大九
  };
  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  const VOICE = { claude: 261.6, deepseek: 293.7, gpt: 349.2, qwen: 329.6, narr: 220, you: 196 };
  const hz = (semi) => 55 * Math.pow(2, semi / 12);

  function noiseBuffer(sec) {
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + .02 * w) / 1.02; d[i] = last * 3.5; }
    return b;
  }
  function impulse(sec, decay) {
    const len = ctx.sampleRate * sec, b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 3;
    comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = on ? .9 : 0; master.connect(comp);
    const verb = ctx.createConvolver(); verb.buffer = impulse(3.2, 2.6);
    wet = ctx.createGain(); wet.gain.value = .5;
    wet.connect(verb); verb.connect(master);

    const nb = noiseBuffer(3);   // 底噪和风声共用
    // 房间底噪
    if (ambient) {
    const room = ctx.createBufferSource(); room.buffer = nb; room.loop = true;
    const roomF = ctx.createBiquadFilter(); roomF.type = 'lowpass'; roomF.frequency.value = 420;
    roomGain = ctx.createGain(); roomGain.gain.value = .05;
    room.connect(roomF); roomF.connect(roomGain); roomGain.connect(master); room.start();
    }

    // 风（随滚动速度）
    const wind = ctx.createBufferSource(); wind.buffer = nb; wind.loop = true; wind.playbackRate.value = 1.4;
    windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = .8;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    wind.connect(windFilter); windFilter.connect(windGain); windGain.connect(master); windGain.connect(wet); wind.start();

    // 和弦铺底
    if (ambient) {
    padFilter = ctx.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 900; padFilter.Q.value = .5;
    padGain = ctx.createGain(); padGain.gain.value = 0;
    padFilter.connect(padGain); padGain.connect(master); padGain.connect(wet);
    padGain.gain.setTargetAtTime(.055, ctx.currentTime, 2.5);
    const lfo = ctx.createOscillator(); lfo.frequency.value = .07;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 260;
    lfo.connect(lfoAmt); lfoAmt.connect(padFilter.frequency); lfo.start();
    CHORDS.night.forEach((semi, i) => {
      const o = ctx.createOscillator(); o.type = i % 2 ? 'triangle' : 'sine';
      o.frequency.value = hz(semi); o.detune.value = (i - 2) * 4;
      const g = ctx.createGain(); g.gain.value = i === 0 ? .9 : .5;
      o.connect(g); g.connect(padFilter); o.start();
      pad.push(o);
    });
    }

    // 长按持续音
    droneOsc = ctx.createOscillator(); droneOsc.type = 'sawtooth'; droneOsc.frequency.value = 110;
    droneOsc2 = ctx.createOscillator(); droneOsc2.type = 'sine'; droneOsc2.frequency.value = 220;
    const droneF = ctx.createBiquadFilter(); droneF.type = 'lowpass'; droneF.frequency.value = 700;
    droneGain = ctx.createGain(); droneGain.gain.value = 0;
    droneOsc.connect(droneF); droneOsc2.connect(droneF); droneF.connect(droneGain); droneGain.connect(master); droneGain.connect(wet);
    droneOsc.start(); droneOsc2.start();
    if (scene) setScene(scene, true);
  }

  function setScene(key, now) {
    scene = key;
    if (!ctx || !CHORDS[key] || !padFilter) return;
    const t = ctx.currentTime;
    CHORDS[key].forEach((semi, i) => pad[i] && pad[i].frequency.setTargetAtTime(hz(semi), t, now ? .01 : 1.4));
    padFilter.frequency.setTargetAtTime(key === 'morning' ? 1400 : key.startsWith('cg') ? 1700 : 800, t, 1.5);
  }

  // 每帧调用：vel = 时间轴速度，hold = 长按进度 0..1
  function frame(vel, hold) {
    if (!ctx) return;
    const t = ctx.currentTime, a = Math.min(1, Math.abs(vel) * 9);
    windGain.gain.setTargetAtTime(a * .32, t, .08);
    windFilter.frequency.setTargetAtTime(380 + a * 2600, t, .1);
    droneGain.gain.setTargetAtTime(hold > .001 && hold < 1 ? .05 + hold * .07 : 0, t, .12);
    droneOsc.frequency.setTargetAtTime(110 * Math.pow(2, hold), t, .05);
    droneOsc2.frequency.setTargetAtTime(220 * Math.pow(2, hold) * 1.003, t, .05);
  }

  function pluck(freq, gain, dur, type, dest) {
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type || 'triangle'; o.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .006); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(dest || master); g.connect(wet); o.start(t); o.stop(t + dur + .05);
  }
  function tick(who, j) {
    if (!ctx || !on) return;
    const now = performance.now();
    if (now - lastTick < 34) return;
    lastTick = now;
    const base = VOICE[who] || VOICE.narr;
    pluck(base * Math.pow(2, PENTA[j % PENTA.length] / 12), .035, .5, 'sine');
    listeners.forEach((f) => f('tick'));
  }
  function cue(name) {
    if (!ctx || !on) return;
    const t = ctx.currentTime;
    if (name === 'snap') { pluck(1320, .012, .12, 'sine'); pluck(1980, .006, .09, 'sine'); }
    else if (name === 'hover') pluck(880, .012, .18, 'sine');
    else if (name === 'pick') [0, 4, 7, 12].forEach((s, i) => setTimeout(() => pluck(392 * Math.pow(2, s / 12), .04, 1.2, 'triangle'), i * 70));
    else if (name === 'bloom' || name === 'gate') {
      const notes = name === 'gate' ? [0, 7, 12, 16, 19] : [5, 12, 16, 19, 24, 28];
      notes.forEach((s, i) => setTimeout(() => pluck(hz(s + 24), .045, 3.2, 'sine'), i * 90));
      swell(.12, 2.5);
    } else if (name === 'title') swell(.09, 3);
    else if (name === 'turn') swell(.06, 1.6);
    listeners.forEach((f) => f(name));
    void t;
  }
  function swell(gain, dur) {
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(41, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + dur * .3); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(master); g.connect(wet); o.start(t); o.stop(t + dur + .1);
  }

  function toggle(v) {
    on = v == null ? !on : !!v;
    try { localStorage.setItem('cine-sound', on ? 'on' : 'off'); } catch (e) { /* ignore */ }
    if (ctx) master.gain.setTargetAtTime(on ? .9 : 0, ctx.currentTime, .15);
    return on;
  }
  return {
    start, setScene, frame, tick, cue, toggle,
    configure(o) { if (o && typeof o.ambient === 'boolean' && !ctx) ambient = o.ambient; },
    get on() { return on; }, get running() { return !!ctx && ctx.state === 'running'; },
    onCue(f) { listeners.add(f); },
  };
})();
