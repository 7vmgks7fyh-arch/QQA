// 更多：用量、技能、情绪、日程、识海、连接、关于。
// 桌面端这七个页签在手机上不适合各占一个底部入口，收进这里按主题分组。
import { req, baseURL, store, normalizeURL, ping, unpair } from '../api.js';
import { app, hooks } from '../state.js';
import { avatarHTML, userAvatar, bindAvatars } from '../avatar.js';
import {
  icon, esc, toast, fmtNum, fmtCost, fmtAgo, fmtStamp, fmtDay, clip,
  sheet, confirmSheet, reloadView, reloadViewSoon, copyText, haptic
} from '../ui.js';
import settingsView from './settings.js';

export default async function more(ctx) {
  const sub = ctx.params?.[0] || '';
  switch (sub) {
    case 'usage': return usageView();
    case 'stars': return starsView();
    case 'skills': return skillsView('skill');
    case 'plugins': return skillsView('plugin');
    case 'emotion': return emotionView();
    case 'schedule': return scheduleView();
    case 'shihai': return shihaiView();
    case 'settings': return settingsView(ctx.params?.[1] || '');
    case 'connect': return connectView();
    case 'about': return aboutView();
    default: return hubView();
  }
}

/* ── 中心页 ──────────────────────────────────────────────────────────── */
async function hubView() {
  const o = app.overview || {};
  const groups = [
    {
      title: '数据',
      items: [
        { href: '#/more/usage', icon: 'chart', tone: 'blue', label: '用量' },
        { href: '#/more/schedule', icon: 'calendar', tone: 'orange', label: '日程' },
        { href: '#/more/stars', icon: 'heart', tone: 'red', label: '收藏' },
        { href: '#/more/shihai', icon: 'wave', tone: 'purple', label: '识海' }
      ]
    },
    {
      title: '能力',
      items: [
        { href: '#/more/emotion', icon: 'heart', tone: 'red', label: '情绪' },
        { href: '#/more/skills', icon: 'zap', tone: 'green', label: '技能' },
        { href: '#/more/plugins', icon: 'puzzle', tone: 'blue', label: '插件' }
      ]
    },
    {
      title: '系统',
      items: [
        { href: '#/more/settings', icon: 'sliders', tone: 'gray', label: '设置' },
        { href: '#/more/connect', icon: 'wifi', tone: 'green', label: '连接与设备' },
        { href: '#/more/about', icon: 'info', tone: 'gray', label: '关于' }
      ]
    }
  ];

  const html = `
    <div class="page" style="padding-bottom:0">
    <div class="profile">
      ${avatarHTML(userAvatar(o.selfId), o.selfName || '鲸', 'profile-avatar')}
      <div class="profile-info">
        <div class="profile-name">${esc(o.selfName || 'QQ Agent')}</div>
        <div class="profile-meta">${esc(o.paused ? '已暂停' : o.onebot ? '在线' : '离线')}${o.model ? ` · ${esc(o.model)}` : ''}</div>
      </div>
    </div>

    ${groups.map((g) => `<section class="section">
      <div class="section-head"><span class="section-title">${g.title}</span></div>
      <div class="list">
        ${g.items.map((it) => `<a class="row" href="${it.href}">
          <span class="row-icon ${it.tone}">${icon(it.icon, 17)}</span>
          <div class="row-main"><div class="row-title">${it.label}</div></div>
          <span class="row-chevron"></span>
        </a>`).join('')}
      </div>
    </section>`).join('')}

    <p class="tiny faint center" style="padding:20px 16px 8px">
      装在 iPhone 主屏幕上用，体验最接近原生 App
    </p>
    </div>`;

  return {
    title: '更多',
    html,
    mount(root) { bindAvatars(root); }
  };
}

/* ── 用量 ────────────────────────────────────────────────────────────── */
async function usageView() {
  const [stats, byModel] = await Promise.all([
    req('/usage/stats?range=7').catch(() => null),
    req('/usage/breakdown?range=7&by=model').catch(() => null)
  ]);

  const t = stats?.totals || {};
  const days = (stats?.days || []).slice().reverse().slice(0, 7);
  const maxTokens = Math.max(1, ...days.map((d) => Number(d.totalTokens) || 0));
  const models = (byModel?.rows || []).slice(0, 6);

  const html = `
    <div class="page">
      <div class="metrics">
        <div class="metric">
          <div class="metric-label">总花费</div>
          <div class="metric-value">${fmtCost(t.cost || 0)}</div>
          <div class="metric-sub">${esc(stats?.rangeLabel || '最近 7 天')}</div>
        </div>
        <div class="metric">
          <div class="metric-label">总 tokens</div>
          <div class="metric-value">${fmtNum(t.totalTokens || 0)}</div>
          <div class="metric-sub">${Number(t.exactCalls || 0)} 次调用</div>
        </div>
      </div>

      <section class="section">
        <div class="section-head"><span class="section-title">每日</span></div>
        <div class="card card-pad">
          ${days.length ? days.map((d) => `
            <div style="margin-bottom:14px">
              <div class="flex between items-center">
                <span class="small">${esc(String(d.day || '').slice(5))}</span>
                <span class="small mono muted">${fmtNum(d.totalTokens || 0)} · ${fmtCost(d.cost || 0)}</span>
              </div>
              <div class="bar"><i style="width:${Math.round(((Number(d.totalTokens) || 0) / maxTokens) * 100)}%"></i></div>
            </div>`).join('') : '<div class="small faint center" style="padding:12px">这段时间没有用量</div>'}
        </div>
      </section>

      <section class="section">
        <div class="section-head"><span class="section-title">明细</span></div>
        <div class="card card-pad">
          <div class="kv">
            <div class="kv-row"><span class="kv-k">输入</span><span class="kv-v mono">${fmtNum(t.promptTokens || 0)}</span></div>
            <div class="kv-row"><span class="kv-k">缓存命中</span><span class="kv-v mono">${fmtNum(t.cachedTokens || 0)}</span></div>
            <div class="kv-row"><span class="kv-k">输出</span><span class="kv-v mono">${fmtNum(t.completionTokens || 0)}</span></div>
            <div class="kv-row"><span class="kv-k">命中率</span><span class="kv-v mono">${((Number(t.cacheHitRate) || 0) * 100).toFixed(1)}%</span></div>
            <div class="kv-row"><span class="kv-k">处理次数</span><span class="kv-v mono">${Number(t.runs || 0)}</span></div>
          </div>
        </div>
      </section>

      ${models.length ? `<section class="section">
        <div class="section-head"><span class="section-title">按模型</span></div>
        <div class="list">
          ${models.map((m) => `<div class="row">
            <div class="row-main">
              <div class="row-title truncate">${esc(m.key || '未知')}</div>
              <div class="row-desc">${fmtNum(m.totalTokens || 0)} tokens · ${Number(m.runs || 0)} 次</div>
            </div>
            <span class="row-value mono">${fmtCost(m.cost || 0)}</span>
          </div>`).join('')}
        </div>
      </section>` : ''}
    </div>`;

  return { title: '用量', back: true, backTo: '#/more', html };
}

/* ── 收藏的消息 ──────────────────────────────────────────────────────── */
async function starsView() {
  const data = await req('/stars').catch(() => ({ stars: [] }));
  const list = data?.stars || [];

  const html = `
    <div class="page" style="padding-bottom:0">
      ${list.length ? `<div class="list">
        ${list.map((x) => `<div class="row" style="align-items:flex-start;padding-top:12px;padding-bottom:12px">
          <div class="row-main">
            <div class="flex between items-center gap-8">
              <span class="tiny faint truncate">${esc(x.senderName || '消息')}</span>
              <span class="tiny faint nowrap">${esc(fmtStamp(x.ts))}</span>
            </div>
            <div class="small" style="margin-top:4px;line-height:1.5;word-break:break-word">${esc(clip(x.text || '[图片]', 200))}</div>
          </div>
          <button class="btn btn-sm btn-soft" data-unstar="${esc(x.id)}" style="flex:0 0 auto">移除</button>
        </div>`).join('')}
      </div>`
        : `<div class="empty">
            <div class="empty-icon">${icon('heart', 22)}</div>
            <div class="empty-title">还没有收藏</div>
            <div class="empty-desc">在聊天里长按一条消息，选「收藏」</div>
          </div>`}
    </div>`;

  return {
    title: '收藏',
    sub: list.length ? `${list.length} 条` : '',
    back: true,
    backTo: '#/more',
    html,
    mount(root) {
      root.querySelectorAll('[data-unstar]').forEach((b) => {
        b.onclick = async () => {
          try {
            await req('/message/unstar', { method: 'POST', body: { id: b.dataset.unstar } });
            toast('已移除', 'success');
            reloadView();
          } catch (e) { toast(e?.message || '操作失败', 'error'); }
        };
      });
    }
  };
}

/* ── 技能 / 插件 ─────────────────────────────────────────────────────── */
async function skillsView(kind) {
  const data = await req('/skills').catch(() => ({ skills: [] }));
  const all = data?.skills || [];
  const list = all.filter((s) => (kind === 'plugin' ? s.kind === 'plugin' : s.kind !== 'plugin'));

  const html = `
    <div class="page">
      <div class="seg" style="margin:4px 0 14px">
        <button class="${kind === 'skill' ? 'on' : ''}" data-k="skill">技能 ${all.filter((s) => s.kind !== 'plugin').length}</button>
        <button class="${kind === 'plugin' ? 'on' : ''}" data-k="plugin">插件 ${all.filter((s) => s.kind === 'plugin').length}</button>
      </div>

      <p class="tiny faint" style="margin:0 0 12px;line-height:1.6;padding:0 2px">
        ${kind === 'plugin'
          ? '插件是确定性规则：条件满足就一定会执行，不经过模型判断。'
          : '技能是给模型加的工具：它自己判断什么时候该用。'}
      </p>

      ${list.length ? `<div class="list">
        ${list.map((s) => item(s)).join('')}
      </div>` : `<div class="empty">
        <div class="empty-icon">${icon('puzzle', 22)}</div>
        <div class="empty-title">还没有${kind === 'plugin' ? '插件' : '技能'}</div>
        <div class="empty-desc">把扩展放进电脑端的 ${kind === 'plugin' ? 'plugins' : 'skills'} 目录即可</div>
      </div>`}

      <button class="btn btn-soft btn-block" style="margin-top:16px" data-reload>重新加载扩展</button>
    </div>`;

  return {
    title: kind === 'plugin' ? '插件' : '技能',
    sub: `${list.filter((s) => s.active).length}/${list.length} 生效`,
    back: true,
    backTo: '#/more',
    html,
    mount(root) {
      root.querySelectorAll('[data-k]').forEach((b) => {
        b.onclick = () => { location.hash = `#/more/${b.dataset.k === 'plugin' ? 'plugins' : 'skills'}`; };
      });

      root.querySelectorAll('[data-toggle]').forEach((el) => {
        el.onclick = async () => {
          const id = el.dataset.toggle;
          const next = !el.classList.contains('on');
          el.classList.toggle('on', next);
          try {
            await req('/config', { method: 'POST', body: { skills: { [id]: { enabled: next } } } });
            toast(next ? '已启用' : '已关闭', 'success');
            setTimeout(reloadView, 500);
          } catch (e) {
            el.classList.toggle('on', !next);
            toast(e?.message || '操作失败', 'error');
          }
        };
      });

      root.querySelector('[data-reload]')?.addEventListener('click', async () => {
        try { await req('/skills/reload', { method: 'POST' }); toast('已重新加载', 'success'); setTimeout(reloadView, 600); }
        catch (e) { toast(e?.message || '重载失败', 'error'); }
      });
    }
  };
}

function item(s) {
  const enabled = Boolean(s.enabled);
  const problem = s.loadError || (s.active ? '' : s.reason);
  return `<div class="row" style="align-items:flex-start;padding-top:14px;padding-bottom:14px">
    <div class="row-main">
      <div class="flex items-center gap-8">
        <span class="row-title">${esc(s.name || s.id)}</span>
        ${s.active ? '<span class="chip ok">生效</span>' : enabled ? '<span class="chip warn">未生效</span>' : '<span class="chip">已关闭</span>'}
      </div>
      <div class="row-desc" style="white-space:normal;line-height:1.45;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(clip(s.description || '', 60))}</div>
      ${problem ? `<div class="tiny" style="color:var(--orange);margin-top:5px;line-height:1.5">${esc(clip(problem, 120))}</div>` : ''}
      ${s.version ? `<div class="tiny faint mt-4 mono">v${esc(s.version)} · ${esc(s.id)}</div>` : ''}
    </div>
    <button class="switch ${enabled ? 'on' : ''}" data-toggle="${esc(s.id)}" aria-label="开关"></button>
  </div>`;
}

/* ── 情绪 ────────────────────────────────────────────────────────────── */
async function emotionView() {
  const [state, daily] = await Promise.all([
    req('/remote/state').catch(() => null),
    req('/remote/daily').catch(() => null)
  ]);

  if (!state || state.error) {
    return {
      title: '情绪', back: true, backTo: '#/more',
      html: `<div class="empty">
        <div class="empty-icon">${icon('heart', 22)}</div>
        <div class="empty-title">还没有状态数据</div>
        <div class="empty-desc">${esc(state?.error || '先在电脑端配置主人 QQ，并和她聊几句')}</div>
      </div>`
    };
  }

  const groups = [
    { label: '情绪', items: state.emotion || [] },
    { label: '身体', items: state.body || [] },
    { label: '生活', items: state.life || [] }
  ];

  const heart = daily?.heart || [];
  const meals = daily?.meals || [];
  const outfit = daily?.wardrobe;

  const html = `
    <div class="page">
      <div class="card card-pad">
        <div class="flex between items-center">
          <div>
            <div class="small bold">现在的状态</div>
            <div class="tiny faint mt-4">${state.connected ? '在线' : '离线'} · 性欲值 ${Number(state.libido) || 0}</div>
          </div>
          <span class="chip ${state.connected ? 'ok' : ''}">${state.connected ? '已连接' : '未连接'}</span>
        </div>
      </div>

      ${groups.map((g) => g.items.length ? `<section class="section">
        <div class="section-head"><span class="section-title">${g.label}</span></div>
        <div class="card card-pad">
          ${g.items.map((it) => `
            <div style="margin-bottom:12px">
              <div class="flex between items-center">
                <span class="small">${esc(it.key)}</span>
                <span class="small mono muted">${Math.round(Number(it.value) || 0)}</span>
              </div>
              <div class="bar"><i style="width:${Math.min(100, Math.max(0, Number(it.value) || 0))}%"></i></div>
            </div>`).join('')}
        </div>
      </section>` : '').join('')}

      ${(outfit || meals.length) ? `<section class="section">
        <div class="section-head"><span class="section-title">今天</span></div>
        <div class="list">
          ${outfit ? `<div class="row">
            <div class="row-main"><div class="row-title">穿什么</div><div class="row-desc">${esc(outfit.name || '')}</div></div>
          </div>` : ''}
          ${meals.map((m) => `<div class="row">
            <div class="row-main"><div class="row-title">${esc(m.label || '')}</div><div class="row-desc">${esc(m.name || '')}</div></div>
            <span class="row-value">${esc(m.statusLabel || '')}</span>
          </div>`).join('')}
        </div>
      </section>` : ''}

      ${heart.length ? `<section class="section">
        <div class="section-head"><span class="section-title">心事</span><span class="section-aside">${heart.length} 条</span></div>
        <div class="card card-pad col gap-10">
          ${heart.map((h) => `<div>
            <div class="small" style="line-height:1.5">${esc(h.text || '')}</div>
            <div class="tiny faint mt-4">${esc(h.mood || '')} · ${esc(h.held || '')}</div>
          </div>`).join('')}
        </div>
      </section>` : ''}

      <p class="tiny faint center" style="margin-top:24px;line-height:1.6">
        数值由 emotion-life 插件维护，这里只读
      </p>
    </div>`;

  return { title: '情绪', back: true, backTo: '#/more', html };
}

/* ── 日程 ────────────────────────────────────────────────────────────── */
async function scheduleView() {
  const data = await loadGlobal('__SCHEDULE_DATA');
  if (!data) {
    return {
      title: '日程', back: true, backTo: '#/more',
      html: `<div class="empty">
        <div class="empty-icon">${icon('calendar', 22)}</div>
        <div class="empty-title">还没有日程数据</div>
        <div class="empty-desc">电脑端的 inner-world 插件会定期生成</div>
      </div>`
    };
  }

  const cur = data.current || null;
  const events = (data.events || []).slice(-14).reverse();

  const html = `
    <div class="page">
      ${cur ? `<div class="card card-pad">
        <div class="flex between items-center">
          <span class="chip accent">${esc(cur.mood || '正在做')}</span>
          <span class="tiny faint">${esc(data.weekday || '')} ${esc(data.day || '')}</span>
        </div>
        <div class="bold" style="font-size:17px;margin-top:12px;line-height:1.4">${esc(cur.title || '')}</div>
        ${cur.sensory ? `<div class="small muted mt-8">${esc(cur.sensory)}</div>` : ''}
        <div class="tiny faint mt-8">
          ${cur.durationMin ? `已经 ${cur.durationMin} 分钟` : ''}
          ${cur.resume ? ` · ${esc(cur.resume)}` : ''}
        </div>
      </div>` : ''}

      ${data.todo?.length ? `<section class="section">
        <div class="section-head"><span class="section-title">待办</span></div>
        <div class="card card-pad col gap-8">
          ${data.todo.map((t) => `<div class="flex gap-8" style="align-items:flex-start">
            <span style="color:var(--text-3);flex:0 0 auto">○</span>
            <span class="small" style="line-height:1.5">${esc(t)}</span>
          </div>`).join('')}
        </div>
      </section>` : ''}

      ${events.length ? `<section class="section">
        <div class="section-head"><span class="section-title">今天发生</span></div>
        <div class="card card-pad">
          ${events.map((e) => `<div class="flex gap-10" style="padding:6px 0;align-items:flex-start">
            <span class="tiny mono faint" style="flex:0 0 42px;padding-top:2px">${esc(e.at || '')}</span>
            <span class="small" style="flex:1 1 auto;line-height:1.5">${esc(e.text || '')}</span>
          </div>`).join('')}
        </div>
      </section>` : ''}
    </div>`;

  return { title: '日程', sub: data.weekday || '', back: true, backTo: '#/more', html };
}

/* ── 识海 ────────────────────────────────────────────────────────────── */
async function shihaiView() {
  const data = await loadGlobal('__SHIHAI_DATA');
  if (!data) {
    return {
      title: '识海', back: true, backTo: '#/more',
      html: `<div class="empty">
        <div class="empty-icon">${icon('wave', 22)}</div>
        <div class="empty-title">还没有识海数据</div>
        <div class="empty-desc">电脑端跑过 refresh_shihai 之后才会有</div>
      </div>`
    };
  }

  const clusters = Array.isArray(data.cl) ? data.cl : [];
  const total = clusters.reduce((n, c) => n + (Array.isArray(c[3]) ? c[3].length : 0), 0);

  const html = `
    <div class="page">
      <div class="metrics">
        <div class="metric">
          <div class="metric-label">记忆节点</div>
          <div class="metric-value">${fmtNum(total)}</div>
          <div class="metric-sub">${clusters.length} 个主题</div>
        </div>
        <div class="metric">
          <div class="metric-label">主题数</div>
          <div class="metric-value">${clusters.length}</div>
          <div class="metric-sub">按会话聚类</div>
        </div>
      </div>

      <section class="section">
        <div class="section-head"><span class="section-title">主题</span></div>
        <div class="card">
          ${clusters.slice(0, 12).map((c) => {
            const name = String(c[0] || '未命名');
            const items = Array.isArray(c[3]) ? c[3] : [];
            const recent = items.slice(-2).reverse();
            return `<details class="disclosure">
              <summary>
                <span class="small truncate" style="flex:1 1 auto">${esc(name)}</span>
                <span class="tiny faint mono" style="margin-right:6px">${items.length}</span>
              </summary>
              <div class="disclosure-body col gap-8">
                ${recent.map((raw) => {
                  const [title, date, mood, text] = String(raw).split('|');
                  return `<div>
                    <div class="flex between items-center gap-8">
                      <span class="small bold truncate">${esc(title || '')}</span>
                      <span class="tiny faint nowrap">${esc(date || '')}</span>
                    </div>
                    <div class="tiny muted mt-4" style="line-height:1.55">${esc(clip(text || '', 160))}</div>
                  </div>`;
                }).join('')}
                ${items.length === 0 ? '<div class="tiny faint">（空）</div>' : ''}
              </div>
            </details>`;
          }).join('')}
        </div>
      </section>

      <p class="tiny faint center" style="margin-top:20px;line-height:1.6">
        手机上只做清单视图；想看那张关系图，去电脑端
      </p>
    </div>`;

  return { title: '识海', back: true, backTo: '#/more', html };
}

/* ── 连接与设备 ──────────────────────────────────────────────────────── */
async function connectView() {
  const addrs = store.addrs;
  const active = store.active || baseURL();
  const token = store.token;
  const masked = token ? `${token.slice(0, 6)}…${token.slice(-4)}` : '未配对';

  const html = `
    <div class="page">
      <section class="section">
        <div class="section-head"><span class="section-title">当前连接</span></div>
        <div class="card card-pad">
          <div class="flex items-center gap-8">
            <span class="dot ${app.online ? 'ok' : 'bad'}" data-online-dot></span>
            <span class="small bold" data-online-text>${app.online ? '实时通道在线' : '正在连接实时通道…'}</span>
          </div>
          <div class="kv mt-12">
            <div class="kv-row"><span class="kv-k">地址</span><span class="kv-v mono small">${esc(active || '—')}</span></div>
            <div class="kv-row"><span class="kv-k">令牌</span><span class="kv-v mono small">${esc(masked)}</span></div>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <span class="section-title">地址簿</span>
          <span class="section-aside">点一下切换</span>
        </div>
        <div class="list">
          ${addrs.length ? addrs.map((a) => `<button class="row" data-switch="${esc(a.url)}">
            <div class="row-main">
              <div class="row-title">${esc(a.label || '地址')}</div>
              <div class="row-desc mono">${esc(a.url.replace(/^https?:\/\//, ''))}</div>
            </div>
            ${a.url === active ? '<span class="chip ok">在用</span>' : '<span class="row-chevron"></span>'}
          </button>`).join('') : `<div class="row"><div class="row-main"><div class="row-desc">还没有保存其他地址</div></div></div>`}
        </div>
        <button class="btn btn-soft btn-block" style="margin-top:12px" data-add>添加地址</button>
      </section>

      <section class="section">
        <div class="section-head"><span class="section-title">分享</span></div>
        <div class="list">
          <button class="row" data-copy-link>
            <div class="row-main"><div class="row-title">复制带令牌的链接</div><div class="row-desc">换手机时直接打开就能用</div></div>
            <span class="row-chevron"></span>
          </button>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><span class="section-title">危险操作</span></div>
        <button class="btn btn-danger btn-block" data-unpair>解绑这台手机</button>
        <p class="tiny faint center" style="margin-top:10px;line-height:1.6">
          解绑会让服务端换掉令牌，所有手机立刻掉线，需要用新配对码重新连。
        </p>
      </section>
    </div>`;

  let onOnline = null;

  return {
    title: '连接与设备',
    back: true,
    backTo: '#/more',
    html,
    destroy() { if (onOnline) window.removeEventListener('qqa:online', onOnline); },
    mount(root) {
      root.querySelectorAll('[data-switch]').forEach((b) => {
        b.onclick = async () => {
          const url = b.dataset.switch;
          toast('正在切换…');
          const info = await ping(url);
          if (!info) { toast('这个地址连不上', 'error'); return; }
          store.active = url;
          toast('已切换', 'success');
          setTimeout(() => { window.dispatchEvent(new Event('qqa:reload')); }, 300);
        };
      });

      root.querySelector('[data-add]')?.addEventListener('click', async () => {
        const r = await import('../ui.js').then((m) => m.formSheet({
          title: '添加地址',
          desc: '局域网或公网都可以，只填主机和端口。',
          body: `<div class="field"><label class="field-label">地址</label>
            <input id="new-addr" class="input" inputmode="url" autocapitalize="off" placeholder="192.168.1.5:18777" /></div>`,
          actions: [{ label: '取消', value: null }, { label: '添加', type: 'primary', value: 'add' }]
        }));
        if (!r || r.action !== 'add') return;
        const url = normalizeURL(r.values?.['new-addr']);
        if (!url) { toast('地址格式不对', 'error'); return; }
        const info = await ping(url);
        if (!info) { toast('这个地址连不上', 'error'); return; }
        const list = store.addrs.filter((a) => a.url !== url);
        list.unshift({ url, label: '手动添加', at: Date.now() });
        store.addrs = list;
        toast('已添加', 'success');
        reloadView();
      });

      root.querySelector('[data-copy-link]')?.addEventListener('click', () => {
        copyText(`${baseURL()}/m/#t=${store.token}`);
      });

      // 实时通道状态变化就地更新（不重画整页，避免输入焦点丢失）
      onOnline = (e) => {
        const on = Boolean(e.detail?.online);
        root.querySelector('[data-online-dot]')?.classList.toggle('ok', on);
        root.querySelector('[data-online-dot]')?.classList.toggle('bad', !on);
        const t = root.querySelector('[data-online-text]');
        if (t) t.textContent = on ? '实时通道在线' : '实时通道断开，正在重连…';
      };
      window.addEventListener('qqa:online', onOnline);

      root.querySelector('[data-unpair]')?.addEventListener('click', async () => {
        const ok = await confirmSheet('解绑这台手机？', '解绑后需要电脑上重新生成配对码才能连回来。', '解绑', true);
        if (!ok) return;
        await unpair();
        toast('已解绑', 'success');
        setTimeout(() => location.reload(), 600);
      });
    }
  };
}

/* ── 关于 ────────────────────────────────────────────────────────────── */
async function aboutView() {
  const info = await req('/version').catch(() => null);
  const net = await req('/ping').catch(() => null);
  const o = app.overview || {};

  const html = `
    <div class="page">
      <div class="card card-pad center" style="padding:28px 18px">
        <div style="width:56px;height:56px;border-radius:16px;margin:0 auto 14px;
          background:linear-gradient(150deg,#0C7C8C,#0A6CF1);display:flex;align-items:center;justify-content:center;color:#fff">
          ${icon('wave', 30)}
        </div>
        <div class="bold" style="font-size:19px">QQ Agent</div>
        <div class="small muted mt-4">手机遥控台</div>
      </div>

      <section class="section">
        <div class="card card-pad">
          <div class="kv">
            <div class="kv-row"><span class="kv-k">电脑端版本</span><span class="kv-v mono">${esc(info?.version || '—')}</span></div>
            <div class="kv-row"><span class="kv-k">机器人</span><span class="kv-v">${esc(o.selfName || '—')}</span></div>
            <div class="kv-row"><span class="kv-k">QQ 号</span><span class="kv-v mono">${esc(o.selfId || '—')}</span></div>
            <div class="kv-row"><span class="kv-k">模型</span><span class="kv-v">${esc(o.model || '—')}</span></div>
            <div class="kv-row"><span class="kv-k">服务地址</span><span class="kv-v mono small">${esc(baseURL())}</span></div>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="card card-pad">
          <div class="small bold mb-8">怎么装到主屏幕</div>
          <ol class="small muted" style="margin:0;padding-left:18px;line-height:1.8">
            <li>用 Safari 打开这个页面（不是微信/QQ 内置浏览器）</li>
            <li>点底部的分享按钮</li>
            <li>选「添加到主屏幕」</li>
          </ol>
          <div class="tiny faint mt-8">加完之后有独立图标、全屏运行，没有地址栏。</div>
        </div>
      </section>

      <p class="tiny faint center" style="margin-top:24px;line-height:1.6">
        所有数据都在你自己的电脑上，手机只是遥控台。
      </p>
    </div>`;

  return { title: '关于', back: true, backTo: '#/more', html };
}

/* ── 静态数据加载 ────────────────────────────────────────────────────── */
/**
 * 读电脑端生成的静态数据文件（schedule-data.js / shihai-data.js）。
 * 这些文件是 `window.__X = {...}` 形式，**不用 eval**（CSP 也禁了），
 * 只截取第一个 `=` 之后到最后一个 `;` 之间的 JSON。
 */
async function loadGlobal(name) {
  try {
    const base = baseURL();
    const file = name === '__SHIHAI_DATA' ? 'shihai-data.js' : 'schedule-data.js';
    const res = await fetch(`${base}/${file}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const text = await res.text();
    const marker = `window.${name}`;
    const at = text.indexOf(marker);
    if (at < 0) return null;
    const eq = text.indexOf('=', at);
    if (eq < 0) return null;
    let body = text.slice(eq + 1).trim();
    if (body.endsWith(';')) body = body.slice(0, -1);
    return JSON.parse(body);
  } catch { return null; }
}
