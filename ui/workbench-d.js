/* D 方案 · 工作台页面装饰（2026-10-31，样式见 workbench-d.css）。
   各页的内容仍由原来的脚本渲染；这里只在它们渲染完之后补上样板里的视觉元素：
     设置   —— 菜单项加图标和一句说明
     SnowLuma —— 顶部「QQ 内核 → SnowLuma → OneBot → QQ Agent」链路图
     用量   —— 顶部大字花费 + 按天的花费曲线
     插件/技能 —— 卡片加图标和开关外观、工具名只露一个、两页互相切换
     情绪   —— 数值卡改圆环、顶部加「今天的心情」
   不改任何原有元素的 id / 事件；原页面重渲染时（MutationObserver）重新补一次。 */
(() => {
'use strict';
if (!document.body.classList.contains('home-d')) return;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const go = (tab) => document.querySelector(`#tabs .tab[data-tab="${tab}"]`)?.click();
const icon = (d) => `<svg class="wd-i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.3-4.3"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.3-6.5 8-6.5s7 2 8 6.5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  chat: '<path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1.2-4.3A8.5 8.5 0 1 1 20.5 12z"/>',
  desk: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  tool: '<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L3 18l3 3 6.2-6.2a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  gift: '<rect x="3.5" y="8" width="17" height="12" rx="2"/><path d="M3.5 12h17M12 8v12M12 8c-1.5-3-5-3-5-1s3 1 5 1c1.5-3 5-3 5-1s-3 1-5 1"/>',
  qq: '<path d="M12 3c3.5 0 5.5 2.6 5.5 6.2 0 1.4.8 2 .8 3.5 0 1-1 1.3-1 2 .9 1.5 2.2 3.3 1.2 3.8-.8.4-1.8-.9-2.5-1.4-.9 1.6-2.4 2.9-4 2.9s-3.1-1.3-4-2.9c-.7.5-1.7 1.8-2.5 1.4-1-.5.3-2.3 1.2-3.8 0-.7-1-1-1-2 0-1.5.8-2.1.8-3.5C6.5 5.6 8.5 3 12 3z"/>',
  snow: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2 3.8 16.8"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  star: '<path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z"/>'
};

/* 观察某个容器：内容被原脚本重渲染后，延迟一帧再装饰（防抖，且装饰自身的改动不会无限触发） */
function watch(sel, fn) {
  let el = null, mo = null, queued = false, busy = false;
  const run = () => { queued = false; if (!el) return; busy = true; try { fn(el); } catch (e) { console.warn('[workbench-d]', e); } busy = false; };
  const attach = () => {
    const next = $(sel);
    if (!next || next === el) return;
    el = next;
    mo?.disconnect();
    // 用定时器而不是 requestAnimationFrame：窗口在后台时 rAF 会暂停，装饰就一直补不上
    mo = new MutationObserver(() => { if (busy || queued) return; queued = true; setTimeout(run, 30); });
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    run();
  };
  attach();
  document.addEventListener('workspace-tabchange', () => setTimeout(attach, 0));
}

/* ── 设置：菜单图标 + 说明 ── */
const MENU = {
  '模型 API': ['key', '渠道、降级、成本'], '搜索服务': ['search', '联网搜索提供方'], '记忆': ['brain', '记什么、记多久'],
  '人设': ['user', '她是谁、怎么说话'], '聊天白名单': ['shield', '在哪些群和私聊说话'], '聊天设置': ['chat', '节奏、档位、表情'],
  '桌面端': ['desk', '窗口、启动、更新'], 'OneBot (SnowLuma)': ['plug', 'SnowLuma 连接参数'], 'OneBot（SnowLuma）': ['plug', 'SnowLuma 连接参数'],
  '工具与技能': ['tool', '提示词预览'], '！？群群？！': ['gift', '彩蛋']
};
watch('#settings-sidebar', (root) => {
  for (const b of $$('.settings-menu-item', root)) {
    if (b.querySelector('.wd-mi')) continue;
    // 只往按钮里加东西、不替换：按钮里可能还有「发现新版本」的小红点
    const name = b.textContent.trim();
    const [ic, sub] = MENU[name] || ['star', ''];
    b.insertAdjacentHTML('afterbegin', `<span class="wd-mi">${icon(I[ic])}</span>`);
    if (sub) b.insertAdjacentHTML('beforeend', `<small class="wd-ms">${h(sub)}</small>`);
  }
});

/* ── SnowLuma：链路图 ── */
function stateOf(row) {
  const dot = row?.querySelector('.dot');
  const text = row?.querySelector('strong')?.textContent.trim() || '';
  const on = dot?.classList.contains('dot-on');
  return { text: text || '未知', cls: on ? 'ok' : /未安装|失败|错误/.test(text) ? 'warn' : 'off' };
}
watch('#snowluma-page', (root) => {
  const card = $('.snowluma-page-card', root);
  if (!card) return;
  const sections = $$('.snowluma-qq-section', card);
  const qq = stateOf($('.snowluma-state-row', sections[0]));
  const rows = $$('.snowluma-state-row', sections[1]);
  const sl = stateOf(rows[0]), ob = stateOf(rows[1]);
  // 暂停按钮在运行中显示「暂停」，已暂停时显示「继续」
  const agentOn = !/继续|恢复/.test($('#pause-btn')?.textContent || '');
  const node = (st, ic, name, sub) => `<div class="wd-pn ${st.cls}"><span class="wd-ring">${icon(I[ic])}</span><b>${name}</b><small>${h(sub)}</small><span class="wd-pill ${st.cls}">${h(st.text)}</span></div>`;
  const html = `<div class="wd-pipe">
    ${node(qq, 'qq', 'QQ 内核', '负责登录 QQ 号')}
    ${node(sl, 'snow', 'SnowLuma', '把 QQ 转成 OneBot')}
    ${node(ob, 'link', 'OneBot', '消息通道')}
    ${node({ text: agentOn ? '运行中' : '已暂停', cls: 'me' }, 'star', 'QQ Agent', '小鲸鱼在这里思考')}
    <i class="wd-line" style="--s1:${qq.cls === 'ok' && sl.cls === 'ok' ? '#7ee0a4' : '#2c3d50'};--s2:${sl.cls === 'ok' && ob.cls === 'ok' ? '#7ee0a4' : '#2c3d50'};--s3:${ob.cls === 'ok' ? '#7ee0a4' : '#2c3d50'}"></i>${ob.cls === 'ok' ? '<i class="wd-flow"></i>' : ''}
  </div>`;
  let pipe = $('.wd-pipe', card);
  if (!pipe) { $('h2', card)?.insertAdjacentHTML('afterend', '<p class="wd-lead">QQ 消息从这里一路传到小鲸鱼，哪一段断了一眼就能看出来。</p><div class="wd-pipe-slot"></div>'); }
  const slot = $('.wd-pipe-slot', card);
  if (slot && slot.dataset.key !== html) { slot.dataset.key = html; slot.innerHTML = html; }
});

/* ── 用量：顶部大字花费 + 每日花费曲线（数据取自页面里的「按天」表） ── */
watch('#usage-page', (root) => {
  const wrap = $('.usage-wrap', root);
  const cards = $('.usage-cards', wrap || root);
  if (!wrap || !cards || $('.skeleton', cards)) return;
  const costCard = $('.usage-card.accent', cards);
  const value = $('.uc-value', costCard)?.textContent.trim() || '';
  const label = $('.uc-sub', costCard)?.textContent.trim() || '';
  // 按天表：第一列日期，最后一列成本
  const dayTable = $$('.usage-h3', wrap).find((x) => x.textContent.trim() === '按天')?.nextElementSibling;
  const days = dayTable ? $$('tbody tr', dayTable).map((tr) => {
    const tds = $$('td', tr);
    return { d: tds[0]?.textContent.trim().slice(5) || '', c: parseFloat((tds.at(-1)?.textContent || '').replace(/[^\d.]/g, '')) || 0, calls: tds[1]?.textContent.trim() };
  }).filter((x) => x.d) : [];
  const max = Math.max(...days.map((x) => x.c), 0.0001);
  const top = days.reduce((a, b) => (b.c > (a?.c ?? -1) ? b : a), null);
  const avg = days.length ? days.reduce((s, x) => s + x.c, 0) / days.length : 0;
  const W = 700, H = 150, pad = 14;
  const pts = days.map((x, i) => [days.length === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (days.length - 1), H - 18 - (x.c / max) * (H - 46)]);
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const svg = days.length ? `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="每日花费曲线">
      <defs><linearGradient id="wdga" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffd57a" stop-opacity=".42"/><stop offset="1" stop-color="#ffd57a" stop-opacity="0"/></linearGradient></defs>
      <g stroke="#ffffff10"><line x1="0" x2="${W}" y1="40" y2="40"/><line x1="0" x2="${W}" y1="80" y2="80"/><line x1="0" x2="${W}" y1="120" y2="120"/></g>
      <path d="${path} L${pts.at(-1)[0].toFixed(1)} ${H} L${pts[0][0].toFixed(1)} ${H} Z" fill="url(#wdga)"/>
      <path d="${path}" fill="none" stroke="#ffd57a" stroke-width="2.4" stroke-linejoin="round"/>
      ${pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.6" fill="#ffd57a"/><text x="${p[0].toFixed(1)}" y="${(p[1] - 10).toFixed(1)}" text-anchor="middle">${h(days[i].d)}</text>`).join('')}
    </svg>` : '<p class="wd-empty">这段时间还没有花费</p>';
  const m = /([¥$]?)([\d.,]+)/.exec(value) || ['', '¥', value];
  const html = `<div class="wd-uhero"><div class="wd-uhero-l"><span class="wd-k">估算成本 · ${h(label)}</span><div class="wd-big"><small>${h(m[1] || '¥')}</small>${h(m[2])}</div>
      <div class="wd-uhero-sub"><div><span class="wd-k">日均</span><b>¥${avg.toFixed(2)}</b></div>${top ? `<div><span class="wd-k">最贵的一天</span><b>${h(top.d)} · ¥${top.c.toFixed(2)}</b></div>` : ''}</div></div>
      <div class="wd-uhero-r">${svg}</div></div>`;
  let hero = $('.wd-uhero-slot', wrap);
  if (!hero) { cards.insertAdjacentHTML('beforebegin', '<div class="wd-uhero-slot"></div>'); hero = $('.wd-uhero-slot', wrap); }
  if (hero.dataset.key !== html) { hero.dataset.key = html; hero.innerHTML = html; }
  wrap.classList.add('wd-has-hero');
});

/* ── 插件 / 技能：图标、开关外观、工具名收起、两页互切 ── */
const PALETTE = [['#ff8fb1', '#d6457a'], ['#ffd57a', '#e6913a'], ['#7ee0d0', '#2c9c8f'], ['#6cc6ff', '#2f6fd6'], ['#b49cff', '#6f4fd6'], ['#9fd2ff', '#4f86c4'], ['#ffb38a', '#d66a3a'], ['#8fdcb4', '#3a9c6a']];
const EMOJI = [[/好感|情绪|心|爱|亲密/, '💗'], [/复读|重复/, '🔁'], [/总结|摘要|digest/i, '📋'], [/插话|判定|上下文/, '🎯'], [/聊天记录|转发|合并/, '🗂'], [/图|画|绘|image/i, '🎨'], [/语音|音|歌|music/i, '🎵'], [/视频|video|bili/i, '🎬'], [/搜索|search|网页|web/i, '🔎'], [/表情|sticker|meme/i, '😺'], [/撤回|删除/, '↩️'], [/天气/, '⛅'], [/提醒|日程|闹钟|定时/, '⏰'], [/翻译/, '🌐'], [/记忆|memory/i, '🧠'], [/思考|thinking/i, '💭'], [/安全|屏蔽|审核/, '🛡'], [/查询|query/i, '📇'], [/群/, '👥']];
const hash = (s) => { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) | 0; return Math.abs(x); };
function decorateModules(root, kind) {
  const head = $('.usage-head', root);
  if (head && !$('.wd-seg', head)) {
    const counts = { plugin: '', skill: '' };
    head.querySelector('h2')?.insertAdjacentHTML('afterend', `<span class="wd-seg" role="group" aria-label="切换插件或技能"><button type="button" data-go="plugins" class="${kind === 'plugin' ? 'on' : ''}">插件</button><button type="button" data-go="skills" class="${kind === 'skill' ? 'on' : ''}">技能</button></span>`);
    head.querySelector('.wd-seg').addEventListener('click', (e) => { const t = e.target.closest('[data-go]')?.dataset.go; if (t) go(t); });
    void counts;
  }
  for (const card of $$('.mcard', root)) {
    if (card.querySelector('.wd-aic')) continue;
    const nameEl = $('.mcard-name', card);
    const text = (nameEl?.textContent || '') + ' ' + ($('.mcard-desc', card)?.textContent || '') + ' ' + (card.dataset.skillId || '');
    const em = (EMOJI.find(([re]) => re.test(text)) || [null, kind === 'skill' ? '✨' : '🧩'])[1];
    const [a, b] = PALETTE[hash(card.dataset.skillId || text) % PALETTE.length];
    card.insertAdjacentHTML('afterbegin', `<span class="wd-aic" style="background:linear-gradient(135deg,${a},${b})" aria-hidden="true">${em}</span><span class="wd-sw" aria-hidden="true"></span>`);
    const tools = $$('.mcard-tool-id', card);
    if (tools.length > 1) $('.mcard-tools', card).insertAdjacentHTML('beforeend', `<code class="wd-more">+${tools.length - 1}</code>`);
  }
}
watch('#plugins-page', (r) => decorateModules(r, 'plugin'));
watch('#skills-page', (r) => decorateModules(r, 'skill'));

/* ── 存档 / 记忆：会话列表加头像（群 / 私聊 / 本机） ── */
function avatars(root) {
  for (const it of $$('.chat-item', root)) {
    if (it.querySelector('.wd-av')) continue;
    const title = $('.session-chat', it)?.textContent.trim() || it.textContent.trim();
    const kind = /^群|group:/.test(title) ? 'g' : /^私聊|private:/.test(title) ? 'p' : 'l';
    it.insertAdjacentHTML('afterbegin', `<span class="wd-av wd-av-${kind}" aria-hidden="true">${kind === 'g' ? '群' : kind === 'p' ? '私' : '本'}</span>`);
  }
}
watch('#chat-items', avatars);
watch('#memory-items', avatars);

/* ── 情绪：数值卡 → 圆环；顶部「今天的心情」 ── */
watch('#emotion-page', (root) => {
  for (const st of $$('.emotion-stat', root)) {
    const num = parseFloat(($('.emotion-value-row strong', st) || $('.emotion-value-row', st))?.textContent || '');
    if (Number.isFinite(num)) {
      const v = Math.max(0, Math.min(100, num));
      if (st.style.getPropertyValue('--wd-v') !== v + '%') st.style.setProperty('--wd-v', v + '%');
    }
  }
  const live = $('.emotion-live', root);
  if (!live) return;
  // 只在有情绪数值的分类（情绪动态）里显示；脑视图、日常生活等分类也带 .emotion-live，但没有数值
  if (!$('.emotion-stat', live)) { $('.wd-mood-slot', live)?.remove(); return; }
  const val = (name) => {
    const st = $$('.emotion-stat', live).find((x) => ($('.emotion-stat-top', x)?.textContent || '').includes(name));
    return parseFloat(($('.emotion-value-row strong', st) || $('.emotion-value-row', st))?.textContent || '');
  };
  const happy = val('开心'), calm = val('安心'), energy = val('精力'), sad = val('难过'), tired = val('疲惫');
  let mood = '平静';
  if (happy >= 75) mood = '心情很好'; else if (sad >= 50) mood = '有点难过'; else if (tired >= 60 || energy <= 25) mood = '有点累'; else if (happy >= 55 && calm >= 65) mood = '平静，挺安心的';
  const parts = [];
  if (Number.isFinite(energy)) parts.push(energy >= 60 ? '精力还不错' : energy >= 35 ? '精力一般' : '没什么精神');
  if (Number.isFinite(calm)) parts.push(calm >= 70 ? '安心感很足' : calm >= 40 ? '有一点不安' : '很没安全感');
  const html = `<div class="wd-mood"><span class="wd-mood-face" aria-hidden="true"></span><div><span class="wd-k">TODAY'S MOOD</span><h3>${h(mood)}</h3><p>${h(parts.join('，') || '还没读到状态')}。</p></div></div>`;
  let slot = $('.wd-mood-slot', live);
  if (!slot) { live.insertAdjacentHTML('afterbegin', '<div class="wd-mood-slot"></div>'); slot = $('.wd-mood-slot', live); }
  if (slot.dataset.key !== html) { slot.dataset.key = html; slot.innerHTML = html; }
});
})();
