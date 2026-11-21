// 首页：微信「我」页的结构 —— 顶部个人信息块，下面一摞白色分组。
import { req } from '../api.js';
import { app } from '../state.js';
import { avatarHTML, userAvatar, bindAvatars, peerOf, peerCtx } from '../avatar.js';
import {
  icon, esc, toast, fmtNum, fmtCost, fmtAgo, clip, haptic, confirmSheet, reloadView, reloadViewSoon
} from '../ui.js';

export default async function home() {
  const [overview, usage, status, chatList] = await Promise.all([
    req('/overview').catch(() => null),
    req('/usage/stats?range=today').catch(() => null),
    req('/status').catch(() => null),
    req('/chats').catch(() => ({ chats: [] }))
  ]);

  const o = overview || app.overview || {};
  const onebot = Boolean(status?.onebot?.connected ?? o.onebot);
  const qqRunning = Boolean(status?.qqPortable?.running);
  const slRunning = Boolean(status?.snowluma?.running);
  const paused = Boolean(o.paused);
  const totals = usage?.totals || {};
  const chats = (chatList?.chats || []).slice(0, 4);

  const online = onebot && !paused;
  const stateText = paused ? '已暂停' : onebot ? '在线' : '离线';

  const html = `
    <div class="profile">
      ${avatarHTML(userAvatar(o.selfId), o.selfName || '鲸', 'profile-avatar')}
      <div class="profile-info">
        <div class="profile-name">${esc(o.selfName || 'QQ Agent')}</div>
        <div class="profile-meta">${esc(stateText)}${o.model ? ` · ${esc(o.model)}` : ''}</div>
      </div>
    </div>

    ${!onebot ? `<section class="section">
      <div class="list">
        <div class="row">
          <span class="row-icon red">${icon('alert', 17)}</span>
          <div class="row-main">
            <div class="row-title">QQ 还没连上</div>
            <div class="row-desc" style="white-space:normal;line-height:1.5">
              ${qqRunning ? 'QQ 进程在跑，但协议端没连上，先启动协议端。' : '依次启动 QQ 和协议端，扫码登录后这里会变成在线。'}
            </div>
          </div>
        </div>
      </div>
    </section>` : ''}

    <section class="section">
      <div class="section-head"><span class="section-title">今天</span></div>
      <div class="list">
        <div class="row">
          <div class="row-main"><div class="row-title">tokens</div></div>
          <span class="row-value">${fmtNum(totals.totalTokens || 0)}</span>
        </div>
        <div class="row">
          <div class="row-main"><div class="row-title">花费</div></div>
          <span class="row-value">${fmtCost(totals.cost || 0)}</span>
        </div>
        <div class="row">
          <div class="row-main"><div class="row-title">处理次数</div></div>
          <span class="row-value">${Number(totals.runs || 0)}</span>
        </div>
        <div class="row">
          <div class="row-main"><div class="row-title">缓存命中</div></div>
          <span class="row-value">${((Number(totals.cacheHitRate) || 0) * 100).toFixed(1)}%</span>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="section-head"><span class="section-title">运行</span></div>
      <div class="list">
        <button class="row" data-act="qq">
          <span class="row-icon blue">${icon('bot', 17)}</span>
          <div class="row-main"><div class="row-title">QQ</div></div>
          <span class="row-value">${qqRunning ? '运行中' : '未启动'}</span>
          <span class="row-chevron"></span>
        </button>
        <button class="row" data-act="snowluma">
          <span class="row-icon purple">${icon('server', 17)}</span>
          <div class="row-main"><div class="row-title">协议端</div></div>
          <span class="row-value">${slRunning ? '运行中' : '未启动'}</span>
          <span class="row-chevron"></span>
        </button>
        <button class="row" data-act="pause">
          <span class="row-icon orange">${icon(paused ? 'play' : 'pause', 17)}</span>
          <div class="row-main"><div class="row-title">响应</div></div>
          <span class="row-value">${paused ? '已暂停' : '正常'}</span>
          <span class="row-chevron"></span>
        </button>
        <button class="row" data-act="refresh">
          <span class="row-icon green">${icon('refresh', 17)}</span>
          <div class="row-main"><div class="row-title">刷新数据</div></div>
          <span class="row-chevron"></span>
        </button>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <span class="section-title">最近聊天</span>
        <a class="section-aside" href="#/chats">全部</a>
      </div>
      ${chats.length ? `<div class="list">${chats.map((c) => chatRow(c)).join('')}</div>`
        : `<div class="list"><div class="row">
            <div class="row-main">
              <div class="row-title">还没有聊天记录</div>
              <div class="row-desc">机器人在群里说过话之后会出现在这里</div>
            </div>
          </div></div>`}
    </section>

    <p class="tiny faint center" style="padding:20px 16px 8px">
      ${esc(o.selfId ? `QQ ${o.selfId} · ` : '')}${esc(location.host)}
    </p>`;

  return {
    title: 'QQ Agent',
    sub: online ? '已连接' : stateText,
    html,
    mount(root) {
      bindAvatars(root);
      root.querySelectorAll('[data-act]').forEach((btn) => {
        btn.onclick = async () => {
          haptic();
          const act = btn.dataset.act;
          try {
            if (act === 'pause') {
              const isPaused = Boolean(app.overview?.paused);
              if (!isPaused) {
                const ok = await confirmSheet('暂停机器人？', '暂停后所有群和私聊都不再响应，消息仍会存下来。', '暂停');
                if (!ok) return;
              }
              await req('/pause', { method: isPaused ? 'DELETE' : 'POST' });
              app.overview = { ...(app.overview || {}), paused: !isPaused };
              toast(isPaused ? '已继续' : '已暂停', 'success');
              reloadView();
            } else if (act === 'qq') {
              if (qqRunning) {
                await req('/qq-portable/stop', { method: 'POST' });
                toast('正在关闭 QQ…', 'success');
              } else {
                await req('/qq-portable/launch', { method: 'POST' });
                toast('正在启动 QQ，稍等十几秒', 'success');
              }
              setTimeout(reloadView, 1400);
            } else if (act === 'snowluma') {
              if (slRunning) {
                await req('/snowluma/stop', { method: 'POST' });
                toast('正在关闭协议端…', 'success');
              } else {
                await req('/snowluma/launch', { method: 'POST' });
                toast('正在启动协议端…', 'success');
              }
              setTimeout(reloadView, 1400);
            } else if (act === 'refresh') {
              reloadView();
              toast('已刷新', 'success');
            }
          } catch (error) {
            toast(error?.message || '操作失败', 'error');
          }
        };
      });
    }
  };
}

function chatRow(c) {
  const key = String(c.key || c.chatKey || '');
  const peer = peerOf(key, peerCtx(c.chatName));
  const name = peer.name;
  const unread = Number(c.unread) || 0;
  return `<a class="row" href="#/chats/detail/${encodeURIComponent(key)}" style="min-height:64px;padding-top:10px;padding-bottom:10px">
    ${avatarHTML(peer.avatar, name, 'sess-mark')}
    <div class="row-main">
      <div class="flex between items-center gap-8">
        <span class="row-title" style="flex:1 1 auto;min-width:0">${esc(name)}</span>
        <span class="tiny faint nowrap">${esc(fmtAgo(c.lastTs))}</span>
      </div>
      <div class="row-desc" style="margin-top:2px">${esc(clip(c.lastText || '（没有文字内容）', 34))}</div>
    </div>
    ${unread > 0 ? `<span class="chip bad" style="height:18px;min-width:18px;justify-content:center;border-radius:9px">${unread > 99 ? '99+' : unread}</span>` : ''}
  </a>`;
}
