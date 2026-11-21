/* 「模型」页签 → 文本模型卡片（2026-10-31）：每个模型一张卡，写着它绑定了哪几位角色。
   · 「默认」卡 = 主模型（设置里配置）；没指定模型的角色都跟它走。
   · 绑定 / 解绑改的是角色档案里的 model 字段，保存走 POST /api/characters（和角色页同一份数据）。
   · 「测试」让绑定的角色用这个模型打个招呼（POST /api/squad action=test），会算一次模型调用。 */
(() => {
'use strict';
const root = document.getElementById('models-page');
if (!root || typeof api !== 'function' || !window.Squad) return;
const { h, ava } = window.Squad;
const RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];

let data = null;
let editing = null;      // 正在编辑绑定的卡片 key（'' = 添加模型）
const tests = {};        // key -> { busy, text, ms, error }

root.innerHTML = `
  <header class="sq-head">
    <div><small>CAPABILITIES</small><h1>文本模型</h1><p>每位角色可以绑定不同的模型；没绑定的跟着默认模型走。模型出错时会自动换回主模型和备选模型。</p></div>
    <button type="button" class="sq-btn sq-primary" data-act="add">＋ 添加模型</button>
  </header>
  <div class="mp-editor-slot"></div>
  <section class="mp-grid" aria-label="模型列表"></section>
  <p class="sq-status mp-status" role="status"></p>`;
const grid = root.querySelector('.mp-grid');
const slot = root.querySelector('.mp-editor-slot');
const statusEl = root.querySelector('.mp-status');
const say = (t, bad = false) => { statusEl.textContent = t; statusEl.classList.toggle('bad', bad); };

const keyOf = (m) => (m?.model ? `${m.provider || ''}\u0001${m.model}` : '');
const providerName = (id) => data.providers.find((p) => p.id === id)?.displayName || id || '主模型提供商';
function vendor(model) {
  const s = String(model).toLowerCase();
  const map = [['deepseek', 'DeepSeek'], ['claude', 'Anthropic'], ['gpt', 'OpenAI'], ['o1', 'OpenAI'], ['o3', 'OpenAI'], ['qwen', '阿里通义'], ['glm', '智谱'], ['kimi', 'Moonshot'], ['moonshot', 'Moonshot'], ['minimax', 'MiniMax'], ['abab', 'MiniMax'], ['grok', 'xAI'], ['gemini', 'Google'], ['doubao', '字节豆包'], ['hunyuan', '腾讯混元'], ['ernie', '百度文心'], ['llama', 'Meta']];
  return map.find(([k]) => s.includes(k))?.[1] || '';
}
function hue(s) { let n = 0; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 360; return n; }

function cards() {
  const main = { provider: data.mainModel.provider, model: data.mainModel.model };
  const byKey = new Map();
  const add = (m, isMain = false) => {
    const k = isMain ? 'main' : keyOf(m);
    if (!byKey.has(k)) byKey.set(k, { key: k, model: m.model || '（未配置主模型）', provider: m.provider, main: isMain, chars: [] });
    return byKey.get(k);
  };
  add(main, true);
  for (const c of data.list) {
    const k = keyOf(c.model);
    (k && k !== keyOf(main) ? add(c.model) : byKey.get('main')).chars.push(c);
  }
  return [...byKey.values()];
}

function render() {
  const list = cards();
  grid.innerHTML = list.map((c) => {
    const t = tests[c.key] || {};
    const v = vendor(c.model);
    return `<article class="mp-card${c.main ? ' main' : ''}" style="--hue:${hue(c.model)}">
      <header>
        <span class="mp-glyph">${h(String(v || c.model).replace(/[^A-Za-z一-龥]/g, '').slice(0, 2) || 'AI')}</span>
        <div><b title="${h(c.model)}">${h(c.model)}</b><small>${h(v ? v + ' · ' : '')}${h(providerName(c.provider))}</small></div>
        ${c.main ? '<i class="mp-badge">默认</i>' : ''}
      </header>
      <div class="mp-bind"><span>绑定角色</span>${c.chars.length
        ? `<div class="mp-chars">${c.chars.map((ch) => `<span class="mp-char${ch.enabled ? '' : ' off'}">${ava(ch.id, 'sm')}${h(ch.displayName)}</span>`).join('')}</div>`
        : '<em>还没有角色用它</em>'}</div>
      ${t.busy ? '<p class="mp-test">测试中…</p>' : t.error ? `<p class="mp-test bad">✕ ${h(t.error)}</p>` : t.text ? `<p class="mp-test ok">✓ ${h(t.ms)}ms · ${h(t.who)}：「${h(t.text)}」</p>` : ''}
      <footer>
        <button type="button" class="sq-btn" data-act="test" data-key="${h(c.key)}"${c.chars.length && !t.busy ? '' : ' disabled'}>测试</button>
        <button type="button" class="sq-btn" data-act="bind" data-key="${h(c.key)}">编辑绑定</button>
        ${c.main ? '<button type="button" class="sq-btn ghost" data-act="settings" title="主模型在设置里配置">在设置里改</button>' : `<button type="button" class="sq-btn ghost danger" data-act="unbind" data-key="${h(c.key)}">删除</button>`}
      </footer>
    </article>`;
  }).join('');
  renderEditor(list);
}

function modelOptions(curKey) {
  return data.providers.filter((p) => p.models.length).map((p) => `<optgroup label="${h(p.displayName)}">${p.models.map((m) => {
    const k = `${p.id}\u0001${m}`;
    return `<option value="${h(k)}"${k === curKey ? ' selected' : ''}>${h(m)}</option>`;
  }).join('')}</optgroup>`).join('');
}

function renderEditor(list) {
  if (editing === null) { slot.innerHTML = ''; return; }
  const card = list.find((c) => c.key === editing);
  const isNew = editing === '';
  const bound = new Set((card?.chars || []).map((c) => c.id));
  const opts = modelOptions(card && !card.main ? card.key : '');
  slot.innerHTML = `<form class="mp-editor">
    <h3>${isNew ? '添加模型' : `编辑「${h(card.model)}」的绑定`}</h3>
    ${isNew ? (opts ? `<label class="mp-f"><span>模型</span><select name="model">${opts}</select></label>` : '<p class="mp-note">模型目录是空的：先在「设置 → 模型」里添加提供商并拉取模型列表。</p>') : ''}
    <div class="mp-f"><span>绑定给</span><div class="mp-pick">${data.list.map((c) => `<label class="mp-pick-item${bound.has(c.id) ? ' on' : ''}"><input type="checkbox" value="${h(c.id)}"${bound.has(c.id) ? ' checked' : ''}>${ava(c.id, 'sm')}${h(c.displayName)}</label>`).join('')}</div>
      <em>${card?.main ? '取消勾选的角色也会跟着默认模型走 —— 想换模型，请在别的卡片上绑定她。' : '一个角色只能绑一个模型；勾上会把她从原来的模型那边挪过来。取消勾选 = 改回默认模型。'}</em></div>
    <footer><button type="button" class="sq-btn ghost" data-act="cancel">取消</button><button type="submit" class="sq-btn sq-primary"${isNew && !opts ? ' disabled' : ''}>保存</button></footer>
  </form>`;
  slot.querySelector('.mp-pick').addEventListener('change', (e) => e.target.closest('.mp-pick-item')?.classList.toggle('on', e.target.checked));
}

async function load() {
  try {
    data = await api('/api/characters');
    if (!window.Squad.profiles.length) api('/api/squad').then((v) => { window.Squad.setProfiles(v.profiles); render(); }).catch(() => {});
    window.Squad.setProfiles(window.Squad.profiles.length ? window.Squad.profiles : data.list.map((c) => ({ id: c.id, name: c.displayName, rig: RIGS.includes(c.rig) ? c.rig : 'deepseek' })));
    render();
  } catch (e) { say('读取失败：' + e.message, true); }
}

async function saveModels(change, okText) {
  const list = data.list.map((c) => (c.id in change ? { ...c, model: change[c.id] } : c));
  try {
    await api('/api/characters', { method: 'POST', body: JSON.stringify({ list }) });
    editing = null;
    await load();
    say(okText);
  } catch (e) { say('保存失败：' + e.message, true); }
}

root.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const a = btn.dataset.act;
  const key = btn.dataset.key;
  const card = key !== undefined ? cards().find((c) => c.key === key) : null;
  if (a === 'add') { editing = ''; render(); }
  else if (a === 'bind') { editing = key; render(); slot.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  else if (a === 'cancel') { editing = null; render(); }
  else if (a === 'settings') window.switchTab?.('settings');
  else if (a === 'unbind' && card) {
    if (!confirm(`删除「${card.model}」？绑定它的 ${card.chars.length} 位角色会改回默认模型。`)) return;
    await saveModels(Object.fromEntries(card.chars.map((c) => [c.id, { provider: '', model: '' }])), '已删除，相关角色改回默认模型');
  } else if (a === 'test' && card?.chars.length) {
    const ch = card.chars.find((c) => c.enabled) || card.chars[0];
    tests[key] = { busy: true };
    render();
    try {
      const r = await api('/api/squad', { method: 'POST', body: JSON.stringify({ action: 'test', character: ch.id }) });
      tests[key] = { text: r.text || '（空回复）', ms: r.ms, who: ch.displayName };
    } catch (err) { tests[key] = { error: err.message }; }
    render();
  }
});
slot.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const picked = new Set([...form.querySelectorAll('.mp-pick input:checked')].map((i) => i.value));
  const list = cards();
  const card = list.find((c) => c.key === editing);
  let target;
  if (editing === '') { const [provider = '', model = ''] = (form.model?.value || '').split('\u0001'); target = { provider, model }; }
  else target = card.main ? { provider: '', model: '' } : { provider: card.provider, model: card.model };
  if (!target.model && editing === '') return say('先选一个模型', true);
  const change = {};
  for (const c of data.list) {
    const was = card ? card.chars.some((x) => x.id === c.id) : false;
    if (picked.has(c.id)) change[c.id] = target;
    else if (was && !card.main) change[c.id] = { provider: '', model: '' };
  }
  await saveModels(change, '绑定已保存');
});
document.addEventListener('workspace-tabchange', (e) => { if (e.detail === 'models') load(); });
})();
