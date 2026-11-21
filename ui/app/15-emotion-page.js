/* Emotion/inner-world console. Schema-driven; writes only explicitly edited fields. */
'use strict';
(() => {
  const ids = ['emotion-life', 'inner-world'];
  const drafts = new Map();
  let modules = [], loading = null, saving = false, loaded = false, search = '';
  const root = () => document.getElementById('emotion-page');
  const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const secret = (key, schema) => !!schema.secret || /key|token|secret|password|cookie/i.test(key);
  const group = (id, key) => {
    if (id === 'inner-world') {
      if (/^continuity/.test(key)) return '事情延续与自主接话';
      if (/^selfie/.test(key)) return '自拍与生图';
      if (/^greeting/.test(key)) return '定时问候';
      if (/^weather/.test(key)) return '天气感知';
      if (/^care/.test(key)) return '延迟关心';
      if (/^(idle|away|dailyCap|active)/.test(key)) return '主动触发与时段';
      if (/^(share|memory|inject|context)/.test(key)) return '生活分享与记忆';
      return '基本设置与生成';
    }
    if (/^(voice|tts|edge|customVoice)/.test(key)) return '语音与音色';
    if (/^body(?!Form)/.test(key)) return '身体系统';
    if (/^(cycle|period|pms)/.test(key)) return '周期与身心';
    if (/^(libido|masturb|adult|privateAdult|lewd|zone|orgasm|afterglow)/.test(key)) return '亲密状态';
    if (/^(nsfw|gallery)/.test(key)) return '图片与图库';
    if (/^(toy|pose|bodyForm|play|hidden)/.test(key)) return '互动选项';
    if (/^(proactive|threshold|tick|dailyReset)/.test(key)) return '主动生活与节奏';
    if (/^(festival|botBirthday|ownerBirthday|anniversar)/.test(key)) return '节日与纪念日';
    return '身份、情绪与记忆';
  };
  function field(id, key, d, value) {
    const name = `emotion-${id}-${key}`;
    const attrs = `id="${html(name)}" data-module="${html(id)}" data-key="${html(key)}"`;
    let control;
    if (d.type === 'internal') control = '<p class="emotion-internal">此项由插件专用功能管理，保留现有数据。</p>';
    else if (d.type === 'boolean') control = `<label class="emotion-toggle"><input ${attrs} type="checkbox" ${value ? 'checked' : ''}> 开启</label>`;
    else if (d.type === 'enum' && Array.isArray(d.values)) control = `<select ${attrs}>${d.values.map(v => `<option value="${html(v)}" ${String(v) === String(value) ? 'selected' : ''}>${html(v)}</option>`).join('')}</select>`;
    else if (d.type === 'number') control = `<input ${attrs} type="number" value="${html(value)}" step="${html(d.step ?? 'any')}" ${Number.isFinite(d.min) ? `min="${d.min}"` : ''} ${Number.isFinite(d.max) ? `max="${d.max}"` : ''}>`;
    else if (secret(key, d)) control = `<input ${attrs} type="password" value="" autocomplete="new-password" placeholder="${value ? '已设置；留空保留原值' : '尚未设置'}">`;
    else control = `<textarea ${attrs} rows="${d.multiline || String(value).includes('\n') || String(value).length > 100 ? 4 : 2}" placeholder="${html(d.placeholder || '')}">${html(value)}</textarea>`;
    return `<div class="emotion-field" data-search="${html((key + ' ' + (d.label || '') + ' ' + (d.description || '')).toLowerCase())}"><label for="${html(name)}">${html(d.label || key)}</label>${control}<small>${html(d.description || '')}</small><code>${html(key)}</code></div>`;
  }
  function render() {
    const box = root();
    if (!box) return;
    box.innerHTML = `<header class="emotion-heading"><div><small>EMOTIONS & INNER WORLD</small><h1>情绪与内心世界</h1><p>集中管理情绪、生活、互动、记忆和主动分享；所有配置来自已安装插件。</p></div><button type="button" data-refresh>刷新配置</button></header><div class="emotion-toolbar"><label>搜索功能 <input type="search" data-search-input placeholder="名称、说明或配置键" value="${html(search)}"></label><button type="button" data-expand>展开全部</button><button type="button" data-collapse>收起全部</button></div><div data-modules>${ids.map(id => {
      const m = modules.find(item => item.id === id);
      if (!m) return `<section class="emotion-module"><h2>${id === 'inner-world' ? '内心世界' : '情绪与生活'}</h2><p>尚未安装或注册此插件。可到插件页检查安装与加载情况。</p></section>`;
      const schema = m.configSchema || {}, groups = new Map(), patch = drafts.get(id) || {};
      for (const [key, d] of Object.entries(schema)) {
        const title = group(id, key);
        if (!groups.has(title)) groups.set(title, []);
        const value = key === 'enabled' ? (patch.__enabled ?? !!m.enabled) : (Object.hasOwn(patch, key) ? patch[key] : (m.settings?.[key] ?? d.default ?? ''));
        groups.get(title).push(field(id, key, d, value));
      }
      return `<section class="emotion-module" data-module-section="${html(id)}"><header><h2>${html(m.name || id)}</h2><span>v${html(m.version || '')} · ${Object.keys(schema).length} 项</span><label><input type="checkbox" data-enable="${html(id)}" ${(patch.__enabled ?? m.enabled) ? 'checked' : ''}> 插件启用</label></header>${m.loadError ? `<p class="emotion-error">${html(m.loadError)}</p>` : ''}<details class="emotion-intro"><summary>完整功能介绍</summary><p>${html(m.description || '暂无介绍')}</p></details>${[...groups].map(([title, fields], i) => `<details class="emotion-group" data-group-title="${html(title)}" ${i === 0 ? 'open' : ''}><summary>${html(title)} <small>${fields.length} 项</small></summary><div class="emotion-grid">${fields.join('')}</div></details>`).join('')}</section>`;
    }).join('')}</div><footer class="emotion-footer"><span data-feedback role="status" aria-live="polite"></span><button type="button" data-discard>撤销未保存改动</button><button type="button" data-save>保存改动</button></footer>`;
    box.querySelector('[data-search-input]').addEventListener('input', e => { search = e.target.value; filter(); });
    box.querySelector('[data-refresh]').addEventListener('click', () => load(true));
    box.querySelector('[data-save]').addEventListener('click', save);
    box.querySelector('[data-discard]').addEventListener('click', () => {
      if (saving || (dirty() && !window.confirm('撤销尚未保存的改动？'))) return;
      drafts.clear(); render();
    });
    for (const action of ['expand', 'collapse']) box.querySelector(`[data-${action}]`).addEventListener('click', () => box.querySelectorAll('.emotion-group').forEach(el => { el.open = action === 'expand'; }));
    box.removeEventListener('input', onEdit);
    box.removeEventListener('change', onEdit);
    box.addEventListener('input', onEdit);
    box.addEventListener('change', onEdit);
    filter(); feedback(); window.EmotionDashboard?.mount();
  }
  function dirty() { return [...drafts.values()].some(p => Object.keys(p).length); }
  function feedback(text, error = false) {
    const box = root(); if (!box) return;
    const el = box.querySelector('[data-feedback]');
    if (el) { el.textContent = text || (dirty() ? '有未保存改动；保存后生效' : '配置已同步'); el.classList.toggle('emotion-error', error); }
    const button = box.querySelector('[data-save]'); if (button) button.disabled = saving || !dirty();
    box.querySelectorAll('[data-refresh], [data-discard]').forEach(el => { el.disabled = saving; });
  }
  function onEdit(e) {
    const el = e.target;
    if (!el.matches('[data-key], [data-enable]')) return;
    const id = el.dataset.module || el.dataset.enable;
    const key = !el.dataset.key || el.dataset.key === 'enabled' ? '__enabled' : el.dataset.key;
    const m = modules.find(item => item.id === id); if (!m) return;
    if (key === '__enabled') {
      root().querySelectorAll(`[data-enable="${id}"], [data-module="${id}"][data-key="enabled"]`).forEach(control => { control.checked = el.checked; });
    }
    const d = m.configSchema?.[key] || {}, patch = drafts.get(id) || {};
    const value = el.type === 'checkbox' ? el.checked : el.value;
    const original = key === '__enabled' ? !!m.enabled : (m.settings?.[key] ?? d.default ?? '');
    if ((secret(key, d) && value === '') || String(value) === String(original)) delete patch[key]; else patch[key] = value;
    drafts.set(id, patch); feedback();
  }
  function filter() {
    const box = root(); if (!box) return;
    const query = search.trim().toLowerCase();
    box.querySelectorAll('.emotion-group').forEach(section => {
      let visible = 0;
      section.querySelectorAll('.emotion-field').forEach(el => { el.hidden = !!query && !el.dataset.search.includes(query); if (!el.hidden) visible++; });
      section.hidden = visible === 0; if (query && visible) section.open = true;
    });
  }
  function payload(m, patch) {
    const settings = {}, body = {};
    for (const [key, raw] of Object.entries(patch)) {
      if (key === '__enabled') { body.enabled = !!raw; continue; }
      const d = m.configSchema?.[key]; if (!d || d.type === 'internal') continue;
      if (d.type === 'number') {
        if (String(raw).trim() === '' || !Number.isFinite(Number(raw))) throw new Error(`${d.label || key}：请填写有效数字`);
        const n = Number(raw);
        if ((Number.isFinite(d.min) && n < d.min) || (Number.isFinite(d.max) && n > d.max)) throw new Error(`${d.label || key}：超出允许范围 ${d.min ?? '不限'}～${d.max ?? '不限'}`);
        settings[key] = n;
      } else if (secret(key, d) && String(raw).trim() === '') continue;
      else settings[key] = raw;
    }
    if (Object.keys(settings).length) body.settings = settings;
    return body;
  }
  async function save() {
    if (saving || !dirty()) return;
    let requests;
    try { requests = modules.filter(m => Object.keys(drafts.get(m.id) || {}).length).map(m => ({ m, patch: { ...drafts.get(m.id) }, body: payload(m, drafts.get(m.id)) })); }
    catch (e) { feedback(e.message, true); return; }
    saving = true;
    root().querySelectorAll('[data-key], [data-enable]').forEach(el => { el.disabled = true; });
    feedback('正在保存…');
    let saved = 0;
    try {
      for (const { m, body } of requests) {
        const result = await api(`/api/skills/${encodeURIComponent(m.id)}`, { method: 'POST', body: JSON.stringify(body) });
        if (result.ok === false) throw new Error(result.error || '保存失败');
        Object.assign(m, result.skill || {}); if (result.settings) m.settings = result.settings;
        if (result.config) state.config = result.config;
        const existing = (state.skills || []).find(item => item.id === m.id); if (existing) Object.assign(existing, m);
        drafts.delete(m.id); saved++;
      }
      render(); feedback('保存成功；改动已生效');
    } catch (e) { feedback(`${saved ? `已保存 ${saved} 个模块；其余改动已保留。` : ''}${e.message}`, true); }
    finally {
      saving = false;
      root()?.querySelectorAll('[data-key], [data-enable]').forEach(el => { el.disabled = false; });
      const message = root()?.querySelector('[data-feedback]'); feedback(message?.textContent, message?.classList.contains('emotion-error'));
    }
  }
  async function load(force = false) {
    if (saving) return;
    if (loading) return loading;
    if (loaded && !force) { filter(); return; }
    if (force && dirty() && !window.confirm('刷新将丢弃尚未保存的改动，继续？')) return;
    if (force) drafts.clear();
    const box = root(); if (!box) return;
    if (!loaded) box.innerHTML = '<p role="status">正在读取情绪与内心世界配置…</p>';
    loading = (async () => {
      try {
        const data = await api('/api/skills');
        modules = (data.skills || []).filter(m => ids.includes(m.id)); loaded = true; render();
      } catch (e) {
        if (!loaded) { box.innerHTML = `<p class="emotion-error" role="alert">读取失败：${html(e.message)}</p><button type="button" data-retry>重新加载</button>`; box.querySelector('[data-retry]').onclick = () => load(true); }
        else feedback(`刷新失败：${e.message}`, true);
      } finally { loading = null; }
    })();
    return loading;
  }
  window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  window.EmotionPage = { load, dirty, group, field, payload };
})();
