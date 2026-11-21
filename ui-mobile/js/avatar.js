// 头像：直接用 QQ 的公开头像 CDN，不占本地空间、不额外请求后端。
//
//   private:123456 → https://q1.qlogo.cn/g?b=qq&nk=123456&s=140
//   group:123456   → https://p.qlogo.cn/gh/123456/123456/140
//
// 加载失败时（断网 / 号被注销 / 头像未设置）自动退回"首字母色块"，
// 所以外层容器里始终有一层文字兜底，图片只是盖在上面。
import { esc } from './ui.js';
import { app } from './state.js';

/** 本机对话（不接 QQ）的会话键，和服务端 LOCAL_CHAT_KEY 保持一致。 */
export const LOCAL_CHAT = 'local:self';

/** 按 chatKey 取头像地址。 */
export function avatarOf(chatKey, size = 140) {
  const m = /^(group|private):(\d+)$/.exec(String(chatKey || ''));
  if (!m) return '';
  return m[1] === 'group'
    ? `https://p.qlogo.cn/gh/${m[2]}/${m[2]}/${size}`
    : `https://q1.qlogo.cn/g?b=qq&nk=${m[2]}&s=${size}`;
}

/** 按 QQ 号取头像地址。 */
export function userAvatar(userId, size = 140) {
  const id = String(userId || '').replace(/\D/g, '');
  if (!id) return '';
  return `https://q1.qlogo.cn/g?b=qq&nk=${id}&s=${size}`;
}

/** 从全局概览里取 peerOf 需要的上下文（少写几遍重复参数）。 */
export function peerCtx(metaName = '') {
  const o = app.overview || {};
  return { ownerQQ: o.ownerQQ, botId: o.selfId, botName: o.selfName, metaName };
}

/**
 * 一段会话"对面是谁"。
 *
 * 关键一条：`private:<主人QQ>` 在机器人视角下是"和主人私聊"，
 * 但**手机上的人就是主人**，所以这段对话对面其实是机器人自己。
 * 列表里显示"主人"会很别扭 —— 微信的聊天列表永远显示对方。
 * 这里统一换算成"对面"，名字和头像都用对对面那个。
 *
 * @param {string} chatKey  group:123 / private:456
 * @param {{ownerQQ?:string, botId?:string, botName?:string, metaName?:string}} ctx
 */
export function peerOf(chatKey, ctx = {}) {
  const key = String(chatKey || '');
  const m = /^(group|private):(\d+)$/.exec(key);
  const { ownerQQ = '', botId = '', botName = '', metaName = '' } = ctx;
  const bot = botName || 'QQ Agent';

  // 本机对话：对面永远是机器人自己
  if (key === LOCAL_CHAT) return { key, name: bot, avatar: userAvatar(botId), isBot: true, isLocal: true };

  if (!m) return { key, name: metaName || key || '会话', avatar: '', isBot: false };

  if (m[1] === 'group') {
    return { key, name: metaName || `群 ${m[2]}`, avatar: avatarOf(key), isBot: false };
  }

  // 私聊：对面是主人自己 → 这段对话的对象其实是机器人
  if (ownerQQ && m[2] === String(ownerQQ)) {
    return { key, name: bot, avatar: userAvatar(botId), isBot: true };
  }

  return { key, name: metaName || `私聊 ${m[2]}`, avatar: userAvatar(m[2]), isBot: false };
}

/**
 * 头像元素：文字兜底 + 图片覆盖。
 * @param {string} url   头像地址，空则不加载图片
 * @param {string} text  兜底文字（一般取名字首字）
 * @param {string} cls   容器 class
 */
export function avatarHTML(url, text, cls = 'msg-avatar', style = '') {
  const t = esc(String(text || '?').trim().slice(0, 1) || '?');
  const img = url
    ? `<img data-avatar src="${esc(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
    : '';
  return `<span class="${cls}"${style ? ` style="${style}"` : ''}><i class="avatar-fb">${t}</i>${img}</span>`;
}

/**
 * 给渲染出来的头像挂失败回退。
 * 不能写 onerror 内联属性 —— 页面 CSP 是 script-src 'self'，内联事件处理器会被拦。
 */
export function bindAvatars(root) {
  if (!root) return;
  root.querySelectorAll('img[data-avatar]').forEach((img) => {
    const drop = () => { try { img.remove(); } catch { /* ignore */ } };
    img.addEventListener('error', drop, { once: true });
    // 已经在缓存里且加载失败的情况：error 事件不会再来一次
    if (img.complete && img.naturalWidth === 0) drop();
  });
}
