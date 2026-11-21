const $ = (s) => document.querySelector(s);
const SAVE_PREFIX = 'qqa-galgame-save-v2';
const SETTINGS_KEY = 'qqa-galgame-settings-v1';
const chapterScripts = [
  {
    id: 'night-voyage', title: '第一章 · 夜航', scene: '控制室', subtitle: '控制室外，海面正慢慢亮起来。', bond: '刚刚相遇',
    lines: [
      { speaker: '小鲸鱼', text: '欢迎来到今晚的控制室。这里的消息和星光，都在等你点亮。' },
      { speaker: '小鲸鱼', text: '我收到了一封没有署名的来信。你愿意和我一起打开它吗？', choices: [{ text: '现在打开', next: 2 }, { text: '先看看窗外', next: 3 }] },
      { speaker: '小鲸鱼', text: '信纸上只有一句话：真正的目的地，不在地图上。' },
      { speaker: '小鲸鱼', text: '窗外的海面像一块深蓝色的玻璃。远处有一盏灯，正在向我们靠近。' },
      { speaker: '你', text: '那盏灯会带我们去哪里？' },
      { speaker: '小鲸鱼', text: '也许是一个新的故事，也许是某个人一直没有说出口的心事。', choices: [{ text: '跟着灯走', next: 6 }, { text: '留在控制室', next: 7 }] },
      { speaker: '小鲸鱼', text: '好，那就把航向交给今晚的潮汐。请握紧方向盘，我会一直在这里。' },
      { speaker: '小鲸鱼', text: '有时候留下来也是一种勇气。那我们就先把这封信读完，再决定下一步。' }
    ]
  },
  { id: 'tide', title: '第二章 · 潮汐', scene: '月下甲板', subtitle: '未解锁 · 完成上一章后开放', bond: '未知', lines: [{ speaker: '小鲸鱼', text: '这一章还在远方，先完成第一章吧。' }] },
  { id: 'far', title: '第三章 · 远方', scene: '黎明海岸', subtitle: '未解锁 · 完成上一章后开放', bond: '未知', lines: [{ speaker: '小鲸鱼', text: '远方的故事还没有写下第一句。' }] }
];
const defaults = { textSpeed: 28, autoDelay: 4200, fontScale: 1, boxOpacity: .94, volume: .55 };
const state = { chapter: 0, line: 0, revealed: 0, typing: false, auto: false, timer: null, history: [], settings: loadJson(SETTINGS_KEY, defaults) };
function loadJson(key, fallback) { try { return { ...fallback, ...(JSON.parse(localStorage.getItem(key) || '{}')) }; } catch { return { ...fallback }; } }
function chapter() { return chapterScripts[state.chapter]; }
function currentLine() { return chapter().lines[state.line] || chapter().lines.at(-1); }
function saveSlot(slot) { const payload = { chapter: state.chapter, line: state.line, history: state.history.slice(-80), savedAt: Date.now() }; localStorage.setItem(`${SAVE_PREFIX}-${slot}`, JSON.stringify(payload)); }
function loadSlot(slot) { const d = loadJson(`${SAVE_PREFIX}-${slot}`, null); if (!d || typeof d.chapter !== 'number') return false; state.chapter = Math.max(0, Math.min(chapterScripts.length - 1, d.chapter)); state.line = Math.max(0, Math.min(chapterScripts[state.chapter].lines.length - 1, d.line || 0)); state.history = Array.isArray(d.history) ? d.history : []; state.revealed = 0; render(); return true; }
function hasSave(slot) { return !!localStorage.getItem(`${SAVE_PREFIX}-${slot}`); }
function render() {
  const c = chapter(); const l = currentLine(); const full = String(l.text || '');
  $('#chapterTitle').textContent = c.title; $('#sceneTitle').textContent = c.title.includes('夜航') ? '把今晚交给星光' : c.scene; $('#sceneSubtitle').textContent = c.subtitle; $('#railScene').textContent = c.scene; $('#bondValue').textContent = c.bond;
  $('#speaker').textContent = l.speaker || '小鲸鱼'; $('#lineCount').textContent = `${String(state.line + 1).padStart(2, '0')} / ${String(c.lines.length).padStart(2, '0')}`;
  $('#progressBar').style.width = `${Math.max(4, ((state.line + 1) / c.lines.length) * 100)}%`; $('#progressText').textContent = `${state.line + 1} / ${c.lines.length}`;
  $('#dialogueText').textContent = full.slice(0, state.revealed || full.length); $('#prevBtn').disabled = state.line === 0;
  const choices = $('#choices'); choices.innerHTML = '';
  if (!state.typing && Array.isArray(l.choices)) l.choices.forEach((choice) => { const b = document.createElement('button'); b.textContent = choice.text; b.onclick = () => choose(choice); choices.appendChild(b); });
  $('#status').textContent = state.typing ? '正在显示…' : (state.auto ? '自动播放中' : '故事模式');
  $('#autoBtn').textContent = state.auto ? '停止' : '自动';
  if (state.auto && !state.typing && !l.choices) { clearTimeout(state.timer); state.timer = setTimeout(next, Number(state.settings.autoDelay) || defaults.autoDelay); }
}
function typeLine() { const text = String(currentLine().text || ''); state.revealed = 0; state.typing = true; render(); const tick = () => { if (!state.typing) return; state.revealed += Math.max(1, Math.round(42 / Number(state.settings.textSpeed || defaults.textSpeed))); $('#dialogueText').textContent = text.slice(0, state.revealed); if (state.revealed >= text.length) { state.revealed = text.length; state.typing = false; render(); } else setTimeout(tick, 32); }; tick(); }
function next() { if (state.typing) { state.typed = true; state.typing = false; state.revealed = String(currentLine().text || '').length; render(); return; } const l = currentLine(); if (Array.isArray(l.choices) && l.choices.length) return; if (state.line < chapter().lines.length - 1) { state.history.push({ chapter: state.chapter, line: state.line }); state.line++; state.revealed = 0; typeLine(); } else { $('#status').textContent = '本章结束 · 已保存进度'; saveSlot(0); } }
function prev() { if (state.typing) { state.typing = false; state.revealed = String(currentLine().text || '').length; render(); return; } if (state.line > 0) { state.line--; state.revealed = String(currentLine().text || '').length; render(); } }
function choose(choice) { state.history.push({ chapter: state.chapter, line: state.line, choice: choice.text }); state.line = Number(choice.next); state.revealed = 0; typeLine(); }
function startNew() { state.chapter = 0; state.line = 0; state.history = []; state.revealed = 0; $('#titleScreen').classList.add('hidden'); $('#gameShell').classList.remove('hidden'); typeLine(); }
function continueGame() { const found = [0, 1, 2].find((slot) => hasSave(slot)); if (found === undefined) return startNew(); state.chapter = 0; $('#titleScreen').classList.add('hidden'); $('#gameShell').classList.remove('hidden'); loadSlot(found); }
function openConsole() { location.href = '/'; }
async function loadAbilities() { const grid = $('#abilityGrid'); grid.innerHTML = '<div class="ability-item"><small>正在读取 QQA 能力…</small></div>'; const get = async (url) => { try { const r = await fetch(url); return r.ok ? await r.json() : null; } catch { return null; } }; const [cfg, providers, skills, tools, status] = await Promise.all([get('/api/config'), get('/api/providers'), get('/api/skills'), get('/api/tools/availability'), get('/api/status')]); const items = [{ name: '模型与 API', detail: cfg?.api?.model || '尚未配置模型', ok: !!cfg?.api?.model }, { name: '提供商目录', detail: `${Array.isArray(providers?.providers) ? providers.providers.length : 0} 个提供商`, ok: true }, { name: '视觉能力', detail: cfg?.api?.vision === false ? '已关闭' : '已启用', ok: cfg?.api?.vision !== false }, { name: '搜索能力', detail: cfg?.webSearch?.enabled === false ? '已关闭' : '已启用', ok: cfg?.webSearch?.enabled !== false }, { name: '技能系统', detail: `${Array.isArray(skills?.skills) ? skills.skills.length : 0} 项技能`, ok: true }, { name: '工具能力', detail: `${Array.isArray(tools?.tools) ? tools.tools.length : 0} 项可用工具`, ok: true }, { name: 'QQ / OneBot', detail: status?.onebot?.connected ? '已连接' : '未连接', ok: !!status?.onebot?.connected }, { name: '用量统计', detail: '共享 QQA 会话用量', ok: true }]; grid.innerHTML = items.map((x) => `<div class="ability-item"><div><b>${escapeHtml(x.name)}</b><small>${escapeHtml(x.detail)}</small></div><em class="${x.ok ? '' : 'off'}">${x.ok ? '可用' : '待配置'}</em></div>`).join(''); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function openAbilities() { $('#abilityModal').classList.remove('hidden'); loadAbilities(); }
function closeAbilities() { $('#abilityModal').classList.add('hidden'); }
function showPanel(name) { if (name === 'abilities') openAbilities(); else if (name === 'options') $('#status').textContent = '选项已保存到本机'; }
$('#newGameBtn').onclick = startNew; $('#continueBtn').onclick = continueGame; $('#titleConsoleBtn').onclick = openConsole; $('#backBtn').onclick = openConsole; $('#railConsoleBtn').onclick = openConsole; $('#modalConsoleBtn').onclick = openConsole; $('#capabilityBtn').onclick = openAbilities; $('#settingsBtn').onclick = openConsole; $('#closeModal').onclick = closeAbilities;
$('#nextBtn').onclick = next; $('#prevBtn').onclick = prev; $('#playerForm').onsubmit = (e) => { e.preventDefault(); const input = $('#playerInput'); const text = input.value.trim(); if (!text) return; state.history.push({ chapter: state.chapter, line: state.line, player: text }); input.value = ''; appendPlayerLine(text); };
function appendPlayerLine(text) { const original = chapter().lines; original.splice(state.line + 1, 0, { speaker: '你', text }, { speaker: '小鲸鱼', text: '我会记住这句话。现在，故事继续向前。' }); state.line++; state.revealed = 0; typeLine(); }
$('#autoBtn').onclick = () => { state.auto = !state.auto; render(); }; $('#saveBtn').onclick = () => { saveSlot(0); $('#status').textContent = '已保存到快速存档'; }; $('#loadBtn').onclick = () => { if (!loadSlot(0)) $('#status').textContent = '还没有快速存档'; };
document.querySelectorAll('[data-panel]').forEach((el) => el.onclick = () => showPanel(el.dataset.panel)); document.querySelectorAll('.chapter-item').forEach((el) => el.onclick = () => { const n = Number(el.dataset.chapter); if (n > 0) { $('#status').textContent = '完成上一章后解锁'; return; } state.chapter = n; state.line = 0; state.revealed = 0; typeLine(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#abilityModal').classList.contains('hidden')) closeAbilities(); return; } if (e.target.tagName === 'INPUT') return; if (e.code === 'Space' || e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); next(); } if (e.key === 'ArrowLeft') prev(); if (e.key.toLowerCase() === 'a') { state.auto = !state.auto; render(); } });
render();
