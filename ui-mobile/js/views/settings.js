// 设置：桌面端那一整套配置，按手机上"能一口气看完"的粒度分成 6 组。
// 表单是 schema 驱动的 —— 加一项配置只要往 SCHEMA 里加一行，不用碰渲染代码。
import { req } from '../api.js';
import {
  icon, esc, toast, reloadView, confirmSheet, formSheet, clip
} from '../ui.js';

/* ── 分组 ────────────────────────────────────────────────────────────── */
const GROUPS = [
  { id: 'mode', icon: 'power', tone: 'green', title: '运行模式', desc: '接 QQ 用，还是只在本机用' },
  { id: 'model', icon: 'bot', tone: 'blue', title: '模型', desc: '接口、Key、用哪个模型' },
  { id: 'chat', icon: 'chat', tone: 'green', title: '聊天行为', desc: '什么时候回、回哪些群' },
  { id: 'persona', icon: 'book', tone: 'orange', title: '人设', desc: '她是谁、怎么说话' },
  { id: 'search', icon: 'search', tone: 'purple', title: '联网搜索', desc: '搜什么、用哪家' },
  { id: 'store', icon: 'inbox', tone: 'gray', title: '存档与上下文', desc: '记多少、带多少' },
  { id: 'proactive', icon: 'zap', tone: 'red', title: '主动发言', desc: '没人理她的时候' }
];

/* ── 字段定义 ────────────────────────────────────────────────────────── */
const SCHEMA = {
  // 本机模式：不接 QQ，填个 API 就能用。放在第一组，因为这是"变成自己的软件"的开关。
  mode: [
    { k: 'standalone.enabled', label: '本机模式（不接 QQ）', type: 'switch',
      hint: '打开后她只在这台电脑和你的手机之间说话，不经过 QQ。人设、记忆、情绪都照旧。' },
    { k: 'api.baseUrl', label: '接口地址', type: 'text', placeholder: 'https://api.deepseek.com/v1', hint: '任何 OpenAI 兼容接口' },
    { k: 'api.apiKey', label: 'API Key', type: 'secret', hasKey: 'api.hasApiKey', hint: '留空 = 不修改' },
    { k: 'api.model', label: '模型', type: 'model' },
    { k: 'standalone.botQQ', label: '她的 QQ 号（可选）', type: 'text', hint: '只用来取头像和昵称，本机模式不需要真的登录' }
  ],

  model: [
    { k: 'api.baseUrl', label: '接口地址', type: 'text', placeholder: 'https://api.openai.com/v1', hint: '任何 OpenAI 兼容接口都行' },
    { k: 'api.apiKey', label: 'API Key', type: 'secret', hasKey: 'api.hasApiKey', hint: '留空 = 不修改' },
    { k: 'api.model', label: '模型', type: 'model' },
    { k: 'api.vision', label: '看得懂图', type: 'switch', hint: '模型不支持图片时关掉，看图工具会自动移除' },
    { k: 'api.temperature', label: '温度', type: 'number', step: 0.1, min: 0, max: 2, hint: '越高越发散，聊天建议 0.8~1.2' },
    { k: 'api.maxRounds', label: '最多工具轮次', type: 'number', min: 1, max: 12, hint: '一次处理里模型最多连续调几轮工具' },
    {
      k: 'api.thinkingMode', label: '思考模式', type: 'select',
      options: [['on', '开启'], ['off', '关闭'], ['auto', '跟随模型']]
    },
    {
      k: 'api.thinkingEffort', label: '思考强度', type: 'select',
      options: [['low', '低（省钱）'], ['medium', '中'], ['high', '高']]
    }
  ],

  chat: [
    { k: 'store.contextTier', label: '响应档位', type: 'slider' },
    { k: 'store.keywords', label: '关键词', type: 'tags', hint: '命中就回，用逗号分隔' },
    { k: 'allowAllWhenEmpty', label: '白名单为空时全放行', type: 'switch', hint: '关掉的话，白名单空着就谁都不回' },
    { k: 'allow.groups', label: '群白名单', type: 'whitelist', kind: 'groups' },
    { k: 'allow.private', label: '私聊白名单', type: 'whitelist', kind: 'friends' },
    { k: 'send.maxPerMinute', label: '每分钟最多发', type: 'number', min: 1, max: 200 },
    { k: 'send.maxPerHour', label: '每小时最多发', type: 'number', min: 1, max: 2000 }
  ],

  persona: [
    { k: 'persona.botName', label: '她叫什么', type: 'text', placeholder: '小鲸鱼' },
    {
      k: 'persona.participation', label: '参与度', type: 'select',
      options: [['quiet', '安静'], ['medium', '普通'], ['active', '活跃']]
    },
    { k: 'persona.roleText', label: '角色卡', type: 'textarea', hint: '她是谁、怎么说话、有什么雷点' },
    { k: 'persona.customRules', label: '额外规则', type: 'textarea', hint: '附加在人设后面的约束' },
    { k: 'sticker.encourage', label: '表情包积极程度', type: 'number', min: 0, max: 3, hint: '0 不鼓励 ~ 3 表情包爱好者' }
  ],

  search: [
    { k: 'webSearch.enabled', label: '允许联网', type: 'switch' },
    {
      k: 'webSearch.provider', label: '服务', type: 'select',
      options: [['bing', 'Bing（免 Key）'], ['deepseek', 'DeepSeek'], ['zhipu', '智谱'], ['bocha', '博查'], ['baidu', '百度千帆'], ['metaso', '秘塔']]
    },
    { k: 'webSearch.maxResults', label: '每次结果数', type: 'number', min: 1, max: 20 },
    { k: 'webSearch.searchUrl', label: '搜索地址', type: 'text', hint: 'Bing 用' }
  ],

  store: [
    { k: 'store.maxMessagesPerChat', label: '每会话最多存档', type: 'number', min: 0, max: 100000, hint: '0 = 不限' },
    { k: 'store.historyCount', label: '每次带多少条上下文', type: 'number', min: 1, max: 500 },
    { k: 'store.keepSessionFiles', label: '保留会话记录数', type: 'number', min: 0, max: 5000, hint: '0 = 不限' },
    { k: 'store.promptAnchor.enabled', label: '提示词锚点', type: 'switch', hint: '用固定前缀提高缓存命中率' }
  ],

  proactive: [
    { k: 'proactive.enabled', label: '允许主动发言', type: 'switch' },
    { k: 'proactive.probability', label: '主动概率', type: 'number', step: 0.05, min: 0, max: 1, hint: '0~1，建议 0.2 左右' },
    { k: 'chatActive.enabled', label: '活跃时段', type: 'switch', hint: '群里正热闹时才更容易插话' },
    { k: 'chatActive.ttlMinutes', label: '活跃判定窗口（分钟）', type: 'number', min: 1, max: 240 }
  ]
};

/* ── 入口 ────────────────────────────────────────────────────────────── */
export default async function settingsView(section) {
  if (!section || !SCHEMA[section]) return hub();

  const cfg = await req('/config').catch(() => null);
  if (!cfg) {
    return { title: '设置', back: true, backTo: '#/more/settings', html: '<div class="empty"><div class="empty-title">读不到配置</div></div>' };
  }

  const group = GROUPS.find((g) => g.id === section);
  const fields = SCHEMA[section];
  const models = section === 'model'
    ? ((await req('/models').catch(() => ({ models: [] })))?.models || [])
    : [];

  const html = `
    <div class="page">
      ${fields.map((f) => renderField(f, cfg, models)).join('')}
      <div class="btn-row" style="margin-top:22px">
        <button class="btn btn-primary" data-save>保存</button>
      </div>
      <p class="tiny faint center" style="margin-top:10px;line-height:1.6">
        保存后立刻生效，不用重启
      </p>
    </div>`;

  return {
    title: group?.title || '设置',
    back: true,
    backTo: '#/more/settings',
    html,
    mount(root) {
      bindFields(root, section);
      root.querySelector('[data-save]').onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = '保存中…';
        try {
          const patch = collectPatch(root, section);
          if (Object.keys(patch).length === 0) { toast('没有改动'); return; }
          await req('/config', { method: 'POST', body: patch });
          toast('已保存', 'success');
          reloadView();
        } catch (error) {
          toast(error?.message || '保存失败', 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = '保存';
        }
      };
    }
  };
}

/* ── 中心页 ──────────────────────────────────────────────────────────── */
async function hub() {
  const cfg = await req('/config').catch(() => null);
  const html = `
    <div class="page" style="padding-bottom:0">
      <section class="section" style="margin-top:8px">
        <div class="list">
          ${GROUPS.map((g) => `<a class="row" href="#/more/settings/${g.id}">
            <span class="row-icon ${g.tone}">${icon(g.icon, 17)}</span>
            <div class="row-main"><div class="row-title">${g.title}</div></div>
            <span class="row-value">${esc(cfg ? shortValue(g.id, cfg) : '')}</span>
            <span class="row-chevron"></span>
          </a>`).join('')}
        </div>
      </section>

      <p class="tiny faint" style="padding:12px 16px 0;line-height:1.6">
        价格表、提供商密钥明细、插件细项留在电脑端。
      </p>
    </div>`;

  return { title: '设置', back: true, backTo: '#/more', html };
}

/** 每个分组右侧显示一句当前值，微信的"设置"页就是这个感觉。 */
function shortValue(id, cfg) {
  if (id === 'mode') return cfg.standalone?.enabled ? '本机' : 'QQ';
  if (id === 'model') return cfg.api?.model || '未设置';
  if (id === 'chat') return `${Number(cfg.store?.contextTier) || 4} 档`;
  if (id === 'persona') return cfg.persona?.botName || '未设置';
  if (id === 'search') return cfg.webSearch?.enabled ? '已开启' : '已关闭';
  if (id === 'store') return `${Number(cfg.store?.historyCount) || 0} 条`;
  if (id === 'proactive') return cfg.proactive?.enabled ? '已开启' : '已关闭';
  return '';
}

/* ── 字段渲染 ────────────────────────────────────────────────────────── */
function get(obj, path) {
  return path.split('.').reduce((acc, k) => (acc == null ? acc : acc[k]), obj);
}

function renderField(f, cfg, models) {
  const value = get(cfg, f.k);

  if (f.type === 'switch') {
    return `<div class="list" style="margin-bottom:8px">
      <div class="row" style="align-items:center">
        <div class="row-main">
          <div class="row-title">${esc(f.label)}</div>
          ${f.hint ? `<div class="row-desc" style="white-space:normal">${esc(f.hint)}</div>` : ''}
        </div>
        <button class="switch ${value ? 'on' : ''}" data-k="${esc(f.k)}" data-type="switch" aria-label="${esc(f.label)}"></button>
      </div>
    </div>`;
  }

  if (f.type === 'slider') {
    return `<div class="list" style="margin-bottom:8px">
      <div style="padding:14px 16px">
        <div class="flex between items-center">
          <span class="row-title">${esc(f.label)}</span>
          <span class="small bold" id="tier-label" style="color:var(--accent)"></span>
        </div>
        <input type="range" min="0" max="100" step="1" data-k="${esc(f.k)}" data-type="tier" class="range"
          value="${tierToSlider(Number(cfg.store?.contextTier) || 4, Number(cfg.store?.randomPercent) || 0)}" />
        <div class="flex between tiny faint" style="margin-top:4px">
          <span>只回 @</span><span>+关键词</span><span>按概率</span><span>全回</span>
        </div>
      </div>
    </div>`;
  }

  if (f.type === 'model') {
    const list = models.map((m) => m.id).filter(Boolean);
    return `<div class="list" style="margin-bottom:8px">
      <button class="row" data-pick-model>
        <div class="row-main">
          <div class="row-title">${esc(f.label)}</div>
          <div class="row-desc truncate">${esc(value || '点这里选')}</div>
        </div>
        <span class="row-chevron"></span>
      </button>
      <input type="hidden" data-k="${esc(f.k)}" data-type="text" value="${esc(value || '')}" />
      <datalist id="model-list">${list.map((id) => `<option value="${esc(id)}"></option>`).join('')}</datalist>
    </div>`;
  }

  if (f.type === 'select') {
    return `<div class="list" style="margin-bottom:8px">
      <div class="row">
        <div class="row-main">
          <div class="row-title">${esc(f.label)}</div>
          ${f.hint ? `<div class="row-desc" style="white-space:normal">${esc(f.hint)}</div>` : ''}
        </div>
        <select data-k="${esc(f.k)}" data-type="text" class="row-value" style="background:transparent;border:0;text-align:right;font-size:14px">
          ${f.options.map(([v, t]) => `<option value="${esc(v)}" ${String(value) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}
        </select>
      </div>
    </div>`;
  }

  if (f.type === 'tags') {
    const arr = Array.isArray(value) ? value : [];
    return `<div class="list" style="margin-bottom:8px">
      <div style="padding:14px 16px">
        <div class="row-title">${esc(f.label)}</div>
        ${f.hint ? `<div class="row-desc" style="white-space:normal">${esc(f.hint)}</div>` : ''}
        <input class="input" style="margin-top:10px;height:42px" data-k="${esc(f.k)}" data-type="tags"
          value="${esc(arr.join('，'))}" placeholder="比如：小鲸鱼, 在吗, 你好" />
      </div>
    </div>`;
  }

  if (f.type === 'whitelist') {
    const arr = Array.isArray(value) ? value : [];
    return `<div class="list" style="margin-bottom:8px">
      <button class="row" data-whitelist="${f.kind}">
        <div class="row-main">
          <div class="row-title">${esc(f.label)}</div>
          <div class="row-desc">${arr.length ? `已选 ${arr.length} 个` : '一个都没选'}</div>
        </div>
        <span class="row-chevron"></span>
      </button>
      <input type="hidden" data-k="${esc(f.k)}" data-type="json" value="${esc(JSON.stringify(arr))}" />
    </div>`;
  }

  if (f.type === 'secret') {
    const has = Boolean(get(cfg, f.hasKey));
    return `<div class="list" style="margin-bottom:8px">
      <div style="padding:14px 16px">
        <div class="flex between items-center">
          <span class="row-title">${esc(f.label)}</span>
          ${has ? '<span class="chip ok">已保存</span>' : '<span class="chip warn">未设置</span>'}
        </div>
        <input class="input" style="margin-top:10px;height:42px" type="password" data-k="${esc(f.k)}" data-type="secret"
          placeholder="${has ? '留空则不修改' : '粘贴 Key'}" autocomplete="off" />
        ${f.hint ? `<div class="tiny faint" style="margin-top:6px">${esc(f.hint)}</div>` : ''}
      </div>
    </div>`;
  }

  if (f.type === 'textarea') {
    return `<div class="list" style="margin-bottom:8px">
      <div style="padding:14px 16px">
        <div class="row-title">${esc(f.label)}</div>
        ${f.hint ? `<div class="row-desc" style="white-space:normal">${esc(f.hint)}</div>` : ''}
        <textarea class="input" style="margin-top:10px;min-height:150px" data-k="${esc(f.k)}" data-type="text">${esc(value || '')}</textarea>
      </div>
    </div>`;
  }

  if (f.type === 'number') {
    return `<div class="list" style="margin-bottom:8px">
      <div class="row">
        <div class="row-main">
          <div class="row-title">${esc(f.label)}</div>
          ${f.hint ? `<div class="row-desc" style="white-space:normal">${esc(f.hint)}</div>` : ''}
        </div>
        <input class="input" data-k="${esc(f.k)}" data-type="number" type="number"
          step="${f.step || 1}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''}
          value="${esc(value ?? '')}"
          style="width:96px;height:38px;text-align:right;font-size:15px;padding:0 10px" />
      </div>
    </div>`;
  }

  return `<div class="list" style="margin-bottom:8px">
    <div style="padding:14px 16px">
      <div class="row-title">${esc(f.label)}</div>
      ${f.hint ? `<div class="row-desc" style="white-space:normal">${esc(f.hint)}</div>` : ''}
      <input class="input" style="margin-top:10px;height:42px" data-k="${esc(f.k)}" data-type="text"
        value="${esc(value ?? '')}" placeholder="${esc(f.placeholder || '')}" />
    </div>
  </div>`;
}

/* ── 交互绑定 ────────────────────────────────────────────────────────── */
function bindFields(root, section) {
  root.querySelectorAll('[data-type="switch"]').forEach((el) => {
    el.onclick = () => el.classList.toggle('on');
  });

  const slider = root.querySelector('[data-type="tier"]');
  const label = root.querySelector('#tier-label');
  const paint = () => {
    const v = Number(slider.value) || 0;
    // 用渐变画"已选中的那一截"：::-webkit-slider-runnable-track 在 iOS 上
    // 没法单独上色，给元素本身铺渐变是最稳的写法。
    slider.style.background = `linear-gradient(to right, var(--accent) 0%, var(--accent) ${v}%, var(--fill-strong) ${v}%, var(--fill-strong) 100%)`;
  };
  const syncLabel = () => {
    const { tier, pct } = sliderToTier(Number(slider.value));
    if (label) label.textContent = tier === 3 ? `3 档 · ${Math.round(pct)}%` : `${tier} 档`;
    paint();
  };
  if (slider) {
    slider.oninput = syncLabel;
    syncLabel();
  }

  root.querySelector('[data-pick-model]')?.addEventListener('click', async () => {
    const hidden = root.querySelector('input[data-type="text"][data-k="api.model"]');
    const models = await req('/models').catch(() => ({ models: [] }));
    const ids = (models?.models || []).map((m) => m.id).filter(Boolean);
    const r = await formSheet({
      title: '选模型',
      desc: ids.length ? '从已配置的提供商里挑一个' : '还没有可用模型，手动填一个吧',
      body: `<div class="field"><label class="field-label">模型 ID</label>
        <input id="model-id" class="input" value="${esc(hidden?.value || '')}" placeholder="deepseek-chat" /></div>
        ${ids.length ? `<div class="addr-list">${ids.slice(0, 12).map((id) => `<button class="addr-item" data-m="${esc(id)}">
          <span class="addr-text" style="font-family:inherit;font-size:13.5px">${esc(id)}</span></button>`).join('')}</div>` : ''}`,
      actions: [{ label: '取消', value: null }, { label: '确定', type: 'primary', value: 'ok' }]
    });
    if (!r || r.action !== 'ok') return;
    if (hidden) hidden.value = String(r.values?.['model-id'] || '').trim();
    const desc = root.querySelector('[data-pick-model] .row-desc');
    if (desc) desc.textContent = hidden.value || '点这里选';
  });

  root.querySelectorAll('[data-whitelist]').forEach((btn) => {
    btn.onclick = () => openWhitelist(root, btn);
  });
}

async function openWhitelist(root, btn) {
  const kind = btn.dataset.whitelist;
  const key = kind === 'groups' ? 'allow.groups' : 'allow.private';
  const hidden = root.querySelector(`input[data-k="${key}"]`);
  let current = [];
  try { current = JSON.parse(hidden?.value || '[]'); } catch { current = []; }

  const apiPath = kind === 'groups' ? '/onebot/groups' : '/onebot/friends';
  const data = await req(apiPath).catch((e) => ({ error: e?.message }));
  const items = kind === 'groups'
    ? (data?.groups || []).map((g) => ({ id: String(g.id), name: g.name || String(g.id) }))
    : (data?.friends || []).map((f) => ({ id: String(f.id || f.user_id), name: f.name || f.remark || String(f.id || f.user_id) }));

  if (!items.length) {
    const r = await formSheet({
      title: '手动填 QQ 号',
      desc: data?.error ? `读不到列表（${clip(data.error, 60)}），手动填吧` : '用逗号分隔多个号码',
      body: `<div class="field"><label class="field-label">号码</label>
        <input id="manual-ids" class="input" value="${esc(current.join('，'))}" placeholder="123456，789012" /></div>`,
      actions: [{ label: '取消', value: null }, { label: '保存', type: 'primary', value: 'ok' }]
    });
    if (!r || r.action !== 'ok') return;
    const ids = String(r.values?.['manual-ids'] || '').split(/[,，\s]+/).map((s) => s.trim()).filter((s) => /^\d{5,15}$/.test(s));
    if (hidden) hidden.value = JSON.stringify(ids);
    btn.querySelector('.row-desc').textContent = ids.length ? `已选 ${ids.length} 个` : '一个都没选';
    return;
  }

  const set = new Set(current);
  const body = `<div class="list" style="max-height:52vh;overflow:auto">
    ${items.map((it) => `<button class="row" data-pick="${esc(it.id)}">
      <div class="row-main">
        <div class="row-title truncate">${esc(it.name)}</div>
        <div class="row-desc mono">${esc(it.id)}</div>
      </div>
      <span class="switch ${set.has(it.id) ? 'on' : ''}" style="pointer-events:none"></span>
    </button>`).join('')}
  </div>`;

  const wrap = document.getElementById('sheet');
  wrap.innerHTML = `<div class="sheet">
    <div class="sheet-handle"></div>
    <div class="sheet-title">${kind === 'groups' ? '选群' : '选好友'}</div>
    <div class="sheet-desc">只有选中的才会响应</div>
    ${body}
    <div class="btn-row"><button class="btn btn-primary btn-block" data-done>完成</button></div>
  </div>`;
  wrap.hidden = false;

  wrap.onclick = (e) => {
    const pick = e.target.closest?.('[data-pick]');
    if (pick) {
      const id = pick.dataset.pick;
      const sw = pick.querySelector('.switch');
      if (set.has(id)) { set.delete(id); sw.classList.remove('on'); }
      else { set.add(id); sw.classList.add('on'); }
      return;
    }
    if (e.target.closest?.('[data-done]') || e.target === wrap) {
      const ids = [...set];
      if (hidden) hidden.value = JSON.stringify(ids);
      btn.querySelector('.row-desc').textContent = ids.length ? `已选 ${ids.length} 个` : '一个都没选';
      wrap.hidden = true;
      wrap.innerHTML = '';
    }
  };
}

/* ── 收集 & 保存 ─────────────────────────────────────────────────────── */
function collectPatch(root, section) {
  const patch = {};
  const fields = SCHEMA[section];

  for (const f of fields) {
    const el = root.querySelector(`[data-k="${f.k}"]`);
    if (!el) continue;

    let value;
    if (f.type === 'switch') value = el.classList.contains('on');
    else if (f.type === 'slider') {
      const { tier, pct } = sliderToTier(Number(el.value));
      patch.store = { ...(patch.store || {}), contextTier: tier, randomPercent: pct };
      continue;
    } else if (f.type === 'number') {
      value = Number(el.value);
      if (!Number.isFinite(value)) continue;
    } else if (f.type === 'tags') {
      value = String(el.value || '').split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 40);
    } else if (f.type === 'json') {
      try { value = JSON.parse(el.value || '[]'); } catch { value = []; }
    } else if (f.type === 'secret') {
      value = String(el.value || '').trim();
      if (!value) continue;   // 留空 = 不修改
    } else {
      value = String(el.value ?? '');
    }

    // 拆成嵌套 patch：'api.baseUrl' → { api: { baseUrl } }
    const parts = f.k.split('.');
    let node = patch;
    for (let i = 0; i < parts.length - 1; i += 1) {
      node[parts[i]] = node[parts[i]] || {};
      node = node[parts[i]];
    }
    node[parts[parts.length - 1]] = value;
  }

  return patch;
}

/* ── 档位换算（与 src/tier-slider.js 同口径）────────────────────────── */
function sliderToTier(pos) {
  const p = Math.min(100, Math.max(0, Number(pos) || 0));
  if (p <= 10) return { tier: 1, pct: 0 };
  if (p <= 20) return { tier: 2, pct: 0 };
  if (p <= 90) return { tier: 3, pct: ((p - 20) / 70) * 100 };
  return { tier: 4, pct: 100 };
}

function tierToSlider(tier, pct) {
  const t = Math.min(4, Math.max(1, Number(tier) || 4));
  const p = Math.min(100, Math.max(0, Number(pct) || 0));
  if (t === 1) return 5;
  if (t === 2) return 15;
  if (t === 3) return Math.round(20 + (p / 100) * 70);
  return 95;
}
