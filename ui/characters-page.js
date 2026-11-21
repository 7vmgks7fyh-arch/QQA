/* 「角色」页签 + 首页立绘切换联动（2026-10-31，后端见 src/characters.js）。
   · 角色页：卡片列表 + 右侧编辑区；改人设 / 指定模型 / 召唤词 / 值班会话，保存走 POST /api/characters。
   · 首页：点立绘切换角色 = 切换首页对话的出场角色（characters.home），对话标题跟着改名。 */
(() => {
'use strict';
const root = document.getElementById('characters-page');
if (!root || typeof api !== 'function') return;

const RIG_LABEL = { deepseek: 'DeepSeek 立绘', claude: 'Claude 立绘', gpt: 'GPT 立绘', qwen: 'Qwen 立绘' };
const RIGS = Object.keys(RIG_LABEL);
const PART = { low: '安静型', medium: '普通群友', high: '活跃型' };
const avatar = (rig) => `/assets/workspace-characters/${RIGS.includes(rig) ? rig : 'deepseek'}/01-wave.webp`;
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let data = null;        // GET /api/characters 的结果（list / byChat / summon / home / providers / mainModel）
let accounts = [];      // GET /api/accounts：四个号各自绑谁、在不在线
let chats = [];         // 可值班的会话 [{ key, name }]
let selected = null;    // 当前编辑的角色 id
let draft = null;       // 编辑中的角色副本
let dirty = false;
let edTab = 'profile';  // 右侧编辑区当前标签：profile 资料 / persona 人设 / relation 关系 / duty 值班

root.innerHTML = `
  <header class="cp-head">
    <div><small>CHARACTERS</small><h1>角色</h1><p>每个角色归一个 QQ 号。轮到她值班、或者有人点她的名时，由她出场说话。</p></div>
    <div class="cp-actions">
      <label class="cp-switch" title="群友发「@名字」或句首叫名字时，由被点名的角色来回"><input type="checkbox" id="cp-summon"><span>允许点名召唤</span></label>
      <button type="button" id="cp-new" class="cp-btn cp-primary">＋ 新建角色</button>
    </div>
  </header>
  <div class="cp-accounts" id="cp-accounts" aria-label="QQ 号总览"></div>
  <div class="cp-body">
    <section class="cp-grid" aria-label="角色列表"></section>
    <aside class="cp-editor" aria-label="编辑角色"></aside>
  </div>
  <p class="cp-status" role="status" aria-live="polite"></p>`;
const grid = root.querySelector('.cp-grid');
const editor = root.querySelector('.cp-editor');
const statusEl = root.querySelector('.cp-status');
const summonBox = root.querySelector('#cp-summon');
const accBox = root.querySelector('#cp-accounts');

function say(text, bad = false) { statusEl.textContent = text; statusEl.classList.toggle('bad', bad); }
const byId = (id) => data?.list.find((c) => c.id === id);
const accOf = (id) => accounts.find((a) => a.id === id);
const dutyCount = (id) => Object.values(data?.byChat || {}).filter((x) => x === id).length;
function modelText(m) {
  if (!m?.model) return `跟随主模型${data?.mainModel?.model ? ' · ' + data.mainModel.model : ''}`;
  const p = data?.providers.find((x) => x.id === m.provider);
  return m.model + (p ? ' · ' + p.displayName : '');
}

/* ── 顶部账号条（2026-11-06 四号分养）：一行看完四个号 ──
   之前角色页只有"角色视角"，四个角色挤在一起看不出谁归哪个号，用户的原话是"感觉好乱"。
   这里按号排：谁在线、号是多少、点一下就跳到她的档案。 */
function renderAccounts() {
  if (!accBox) return;
  const known = accounts.filter((a) => byId(a.id));
  if (!known.length) { accBox.hidden = true; return; }
  accBox.hidden = false;
  accBox.innerHTML = known.map((a) => {
    const ch = byId(a.id);
    const on = a.online;
    const nick = a.nickname && a.nickname !== ch.displayName ? ' · ' + h(a.nickname) : '';
    return `<button type="button" class="cp-acc${ch.id === selected ? ' on' : ''}${on ? '' : ' off'}" data-acc="${h(ch.id)}"
      title="${on ? '这个号在线' : '这个号的实例没启动，或者没登录'}">
      <i class="cp-acc-dot"></i>
      <b>${h(ch.displayName)}</b>
      <span>${h(a.qq || '未绑定')}</span>
      <em>${on ? '在线' + nick : '未启动'}</em>
    </button>`;
  }).join('') + '<button type="button" class="cp-acc-refresh" data-acc-refresh title="重新探测四个号">刷新</button>';
}

async function refreshAccounts() {
  try {
    const ac = await api('/api/accounts?fresh=1');
    accounts = ac.accounts || [];
    render();
    const on = accounts.filter((a) => a.online).length;
    say(`四个号里 ${on} 个在线`);
  } catch (e) { say('探测失败：' + e.message, true); }
}

async function load() {
  try {
    const [d, c, ac] = await Promise.all([
      api('/api/characters'),
      api('/api/chats').catch(() => ({ chats: [] })),
      api('/api/accounts').catch(() => ({ accounts: [] }))
    ]);
    data = d;
    accounts = ac.accounts || [];
    const allowed = new Set([...(d.allow.groups || []).map((x) => 'group:' + x), ...(d.allow.private || []).map((x) => 'private:' + x)]);
    chats = (c.chats || []).filter((x) => /^(group|private):\d+$/.test(x.key))
      .filter((x) => !allowed.size || allowed.has(x.key) || d.byChat[x.key])
      .slice(0, 60)
      .map((x) => ({ key: x.key, name: x.chatName || x.name || x.title || '' }));
    for (const key of Object.keys(d.byChat)) if (!chats.some((x) => x.key === key)) chats.push({ key, name: '' });
    summonBox.checked = d.summon;
    if (!selected || !byId(selected)) selected = d.home || d.defaultId;
    draft = structuredClone(byId(selected));
    dirty = false;
    render();
    syncLobby();
    // 资料卡用的签名 / 简介 / 关系来自 /api/squad（从人设里抠出来的）
    if (window.Squad) api('/api/squad').then((v) => { window.Squad.setProfiles(v.profiles); if (!dirty) renderEditor(); }).catch(() => {});
  } catch (e) {
    say('角色读取失败：' + e.message, true);
    // 启动时服务可能还没就绪：前几次失败自动重试
    if (!data && (loadTries += 1) < 6) setTimeout(load, 4000);
  }
}
let loadTries = 0;

function render() {
  const holo = window.HoloCard;
  grid.classList.toggle('cp-holo', !!holo);
  grid.innerHTML = data.list.map((c, i) => {
    const duty = dutyCount(c.id);
    const qq = c.qq || accOf(c.id)?.qq || '';
    const tags = [
      c.id === data.home ? '<i class="cp-tag home">首页陪伴</i>' : '',
      c.id === data.defaultId ? '<i class="cp-tag">默认值班</i>' : duty ? `<i class="cp-tag">值班 ${duty} 个会话</i>` : '',
      qq ? `<i class="cp-tag qq">QQ ${h(qq)}</i>` : '<i class="cp-tag qq none">未绑号</i>',
      c.enabled ? '' : '<i class="cp-tag off">已停用</i>'
    ].join('');
    const cls = `cp-card${c.id === selected ? ' on' : ''}${c.enabled ? '' : ' disabled'}`;
    // 闪光卡（holo-cards.js）：编号在左上，标签在右上，名牌在底部
    if (holo) {
      return `<button type="button" class="${cls} hc" data-id="${h(c.id)}" data-rig="${h(RIGS.includes(c.rig) ? c.rig : 'deepseek')}" style="${holo.figStyle(c.rig)}" aria-label="${h(c.displayName)}">${holo.inner({
        rig: c.rig,
        no: String(i + 1).padStart(3, '0'),
        top: `<span class="cp-tags">${tags}</span>`,
        plaque: `<strong>${h(c.displayName)}</strong><small>${h(c.title || RIG_LABEL[c.rig])}</small><span class="cp-model">${h(modelText(c.model))}</span>`
      })}</button>`;
    }
    return `<button type="button" class="${cls}" data-id="${h(c.id)}">
      <span class="cp-ava" style="--ava:url('${avatar(c.rig)}')"></span>
      <strong>${h(c.displayName)}</strong><small>${h(c.title || RIG_LABEL[c.rig])}</small>
      <span class="cp-model">${h(modelText(c.model))}</span>
      <span class="cp-tags">${tags}</span>
    </button>`;
  }).join('');
  if (holo) (holoGrid ||= holo.bind(grid, '.cp-card')).refresh();
  renderAccounts();
  renderEditor();
}
let holoGrid = null;

function modelOptions(cur) {
  const main = data.mainModel?.model ? `（当前 ${h(data.mainModel.model)}）` : '';
  const opts = [`<option value="">跟随主模型${main}</option>`];
  let found = !cur?.model;
  for (const p of data.providers) {
    if (!p.models.length) continue;
    opts.push(`<optgroup label="${h(p.displayName)}">` + p.models.map((m) => {
      const on = cur?.provider === p.id && cur?.model === m;
      if (on) found = true;
      return `<option value="${h(p.id + '\u0001' + m)}"${on ? ' selected' : ''}>${h(m)}</option>`;
    }).join('') + '</optgroup>');
  }
  if (!found) opts.push(`<option value="${h(cur.provider + '\u0001' + cur.model)}" selected>${h(cur.model)}（目录里已找不到）</option>`);
  return opts.join('');
}

/* ── 角色专属接口：Base URL + API Key + 模型列表（存成提供商 char_<角色id>，见 src/providers.js） ── */
let apiDraft = null;     // { id, baseUrl, apiKey, dirty } —— 表单里还没保存的接口输入
let fetched = null;      // 拉取到的模型列表（等用户勾选加入）
const charPid = (id) => 'char_' + id;
const charProvider = (id) => data?.providers.find((p) => p.id === charPid(id));
function apiState(c) {
  if (!apiDraft || apiDraft.id !== c.id) { apiDraft = { id: c.id, baseUrl: charProvider(c.id)?.baseURL || '', apiKey: '', dirty: false }; fetched = null; }
  return apiDraft;
}
function apiPanel(c) {
  const p = charProvider(c.id);
  const st = apiState(c);
  const models = p?.models || [];
  const usingMine = c.model?.provider === charPid(c.id);
  return `<div class="cp-f wide cp-api">
    <span>专属接口 <i class="cp-api-tag${usingMine ? ' on' : ''}">${usingMine ? '正在使用' : p ? '未使用' : '未设置'}</i></span>
    <div class="cp-api-box">
      <label class="cp-api-row"><b>Base URL</b><input data-api="baseUrl" value="${h(st.baseUrl)}" placeholder="https://api.example.com/v1" spellcheck="false" autocomplete="off"></label>
      <div class="cp-api-row"><b>API Key</b><div class="cp-api-key">
        <input data-api="apiKey" type="password" value="${h(st.apiKey)}" placeholder="${p?.hasKey ? '••••••（已保存，留空不改）' : 'sk-…'}" spellcheck="false" autocomplete="new-password">
        <button type="button" class="cp-btn" data-api-act="show"${p?.hasKey ? '' : ' disabled'}>显示</button>
        <button type="button" class="cp-btn danger" data-api-act="clear-key"${p?.hasKey ? '' : ' disabled'}>清除密钥</button>
      </div></div>
      <div class="cp-api-row"><b>模型（${models.length} 个）</b><div class="cp-api-acts">
        <button type="button" class="cp-btn" data-api-act="add">＋ 添加模型</button>
        <button type="button" class="cp-btn" data-api-act="fetch">拉取模型列表</button>
        <button type="button" class="cp-btn danger" data-api-act="del"${usingMine ? '' : ' disabled'} title="删除下面选中的模型">删除模型</button>
        <button type="button" class="cp-btn cp-primary" data-api-act="save"${st.dirty ? '' : ' disabled'}>保存接口</button>
      </div></div>
      ${fetched ? `<div class="cp-api-fetch"><div class="cp-api-fetch-head"><input data-api="filter" placeholder="筛选模型…"><button type="button" class="cp-btn" data-api-act="fetch-add">加入勾选的</button><button type="button" class="cp-btn" data-api-act="fetch-close">收起</button></div>
        <div class="cp-api-fetch-list">${fetched.length ? fetched.map((m) => `<label><input type="checkbox" value="${h(m)}"${models.includes(m) ? ' checked disabled' : ''}>${h(m)}</label>`).join('') : '<em>这个接口没有返回模型列表，可以用「添加模型」手动填。</em>'}</div></div>` : ''}
      <div class="cp-api-models">${models.length ? models.map((m) => `<label class="cp-api-model${usingMine && c.model.model === m ? ' on' : ''}"><input type="radio" name="cp-api-model" value="${h(m)}"${usingMine && c.model.model === m ? ' checked' : ''}><span>${h(m)}</span></label>`).join('') : `<em>${p ? '还没有模型：点「拉取模型列表」或「添加模型」。' : '填好 Base URL 和 API Key 后点「保存接口」，再添加模型。'}</em>`}</div>
      <em class="cp-api-tip">选中一个模型 = 她用这个接口说话（记得点下面的「保存」）。不填就跟着上面「指定模型」走。</em>
    </div>
  </div>`;
}
async function refreshProviders() {
  const d = await api('/api/characters');
  data.providers = d.providers;
  renderEditor();
}
async function saveApi({ quiet = false } = {}) {
  const st = apiDraft;
  if (!st?.baseUrl.trim()) { say('先填 Base URL', true); return false; }
  try {
    await api('/api/characters/api', { method: 'POST', body: JSON.stringify({ character: draft.id, baseUrl: st.baseUrl, apiKey: st.apiKey }) });
    st.apiKey = ''; st.dirty = false;
    await refreshProviders();
    if (!quiet) say(`已保存「${draft.name}」的专属接口`);
    return true;
  } catch (e) { say('接口保存失败：' + e.message, true); return false; }
}
async function ensureApi() {
  if (apiDraft?.dirty || !charProvider(draft.id)) return saveApi({ quiet: true });
  return true;
}
async function apiAction(act) {
  const pid = charPid(draft.id);
  if (act === 'save') return saveApi();
  if (act === 'show') {
    try { const r = await api('/api/providers/key?providerId=' + encodeURIComponent(pid)); const i = editor.querySelector('[data-api="apiKey"]'); i.type = 'text'; i.value = r.apiKey || ''; apiDraft.apiKey = r.apiKey || ''; }
    catch (e) { say(e.message, true); }
    return;
  }
  if (act === 'clear-key') {
    if (!confirm('清除这个角色专属接口的 API Key？')) return;
    await api('/api/providers/set-key', { method: 'POST', body: JSON.stringify({ providerId: pid, apiKey: '' }) });
    apiDraft.apiKey = ''; await refreshProviders(); return say('已清除密钥');
  }
  if (act === 'add') {
    if (!(await ensureApi())) return;
    const id = (prompt('模型名（比如 gemini-3.8-flash）', '') || '').trim();
    if (!id) return;
    await api('/api/providers/models', { method: 'POST', body: JSON.stringify({ providerId: pid, models: [id] }) });
    await refreshProviders(); return say(`已添加 ${id}`);
  }
  if (act === 'fetch') {
    if (!(await ensureApi())) return;
    say('正在拉取模型列表…');
    try {
      const r = await api('/api/providers/fetch-models', { method: 'POST', body: JSON.stringify({ providerId: pid, baseUrl: charProvider(draft.id)?.baseURL }) });
      fetched = (r.models || []).map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean);
      renderEditor(); say(`拉到 ${fetched.length} 个模型，勾选要用的加入`);
    } catch (e) { say('拉取失败：' + e.message, true); }
    return;
  }
  if (act === 'fetch-add') {
    const picked = [...editor.querySelectorAll('.cp-api-fetch-list input:checked:not(:disabled)')].map((i) => i.value);
    if (!picked.length) return say('先勾选模型', true);
    await api('/api/providers/models', { method: 'POST', body: JSON.stringify({ providerId: pid, models: picked }) });
    fetched = null; await refreshProviders(); return say(`已加入 ${picked.length} 个模型`);
  }
  if (act === 'fetch-close') { fetched = null; return renderEditor(); }
  if (act === 'del') {
    const m = draft.model?.provider === pid ? draft.model.model : '';
    if (!m || !confirm(`从她的专属接口里删除模型 ${m}？`)) return;
    await api('/api/providers/models', { method: 'DELETE', body: JSON.stringify({ providerId: pid, modelId: m }) });
    draft.model = { provider: '', model: '' };
    await refreshProviders(); markDirty(); return say(`已删除 ${m}，记得点「保存」`);
  }
}

/** 「QQ 号」这一栏下面的说明：这个号是否真在跑、有没有被别的角色占着。 */
function qqHint(c) {
  const qq = String(c.qq || '').trim();
  if (!qq) return '填了以后，这里就知道她归哪个号。四个号的总览在页面顶部。';
  // 没探到账号（老版本后端 / 四个实例都没起）时别乱下结论，只说这里记了什么
  if (!accounts.length) return `记下了：这个角色归 ${qq}。`;
  const a = accounts.find((x) => x.qq === qq);
  if (!a) return '这个号不在四个实例里（只有 3000 / 3100 / 3200 / 3300 四条通道）。';
  if (a.id !== c.id) return `注意：${qq} 现在是「${byId(a.id)?.displayName || a.id}」的号。`;
  if (a.online) return `这个号在线${a.nickname ? '（' + a.nickname + '）' : ''}，正在由它收消息。`;
  return '这个号的实例还没启动，现在收不到消息。';
}

function renderEditor() {
  const c = draft;
  if (!c) { editor.innerHTML = ''; return; }
  const isDefault = c.id === data.defaultId;
  const others = (key) => { const id = data.byChat[key]; return id && id !== c.id ? byId(id)?.displayName : ''; };
  const prof = window.Squad?.profile(c.id);
  const tab = (k) => (edTab === k ? '' : ' hidden');
  editor.innerHTML = `
    <div class="cp-hero" data-rig="${h(c.rig)}">
      <div class="cp-hero-card">
        <span class="cp-hero-ava" style="--ava:url('${avatar(c.rig)}')"></span>
        <h2>${h(c.name || '未命名角色')}</h2>
        <small>${h(c.title || RIG_LABEL[c.rig])}</small>
        ${prof?.sign ? `<p class="cp-hero-sign">「${h(prof.sign)}」</p>` : ''}
        <span class="cp-hero-model">◆ ${h(modelText(c.model))}</span>
        ${c.id === data.home ? '<span class="cp-pill">首页陪伴中</span>' : `<button type="button" class="cp-btn" data-act="home"${c.enabled ? '' : ' disabled'}>设为首页陪伴</button>`}
      </div>
      <div class="cp-hero-info">
        <small>${isDefault ? '默认角色 · CHARACTER' : '角色档案 · CHARACTER'}</small>
        <p class="cp-hero-intro">${h(prof?.intro || '保存后这里会显示她的简介（取自人设的「你是谁」一段）。')}</p>
        <nav class="cp-tabs" role="tablist">${[['profile', '资料'], ['persona', '人设'], ['relation', '关系'], ['duty', '值班']].map(([k, t]) => `<button type="button" role="tab" class="cp-tab${edTab === k ? ' on' : ''}" data-edtab="${k}" aria-selected="${edTab === k}">${t}</button>`).join('')}</nav>
      </div>
    </div>
    <div class="cp-form">
      <div class="cp-sec"${tab('relation')}>
        ${prof?.relations?.length ? `<ul class="cp-rel">${prof.relations.map((r) => { const m = r.match(/^([^：:]+)[：:](.*)$/); const who = m && data.list.find((x) => x.displayName === m[1].trim() || x.name === m[1].trim()); return `<li>${who ? `<span class="cp-ava" style="--ava:url('${avatar(who.rig)}')"></span>` : ''}<b>${h(m ? m[1] : '')}</b><span>${h(m ? m[2] : r)}</span></li>`; }).join('')}</ul>` : '<p class="cp-note">人设里还没有「## 三、和其他角色」这一段。在「人设」标签里按这个标题写，这里就会列出她和每个人的关系。</p>'}
      </div>
      <div class="cp-sec cp-sec-grid"${tab('profile')}>
      <label class="cp-f"><span>名字</span><input data-k="name" maxlength="20" value="${h(c.name)}"${isDefault ? ' disabled title="小鲸鱼的名字在 设置 → 人设 里改"' : ''}></label>
      <label class="cp-f"><span>称号</span><input data-k="title" maxlength="30" value="${h(c.title)}" placeholder="比如：橙发学者"></label>
      <label class="cp-f wide"><span>QQ 号</span><input data-k="qq" inputmode="numeric" maxlength="20" value="${h(c.qq)}" placeholder="这个角色归哪个 QQ 号管，比如 1077090035" spellcheck="false"><em>${h(qqHint(c))}</em></label>
      <label class="cp-f wide"><span>召唤词</span><input data-k="aliases" value="${h(c.aliases.join('，'))}" placeholder="用逗号分隔，比如：Claude，克劳德"><em>群友发「@召唤词」或者句首叫它时，由这个角色来回。名字本身也算。</em></label>
      <div class="cp-f wide"><span>立绘</span><div class="cp-rigs">${RIGS.map((r) => `<button type="button" class="cp-rig${c.rig === r ? ' on' : ''}" data-rig="${r}" title="${RIG_LABEL[r]}"><span class="cp-ava" style="--ava:url('${avatar(r)}')"></span>${RIG_LABEL[r].replace(' 立绘', '')}</button>`).join('')}</div></div>
      <label class="cp-f wide"><span>指定模型</span><select data-k="model">${modelOptions(c.model)}</select><em>这个角色说话时先用这个模型；它出错时自动换回主模型和备选模型。也可以在「模型」页按模型来绑定。</em></label>
      ${apiPanel(c)}
      ${isDefault ? '' : `<label class="cp-f"><span>参与度</span><select data-k="participation">${Object.entries(PART).map(([v, t]) => `<option value="${v}"${c.participation === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
           <label class="cp-f"><span>启用</span><span class="cp-check"><input type="checkbox" data-k="enabled"${c.enabled ? ' checked' : ''}> 停用后不会被选中，也不能被召唤</span></label>`}
      </div>
      <div class="cp-sec"${tab('persona')}>
      ${isDefault
        ? '<div class="cp-f wide"><span>人设</span><p class="cp-note">小鲸鱼的人设就是全局人设（含按会话独立人设、主人专属人设），在「设置 → 人设」里编辑，这里不另存一份。<button type="button" class="cp-link" data-act="persona">去设置里改 →</button></p></div>'
        : `<label class="cp-f wide"><span>人设</span><textarea data-k="roleText" rows="14" maxlength="20000" placeholder="写她是谁、什么性格、怎么说话、和其他角色是什么关系">${h(c.roleText)}</textarea></label>
           <label class="cp-f wide"><span>追加规则</span><textarea data-k="customRules" rows="3" maxlength="4000" placeholder="可选：只对这个角色生效的额外规则">${h(c.customRules)}</textarea></label>`}
      </div>
      <div class="cp-sec"${tab('duty')}>
      <div class="cp-f wide"><span>值班会话</span>
        ${isDefault
          ? '<p class="cp-note">没有指定值班角色的会话都由小鲸鱼负责。</p>'
          : chats.length
            ? `<div class="cp-chats">${chats.map((x) => { const other = others(x.key); const on = data.byChat[x.key] === c.id; return `<label class="cp-chat${on ? ' on' : ''}"><input type="checkbox" data-chat="${h(x.key)}"${on ? ' checked' : ''}><b>${h(x.name || (x.key.startsWith('group:') ? '群 ' : '私聊 ') + x.key.split(':')[1])}</b><small>${h(x.key.replace('group:', '群号 ').replace('private:', 'QQ '))}${other ? ' · 现在由 ' + h(other) + ' 值班' : ''}</small></label>`; }).join('')}</div><em>勾上后，这个会话平时由她说话；被点名的角色仍然优先。</em>`
            : '<p class="cp-note">还没有可选的会话：先在设置的白名单里加群或私聊，有过消息后会出现在这里。</p>'}
      </div>
      </div>
    </div>
    <footer class="cp-ed-foot">
      ${isDefault ? '' : '<button type="button" class="cp-btn danger" data-act="delete">删除角色</button>'}
      <span class="cp-dirty">${dirty ? '有未保存的修改' : ''}</span>
      <button type="button" class="cp-btn cp-primary" data-act="save"${dirty ? '' : ' disabled'}>保存</button>
    </footer>`;
}

function markDirty() {
  dirty = true;
  const d = editor.querySelector('.cp-dirty'); if (d) d.textContent = '有未保存的修改';
  const s = editor.querySelector('[data-act="save"]'); if (s) s.disabled = false;
}

editor.addEventListener('input', (e) => {
  const a = e.target.dataset.api;
  if (a === 'filter') {
    const q = e.target.value.trim().toLowerCase();
    editor.querySelectorAll('.cp-api-fetch-list label').forEach((l) => { l.hidden = q && !l.textContent.toLowerCase().includes(q); });
    return;
  }
  if (a && apiDraft) {
    apiDraft[a] = e.target.value;
    apiDraft.dirty = true;
    const s = editor.querySelector('[data-api-act="save"]'); if (s) s.disabled = false;
    return;
  }
  if (e.target.name === 'cp-api-model' && draft) {
    draft.model = { provider: charPid(draft.id), model: e.target.value };
    markDirty();
    renderEditor();
    return;
  }
  const k = e.target.dataset.k;
  if (!k || !draft) return;
  if (k === 'aliases') draft.aliases = e.target.value.split(/[,，、]+/).map((x) => x.trim()).filter(Boolean);
  else if (k === 'enabled') draft.enabled = e.target.checked;
  else if (k === 'qq') {
    // 只留数字：QQ 号里粘进空格/横线/微信号都会被后面 normalizeCharacter 丢掉
    draft.qq = e.target.value.replace(/\D/g, '').slice(0, 20);
    if (e.target.value !== draft.qq) e.target.value = draft.qq;
  }
  else if (k === 'model') { const [provider = '', model = ''] = e.target.value.split('\u0001'); draft.model = { provider, model }; }
  else draft[k] = e.target.value;
  if (k === 'name') editor.querySelector('.cp-hero h2').textContent = draft.name || '未命名角色';
  markDirty();
});
editor.addEventListener('change', (e) => {
  if (e.target.dataset.k === 'enabled' || e.target.dataset.k === 'model' || e.target.dataset.k === 'participation') e.target.dispatchEvent(new Event('input', { bubbles: true }));
  const key = e.target.dataset.chat;
  if (!key) return;
  if (e.target.checked) data.byChat[key] = draft.id; else delete data.byChat[key];
  e.target.closest('.cp-chat')?.classList.toggle('on', e.target.checked);
  markDirty();
});
editor.addEventListener('click', async (e) => {
  const apiAct = e.target.closest('[data-api-act]')?.dataset.apiAct;
  if (apiAct) {
    const btn = e.target.closest('button');
    btn.disabled = true;
    try { await apiAction(apiAct); } catch (err) { say(err.message, true); } finally { if (btn.isConnected) btn.disabled = false; }
    return;
  }
  const t =e.target.closest('[data-edtab]')?.dataset.edtab;
  if (t) {
    edTab = t;
    editor.querySelectorAll('.cp-tab').forEach((b) => { const on = b.dataset.edtab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const secs = editor.querySelectorAll('.cp-sec');
    ['relation', 'profile', 'persona', 'duty'].forEach((k, i) => { secs[i].hidden = k !== t; });
    return;
  }
  const rig = e.target.closest('[data-rig]')?.dataset.rig;
  if (rig) { draft.rig = rig; dirty = true; renderEditor(); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'save') return save();
  if (act === 'persona') return switchTab('settings');
  if (act === 'home') return setHome(draft.id);
  if (act === 'delete') {
    if (!confirm(`删除角色「${draft.name}」？她负责的会话会交回小鲸鱼。`)) return;
    const list = data.list.filter((c) => c.id !== draft.id);
    for (const [k, v] of Object.entries(data.byChat)) if (v === draft.id) delete data.byChat[k];
    return persist({ list, byChat: data.byChat }, '已删除', data.defaultId);
  }
});

grid.addEventListener('click', (e) => {
  const id = e.target.closest('.cp-card')?.dataset.id;
  if (!id || id === selected) return;
  if (dirty && !confirm('当前角色有未保存的修改，切换会丢掉这些修改。继续吗？')) return;
  if (dirty) return load().then(() => pick(id));
  pick(id);
});

accBox?.addEventListener('click', (e) => {
  if (e.target.closest('[data-acc-refresh]')) return refreshAccounts();
  const id = e.target.closest('[data-acc]')?.dataset.acc;
  if (!id || id === selected) return;
  if (dirty && !confirm('当前角色有未保存的修改，切换会丢掉这些修改。继续吗？')) return;
  if (dirty) return load().then(() => pick(id));
  pick(id);
});
function pick(id) { selected = id; draft = structuredClone(byId(id)); dirty = false; render(); }

root.querySelector('#cp-new').addEventListener('click', () => {
  if (dirty && !confirm('当前角色有未保存的修改，新建会丢掉这些修改。继续吗？')) return;
  const id = 'c' + Date.now().toString(36);
  const fresh = { id, rig: 'qwen', name: '新角色', title: '', aliases: [], usesGlobalPersona: false, enabled: true, roleText: '', participation: 'medium', customRules: '', model: { provider: '', model: '' }, displayName: '新角色' };
  data.list.push(fresh);
  selected = id; draft = structuredClone(fresh); dirty = true;
  render(); markDirty();
  editor.querySelector('[data-k="name"]')?.select();
});

summonBox.addEventListener('change', () => persist({ summon: summonBox.checked }, summonBox.checked ? '已开启点名召唤' : '已关闭点名召唤'));

async function save() {
  if (!String(draft.name || '').trim()) return say('名字不能为空', true);
  if (apiDraft?.id === draft.id && apiDraft.dirty && apiDraft.baseUrl.trim() && !(await saveApi({ quiet: true }))) return;
  const list = data.list.map((c) => (c.id === draft.id ? draft : c));
  return persist({ list, byChat: data.byChat }, `已保存「${draft.name}」`, draft.id);
}

async function persist(body, okText, keep = selected) {
  try {
    await api('/api/characters', { method: 'POST', body: JSON.stringify(body) });
    selected = keep;
    await load();
    say(okText);
  } catch (e) {
    say('保存失败：' + e.message, true);
  }
}

async function setHome(id) {
  try {
    await api('/api/characters', { method: 'POST', body: JSON.stringify({ home: id }) });
    data.home = id;
    render();
    syncLobby();
    say(`首页现在由「${byId(id)?.displayName}」陪你`);
  } catch (e) { say('设置失败：' + e.message, true); }
}

/* ── 首页联动：立绘切换 = 换首页对话的出场角色 ── */
const picker = document.getElementById('workspace-character-select');
let syncing = false;
function setChatTitle() {
  const name = byId(data?.home)?.displayName;
  const title = document.getElementById('companion-chat-title');
  if (name && title) title.textContent = `和 ${name} 聊聊`;
}
function syncLobby() {
  if (!picker || !data) return;
  const home = byId(data.home);
  const btn = home && picker.querySelector(`[data-character-id="${home.rig}"]`);
  if (btn && btn.getAttribute('aria-pressed') !== 'true') { syncing = true; btn.click(); syncing = false; }
  setChatTitle();
}
picker?.addEventListener('click', (e) => {
  if (syncing || !data) return;
  const rig = e.target.closest('[data-character-id]')?.dataset.characterId;
  if (!rig) return;
  const home = byId(data.home);
  if (home?.rig === rig && home.enabled) return;
  const next = data.list.find((c) => c.enabled && c.rig === rig);
  if (!next) return;
  data.home = next.id;
  setChatTitle();
  api('/api/characters', { method: 'POST', body: JSON.stringify({ home: next.id }) }).catch(() => {});
  if (document.getElementById('view-characters')?.classList.contains('active')) render();
});
// 首页聊天组件刷新标题时会用服务端的名字；这里在它之后再对一次，防止被旧名字盖回去
const titleEl = document.getElementById('companion-chat-title');
if (titleEl) new MutationObserver(() => { const name = byId(data?.home)?.displayName; if (name && titleEl.textContent !== `和 ${name} 聊聊`) setChatTitle(); }).observe(titleEl, { childList: true, characterData: true, subtree: true });

document.addEventListener('workspace-tabchange', (e) => { if (e.detail === 'characters' && !dirty) load(); });
load();
})();
