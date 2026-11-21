/* 「游戏」页签 → 谁是卧底（2026-10-31，后端见 src/squad.js；样式见 squad-game.css）。照着参考视频的样子做：
   大厅：浅色横幅，左边大号「谁是卧底」，右边一个白色托盘里摆五张蓝色牌背，隔一会儿一张张翻过来露出一个词再盖回去；
         下面是历史对局（时间、谁对谁、桌上的人、谁赢了）。
   开局：弹窗里勾选这局上桌的角色，下面一条分段进度条写着「N 人 · 1 个卧底」。
   牌桌：近黑色的极简桌面，圆角长桌，中间一个星球标志；每个座位一个编号牌、头像后面立着一张牌背；
         开局时一张米色大词卡在桌子中间亮出来，然后飞到你自己头像旁边放下。
         顶栏：左边「← 游戏厅 / 谁是卧底 / N 人 · 1 个卧底」，中间「第 N 轮 [描述] — [投票] · 谁在描述」，右边记录本 / 结束游戏。
   牌桌每局只搭一次 DOM，之后按数据改，所以动画接得上；一局进行中每 1.2 秒拉一次数据。 */
(() => {
'use strict';
const root = document.getElementById('squad-game');
if (!root || typeof api !== 'function' || !window.Squad) return;
const { h, ava, nameOf } = window.Squad;

let data = null;       // GET /api/squad/game
let timer = null;
let showLog = false;
let mode = 'lobby';    // lobby | table（看完一局后停在牌桌，点「游戏厅」才回去）
let T = null;          // 当前牌桌：{ id, el, seats, prev, logN, footKey }
let trayTimer = null;

root.innerHTML = '<div class="sg-wrap"></div><p class="sq-status sg-status" role="status"></p><div class="sg3-modal" hidden></div>';
const wrap = root.querySelector('.sg-wrap');
const modal = root.querySelector('.sg3-modal');
const statusEl = root.querySelector('.sg-status');
const say = (t, bad = false) => { statusEl.textContent = t; statusEl.classList.toggle('bad', bad); };
const dateText = (t) => { const d = new Date(t); return [`${d.getMonth() + 1}/${d.getDate()}`, `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`]; };
const replay = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const TRAY_WORDS = ['火锅', '眼镜', '奶茶', '月亮', '雨伞', '樱花', '鲸鱼'];

/* ───────── 大厅 ───────── */
function lobby() {
  T = null;
  const mjHist = window.Mahjong ? window.Mahjong.history().map((m) => ({ ...m, mj: true })) : [];
  const soHist = window.SoberGame ? window.SoberGame.history().map((m) => ({ ...m, so: true })) : [];
  const cxHist = window.ChaosGame ? window.ChaosGame.history().map((m) => ({ ...m, cx: true })) : [];
  const hist = [...(data?.history || []), ...mjHist, ...soHist, ...cxHist].sort((a, b) => b.at - a.at);
  wrap.innerHTML = `
    <header class="sg3-head"><small>GAMES</small><h1>游戏</h1><p>推理、牌桌、射击与动作试炼，都从这里开始。</p><span>全部游戏 · ${String(1 + Number(!!window.Mahjong) + Number(!!window.ShellcoreGame) + Number(!!window.SoberGame) + Number(!!window.ChaosGame)).padStart(2, '0')} GAMES</span></header>
    <section class="sg3-hero">
      <div class="sg3-hero-text">
        <small>推理 · 3–10 人 · 1 个卧底</small>
        <h2>谁是卧底</h2>
        <p>每人一个词，只有卧底的不一样。</p>
        <button type="button" class="sg3-go" data-act="open">开始一局</button>
      </div>
      <div class="sg3-tray" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<div class="sg3-tcard" style="--i:${i}"><div class="in"><div class="f back"><i></i></div><div class="f front"><b></b></div></div></div>`).join('')}</div>
    </section>
    ${window.Mahjong ? `<section class="sg3-hero mj-hero">
      <div class="sg3-hero-text">
        <small>四人 · 东风战 · 和三位角色同桌</small>
        <h2>立直麻将</h2>
        <p>立直、鸣牌、役种番符，一样不少。</p>
        <button type="button" class="sg3-go" data-act="mj-open">上桌</button>
      </div>
      <div class="mj-fan" aria-hidden="true">${window.Mahjong.heroTiles()}</div>
    </section>` : ''}
    ${window.ShellcoreGame ? `<section class="sg3-hero sc-hero">
      <div class="sg3-hero-text">
        <small>单人 · 射击生存 · 四位角色</small>
        <h2>AI协议</h2>
        <p>小鲸鱼、千问、GPT、Claude，选一位出战。</p>
        <button type="button" class="sg3-go" data-act="shellcore-open">进入试炼 <span aria-hidden="true">↗</span></button>
      </div>
      <div class="sc-hero-art" aria-hidden="true"><img src="/shellcore/cover.jpg?v=20261031-px2" alt="" loading="lazy"><span>AI PROTOCOL <i>WASD / 鼠标 / SPACE / Q</i></span></div>
    </section>` : ''}
    ${window.SoberFullGame ? window.SoberFullGame.heroHtml() : window.SoberGame ? window.SoberGame.heroHtml() : ''}
    ${window.ChaosGame ? window.ChaosGame.heroHtml() : ''}
    <section class="sg3-hist">
      <header><b>历史对局</b><small>${hist.length} GAMES</small></header>
      ${hist.length ? hist.map((g, i) => {
        const [d, t] = dateText(g.at);
        if (g.cx) return '<div class="sg3-row" style="--i:' + i + '"><div class="sg3-when"><b>' + d + '</b><small>' + t + '</small></div><div class="sg3-what"><b>熵核回廊</b><small>' + h(g.name) + ' · 第 ' + h(g.floor) + ' 层第 ' + h(g.room) + ' 间</small></div><div class="sg3-who"><em>击破</em>' + h(g.kills) + ' · 晶核 +' + h(g.crystals) + '</div><span class="sg3-res ' + (g.won ? 'civ' : '') + '">' + (g.won ? '完全通关' : g.abandoned ? '主动撤离' : '试炼结束') + '</span></div>';
        if (g.so) return `<div class="sg3-row" style="--i:${i}">
          <div class="sg3-when"><b>${d}</b><small>${t}</small></div>
          <div class="sg3-what"><b>独醒</b><small>《${h(g.script)}》· 你扮演 ${h(g.role)}</small></div>
          <div class="sg3-who"><em>投给</em>${h(g.vote || '—')}</div>
          <span class="sg3-res ${(g.won ?? g.right) ? 'civ' : 'spy'}">${g.playerIsCulprit ? (g.won ? '成功隐藏身份' : '真凶被识破') : (g.right ? '找出真凶' : '推理未命中')}</span>
        </div>`;
        if (g.mj) {
          const me = g.seats.find((x) => x.id === 'user');
          return `<div class="sg3-row" style="--i:${i}">
          <div class="sg3-when"><b>${d}</b><small>${t}</small></div>
          <div class="sg3-what"><b>立直麻将</b><small>东风战 · 你 ${(me?.score ?? 0).toLocaleString('en-US')} 点</small></div>
          <div class="sg3-who"><em>同桌</em>${g.seats.filter((x) => x.id !== 'user').map((x) => ava(x.id, 'xs')).join('')}</div>
          <span class="sg3-res ${g.rank === 1 ? 'mj1' : ''}">第 ${g.rank} 名</span>
        </div>`;
        }
        const civ = g.players.filter((id) => id !== g.spy), none = g.result?.winner === 'none';
        return `<div class="sg3-row" style="--i:${i}">
          <div class="sg3-when"><b>${d}</b><small>${t}</small></div>
          <div class="sg3-what"><b>谁是卧底</b><small>「${h(g.words.civ)}」对「${h(g.words.spy)}」</small></div>
          <div class="sg3-who"><em>平民</em>${civ.map((id) => ava(id, 'xs')).join('')}<em class="spy">卧底</em>${g.spy ? ava(g.spy, 'xs') : ''}</div>
          <span class="sg3-res ${none ? '' : g.result?.winner === 'spy' ? 'spy' : 'civ'}">${none ? '提前结束' : g.result?.winner === 'spy' ? '卧底获胜' : '平民获胜'}</span>
        </div>`;
      }).join('') : '<p class="sg3-none">还没玩过。开一局吧！</p>'}
    </section>`;
  startTray();
}
// 托盘里的五张牌：一张张翻过来露出同一个词，停一会儿再一张张盖回去，换个词再来
function startTray() {
  clearTimeout(trayTimer);
  let k = 0;
  const cycle = () => {
    const cards = [...wrap.querySelectorAll('.sg3-tcard')];
    if (!cards.length) return;
    const word = TRAY_WORDS[k++ % TRAY_WORDS.length];
    cards.forEach((c, i) => { c.querySelector('.front b').textContent = word.split('').join('\n'); setTimeout(() => c.classList.add('up'), 300 + i * 260); });
    setTimeout(() => cards.forEach((c, i) => setTimeout(() => c.classList.remove('up'), i * 180)), 4200);
    trayTimer = setTimeout(cycle, 6400);
  };
  trayTimer = setTimeout(cycle, 600);
}

/* ───────── 开局弹窗：勾选上桌的角色 ───────── */
function openModal() {
  modal.onclick = null;   // 麻将的选人弹窗也用这个 modal，挂着自己的点击处理
  const ps = window.Squad.profiles;
  modal.innerHTML = `<div class="sg3-dialog" role="dialog" aria-label="开始谁是卧底">
    <header><b>开始「谁是卧底」</b><button type="button" class="sg3-x" data-m="close" aria-label="关闭">✕</button></header>
    <p>你会作为玩家参加。选择一起玩的角色，她们会各自用自己的模型来想、来说。</p>
    <div class="sg3-label">玩家 <small>${ps.length + 1} PLAYERS</small></div>
    <div class="sg3-picks">
      <div class="sg3-pick me on">${ava('user', 'sm')}<span><b>你</b><small>主人</small></span></div>
      ${ps.map((p) => `<button type="button" class="sg3-pick on" data-pick="${h(p.id)}">${ava(p.id, 'sm')}<span><b>${h(p.name)}</b><small>${h(p.model || '默认模型')}</small></span><i>✓</i></button>`).join('')}
    </div>
    <footer><div class="sg3-meter"></div><span class="sg3-count"></span><button type="button" class="sg3-btn" data-m="close">取消</button><button type="button" class="sg3-btn primary" data-m="go">开始</button></footer>
  </div>`;
  modal.hidden = false;
  replay(modal, 'show');
  meter();
}
function meter() {
  const n = modal.querySelectorAll('.sg3-pick.on').length;
  modal.querySelector('.sg3-meter').innerHTML = Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
  modal.querySelector('.sg3-count').textContent = `${n} 人 · 1 个卧底`;
  modal.querySelector('[data-m="go"]').disabled = n < 3;
}
modal.addEventListener('click', async (e) => {
  if (e.target === modal) { modal.hidden = true; return; }
  const p = e.target.closest('[data-pick]');
  if (p) { p.classList.toggle('on'); meter(); return; }
  const m = e.target.closest('[data-m]')?.dataset.m;
  if (m === 'close') modal.hidden = true;
  if (m === 'go') {
    const players = [...modal.querySelectorAll('[data-pick].on')].map((x) => x.dataset.pick);
    modal.hidden = true;
    await act({ action: 'start', players }, '发牌了！看看你的词');
  }
});

/* ───────── 牌桌 ───────── */
function seatPos(i, n, userIdx) {
  // 圆角长桌：用「方一点的椭圆」排座位（|cos|、|sin| 开方），主人固定在正下方
  const a = Math.PI / 2 + ((i - userIdx) / n) * Math.PI * 2;
  const c = Math.cos(a), s = Math.sin(a);
  return { x: 50 + 46 * Math.sign(c) * Math.pow(Math.abs(c), 0.6), y: 50 + 45 * Math.sign(s) * Math.pow(Math.abs(s), 0.7) };
}

function buildTable(g) {
  const n = g.players.length;
  const userIdx = Math.max(0, g.players.findIndex((p) => p.id === 'user'));
  wrap.innerHTML = `
    <section class="sg2">
      <header class="sg2-bar">
        <div class="sg3-title"><button type="button" class="sg2-btn" data-act="lobby">← 游戏厅</button><span><b>谁是卧底</b><small>${n} 人 · 1 个卧底</small></span></div>
        <div class="sg3-steps"><b class="r"></b><span class="st d">描述</span><i></i><span class="st v">投票</span><em></em></div>
        <div class="sg2-acts"><button type="button" class="sg2-btn" data-act="log">记录本</button><button type="button" class="sg2-btn" data-act="end">结束游戏</button></div>
      </header>
      <div class="sg2-room">
        <div class="sg2-table">
          <div class="sg2-felt"><div class="sg3-logo"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><ellipse cx="20" cy="20" rx="17" ry="6" fill="none" stroke="currentColor" stroke-width="1.4" transform="rotate(-20 20 20)"/><circle cx="20" cy="20" r="2.4" fill="currentColor"/></svg><span>谁 是 卧 底</span><small>WHO IS THE SPY</small></div></div>
          <div class="sg2-word"><div class="sg2-card"><div class="sg2-face back"><span></span></div><div class="sg2-face front"><small>你 的 词</small><b></b><em>· 只有你能看到 ·</em></div></div></div>
          ${g.players.map((p, i) => {
            const pos = seatPos(i, n, userIdx);
            return `<div class="sg2-seat${p.id === 'user' ? ' me' : ''}" data-id="${h(p.id)}" style="left:${pos.x}%;top:${pos.y}%;--i:${i}">
              <div class="sg2-bubble"><span></span></div>
              <div class="sg3-seatcard" aria-hidden="true"><b>${String(i + 1).padStart(2, '0')}</b></div>
              <button type="button" class="sg2-ava" data-seat="${h(p.id)}" aria-label="${h(p.name)}">${ava(p.id, 'seat')}<i class="sg2-halo"></i></button>
              <div class="sg2-plate"><b>${h(p.name)}${p.id === 'user' ? '<em>你</em>' : ''}</b><small class="sg2-tag"></small></div>
              <span class="sg2-stamp">出局</span>
            </div>`;
          }).join('')}
          <div class="sg2-banner" aria-live="polite"></div>
          <div class="sg2-result" hidden></div>
        </div>
        <aside class="sg2-log"><h4>记录本</h4><ol></ol></aside>
      </div>
      <footer class="sg2-foot"></footer>
    </section>`;
  const el = wrap.querySelector('.sg2');
  T = { id: g.id, el, seats: {}, prev: null, logN: 0, footKey: '' };
  el.querySelectorAll('.sg2-seat').forEach((s) => { T.seats[s.dataset.id] = s; });
  el.classList.toggle('log-open', showLog);
  // 词卡：先在桌子中间翻开亮相，再飞到你自己头像右边放下
  const fresh = Date.now() - g.at < 15000;
  const park = () => {
    const card = el.querySelector('.sg2-word'), me = T.seats.user;
    if (!card || !me) return;
    // 量位置时先把它放回桌子中间（窗口大小变了要重新量）
    const wasParked = el.classList.contains('parked');
    if (wasParked) { card.style.transition = 'none'; el.classList.remove('parked'); void card.offsetWidth; }
    const cb = card.getBoundingClientRect(), mb = me.querySelector('.sg2-ava').getBoundingClientRect();
    if (wasParked) setTimeout(() => { card.style.transition = ''; }, 30);
    card.style.setProperty('--tx', `${mb.right + 34 - (cb.left + cb.width / 2)}px`);
    card.style.setProperty('--ty', `${mb.top + mb.height / 2 - (cb.top + cb.height / 2)}px`);
    el.classList.add('parked');
  };
  el.classList.add(fresh ? 'dealing' : 'dealt');
  setTimeout(() => { el.classList.remove('dealing'); el.classList.add('dealt'); }, fresh ? 900 : 0);
  setTimeout(park, fresh ? 2600 : 30);
  T.park = park;
}

function banner(text, kind = '') {
  const b = T?.el.querySelector('.sg2-banner');
  if (!b) return;
  b.className = 'sg2-banner ' + kind;
  b.textContent = text;
  replay(b, 'show');
}

function updateTable(g) {
  const prev = T.prev;
  const el = T.el;
  const over = g.phase === 'over';
  if (over) g = { ...g, thinking: null };   // 结束时正想着的那位别一直冒三个点
  el.classList.toggle('over', over);
  const me = g.players.find((p) => p.id === 'user');
  const votesIn = new Set(g.voted || []);
  const canVote = g.phase === 'vote' && me?.alive && !votesIn.has('user');
  const descs = {};
  for (const l of g.log) if (l.round === g.round && l.kind === 'desc') descs[l.who] = l.text;

  // 顶栏的步骤条：第 N 轮 [描述] — [投票] · 谁在干嘛
  const steps = el.querySelector('.sg3-steps');
  steps.dataset.phase = g.phase;
  const rText = over ? '对局结束' : `第 ${g.round} 轮`;
  if (steps.querySelector('.r').textContent !== rText) { steps.querySelector('.r').textContent = rText; replay(steps, 'bump'); }
  const doing = over ? '' : g.thinking ? `${nameOf(g.thinking)} 在${g.phase === 'vote' ? '投票' : '描述'}` : g.phase === 'describe' && g.turn === 'user' ? '轮到你描述' : canVote ? '轮到你投票' : '';
  steps.querySelector('em').textContent = doing ? `· ${doing}` : '';
  el.querySelector('[data-act="end"]').hidden = over;

  // 中间的横幅：换轮、开始投票、有人出局
  const newLogs = prev ? g.log.slice(prev.log.length) : [];
  const outEv = newLogs.filter((l) => l.kind === 'out').pop();
  if (!prev) { if (!over) setTimeout(() => banner(`第 ${g.round} 轮 · 描述`, 'round'), Date.now() - g.at < 15000 ? 3200 : 0); }
  else if (outEv && !over) banner(`${nameOf(outEv.who)} 出局 · ${outEv.spy ? '她就是卧底' : '不是卧底'}`, outEv.spy ? 'spy' : 'out');
  else if (g.round !== prev.round) banner(`第 ${g.round} 轮 · 描述`, 'round');
  else if (g.phase === 'vote' && prev.phase !== 'vote') banner('投票', 'vote');

  // 词卡
  const card = el.querySelector('.sg2-word');
  card.querySelector('.front b').textContent = g.myWord;
  card.querySelector('.front small').textContent = over ? (me?.spy ? '你 是 卧 底' : '你 是 平 民') : me?.alive ? '你 的 词' : '你 已 出 局';
  card.classList.toggle('spy', over && !!me?.spy);

  // 座位
  const received = {};
  if (over) for (const t of Object.values(g.votes || {})) received[t] = (received[t] || 0) + 1;
  g.players.forEach((p, i) => {
    const s = T.seats[p.id];
    if (!s) return;
    const was = prev?.players.find((x) => x.id === p.id);
    const speaking = g.thinking === p.id || (g.phase === 'describe' && g.turn === p.id && !over);
    s.classList.toggle('speaking', speaking);
    s.classList.toggle('out', !p.alive);
    if (was && was.alive && !p.alive) replay(s, 'just-out');
    s.classList.toggle('spy', over && !!p.spy);
    s.classList.toggle('voted', g.phase === 'vote' && votesIn.has(p.id));
    const votable = canVote && p.alive && p.id !== 'user';
    s.classList.toggle('votable', votable);
    const btn = s.querySelector('.sg2-ava');
    if (votable) btn.dataset.vote = p.id; else delete btn.dataset.vote;
    btn.title = votable ? `投给 ${p.name}` : p.name;
    const bub = s.querySelector('.sg2-bubble');
    const text = g.thinking === p.id ? '…' : descs[p.id] || '';
    if (bub.dataset.text !== text) {
      bub.dataset.text = text;
      bub.classList.toggle('dots', text === '…');
      bub.querySelector('span').innerHTML = text === '…' ? '<i></i><i></i><i></i>' : h(text);
      if (text) replay(bub, 'pop'); else bub.classList.remove('pop');
    }
    bub.classList.toggle('has', !!text);
    // 结束时：头像后面那张牌翻过来，露出她的词
    const sc = s.querySelector('.sg3-seatcard');
    if (over && !sc.dataset.word) { sc.dataset.word = p.word || ''; sc.innerHTML = `<b>${String(i + 1).padStart(2, '0')}</b><span>${h(p.word || '')}</span>`; sc.style.setProperty('--d', `${i * 0.16}s`); sc.classList.add('open'); }
    const tag = s.querySelector('.sg2-tag');
    const tagText = over ? `${p.spy ? '卧底' : '平民'}${received[p.id] ? ` · ${received[p.id]} 票` : ''}` : !p.alive ? '出局' : g.phase === 'vote' && votesIn.has(p.id) ? '已投票' : '';
    if (tag.textContent !== tagText) { tag.textContent = tagText; if (tagText) replay(tag, 'flip'); }
    tag.style.setProperty('--d', over ? `${i * 0.16 + 0.3}s` : '0s');
  });

  // 结束：中间盖章
  const res = el.querySelector('.sg2-result');
  if (over && (!prev || prev.phase !== 'over')) {
    const won = g.result?.userWon, none = g.result?.winner === 'none';
    res.innerHTML = `<small>${none ? 'GAME OVER' : g.result?.winner === 'spy' ? 'SPY WINS' : 'CIVILIANS WIN'}</small><div class="sg2-seal ${none ? '' : g.result?.winner === 'spy' ? 'spy' : 'civ'}">${none ? '提前结束' : g.result?.winner === 'spy' ? '卧底获胜' : '平民获胜'}</div>
      <p class="sg2-words">平民「<b>${h(g.words?.civ)}</b>」 · 卧底「<b>${h(g.words?.spy)}</b>」</p>
      ${none ? `<p>${h(g.result?.text || '')}</p>` : `<p class="sg2-you ${won ? 'win' : 'lose'}">${won ? '你赢了' : '这局你输了'}</p>`}`;
    res.hidden = false;
    replay(res, 'show');
  }
  if (!over) res.hidden = true;

  // 记录本：只把新的几条接上去；投票揭晓以后整本重排一次（投票时别人的票是隐藏的）
  const ol = el.querySelector('.sg2-log ol');
  const reveal = prev && prev.phase === 'vote' && g.phase !== 'vote';
  if (T.logN > g.log.length || reveal) { ol.innerHTML = ''; T.logN = 0; }
  g.log.slice(T.logN).forEach((l) => {
    const li = document.createElement('li');
    li.className = l.kind;
    li.innerHTML = l.kind === 'sys' ? h(l.text) : l.kind === 'out' ? `✕ ${h(l.text)}`
      : l.kind === 'vote' ? `<b>${h(nameOf(l.who))}</b> 投给 <b>${l.target ? h(nameOf(l.target)) : '？'}</b>${l.text ? `<span>：${h(l.text)}</span>` : ''}`
      : `<b>${h(nameOf(l.who))}</b>：${h(l.text)}`;
    ol.appendChild(li);
  });
  T.logN = g.log.length;
  ol.scrollTop = ol.scrollHeight;

  // 底下的操作区：只有「该干什么」变了才重画（免得打字被打断）
  const footKey = over ? 'over' : g.phase === 'describe' && g.turn === 'user' ? 'say' : canVote ? 'vote' : 'wait';
  const foot = el.querySelector('.sg2-foot');
  if (T.footKey !== footKey) {
    T.footKey = footKey;
    foot.innerHTML = footKey === 'over' ? '<div class="sg2-foot-btns"><button type="button" class="sg2-btn" data-act="lobby">回游戏厅</button><button type="button" class="sg2-btn primary" data-act="open">再来一局</button></div>'
      : footKey === 'say' ? '<form class="sg2-say"><div><input maxlength="60" placeholder="轮到你了：用一句话描述你的词，别直接说出来" aria-label="你的描述" autocomplete="off"><button type="submit" class="sg2-btn primary">发言</button></div></form>'
      : '<p class="sg2-hint"></p>';
    replay(foot, 'swap');
    foot.querySelector('input')?.focus();
  }
  const hint = foot.querySelector('.sg2-hint');
  if (hint) hint.textContent = footKey === 'vote' ? '投票：点桌上你觉得是卧底的那个人'
    : g.phase === 'vote' ? `${me?.alive ? '你已投票' : '你已出局'}，等她们投票（${votesIn.size}/${g.players.filter((p) => p.alive).length}）`
    : g.thinking ? `${nameOf(g.thinking)} 正在想怎么描述…` : '等待中…';
  T.prev = g;
}

function render() {
  if (window.ShellcoreGame?.playing || window.SoberGame?.playing || window.SoberFullGame?.playing || window.ChaosGame?.playing) return;
  if (data?.game && (data.game.phase !== 'over' || mode === 'table')) {
    mode = 'table';
    clearTimeout(trayTimer);
    if (!T || T.id !== data.game.id) buildTable(data.game);
    updateTable(data.game);
  } else { mode = 'lobby'; if (T || !wrap.querySelector('.sg3-hero')) lobby(); }
}

async function load({ quiet = false } = {}) {
  try {
    if (!window.Squad.profiles.length) { const v = await api('/api/squad'); window.Squad.setProfiles(v.profiles); }
    const next = await api('/api/squad/game');
    const changed = JSON.stringify(next) !== JSON.stringify(data);
    data = next;
    if (changed || !quiet) render();
  } catch (e) { if (!quiet) say('读取失败：' + e.message, true); }
  schedule();
}
async function act(body, ok = '') {
  try {
    data = await api('/api/squad/game', { method: 'POST', body: JSON.stringify(body) });
    if (body.action === 'start') { mode = 'table'; T = null; }
    render(); say(ok); schedule(); return true;
  } catch (e) { say(e.message, true); return false; }
}
function schedule() {
  clearTimeout(timer);
  if (!root.closest('.view')?.classList.contains('active')) return;
  const live = data?.game && data.game.phase !== 'over';
  timer = setTimeout(() => { if (!document.hidden) load({ quiet: true }); else schedule(); }, live ? 1200 : 8000);
}

wrap.addEventListener('click', async (e) => {
  const v = e.target.closest('[data-vote]')?.dataset.vote;
  if (v) {
    if (!confirm(`投给 ${nameOf(v)}？投了就不能改。`)) return;
    replay(T?.seats[v], 'picked');
    await act({ action: 'vote', target: v });
    return;
  }
  const seat = e.target.closest('[data-seat]')?.dataset.seat;
  if (seat && seat !== 'user') { window.Squad.openCard(seat); return; }
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'shellcore-open') { clearTimeout(trayTimer); window.ShellcoreGame?.open(); return; }
  if (a === 'chaos-open') { clearTimeout(trayTimer); window.ChaosGame?.open(); return; }
  if (a === 'sober-full-open' || a === 'sober-full-editor') { clearTimeout(trayTimer); window.SoberFullGame?.open(a === 'sober-full-editor' ? 'editor' : 'home'); return; }
  if (a === 'sober-open') { clearTimeout(trayTimer); (window.SoberFullGame || window.SoberGame)?.open(); return; }
  if (a === 'mj-open') { window.Mahjong?.pick(modal); return; }
  if (a === 'open') { if (data?.game && data.game.phase !== 'over') return say('上一局还没结束', true); openModal(); }
  else if (a === 'lobby') { mode = 'lobby'; if (data?.game?.phase === 'over') data = { ...data, game: null }; lobby(); load({ quiet: true }); }
  else if (a === 'log') { showLog = !showLog; T?.el.classList.toggle('log-open', showLog); e.target.closest('button').classList.toggle('on', showLog); }
  else if (a === 'end') { if (confirm('结束这一局？')) await act({ action: 'end' }, '已结束'); }
});
wrap.addEventListener('submit', async (e) => {
  if (!e.target.closest('.sg2-say')) return;
  e.preventDefault();
  const input = e.target.querySelector('input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  if (!(await act({ action: 'describe', text }))) { const i = wrap.querySelector('.sg2-say input'); if (i) i.value = text; }
});
window.addEventListener('resize', () => { if (T?.el.classList.contains('parked')) T.park(); });
document.addEventListener('mj-history', () => { if (mode === 'lobby' && !window.ShellcoreGame?.playing && !window.SoberGame?.playing && !window.SoberFullGame?.playing && !window.ChaosGame?.playing) lobby(); });
document.addEventListener('chaos-history', () => { if (mode === 'lobby' && !window.ChaosGame?.playing) lobby(); });
document.addEventListener('chaos-close', () => { mode = 'lobby'; lobby(); load({ quiet: true }); });
document.addEventListener('shellcore-close', () => { mode = 'lobby'; lobby(); load({ quiet: true }); });
document.addEventListener('sober-close', () => { mode = 'lobby'; lobby(); load({ quiet: true }); });
document.addEventListener('sober-full-close', () => { mode = 'lobby'; lobby(); load({ quiet: true }); });
document.addEventListener('workspace-tabchange', (e) => { if (e.detail === 'games') load(); else { clearTimeout(timer); clearTimeout(trayTimer); } });
})();
