/* 立直麻将（2026-10-31）：游戏页里的第二个游戏。你 + 三位角色，四人东风战，起始 25000 点。
   规则和 AI 在 mahjong-engine.js（window.MJ），牌面在 mahjong-tiles.js（window.MJTiles），样式在 mahjong.css。
   整局都在页面里跑，不走后端：角色出牌用引擎的 AI（向听 → 进张 → 有人立直就先打安全牌），台词是写好的。
   牌桌：1280×800 的设计稿按窗口等比缩放。中间是局况面板（场风、本场、余牌、四家点数），四家的牌河围着它；
         对家 / 上家 / 下家的手牌是牌背，你的手牌在最下面，右边是你的副露。
   流程：摸牌 → 自摸 / 杠 / 立直 / 打牌 → 别人荣和（头跳）> 碰 / 明杠 > 吃 → 下一家；流局按听牌罚符结算。
   立直、和牌时有角色立绘切入；和牌后弹结算（役种、番符、点数、四家点数变化），终局排名记到 localStorage。 */
(() => {
'use strict';
const root = document.getElementById('squad-game');
if (!root || !window.MJ || !window.MJTiles || !window.Squad) return;
const MJ = window.MJ, TL = window.MJTiles;
const { h, ava } = window.Squad;
const tt = (id) => id >> 2;
const RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];
const POSE = (rig, n) => `/assets/workspace-characters/${rig}/${n}.webp`;
const WIND = '东南西北';
const HIST_KEY = 'qq-mahjong-history';
let pace = 1;          // 自测时调快用（Mahjong.pace = 0.1）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * pace));
const rand = (a) => a[Math.floor(Math.random() * a.length)];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const byId = (a, b) => a - b;

/* ───────── 台词 ───────── */
const LINES = {
  start: { _: ['请多指教～', '今天手气应该不错。', '来吧，认真打哦。'], deepseek: ['请、请多指教……！'], claude: ['请多指教，我会认真打的。'], gpt: ['准备好了，开始吧！'], qwen: ['嘿嘿，我可是很会打麻将的～'] },
  riichi: { _: ['立直！', '这手牌，立直。', '听牌了哦——立直！'], deepseek: ['立、立直！'], claude: ['那么，立直。'], gpt: ['立直，接招吧。'], qwen: ['立直立直～'] },
  ron: { _: ['荣和！', '那张我要了～', '抱歉啦，荣和！'], deepseek: ['那个……荣和！'], claude: ['不好意思，荣和。'], gpt: ['等的就是这张。'], qwen: ['嘿嘿，荣和～'] },
  tsumo: { _: ['自摸！', '自己摸到啦！', '嘿嘿，自摸～'], claude: ['自摸，运气不错呢。'], gpt: ['自摸，漂亮。'] },
  dealIn: { _: ['诶？！', '呜……点炮了。', '大意了……', '居然是这张……'], deepseek: ['呜呜，怎么是我……'], gpt: ['……失算了。'] },
  userWin: { _: ['好厉害……', '被你和了呢。', '这手漂亮！', '下一局我不会输的。'] },
  top: { _: ['第一名！谢谢款待～', '嘿嘿，今天是我赢啦。'], claude: ['承让了，下次再一起打吧。'] },
  mid: { _: ['还不错嘛。', '下次再来！', '差一点点……'] },
  last: { _: ['下次一定赢回来！', '呜，牌运不好……'], deepseek: ['呜……想再来一局。'] }
};
const line = (kind, s) => { const L = LINES[kind]; const pool = [...(L[G.seats[s].rig] || []), ...L._]; return rand(pool); };

/* ───────── 状态 ───────── */
let GEN = 0;           // 每开一场 +1；旧场的循环发现对不上就自己停
let G = null;          // 整场：{ gen, seats, score, oya0, round, honba, sticks }
let H = null;          // 这一局
let pending = null;    // 等你操作：{ kind: 'self'|'call', opts, resolve }
let riichiMode = false, subPick = '';   // subPick: 'chi' | 'kan'（有几种吃法 / 杠法时展开选）
let resWait = null;    // 结算面板上「继续」
let sound = true, noCall = false, autoWin = false, autoCut = false;
let waitCache = { key: '', tp: new Map() };
// 出牌计时：每次 8 秒，超了从 20 秒的备用时间里扣，备用时间每局重置；都用完就替你摸切 / 跳过
const TURN_S = 8, BANK_S = 20;
let bank = BANK_S, clock = null;

/* ───────── DOM ─────────
   牌桌是一块 1300×1300 的方桌，透视着往后倒（从你的座位看过去，远处窄、近处宽）；
   牌河、局况面板、对手的手牌（立起来的牌背）、副露、立直棒都摆在这块桌面上。
   你的手牌、头像、按钮、计时这些不在桌面上，是平着贴在画面上的。 */
const layer = document.createElement('div');
layer.className = 'mj-layer';
layer.hidden = true;
root.append(layer);
layer.innerHTML = `<div class="mj-stage">
  <div class="mj-room"></div>
  <div class="mj-plane">
    <div class="mj-table"><svg class="mj-lines" viewBox="0 0 1300 1300" aria-hidden="true"><path d="M0 0L470 470M1300 0L830 470M0 1300L470 830M1300 1300L830 830" /><rect x="470" y="470" width="360" height="360" rx="18" /><rect x="300" y="300" width="700" height="700" rx="40" class="soft" /></svg></div>
    <div class="mj-center">
      ${[0, 1, 2, 3].map((r) => `<div class="mj-cs" data-r="${r}"><b></b><span></span><i></i></div>`).join('')}
      <div class="mj-mid"><b class="mj-rnd"></b><span class="mj-left"></span><small class="mj-hb"></small></div>
    </div>
    ${[0, 1, 2, 3].map((r) => `<div class="mj-side" data-r="${r}"><i class="mj-rs"></i><div class="mj-pond"></div><div class="mj-oh"></div><div class="mj-om"></div></div>`).join('')}
  </div>
  <div class="mj-bar">
    <button type="button" class="mj-chip" data-mj="quit">← 游戏厅</button>
    <span class="mj-title"><b>立直麻将</b><small>东风战 · 四人 · 25000 点</small></span>
  </div>
  <div class="mj-tools"><button type="button" class="mj-chip on" data-mj="snd" title="音效">音效</button></div>
  <div class="mj-rail">
    <button type="button" data-mj="autowin" title="能和就自动和（自摸、荣和）"><b>和</b><small>自动和</small></button>
    <button type="button" data-mj="nocall" title="别人打牌时不再问你吃 / 碰 / 杠（荣和照样问）"><b>鸣</b><small>不鸣牌</small></button>
    <button type="button" data-mj="autocut" title="没有别的选择时自动打出刚摸的牌"><b>切</b><small>自动摸切</small></button>
  </div>
  <div class="mj-dora"><small>宝牌指示</small><div></div><p><span class="mj-dh"></span><span class="mj-dk"></span></p></div>
  ${[0, 1, 2, 3].map((r) => `<div class="mj-pc" data-r="${r}"><span class="mj-av"></span><div class="mj-pinfo"><b></b><span></span></div><em class="mj-wind"></em><div class="mj-bub"></div></div>`).join('')}
  <div class="mj-clock"><b></b><span></span></div>
  <div class="mj-swapbar"><p>请选择三张手牌进行交换</p><small>已选 <b>0</b> 张</small></div>
  <button type="button" class="mj-act mj-swapok" data-mj="swapok">确定</button>
  <div class="mj-swapfx"></div>
  <div class="mj-tenpai"></div>
  <div class="mj-wait"></div>
  <div class="mj-row"><div class="mj-hand"></div><div class="mj-mymelds"></div></div>
  <div class="mj-acts"></div>
  <div class="mj-toast"></div>
  <div class="mj-cut"></div>
  <div class="mj-res" hidden></div>
  <div class="mj-intro" hidden></div>
</div>`;
const stage = layer.querySelector('.mj-stage');
const $ = (s) => stage.querySelector(s);
const sideEl = (r) => stage.querySelector(`.mj-side[data-r="${r}"]`);
const cardEl = (r) => stage.querySelector(`.mj-pc[data-r="${r}"]`);

function fit() {
  if (layer.hidden) return;
  const top = layer.getBoundingClientRect().top;
  layer.style.height = Math.max(520, window.innerHeight - Math.max(0, top) - 14) + 'px';
  const b = layer.getBoundingClientRect();
  stage.style.setProperty('--k', Math.min(b.width / 1280, b.height / 800).toFixed(4));
}
window.addEventListener('resize', fit);

/* ───────── 音效：木头敲桌子的「嗒」 ───────── */
let actx = null;
function tock(f = 1, vol = 0.16) {
  if (!sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(820 * f, t);
    o.frequency.exponentialRampToValueAtTime(260 * f, t + 0.07);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(g).connect(actx.destination);
    o.start(t); o.stop(t + 0.11);
  } catch {}
}

/* ───────── 小工具 ───────── */
const live = (gen) => G && G.gen === gen && GEN === gen;
const seatWind = (p) => (p - H.dealer + 4) % 4;
const closedHand = (P) => P.melds.every((m) => m.kind === 'ankan');
const doraInd = () => Array.from({ length: H.doraN }, (_, i) => H.dead[2 * i]);
const uraInd = () => Array.from({ length: H.doraN }, (_, i) => H.dead[2 * i + 1]);
function visibleCounts() {
  const v = new Array(34).fill(0);
  for (const P of H.P) {
    for (const d of P.pond) if (!d.taken) v[tt(d.id)]++;
    for (const m of P.melds) for (const id of m.tiles) v[tt(id)]++;
  }
  for (const id of doraInd()) v[tt(id)]++;
  return v;
}
function ctxFor(p, win, f = {}) {
  const P = H.P[p];
  const first = H.noCalls && P.pond.length === 0;
  return {
    hand: f.tsumo ? P.hand.slice() : [...P.hand, win], win, melds: P.melds.map((m) => ({ kind: m.kind, tiles: m.tiles })),
    tsumo: !!f.tsumo, riichi: P.riichi > 0, doubleRiichi: P.riichi === 2, ippatsu: P.ippatsu,
    seatWind: seatWind(p), roundWind: 0, dealer: p === H.dealer,
    doraInd: doraInd().map(tt), uraInd: P.riichi ? uraInd().map(tt) : [],
    haitei: !!f.tsumo && !f.rinshan && H.wall.length === 0, houtei: !f.tsumo && !f.chankan && H.wall.length === 0,
    rinshan: !!f.rinshan, chankan: !!f.chankan,
    tenhou: !!f.tsumo && first && p === H.dealer, chiihou: !!f.tsumo && first && p !== H.dealer
  };
}
function furiten(p) {
  const P = H.P[p];
  if (P.skipRon || P.riichiFuriten) return true;
  return MJ.waits(MJ.counts(P.hand), P.melds.length).some((t) => P.disc.has(t));
}
function ronCheck(p, id, f = {}) {
  const P = H.P[p];
  const c = MJ.counts(P.hand); c[tt(id)]++;
  if (MJ.shanten(c, P.melds.length) !== -1 || furiten(p)) return null;
  return MJ.evaluate(ctxFor(p, id, f));
}
function dangerFor(p) {
  const threats = H.P.map((P, q) => q).filter((q) => q !== p && H.P[q].riichi);
  if (!threats.length) return null;
  let safe = null;
  for (const q of threats) { const s = new Set(H.P[q].disc); safe = safe ? new Set([...safe].filter((t) => s.has(t))) : s; }
  return { threat: true, safe };
}

/* ───────── 画面 ───────── */
function renderCenter() {
  $('.mj-rnd').textContent = `东 ${G.round + 1} 局`;
  $('.mj-hb').textContent = `${G.honba} 本场 · 供托 ${G.sticks}`;
  $('.mj-dh').textContent = `本场 × ${G.honba}`;
  $('.mj-dk').textContent = `供托 × ${G.sticks}`;
  $('.mj-left').innerHTML = `余 <b>${H ? H.wall.length : 70}</b>`;
  for (let r = 0; r < 4; r++) {
    const cs = stage.querySelector(`.mj-cs[data-r="${r}"]`);
    cs.querySelector('b').textContent = WIND[seatWind(r)];
    cs.querySelector('span').textContent = G.score[r];
    cs.classList.toggle('on', H?.turn === r && !H.done);
    cs.classList.toggle('oya', r === H.dealer);
    cs.classList.toggle('ri', !!H.P[r].riichi);
  }
}
function renderDora() {
  $('.mj-dora div').innerHTML = Array.from({ length: 5 }, (_, i) => TL.html(i < H.doraN ? H.dead[2 * i] : -1)).join('');
}
function renderCards() {
  for (let r = 0; r < 4; r++) {
    const c = cardEl(r), s = G.seats[r];
    c.querySelector('b').textContent = s.name;
    c.querySelector('.mj-pinfo span').textContent = G.score[r].toLocaleString('en-US');
    const w = c.querySelector('.mj-wind');
    w.textContent = WIND[seatWind(r)];
    w.classList.toggle('oya', r === H.dealer);
    c.classList.toggle('ri', !!H.P[r].riichi);
    c.classList.toggle('turn', H.turn === r && !H.done);
    sideEl(r).classList.toggle('ri', !!H.P[r].riichi);   // 桌上那根立直棒
  }
}
function meldHtml(m) {
  const fresh = Date.now() - (m.at || 0) < 500 ? ' new' : '';   // 只有刚鸣的那组放落下动画
  if (m.kind === 'ankan') return `<span class="mj-meld${fresh}">${TL.html(-1)}${TL.html(m.tiles[1])}${TL.html(m.tiles[2])}${TL.html(-1)}</span>`;
  const rest = m.tiles.filter((x) => x !== m.called && x !== m.added).sort(byId).map((x) => TL.html(x));
  const side = m.kind === 'kakan' ? `<span class="mj-kk">${TL.html(m.added, 'side')}${TL.html(m.called, 'side')}</span>` : TL.html(m.called, 'side');
  // 从上家吃 / 碰来的横放在最左，对家的放中间，下家的放最右
  rest.splice(m.from === 3 ? 0 : m.from === 2 ? 1 : rest.length, 0, side);
  return `<span class="mj-meld${fresh}">${rest.join('')}</span>`;
}
function renderPond(r, anim = false, held = false) {
  const P = H.P[r];
  const rows = [];
  P.pond.forEach((d, i) => {
    const last = H.last && H.last.by === r && i === P.pond.length - 1 && !d.taken;
    const cls = `${d.side ? 'side ' : ''}${d.taken ? 'taken ' : ''}${anim && i === P.pond.length - 1 ? 'new ' : ''}${held && i === P.pond.length - 1 ? 'held ' : ''}${last ? 'last' : ''}`;
    (rows[Math.min(2, Math.floor(i / 6))] ||= []).push(TL.html(d.id, cls));   // 第三行打满了就一直往后接
  });
  sideEl(r).querySelector('.mj-pond').innerHTML = rows.map((x) => `<div class="mj-prow">${x.join('')}</div>`).join('');
}
function renderOpp(r, reveal = false) {
  const P = H.P[r], el = sideEl(r);
  const hand = P.hand.filter((x) => x !== P.drawn).sort(byId);
  el.querySelector('.mj-oh').classList.toggle('open', reveal);   // 摊牌时手牌放倒在桌上
  el.querySelector('.mj-oh').innerHTML = reveal
    ? `${hand.map((x) => TL.html(x, 'open')).join('')}${P.drawn != null ? '<i class="mj-gap"></i>' + TL.html(P.drawn, 'open') : ''}`
    : `${hand.map(() => TL.html(-1, 'stand')).join('')}${P.drawn != null ? '<i class="mj-gap"></i>' + TL.html(-1, 'stand drawn') : ''}`;
  el.querySelector('.mj-om').innerHTML = P.melds.map(meldHtml).join('');
}
function tenpaiMap(P) {
  // 14 张时：打哪张能听牌（手牌上方的小金三角），结果按手牌缓存
  const key = P.hand.slice().sort(byId).join(',') + '|' + P.melds.length;
  if (waitCache.key === key) return waitCache.tp;
  const tp = new Map();
  if ((P.hand.length - 2) % 3 === 0) {
    const c = MJ.counts(P.hand);
    for (const t of new Set(P.hand.map(tt))) {
      c[t]--;
      if (MJ.shanten(c, P.melds.length) === 0) tp.set(t, MJ.waits(c, P.melds.length));
      c[t]++;
    }
  }
  waitCache = { key, tp };
  return tp;
}
function renderMine(drawAnim = false) {
  const P = H.P[0];
  if (swapSel) return renderSwapHand();
  const self = pending?.kind === 'self';
  const hand = P.hand.filter((x) => x !== P.drawn).sort(byId);
  const tp = self && !P.riichi ? tenpaiMap(P) : new Map();
  const only = P.hand.some((x) => tt(x) !== P.kuikae);
  const ok = (id) => {
    if (!self) return false;
    if (P.riichi) return id === P.drawn;
    if (riichiMode) return pending.opts.riichi.includes(tt(id));
    return !(P.kuikae >= 0 && tt(id) === P.kuikae && only);
  };
  const cls = (id) => `${ok(id) ? 'ok' : self ? 'no' : ''}${tp.has(tt(id)) ? ' tp' : ''}${P.fresh?.has(id) ? ' fresh' : ''}`;
  $('.mj-hand').innerHTML = hand.map((id) => TL.html(id, cls(id))).join('')
    + (P.drawn != null ? '<i class="mj-gap"></i>' + TL.html(P.drawn, `drawn ${drawAnim ? 'in ' : ''}${cls(P.drawn)}`) : '');
  $('.mj-hand').classList.toggle('mine', self);
  $('.mj-mymelds').innerHTML = P.melds.map(meldHtml).join('');
  // 13 张听牌时，左边常驻一个「听」：听哪几张、还剩几张、振听没有
  const tb = $('.mj-tenpai');
  if (!self && (P.hand.length - 1) % 3 === 0 && H && !H.done) {
    const ws = MJ.waits(MJ.counts(P.hand), P.melds.length);
    if (ws.length && MJ.shanten(MJ.counts(P.hand), P.melds.length) === 0) {
      tb.innerHTML = `<small>${furiten(0) ? '<em>振听</em>' : '听牌'}</small>${waitTiles(ws, P.hand)}`;
      tb.classList.add('show');
      return;
    }
  }
  tb.classList.remove('show');
}
function waitTiles(ws, hand) {
  const v = visibleCounts(), mine = MJ.counts(hand);
  return ws.map((t) => { const left = Math.max(0, 4 - v[t] - mine[t]); return `<span class="mj-w ${left ? '' : 'zero'}">${TL.html(t * 4 + 1)}<b>${left}</b></span>`; }).join('');
}
function renderActs() {
  const el = $('.mj-acts');
  if (!pending) { el.innerHTML = ''; return; }
  const o = pending.opts, P = H.P[0];
  const btn = (a, text, cls = '') => `<button type="button" class="mj-act ${a} ${cls}" data-a="${a}">${text}</button>`;
  let html = '';
  if (subPick === 'chi') html = o.chi.map((use, i) => `<button type="button" class="mj-combo" data-a="chi" data-i="${i}">${[...use, o.tile].sort(byId).map((x) => TL.html(x, x === o.tile ? 'called' : '')).join('')}</button>`).join('') + btn('back', '返回');
  else if (subPick === 'kan') html = o.kans.map((k, i) => `<button type="button" class="mj-combo" data-a="kan" data-i="${i}">${TL.html(k.t * 4 + 1)}${TL.html(k.t * 4 + 2)}${TL.html(k.t * 4 + 3)}${TL.html(k.t * 4)}</button>`).join('') + btn('back', '返回');
  else if (pending.kind === 'self') {
    if (o.riichi.length && !P.riichi) html += btn('riichi', riichiMode ? '取消立直' : '立直', riichiMode ? 'on' : '');
    if (o.kans.length) html += btn('kan', '杠');
    if (o.tsumo) html += btn('tsumo', '自摸', 'hot');
    if (P.riichi && (o.tsumo || o.kans.length)) html += btn('skip', '跳过');
  } else {
    if (o.chi?.length) html += btn('chi', '吃');
    if (o.pon) html += btn('pon', '碰');
    if (o.minkan) html += btn('minkan', '杠');
    if (o.ron) html += btn('ron', '荣和', 'hot');
    html += btn('skip', '跳过');
  }
  el.innerHTML = html;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}
function renderAll() {
  renderCenter(); renderDora(); renderCards();
  for (let r = 0; r < 4; r++) { renderPond(r); if (r) renderOpp(r); }
  renderMine();
  renderActs();
}

/* ───────── 演出 ───────── */
const bubTimers = {};
function say(r, text, ms = 2600) {
  if (!r && r !== 0) return;
  if (r === 0) return;   // 你自己不说话
  const b = cardEl(r).querySelector('.mj-bub');
  b.textContent = text;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  clearTimeout(bubTimers[r]);
  bubTimers[r] = setTimeout(() => b.classList.remove('show'), ms);
}
function toast(main, sub = '', ms = 1500) {
  const t = $('.mj-toast');
  t.innerHTML = `<b>${main}</b>${sub ? `<small>${sub}</small>` : ''}`;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), ms);
}
function callFx(r, text) {
  const fx = document.createElement('div');
  fx.className = `mj-fx r${r}`;
  fx.textContent = text;
  stage.append(fx);
  tock(0.6, 0.22);
  setTimeout(() => fx.remove(), 1100);
}
async function cutIn(r, text) {
  const s = G.seats[r], el = $('.mj-cut');
  const kind = text === '立直' ? 'riichi' : 'win';
  const pose = kind === 'riichi' ? '04-point-up' : text === '自摸' ? '39-peace-sign' : '27-cheer';
  const art = s.rig ? `<img src="${POSE(s.rig, pose)}" alt="">` : `<span class="mj-cut-me">${ava('user')}</span>`;
  // 立直：在那个人的座位旁边斜着切进一块小牌子（半身像 + 大字）；和了：横贯全场的大色带
  el.innerHTML = kind === 'riichi'
    ? `<div class="mj-cut-plate"><div class="mj-cut-art">${art}</div><b>${text}</b><small>${h(s.name)}</small></div>`
    : `<div class="mj-cut-band"><i></i></div>${art}<div class="mj-cut-txt"><b>${text}</b><small>${h(s.name)}</small></div>`;
  el.className = `mj-cut show ${kind} r${r}`;
  tock(0.5, 0.25); setTimeout(() => tock(0.7, 0.2), 140);
  await sleep(kind === 'riichi' ? 1350 : 1600);
  el.classList.add('out');
  await sleep(260);
  el.className = 'mj-cut';
}

/* ───────── 出牌的手 ─────────
   每次打牌，从那个人那边伸过来一只手，指尖捏着那张牌，放进牌河的位置，再缩回去。
   手是 SVG 画的（手背朝上、四指并拢压着牌），袖子颜色按角色：你是红的，小鲸鱼深蓝女仆袖，Claude 白袖橙边…… */
const SLEEVE = { user: ['#c8323a', '#fff1ea'], deepseek: ['#24407e', '#ffffff'], claude: ['#f3eee6', '#e07a33'], gpt: ['#eceff5', '#a3acbf'], qwen: ['#4b5fc4', '#e8ecff'] };
// 每家：手指朝哪（你朝上，对家朝下……）、远近缩放、从哪边伸进来
const ARM = { 0: { rot: 0, s: 1, from: [40, 400] }, 1: { rot: -90, s: 0.74, from: [420, 30] }, 2: { rot: 180, s: 0.62, from: [-30, -340] }, 3: { rot: 90, s: 0.74, from: [-420, 30] } };
// 手：手背朝上、食指中指压着牌、拇指从左下捏住牌边。每根手指 / 手背 / 拇指都有自己的明暗渐变（中间亮、两边暗，看着是圆的），
// 指甲带一点高光；袖子是一根长圆筒（底色按角色，上面叠一层左右暗中间亮的光），袖口一圈蕾丝花边。
// 坐标：viewBox 160×800，(80, 0) 对着手里那张牌的中心。
const SCALLOPS = (() => {
  // 袖口上沿那条弧线 (36,186)→(124,186)，控制点 (80,168)，沿着排 10 个小半圆
  let out = '';
  for (let i = 0; i <= 9; i++) {
    const t = i / 9, x = (1 - t) * (1 - t) * 36 + 2 * (1 - t) * t * 80 + t * t * 124, y = (1 - t) * (1 - t) * 186 + 2 * (1 - t) * t * 168 + t * t * 186;
    out += `<circle cx="${x.toFixed(1)}" cy="${(y - 2).toFixed(1)}" r="5.6"/>`;
  }
  return out;
})();
const FINGERS = (() => {
  const one = ({ cx, base, tip, w, rot }) => {
    const l = cx - w / 2, r = cx + w / 2, nw = w * 0.62, nh = w * 0.78, ny = tip + 2.6;
    const body = `M${l} ${base} L${l + 0.5} ${tip + w * 0.85} Q${l + 0.5} ${tip} ${cx} ${tip} Q${r - 0.5} ${tip} ${r - 0.5} ${tip + w * 0.85} L${r} ${base} Z`;
    const crease = [0.4, 0.68].map((k) => { const y = (tip + (base - tip) * k).toFixed(1); return `M${(cx - w * 0.32).toFixed(1)} ${y} q${(w * 0.32).toFixed(1)} 3 ${(w * 0.64).toFixed(1)} 0`; }).join(' ');
    return `<g transform="rotate(${rot} ${cx} ${base})"><path class="fg" fill="url(#mjFing)" d="${body}"/><path fill="url(#mjTipShade)" d="${body}"/>
      <path class="crease" d="${crease}"/><path class="nail" d="M${cx - nw / 2} ${ny + nh} Q${cx - nw / 2} ${ny} ${cx} ${ny} Q${cx + nw / 2} ${ny} ${cx + nw / 2} ${ny + nh} Q${cx} ${ny + nh + 3} ${cx - nw / 2} ${ny + nh} Z"/>
      <ellipse class="gl" cx="${(cx - nw * 0.2).toFixed(1)}" cy="${(ny + nh * 0.42).toFixed(1)}" rx="1.5" ry="${(nh * 0.28).toFixed(1)}"/></g>`;
  };
  const thumb = `<g transform="rotate(-6 48 170)"><path class="fg" fill="url(#mjFing)" d="M50 176 C34 164 21 134 18 106 C17 93 24 86 32 89 C40 92 42 106 45 120 C48 136 56 150 64 158 Z"/>
    <path class="nail" d="M19.5 104 Q19 93 25.5 92 Q31.5 92.5 31.5 101 Q25 106 19.5 104 Z"/><ellipse class="gl" cx="23" cy="97" rx="1.4" ry="2.6"/>
    <path class="crease" d="M24 124 q6 1 11 -3"/></g>`;
  return thumb
    + [{ cx: 112.5, base: 100, tip: 38, w: 13.5, rot: 9 }, { cx: 94, base: 96, tip: 15, w: 17, rot: 3.5 }, { cx: 54, base: 98, tip: 10, w: 17, rot: -4 }, { cx: 74, base: 96, tip: 2, w: 18, rot: -0.5 }].map(one).join('')
    + '<g class="valley"><ellipse cx="64" cy="98" rx="4" ry="6"/><ellipse cx="84" cy="97" rx="4" ry="6"/><ellipse cx="103.5" cy="99" rx="3.5" ry="5.5"/></g>'
    + '<g class="knuckle"><ellipse cx="54" cy="99" rx="6" ry="3"/><ellipse cx="74" cy="97" rx="6.5" ry="3.2"/><ellipse cx="94" cy="97" rx="6" ry="3"/><ellipse cx="112" cy="101" rx="5" ry="2.6"/></g>';
})();const HAND_SVG = `<svg viewBox="0 0 160 800" aria-hidden="true"><defs>
  <linearGradient id="mjTube" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".42"/><stop offset=".2" stop-color="#000" stop-opacity=".1"/><stop offset=".44" stop-color="#fff" stop-opacity=".26"/><stop offset=".62" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#000" stop-opacity=".46"/></linearGradient>
  <linearGradient id="mjFing" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#e2a48b"/><stop offset=".28" stop-color="#ffece2"/><stop offset=".52" stop-color="#fff7f2"/><stop offset=".8" stop-color="#f6cdb9"/><stop offset="1" stop-color="#d9957c"/></linearGradient>
  <linearGradient id="mjTipShade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#c47c63" stop-opacity=".28"/></linearGradient>
  <radialGradient id="mjBack" cx=".48" cy=".32" r=".75"><stop offset="0" stop-color="#fff5ef"/><stop offset=".55" stop-color="#f9d8c7"/><stop offset="1" stop-color="#e3a58c"/></radialGradient>
  <linearGradient id="mjNail" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff4f2"/><stop offset=".6" stop-color="#f8cfc8"/><stop offset="1" stop-color="#eeb0a6"/></linearGradient>
</defs>
<g class="sleeve"><path class="sl" d="M38 190 Q80 174 122 190 L156 800 L4 800 Z"/><path fill="url(#mjTube)" d="M38 190 Q80 174 122 190 L156 800 L4 800 Z"/>
  <path class="fold" d="M58 250 Q66 300 56 370 M104 280 Q95 340 105 430 M80 400 Q88 470 78 560 M48 470 Q56 540 44 640 M116 520 Q108 600 120 690"/></g>
<g class="skin"><path fill="url(#mjBack)" d="M50 206 C44 172 36 136 38 106 Q40 92 53 90 L111 88 Q124 90 125 105 C126 136 118 172 110 206 Z"/></g>
${FINGERS}<path class="tendon" d="M56 106 Q60 150 66 190 M74 104 Q76 150 78 192 M93 104 Q91 150 90 192 M110 108 Q105 150 101 190"/>
<path class="hl" d="M44 112 Q42 140 48 176"/>
<g class="cuff"><path class="cf" d="M36 188 Q80 170 124 188 L127 226 Q80 208 33 226 Z"/><path fill="url(#mjTube)" d="M36 188 Q80 170 124 188 L127 226 Q80 208 33 226 Z"/>
  <g class="lace">${SCALLOPS}</g><path class="trim" d="M35 214 Q80 197 125 214"/></g>
</svg>`;
// 每次出牌：整只手从那家那边滑过来（离桌面高一点，影子散、离得远），到了以后往下一压把牌放下（影子收紧变深），再抬起来缩回去
async function reach(p, id, slot) {
  if (!slot) return null;
  const sb = stage.getBoundingClientRect(), k = sb.width / 1280 || 1, tb = slot.getBoundingClientRect();
  const x = (tb.left + tb.width / 2 - sb.left) / k, y = (tb.top + tb.height / 2 - sb.top) / k;
  const a = ARM[p], [sl, cf] = SLEEVE[G.seats[p].rig || 'user'] || SLEEVE.user;
  const arm = document.createElement('div');
  arm.className = 'mj-arm';
  arm.style.left = x + 'px'; arm.style.top = y + 'px';
  arm.innerHTML = `<div class="mj-arm-in" style="--rot:${a.rot}deg;--s:${a.s};--sl:${sl};--cf:${cf}"><i class="mj-arm-sh"></i><div class="mj-arm-lift">${TL.html(id)}${HAND_SVG}</div></div>`;
  stage.append(arm);
  const [fx, fy] = a.from, d = 340 * pace;
  const ease = 'cubic-bezier(.25, .8, .35, 1)';
  const move = arm.animate([
    { transform: `translate(${fx}px, ${fy}px)`, opacity: 0 },
    { transform: `translate(${fx * 0.3}px, ${fy * 0.3}px)`, opacity: 1, offset: 0.4 },
    { transform: 'translate(0, 0)' }
  ], { duration: d, easing: ease, fill: 'forwards' });
  arm.querySelector('.mj-arm-lift').animate([{ transform: 'scale(1.16)' }, { transform: 'scale(1.12)', offset: 0.7 }, { transform: 'scale(.96)', offset: 0.92 }, { transform: 'scale(1)' }], { duration: d, easing: 'ease-out', fill: 'forwards' });
  arm.querySelector('.mj-arm-sh').animate([{ transform: 'translate(26px, 70px) scale(1.35)', opacity: 0 }, { transform: 'translate(20px, 56px) scale(1.25)', opacity: 0.22, offset: 0.7 }, { transform: 'translate(6px, 18px) scale(1)', opacity: 0.55 }], { duration: d, easing: 'ease-out', fill: 'forwards' });
  try { await move.finished; } catch {}
  arm.querySelector('.mj-arm-lift > .mj-t').style.opacity = '0';   // 牌已经放到桌上了
  return arm;
}
function retract(arm, p) {
  if (!arm) return;
  const [fx, fy] = ARM[p].from, d = 280 * pace, delay = 70 * pace;
  arm.querySelector('.mj-arm-lift').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }], { duration: d * 0.5, delay, easing: 'ease-out', fill: 'forwards' });
  arm.querySelector('.mj-arm-sh').animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: d * 0.6, delay, fill: 'forwards' });
  arm.animate([{ transform: 'translate(0, 0)', opacity: 1 }, { transform: `translate(${fx}px, ${fy}px)`, opacity: 0 }],
    { duration: d, delay, easing: 'cubic-bezier(.5, 0, .8, .4)', fill: 'forwards' }).finished.catch(() => {}).then(() => arm.remove());
}

/* ───────── 你的操作 ───────── */
function ask(kind, opts) {
  const P = H.P[0];
  // 右边那排开关：自动和、自动摸切
  if (autoWin && (kind === 'self' ? opts.tsumo : opts.ron)) return sleep(350).then(() => ({ type: kind === 'self' ? 'tsumo' : 'ron' }));
  if (autoCut && kind === 'self' && P.drawn != null && !opts.tsumo && !opts.kans.length && !opts.riichi.length) return sleep(450).then(() => ({ type: 'discard', id: P.drawn }));
  return new Promise((resolve) => { pending = { kind, opts, resolve }; riichiMode = false; subPick = ''; renderActs(); renderMine(); startClock(); });
}
function answer(v) {
  if (!pending) return;
  const p = pending;
  stopClock();
  pending = null; riichiMode = false; subPick = '';
  $('.mj-wait').classList.remove('show');
  renderActs(); renderMine();
  p.resolve(v);
}

// 计时：右下角「8+20」——前面是这一手的时间，后面是备用时间
function startClock() {
  stopClock();
  const t0 = Date.now(), el = $('.mj-clock');
  el.classList.add('show');
  const tick = () => {
    if (!pending) return;
    const used = (Date.now() - t0) / 1000;
    const base = Math.max(0, TURN_S - used), left = Math.max(0, bank - Math.max(0, used - TURN_S));
    el.querySelector('b').textContent = Math.ceil(base);
    el.querySelector('span').textContent = '+' + Math.ceil(left);
    el.classList.toggle('low', base <= 0);
    if (base <= 0 && left <= 0) {
      // 时间到：自己的回合打出摸到的那张（没有就打最右边能打的），别人打牌时就跳过
      bank = 0;
      if (pending.kind === 'call') return answer({ type: 'skip' });
      const ok = [...stage.querySelectorAll('.mj-hand .mj-t.ok')];
      const P = H.P[0];
      const id = ok.some((t) => +t.dataset.id === P.drawn) ? P.drawn : +ok[ok.length - 1]?.dataset.id;
      return answer({ type: 'discard', id, riichi: riichiMode });
    }
    clock.timer = setTimeout(tick, 200);
  };
  clock = { t0, timer: null };
  tick();
}
function stopClock() {
  if (!clock) return;
  clearTimeout(clock.timer);
  bank = Math.max(0, bank - Math.max(0, (Date.now() - clock.t0) / 1000 - TURN_S));
  clock = null;
  $('.mj-clock').classList.remove('show', 'low');
}

/* ───────── 开场：四位并排的斜切立绘 ───────── */
async function intro(gen) {
  const el = $('.mj-intro');
  el.innerHTML = `<div class="mj-intro-row">${G.seats.map((s, q) => `<div class="mj-ip" style="--i:${q}">
      ${s.rig ? `<img src="${POSE(s.rig, ['01-wave', '12-hands-hips', '39-peace-sign', '02-welcome'][q])}" alt="">` : `<span class="mj-ip-me">${ava('user')}</span>`}
      <div class="mj-ip-name"><em>${WIND[(q - G.oya0 + 4) % 4]}</em><b>${h(s.name)}</b></div></div>`).join('')}</div>
    <div class="mj-intro-title"><small>RIICHI MAHJONG · 东风战</small><b>对局开始</b></div>`;
  el.hidden = false;
  el.classList.remove('out');
  tock(0.6, 0.2);
  await new Promise((r) => setTimeout(r, 2600));
  if (!live(gen)) return;
  el.classList.add('out');
  await new Promise((r) => setTimeout(r, 450));
  el.hidden = true;
}

/* ───────── 换三张 ─────────
   每局发完牌：你挑三张（AI 先替你标三张「推荐」），她们也各挑三张扣在面前；
   中间转一圈箭头「换牌中 · 本局逆时针换牌」，三张三张地滑到下一家（逆时针 = 给下家，顺时针 = 给上家，或者对家互换），
   你换到的三张在手里抬起来亮一下，再归位。开局弹窗里可以关掉。 */
const SWAP_KEY = 'qq-mahjong-swap';
let swapOpt = (() => { try { return localStorage.getItem(SWAP_KEY) !== '0'; } catch { return true; } })();
let swapSel = null;   // 你正在挑：{ sel: Set<id>, rec: [id], resolve, timer }
const SWAP_S = 15;
const SWAP_DIR = [{ k: 1, name: '逆时针换牌' }, { k: 3, name: '顺时针换牌' }, { k: 2, name: '对家换牌' }];
// 每家三张牌扣在面前的位置（画面坐标）、朝向、远近缩放
const SWAP_POS = [[640, 600, 0, 1], [968, 360, -90, 0.8], [640, 206, 180, 0.68], [312, 360, 90, 0.8]];
function pickThree(hand) {
  const rest = hand.slice(), out = [];
  for (let i = 0; i < 3; i++) { const id = MJ.chooseDiscard(rest, 0).id; out.push(id); rest.splice(rest.indexOf(id), 1); }
  return out;
}
function renderSwapHand() {
  const P = H.P[0], { sel, rec } = swapSel;
  $('.mj-hand').innerHTML = P.hand.slice().sort(byId).map((id) => TL.html(id, `ok${sel.has(id) ? ' sel' : ''}${rec.includes(id) ? ' rec' : ''}`)).join('');
  $('.mj-hand').classList.add('mine');
  $('.mj-swapbar b').textContent = sel.size;
  $('.mj-swapok').classList.toggle('ready', sel.size === 3);
}
function toggleSwap(id) {
  const { sel } = swapSel;
  if (sel.has(id)) sel.delete(id);
  else if (sel.size < 3) sel.add(id);
  else return;
  tock(1.15, 0.1);
  renderSwapHand();
}
function askSwap(rec) {
  return new Promise((resolve) => {
    swapSel = { sel: new Set(), rec, resolve, timer: null };
    stage.classList.add('swapping');
    renderSwapHand();
    // 倒计时：到点了还没选够，就用推荐的三张补齐
    const t0 = Date.now(), el = $('.mj-clock');
    el.classList.add('show');
    const tick = () => {
      if (!swapSel) return;
      const left = Math.max(0, SWAP_S - (Date.now() - t0) / 1000);
      el.querySelector('b').textContent = Math.ceil(left);
      el.querySelector('span').textContent = '';
      el.classList.toggle('low', left <= 5);
      if (left <= 0) return finishSwap();
      swapSel.timer = setTimeout(tick, 200);
    };
    tick();
  });
}
function finishSwap() {
  if (!swapSel) return;
  const { sel, rec, resolve, timer } = swapSel;
  clearTimeout(timer);
  for (const id of [...rec, ...H.P[0].hand]) { if (sel.size >= 3) break; sel.add(id); }
  swapSel = null;
  stage.classList.remove('swapping');
  $('.mj-clock').classList.remove('show', 'low');
  resolve([...sel]);
}
// 中间那圈箭头：四段弧，每段一个箭头，整圈按换牌方向转
const RING = (() => {
  const seg = [0, 1, 2, 3].map((i) => {
    const a0 = (i * 90 + 14) * Math.PI / 180, a1 = (i * 90 + 72) * Math.PI / 180, r = 130, c = 150;
    const p = (a) => [c + r * Math.cos(a), c + r * Math.sin(a)].map((v) => v.toFixed(1)).join(' ');
    const tip = a1 + 0.12, back = a1 - 0.08;
    const head = [[c + r * Math.cos(tip), c + r * Math.sin(tip)], [c + (r + 13) * Math.cos(back), c + (r + 13) * Math.sin(back)], [c + (r - 13) * Math.cos(back), c + (r - 13) * Math.sin(back)]].map((q) => q.map((v) => v.toFixed(1)).join(' '));
    return `<path class="arc" d="M${p(a0)} A${r} ${r} 0 0 1 ${p(a1)}"/><path class="head" d="M${head[0]} L${head[1]} L${head[2]} Z"/>`;
  }).join('');
  return `<svg class="mj-ring2" viewBox="0 0 300 300" aria-hidden="true">${seg}</svg>`;
})();
function swapGroup(q, ids, faceUp) {
  const g = document.createElement('div');
  g.className = 'mj-sg';
  const [x, y, rot, sc] = SWAP_POS[q];
  g.style.transform = `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${sc})`;
  g.innerHTML = `<div>${ids.map((id) => TL.html(faceUp ? id : -1)).join('')}</div>`;
  stage.append(g);
  g.animate([{ opacity: 0, transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${sc * 1.3})` }, { opacity: 1, transform: g.style.transform }], { duration: 260, easing: 'ease-out' });
  return g;
}
async function exchange(gen) {
  const dir = rand(SWAP_DIR);
  const give = [null, ...[1, 2, 3].map((q) => pickThree(H.P[q].hand))];
  const groups = [];
  // 她们先挑好，扣在面前
  [1, 2, 3].forEach((q, i) => setTimeout(() => {
    if (!live(gen)) return;
    for (const id of give[q]) H.P[q].hand.splice(H.P[q].hand.indexOf(id), 1);
    renderOpp(q);
    groups[q] = swapGroup(q, give[q], false);
    tock(0.9, 0.08);
  }, (500 + i * 700 + Math.random() * 400) * pace));
  give[0] = await askSwap(pickThree(H.P[0].hand));
  if (!live(gen)) return;
  for (const id of give[0]) H.P[0].hand.splice(H.P[0].hand.indexOf(id), 1);
  renderMine();
  groups[0] = swapGroup(0, give[0], true);
  tock(1.05, 0.12);
  while (groups.filter(Boolean).length < 4) { await sleep(120); if (!live(gen)) return; }   // 等她们都扣好
  await sleep(350);
  // 换牌中
  const fx = $('.mj-swapfx');
  fx.innerHTML = `${RING}<div class="mj-swaptxt"><b>换牌中</b><small>本局${dir.name}</small></div>`;
  fx.className = `mj-swapfx show ${dir.k === 3 ? 'cw' : dir.k === 1 ? 'ccw' : 'opp'}`;
  await sleep(1300);
  if (!live(gen)) return;
  const dur = 620 * pace;
  for (let q = 0; q < 4; q++) {
    const to = (q + dir.k) % 4, [x, y, rot, sc] = SWAP_POS[to];
    // 转的方向跟着走：逆时针换牌时牌也逆时针转过去
    const turn = dir.k === 1 ? -90 : dir.k === 3 ? 90 : 180;
    const [x0, y0, r0, s0] = SWAP_POS[q];
    groups[q].animate([{ transform: `translate(${x0}px, ${y0}px) rotate(${r0}deg) scale(${s0})` }, { transform: `translate(${x}px, ${y}px) rotate(${r0 + turn}deg) scale(${sc})` }], { duration: dur, easing: 'cubic-bezier(.45, .05, .3, 1)', fill: 'forwards' });
  }
  tock(0.7, 0.18);
  await sleep(720);
  if (!live(gen)) return;
  fx.classList.add('out');
  groups.forEach((g) => g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished.then(() => g.remove()));
  for (let q = 0; q < 4; q++) H.P[(q + dir.k) % 4].hand.push(...give[q]);
  H.P[0].fresh = new Set(give[(4 - dir.k) % 4]);   // 你收到的三张
  renderMine();
  for (let q = 1; q < 4; q++) renderOpp(q);
  tock(1.2, 0.14);
  await sleep(1500);
  fx.className = 'mj-swapfx';
  H.P[0].fresh = null;
  if (live(gen)) renderMine();
}

/* ───────── AI ───────── */
function yakuhaiFor(p, t) { return t >= 31 || t === 27 || t === 27 + seatWind(p); }
function openOk(p, t) {
  const P = H.P[p];
  if (P.melds.some((m) => m.kind !== 'chi' && yakuhaiFor(p, tt(m.tiles[0])))) return true;
  // 断幺：叫的牌、副露都没有幺九，手里的幺九也不多
  return !MJ.isYaochu(t) && P.melds.every((m) => m.tiles.every((x) => !MJ.isYaochu(tt(x)))) && P.hand.filter((x) => MJ.isYaochu(tt(x))).length <= 2;
}
function afterCallShanten(p, use) {
  const P = H.P[p];
  const rest = P.hand.filter((x) => !use.includes(x));
  return MJ.chooseDiscard(rest, P.melds.length + 1).shanten;
}
function aiCall(p, o) {
  const P = H.P[p], t = tt(o.tile);
  if (o.pon && yakuhaiFor(p, t)) return { type: 'pon' };
  if (!openOk(p, t)) return null;
  const cur = MJ.shanten(MJ.counts(P.hand), P.melds.length);
  if (o.pon && afterCallShanten(p, o.pon) < cur) return { type: 'pon' };
  if (o.chi) for (const use of o.chi) if (openOk(p, t) && use.every((x) => !MJ.isYaochu(tt(x)) || P.melds.some((m) => m.kind !== 'chi' && yakuhaiFor(p, tt(m.tiles[0])))) && afterCallShanten(p, use) < cur) return { type: 'chi', use };
  return null;
}
async function aiSelf(p, o) {
  await sleep(420 + Math.random() * 480);
  const P = H.P[p];
  if (o.tsumo) return { type: 'tsumo' };
  if (P.riichi) return o.kans.length ? { type: 'kan', ...o.kans[0] } : { type: 'discard', id: P.drawn };
  const cur = MJ.shanten(MJ.counts(P.hand), P.melds.length);
  for (const k of o.kans) {
    const c = MJ.counts(P.hand);
    c[k.t] -= k.kind === 'ankan' ? 4 : 1;
    if (MJ.shanten(c, P.melds.length + (k.kind === 'ankan' ? 1 : 0)) <= cur) return { type: 'kan', ...k };
  }
  let pool = P.hand;
  if (P.kuikae >= 0 && P.hand.some((x) => tt(x) !== P.kuikae)) pool = P.hand.filter((x) => tt(x) !== P.kuikae);
  const pick = MJ.chooseDiscard(pool, P.melds.length, { danger: dangerFor(p), visible: visibleCounts(), seatWind: seatWind(p), roundWind: 0 });
  return { type: 'discard', id: pick.id, riichi: pick.shanten === 0 && o.riichi.includes(tt(pick.id)) };
}

/* ───────── 一局 ───────── */
function selfOptions(p, { draw, rinshan }) {
  const P = H.P[p], c = MJ.counts(P.hand), m = P.melds.length;
  const o = { tsumo: null, kans: [], riichi: [] };
  if (draw && MJ.shanten(c, m) === -1) o.tsumo = MJ.evaluate(ctxFor(p, P.drawn, { tsumo: true, rinshan }));
  if (draw && H.wall.length > 0 && H.kans < 4) {
    for (let t = 0; t < 34; t++) {
      if (c[t] !== 4) continue;
      if (P.riichi) {
        // 立直后只能暗杠刚摸到的那张，而且不能改变听的牌
        if (t !== tt(P.drawn)) continue;
        const before = MJ.counts(P.hand.filter((x) => x !== P.drawn));
        const after = c.slice(); after[t] = 0;
        if (MJ.waits(before, m).join() !== MJ.waits(after, m + 1).join()) continue;
      }
      o.kans.push({ kind: 'ankan', t });
    }
    if (!P.riichi) P.melds.forEach((md, i) => { const t = tt(md.tiles[0]); if (md.kind === 'pon' && c[t]) o.kans.push({ kind: 'kakan', t, i }); });
  }
  if (!P.riichi && closedHand(P) && G.score[p] >= 1000 && H.wall.length >= 4) {
    for (const t of new Set(P.hand.map(tt))) { c[t]--; if (MJ.shanten(c, m) === 0) o.riichi.push(t); c[t]++; }
  }
  return o;
}

async function playHand(gen) {
  const wall = shuffle([...Array(136).keys()]);
  const dead = wall.splice(wall.length - 14);
  const dealer = (G.oya0 + G.round) % 4;
  H = {
    gen, wall, dead, doraN: 1, rinshan: 0, kans: 0, turn: dealer, dealer, noCalls: true, last: null, done: false, result: null,
    P: [0, 1, 2, 3].map(() => ({ hand: [], melds: [], pond: [], disc: new Set(), riichi: 0, ippatsu: false, skipRon: false, riichiFuriten: false, drawn: null, kuikae: -1, sideNext: false }))
  };
  for (let i = 0; i < 13; i++) for (let k = 0; k < 4; k++) H.P[(dealer + k) % 4].hand.push(wall.shift());
  waitCache = { key: '', tp: new Map() };
  bank = BANK_S;
  renderAll();
  $('.mj-hand').classList.remove('deal'); void stage.offsetWidth; $('.mj-hand').classList.add('deal');
  setTimeout(() => $('.mj-hand').classList.remove('deal'), 800);   // 发牌动画只放一次，之后重画手牌不再重播
  toast(`东 ${G.round + 1} 局`, `${G.seats[dealer].name} 坐庄 · ${G.honba} 本场`, 1700);
  tock(0.8);
  await sleep(1500);
  if (G.swap) { await exchange(gen); if (!live(gen)) return null; }
  let step = { p: dealer, draw: true };
  while (step) {
    if (!live(gen)) return null;
    step = await turn(gen, step);
  }
  return live(gen) ? H.result : null;
}

async function turn(gen, { p, draw, rinshan }) {
  const P = H.P[p];
  H.turn = p;
  if (draw) {
    if (rinshan) P.drawn = H.dead[10 + H.rinshan++];
    else { if (!H.wall.length) return ryuukyoku(gen); P.drawn = H.wall.shift(); }
    P.hand.push(P.drawn);
    if (!P.riichi) P.skipRon = false;
  } else P.drawn = null;
  renderCenter(); renderCards();
  if (p === 0) renderMine(true); else renderOpp(p);
  await sleep(p === 0 ? 120 : 260);
  if (!live(gen)) return null;
  const o = selfOptions(p, { draw, rinshan });
  let d;
  if (p === 0) {
    if (P.riichi && !o.tsumo && !o.kans.length) { await sleep(650); d = { type: 'discard', id: P.drawn }; }
    else d = await ask('self', o);
    if (d.type === 'skip') d = { type: 'discard', id: P.drawn };
  } else d = await aiSelf(p, o);
  if (!live(gen) || d.type === 'abort') return null;
  if (d.type === 'tsumo') return win(gen, p, null, o.tsumo, true, P.drawn);
  if (d.type === 'kan') return doKan(gen, p, d);
  return discard(gen, p, d.id, !!d.riichi);
}

async function discard(gen, p, id, riichi) {
  const P = H.P[p];
  P.hand.splice(P.hand.indexOf(id), 1);
  P.drawn = null; P.kuikae = -1;
  const dbl = riichi && H.noCalls && P.pond.length === 0;
  P.pond.push({ id, side: riichi || P.sideNext, taken: false });
  P.sideNext = false;
  P.disc.add(tt(id));
  if (!riichi) P.ippatsu = false;   // 立直后自己再打一张，一发就过了
  H.last = { id, by: p };
  for (let r = 0; r < 4; r++) if (r !== p && H.P[r].pond.length) renderPond(r);
  // 先把牌河里的位置占好（先藏着），手伸过去放下，再亮出来
  renderPond(p, false, true);
  if (p === 0) renderMine(); else renderOpp(p);
  const slot = sideEl(p).querySelector('.mj-pond .mj-t.held');
  const arm = await reach(p, id, slot);
  if (!live(gen)) { arm?.remove(); return null; }
  slot?.classList.remove('held'); slot?.classList.add('land');
  tock(1 + Math.random() * 0.15);
  retract(arm, p);
  if (riichi) { say(p, line('riichi', p)); await cutIn(p, '立直'); if (!live(gen)) return null; }
  const call = await checkCalls(gen, p, id);
  if (!live(gen) || call?.type === 'abort') return null;
  if (call?.type === 'ron') return win(gen, call.p, p, call.res, false, id);
  if (riichi) {
    P.riichi = dbl ? 2 : 1; P.ippatsu = true;
    G.score[p] -= 1000; G.sticks++;
    renderCards(); renderCenter();
  }
  if (call) return applyCall(gen, call, p, id);
  await sleep(p === 0 ? 260 : 120);
  return { p: (p + 1) % 4, draw: true };
}

/** 别人打出一张：荣和（按顺序头跳）> 碰 / 明杠 > 吃 */
async function checkCalls(gen, from, id) {
  const t = tt(id), last = H.wall.length === 0;
  const opts = [0, 1, 2, 3].map((q) => {
    if (q === from) return null;
    const P = H.P[q];
    const o = { tile: id, ron: ronCheck(q, id) };
    if (!last && !P.riichi) {
      const same = P.hand.filter((x) => tt(x) === t).sort((a, b) => MJ.isRed(a) - MJ.isRed(b));
      if (same.length >= 2) o.pon = same.slice(0, 2);
      if (same.length >= 3 && H.kans < 4) o.minkan = same.slice(0, 3);
      if (q === (from + 1) % 4 && t < 27) {
        const n = t % 9, find = (tp) => P.hand.find((x) => tt(x) === tp);
        o.chi = [[-2, -1], [-1, 1], [1, 2]].filter(([a, b]) => n + a >= 0 && n + b <= 8 && find(t + a) != null && find(t + b) != null).map(([a, b]) => [find(t + a), find(t + b)]);
        if (!o.chi.length) delete o.chi;
      }
    }
    return o.ron || o.pon || o.chi ? o : null;
  });
  if (!opts.some(Boolean)) return null;
  let human = null;   // 你已经回答过的
  const askHuman = async () => {
    if (human) return human;
    const o = opts[0];
    if (noCall && !o.ron) { human = { type: 'skip' }; return human; }
    human = await ask('call', o);
    if (human.type !== 'ron' && o.ron) { H.P[0].skipRon = true; if (H.P[0].riichi) H.P[0].riichiFuriten = true; }
    return human;
  };
  // 荣和：从放铳的下家开始数，第一个要和的人和
  for (let k = 1; k <= 3; k++) {
    const q = (from + k) % 4;
    if (!opts[q]?.ron) continue;
    if (q === 0) { const a = await askHuman(); if (!live(gen) || a.type === 'abort') return { type: 'abort' }; if (a.type === 'ron') return { type: 'ron', p: 0, res: opts[0].ron }; }
    else return { type: 'ron', p: q, res: opts[q].ron };
  }
  // 碰 / 明杠（同一种牌最多一个人能碰）
  for (let q = 0; q < 4; q++) {
    const o = opts[q];
    if (!o?.pon) continue;
    if (q === 0) {
      const a = await askHuman();
      if (!live(gen) || a.type === 'abort') return { type: 'abort' };
      if (a.type === 'pon') return { type: 'pon', p: 0, use: o.pon };
      if (a.type === 'minkan') return { type: 'minkan', p: 0, use: o.minkan };
      if (a.type === 'chi') return { type: 'chi', p: 0, use: a.use };
    } else {
      const a = aiCall(q, o);
      if (a?.type === 'pon') return { type: 'pon', p: q, use: o.pon };
    }
  }
  // 吃：只有下家能吃
  const q = (from + 1) % 4, o = opts[q];
  if (o?.chi) {
    if (q === 0) {
      const a = await askHuman();
      if (!live(gen) || a.type === 'abort') return { type: 'abort' };
      if (a.type === 'chi') return { type: 'chi', p: 0, use: a.use };
      if (a.type === 'pon' && o.pon) return { type: 'pon', p: 0, use: o.pon };
    } else {
      const a = aiCall(q, { tile: id, chi: o.chi });
      if (a?.type === 'chi') return { type: 'chi', p: q, use: a.use };
    }
  }
  return null;
}

async function applyCall(gen, call, from, id) {
  const F = H.P[from], q = call.p, P = H.P[q];
  const pd = F.pond[F.pond.length - 1];
  pd.taken = true;
  if (pd.side) F.sideNext = true;   // 立直宣言牌被叫走了，下一张横着放
  H.noCalls = false;
  H.P.forEach((x) => { x.ippatsu = false; });
  for (const x of call.use) P.hand.splice(P.hand.indexOf(x), 1);
  P.melds.push({ kind: call.type, tiles: [...call.use, id], called: id, from: (from - q + 4) % 4, at: Date.now() });
  H.last = null;
  renderPond(from);
  const word = { pon: '碰', chi: '吃', minkan: '杠' }[call.type];
  callFx(q, word);
  if (q) say(q, word + '！', 1400);
  if (q === 0) renderMine(); else renderOpp(q);
  await sleep(500);
  if (!live(gen)) return null;
  if (call.type === 'minkan') { H.kans++; H.doraN++; H.wall.pop(); renderDora(); return { p: q, draw: true, rinshan: true }; }
  P.kuikae = tt(id);
  return { p: q, draw: false };
}

async function doKan(gen, p, d) {
  const P = H.P[p];
  if (d.kind === 'ankan') {
    const tiles = P.hand.filter((x) => tt(x) === d.t);
    P.hand = P.hand.filter((x) => tt(x) !== d.t);
    P.melds.push({ kind: 'ankan', tiles: tiles.sort(byId), at: Date.now() });
  } else {
    const add = P.hand.find((x) => tt(x) === d.t);
    P.hand.splice(P.hand.indexOf(add), 1);
    const m = P.melds[d.i];
    m.kind = 'kakan'; m.tiles.push(add); m.added = add; m.at = Date.now();
    // 抢杠：加杠的那张别人正好能和
    for (let k = 1; k <= 3; k++) {
      const q = (p + k) % 4, res = ronCheck(q, add, { chankan: true });
      if (!res) continue;
      if (q === 0) {
        const a = await ask('call', { tile: add, ron: res });
        if (!live(gen) || a.type === 'abort') return null;
        if (a.type !== 'ron') { H.P[0].skipRon = true; continue; }
      }
      P.drawn = null;
      return win(gen, q, p, res, false, add);
    }
  }
  P.drawn = null;
  H.kans++; H.doraN++; H.wall.pop(); H.noCalls = false;
  H.P.forEach((x) => { x.ippatsu = false; });
  callFx(p, '杠');
  if (p) say(p, '杠！', 1400);
  renderDora(); renderCenter();
  if (p === 0) renderMine(); else renderOpp(p);
  await sleep(500);
  return { p, draw: true, rinshan: true };
}

/* ───────── 结算 ───────── */
async function win(gen, p, from, res, tsumo, winTile) {
  H.done = true;
  const deltas = [0, 0, 0, 0], hb = G.honba;
  if (tsumo) {
    for (let q = 0; q < 4; q++) if (q !== p) { const pay = (p === H.dealer ? res.tsumoOther : q === H.dealer ? res.tsumoDealer : res.tsumoOther) + hb * 100; deltas[q] -= pay; deltas[p] += pay; }
  } else { const pay = res.ron + hb * 300; deltas[from] -= pay; deltas[p] += pay; }
  deltas[p] += G.sticks * 1000;
  G.sticks = 0;
  renderCenter(); renderCards();
  if (p) say(p, line(tsumo ? 'tsumo' : 'ron', p));
  await cutIn(p, tsumo ? '自摸' : '荣和');
  if (!live(gen)) return null;
  if (from != null && from !== 0) say(from, line('dealIn', from));
  if (p === 0) { const q = 1 + Math.floor(Math.random() * 3); say(q, line('userWin', q)); }
  const P = H.P[p];
  const shown = tsumo ? P.hand.filter((x) => x !== winTile) : P.hand.slice();
  await showResult({ kind: 'win', p, from, tsumo, res, deltas, hand: shown.sort(byId), winTile, melds: P.melds, riichi: P.riichi });
  H.result = { renchan: p === H.dealer, draw: false };
  return null;
}

async function ryuukyoku(gen) {
  H.done = true;
  const ten = H.P.map((P) => MJ.shanten(MJ.counts(P.hand), P.melds.length) === 0);
  const n = ten.filter(Boolean).length;
  const deltas = [0, 0, 0, 0];
  if (n > 0 && n < 4) for (let q = 0; q < 4; q++) deltas[q] = ten[q] ? 3000 / n : -3000 / (4 - n);
  renderCenter(); renderCards();
  for (let r = 1; r < 4; r++) if (ten[r]) renderOpp(r, true);
  toast('流局', n ? `${n} 家听牌` : '全员不听', 1600);
  await sleep(1700);
  if (!live(gen)) return null;
  await showResult({ kind: 'draw', ten, deltas });
  H.result = { renchan: ten[H.dealer], draw: true };
  return null;
}

function countUp(el, from, to) {
  const t0 = performance.now(), dur = 900;
  const tick = () => { const k = Math.min(1, (performance.now() - t0) / dur); const e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e).toLocaleString('en-US'); if (k < 1) setTimeout(tick, 30); };
  setTimeout(tick, 30);
}
function showResult(d) {
  const el = $('.mj-res');
  const before = G.score.slice();
  const after = before.map((s, q) => s + d.deltas[q]);
  const rows = [0, 1, 2, 3].map((q) => `<div class="mj-dl ${d.deltas[q] > 0 ? 'up' : d.deltas[q] < 0 ? 'down' : ''}" style="--i:${q}">
    ${ava(G.seats[q].id, 'mj')}<b>${h(G.seats[q].name)}</b><em>${WIND[seatWind(q)]}</em>
    <span class="n" data-from="${before[q]}" data-to="${after[q]}">${before[q].toLocaleString('en-US')}</span>
    <i>${d.deltas[q] > 0 ? '+' : ''}${d.deltas[q] ? d.deltas[q].toLocaleString('en-US') : '±0'}</i></div>`).join('');
  let body;
  if (d.kind === 'win') {
    const s = G.seats[d.p], r = d.res;
    const total = d.deltas[d.p];
    body = `<div class="mj-res-card win">
      ${s.rig ? `<img class="mj-res-pose" src="${POSE(s.rig, d.tsumo ? '39-peace-sign' : '27-cheer')}" alt="">` : ''}
      <header><span class="mj-res-kind">${d.tsumo ? '自摸' : '荣和'}</span><div><b>${h(s.name)}</b><small>${d.tsumo ? '自摸和了' : `${h(G.seats[d.from].name)} 放铳`}</small></div></header>
      <div class="mj-res-hand">${d.hand.map((x) => TL.html(x)).join('')}<i class="mj-gap"></i>${TL.html(d.winTile, 'win')}${d.melds.length ? '<i class="mj-gap"></i>' + d.melds.map(meldHtml).join('') : ''}</div>
      <div class="mj-res-dora"><span>宝牌</span>${doraInd().map((x) => TL.html(x)).join('')}${d.riichi ? `<span>里宝牌</span>${uraInd().map((x) => TL.html(x)).join('')}` : ''}</div>
      <ol class="mj-yaku">${r.yaku.map((y, i) => `<li style="--i:${i}"><b>${h(y.name)}</b><span>${r.yakuman ? (y.han >= 26 ? '两倍役满' : '役满') : y.han + ' 番'}</span></li>`).join('')}</ol>
      <div class="mj-res-total" style="--i:${r.yaku.length}"><span>${r.yakuman ? '' : `${r.han} 番 ${r.fu} 符`}</span>${r.label ? `<em>${h(r.label)}</em>` : ''}<strong>${total.toLocaleString('en-US')}<small>点</small></strong></div>
      <div class="mj-deltas">${rows}</div>
      <button type="button" class="mj-next" data-mj="next">继续</button></div>`;
  } else {
    body = `<div class="mj-res-card draw">
      <header><span class="mj-res-kind">流局</span><div><b>荒牌流局</b><small>${d.ten.some(Boolean) ? '不听的人付听牌的人 3000 点' : '谁都没听牌'}</small></div></header>
      <div class="mj-ten">${[0, 1, 2, 3].map((q) => `<span class="${d.ten[q] ? 'y' : ''}">${h(G.seats[q].name)}<b>${d.ten[q] ? '听牌' : '不听'}</b></span>`).join('')}</div>
      ${d.ten[0] ? `<div class="mj-res-hand">${H.P[0].hand.slice().sort(byId).map((x) => TL.html(x)).join('')}</div>` : ''}
      <div class="mj-deltas">${rows}</div>
      <button type="button" class="mj-next" data-mj="next">继续</button></div>`;
  }
  el.innerHTML = body;
  el.hidden = false;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  setTimeout(() => { el.querySelectorAll('.mj-dl .n').forEach((n) => countUp(n, +n.dataset.from, +n.dataset.to)); }, 900 + (d.res?.yaku.length || 0) * 120);
  return new Promise((resolve) => {
    resWait = () => { resWait = null; G.score = after; el.hidden = true; resolve(); };
  });
}

/* ───────── 整场 ───────── */
async function startMatch(ids) {
  const gen = ++GEN;
  pending = null;
  const others = shuffle(ids.slice(0, 3));
  while (others.length < 3) others.push('路人' + '甲乙丙'[others.length]);   // 角色不够三位时拿路人补位
  const seats = [{ id: 'user', name: '你', rig: null }, ...others.map((id) => {
    const p = window.Squad.profile(id);
    return { id, name: p?.name || id, rig: RIGS.includes(p?.rig) ? p.rig : 'deepseek' };
  })];
  G = { gen, seats, score: [25000, 25000, 25000, 25000], oya0: Math.floor(Math.random() * 4), round: 0, honba: 0, sticks: 0, ids: ids.slice(0, 3), swap: swapOpt };
  if (!layer.isConnected) root.append(layer);   // squad-game.js 初始化时会清空 #squad-game，开局时再挂上去
  layer.hidden = false;
  root.classList.add('mj-on');
  stage.querySelector('.mj-final')?.remove();
  for (let r = 0; r < 4; r++) cardEl(r).querySelector('.mj-av').innerHTML = ava(seats[r].id, 'mj');
  fit();
  setTimeout(fit, 60);
  stage.classList.add('fresh');   // 开场前牌桌先空着，立绘挡在前面
  await intro(gen);
  if (!live(gen)) return;
  stage.classList.remove('fresh');
  [1, 2, 3].forEach((r, i) => setTimeout(() => live(gen) && say(r, line('start', r)), 1600 + i * 500));
  while (live(gen)) {
    const res = await playHand(gen);
    if (!res || !live(gen)) return;
    if (G.score.some((s) => s < 0)) break;
    const dealer = (G.oya0 + G.round) % 4;
    if (res.renchan) {
      G.honba++;
      // 东 4 局庄家连庄并且已经是第一，就到此为止
      if (G.round === 3 && G.score.every((s, q) => q === dealer || s < G.score[dealer])) break;
    } else { G.round++; G.honba = res.draw ? G.honba + 1 : 0; }
    if (G.round > 3) break;
  }
  if (live(gen)) finish(gen);
}

function finish(gen) {
  // 剩下的供托给第一名
  const order = [0, 1, 2, 3].sort((a, b) => G.score[b] - G.score[a] || ((a - G.oya0 + 4) % 4) - ((b - G.oya0 + 4) % 4));
  G.score[order[0]] += G.sticks * 1000; G.sticks = 0;
  const rank = (q) => order.indexOf(q) + 1;
  const hist = history();
  hist.unshift({ at: Date.now(), seats: G.seats.map((s, q) => ({ id: s.id, score: G.score[q], rank: rank(q) })), rank: rank(0) });
  try { localStorage.setItem(HIST_KEY, JSON.stringify(hist.slice(0, 30))); } catch {}
  const f = document.createElement('div');
  f.className = 'mj-final';
  f.innerHTML = `<div class="mj-final-card"><small>FINAL RESULT</small><h3>终局</h3>
    <ol>${order.map((q, i) => {
      const s = G.seats[q], kind = i === 0 ? 'top' : i === 3 ? 'last' : 'mid';
      const pose = i === 0 ? '27-cheer' : i === 3 ? '35-sad-head' : '01-wave';
      return `<li class="p${i + 1}" style="--i:${i}"><em>${i + 1}</em>${s.rig ? `<span class="mj-fpose" style="--img:url('${POSE(s.rig, pose)}')"></span>` : `<span class="mj-fme">${ava('user', 'mj')}</span>`}
        <div><b>${h(s.name)}</b><q>${q === 0 ? (i === 0 ? '你是第一名！' : `第 ${i + 1} 名`) : h(line(kind, q))}</q></div><span>${G.score[q].toLocaleString('en-US')}</span></li>`;
    }).join('')}</ol>
    <footer><button type="button" class="mj-chip" data-mj="leave">回游戏厅</button><button type="button" class="mj-next" data-mj="again">再来一场</button></footer></div>`;
  stage.append(f);
  tock(0.7, 0.2);
  document.dispatchEvent(new CustomEvent('mj-history'));
}

function quit() {
  GEN++;
  stage.querySelectorAll('.mj-arm, .mj-sg').forEach((x) => x.remove());
  if (swapSel) finishSwap();
  stage.classList.remove('swapping');
  $('.mj-swapfx').className = 'mj-swapfx';
  stopClock();
  $('.mj-intro').hidden = true;
  if (pending) { const p = pending; pending = null; p.resolve({ type: 'abort' }); }
  if (resWait) resWait();
  G = null;
  layer.hidden = true;
  root.classList.remove('mj-on');
  stage.querySelector('.mj-final')?.remove();
  $('.mj-cut').className = 'mj-cut';
  document.dispatchEvent(new CustomEvent('mj-history'));
}

function history() { try { return JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); } catch { return []; } }

/* ───────── 点击 ───────── */
stage.addEventListener('click', (e) => {
  const tile = e.target.closest('.mj-hand .mj-t');
  if (tile && swapSel) { toggleSwap(+tile.dataset.id); return; }
  if (tile && pending?.kind === 'self' && tile.classList.contains('ok')) { tock(1.1); answer({ type: 'discard', id: +tile.dataset.id, riichi: riichiMode }); return; }
  const a = e.target.closest('[data-a]');
  if (a && pending) {
    const k = a.dataset.a, o = pending.opts;
    if (k === 'back') { subPick = ''; renderActs(); }
    else if (k === 'riichi') { riichiMode = !riichiMode; renderActs(); renderMine(); }
    else if (k === 'tsumo') answer({ type: 'tsumo' });
    else if (k === 'kan') {
      if (a.dataset.i != null) answer({ type: 'kan', ...o.kans[+a.dataset.i] });
      else if (o.kans.length === 1) answer({ type: 'kan', ...o.kans[0] });
      else { subPick = 'kan'; renderActs(); }
    } else if (k === 'chi') {
      if (a.dataset.i != null) answer({ type: 'chi', use: o.chi[+a.dataset.i] });
      else if (o.chi.length === 1) answer({ type: 'chi', use: o.chi[0] });
      else { subPick = 'chi'; renderActs(); }
    } else answer({ type: k });   // ron / pon / minkan / skip
    return;
  }
  const m = e.target.closest('[data-mj]')?.dataset.mj;
  if (m === 'next') resWait?.();
  else if (m === 'quit') { if (!G || stage.querySelector('.mj-final') || confirm('离开牌桌？这一场就不算了。')) quit(); }
  else if (m === 'leave') quit();
  else if (m === 'again') { const ids = G.ids; stage.querySelector('.mj-final')?.remove(); startMatch(ids); }
  else if (m === 'swapok') { if (swapSel?.sel.size === 3) finishSwap(); }
  else if (m === 'snd') { sound = !sound; e.target.classList.toggle('on', sound); }
  else if (m === 'nocall') { noCall = !noCall; e.target.closest('button').classList.toggle('on', noCall); }
  else if (m === 'autowin') { autoWin = !autoWin; e.target.closest('button').classList.toggle('on', autoWin); }
  else if (m === 'autocut') { autoCut = !autoCut; e.target.closest('button').classList.toggle('on', autoCut); }
});
// 鼠标停在能听牌的那张上：上面浮出「打这张听什么、还剩几张」
stage.addEventListener('mouseover', (e) => {
  const tile = e.target.closest('.mj-hand .mj-t.tp');
  const box = $('.mj-wait');
  if (!tile || pending?.kind !== 'self') { box.classList.remove('show'); return; }
  const P = H.P[0], t = +tile.dataset.t;
  const ws = waitCache.tp.get(t) || [];
  const rest = P.hand.slice(); rest.splice(rest.indexOf(+tile.dataset.id), 1);
  box.innerHTML = `<small>打这张听</small>${waitTiles(ws, rest)}`;
  const sb = stage.getBoundingClientRect(), tb = tile.getBoundingClientRect(), k = sb.width / 1280;
  box.style.left = ((tb.left + tb.width / 2 - sb.left) / k) + 'px';
  box.classList.add('show');
});
stage.addEventListener('mouseleave', () => $('.mj-wait').classList.remove('show'));

/* ───────── 大厅接口（squad-game.js 用） ───────── */
function pick(modal) {
  const ps = window.Squad.profiles;
  const ids = ps.map((p) => p.id);
  modal.innerHTML = `<div class="sg3-dialog mj-dialog" role="dialog" aria-label="开始立直麻将">
    <header><b>开始「立直麻将」</b><button type="button" class="sg3-x" data-m="close" aria-label="关闭">✕</button></header>
    <p>四人东风战，起始 25000 点，带赤宝牌。选三位角色和你同桌。</p>
    <div class="sg3-label">对手 <small>PICK 3</small></div>
    <div class="sg3-picks">
      <div class="sg3-pick me on">${ava('user', 'sm')}<span><b>你</b><small>主人</small></span></div>
      ${ps.map((p, i) => `<button type="button" class="sg3-pick ${i < 3 ? 'on' : ''}" data-mjpick="${h(p.id)}">${ava(p.id, 'sm')}<span><b>${h(p.name)}</b><small>${h(p.model || '默认模型')}</small></span><i>✓</i></button>`).join('')}
    </div>
    <button type="button" class="mj-opt ${swapOpt ? 'on' : ''}" data-mjopt="swap"><i></i><span><b>换三张</b><small>每局开始时，每人挑三张牌换给别人（方向每局随机）</small></span></button>
    <footer><span class="sg3-count"></span><button type="button" class="sg3-btn" data-m="close">取消</button><button type="button" class="sg3-btn primary" data-mjgo="1">开局</button></footer>
  </div>`;
  const count = () => {
    const n = modal.querySelectorAll('[data-mjpick].on').length;
    modal.querySelector('.sg3-count').textContent = `已选 ${n} / 3`;
    modal.querySelector('[data-mjgo]').disabled = n !== Math.min(3, ids.length);
  };
  modal.onclick = (e) => {
    const o = e.target.closest('[data-mjopt]');
    if (o) { swapOpt = !swapOpt; o.classList.toggle('on', swapOpt); try { localStorage.setItem(SWAP_KEY, swapOpt ? '1' : '0'); } catch {} return; }
    const b = e.target.closest('[data-mjpick]');
    if (b) {
      const on = modal.querySelectorAll('[data-mjpick].on');
      if (!b.classList.contains('on') && on.length >= 3) on[0].classList.remove('on');   // 已经三位了：换掉最早选的那位
      b.classList.toggle('on'); count(); return;
    }
    if (e.target.closest('[data-mjgo]')) {
      const chosen = [...modal.querySelectorAll('[data-mjpick].on')].map((x) => x.dataset.mjpick);
      modal.hidden = true; modal.onclick = null;
      startMatch(chosen);
    }
    if (e.target === modal || e.target.closest('[data-m="close"]')) modal.onclick = null;
  };
  modal.hidden = false;
  modal.classList.remove('show'); void modal.offsetWidth; modal.classList.add('show');
  count();
}
// 大厅横幅右边那一把扇形摊开的牌
const heroTiles = () => [108, 112, 124, 128, 132, 52, 72].map((id, i) => `<span class="mj-fi" style="--i:${i}">${TL.html(id)}</span>`).join('');
// 换页签时牌局在后台继续，回到「游戏」再量一次尺寸
document.addEventListener('workspace-tabchange', (e) => { if (e.detail === 'games') setTimeout(fit, 30); });

window.Mahjong = { pick, history, heroTiles, start: startMatch, get playing() { return !!G; }, set pace(v) { pace = v; }, _debug: () => ({ G, H, pending }) };
})();
