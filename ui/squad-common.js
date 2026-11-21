/* 角色群聊 / 谁是卧底 / 模型卡片共用的小工具（2026-10-31）：头像、转义、角色资料卡弹窗。
   资料卡：点任何头像弹出（头像、名字、签名、简介、绑定模型），带「发消息」「查看角色」两个按钮。 */
(() => {
'use strict';
const RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let profiles = [];

const profile = (id) => profiles.find((p) => p.id === id);
function ava(id, cls = '') {
  // 主人的头像：ui/assets/user-avatar.webp（2026-10-31 换成主人给的图）
  if (id === 'user') return `<span class="sq-ava user has-img ${cls}" data-profile="user" style="--ava:url('/assets/user-avatar.webp')" role="img" aria-label="主人"></span>`;
  const rig = RIGS.includes(profile(id)?.rig) ? profile(id).rig : 'deepseek';
  return `<span class="sq-ava ${cls}" data-profile="${h(id)}" data-rig="${rig}" style="--ava:url('/assets/workspace-characters/${rig}/01-wave.webp')"></span>`;
}
const nameOf = (id) => (id === 'user' ? '主人' : id === 'system' ? '' : profile(id)?.name || id);
function clock(t) { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

/* ── 资料卡弹窗 ── */
const card = document.createElement('div');
card.className = 'sq-card-layer';
card.hidden = true;
document.body.append(card);
function openCard(id) {
  const p = profile(id);
  if (!p) return;
  card.innerHTML = `<div class="sq-card" role="dialog" aria-label="${h(p.name)} 的资料卡" data-rig="${h(p.rig)}">
    <button type="button" class="sq-card-x" data-card="close" aria-label="关闭">✕</button>
    <div class="sq-card-top">${ava(p.id, 'xl')}<div><b>${h(p.name)}</b><small>${h(p.title)}</small></div></div>
    ${p.sign ? `<p class="sq-card-sign">「${h(p.sign)}」</p>` : ''}
    <p class="sq-card-intro">${h(p.intro)}</p>
    <dl class="sq-card-meta"><dt>模型</dt><dd>${h(p.model || '跟随主模型')}</dd></dl>
    <footer><button type="button" class="sq-btn" data-card="char">查看角色</button><button type="button" class="sq-btn sq-primary" data-card="dm">发消息</button></footer>
  </div>`;
  card.dataset.id = id;
  card.hidden = false;
  card.querySelector('[data-card="dm"]').focus();
}
card.addEventListener('click', (e) => {
  const act = e.target.closest('[data-card]')?.dataset.card;
  if (e.target === card || act === 'close') { card.hidden = true; return; }
  const id = card.dataset.id;
  if (act === 'dm') { card.hidden = true; document.dispatchEvent(new CustomEvent('squad-open-dm', { detail: id })); window.switchTab?.('messages'); }
  if (act === 'char') { card.hidden = true; window.switchTab?.('characters'); setTimeout(() => document.querySelector(`#characters-page .cp-card[data-id="${CSS.escape(id)}"]`)?.click(), 400); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden) card.hidden = true; });
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-profile]');
  if (!el || el.dataset.profile === 'user' || el.closest('.sq-card') || el.closest('[data-vote]') || el.closest('.sq-item')) return;
  if (!el.closest('#squad-chat, #squad-game, #models-page')) return;
  openCard(el.dataset.profile);
});

window.Squad = {
  h, ava, nameOf, clock, openCard, profile,
  setProfiles(list) { if (Array.isArray(list) && list.length) profiles = list; },
  get profiles() { return profiles; }
};
})();
