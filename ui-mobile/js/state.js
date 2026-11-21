// 跨视图共享的运行时状态。
// 单独一个模块是为了打断 app.js ↔ views/* 的循环 import：
// 视图只需要"读一眼当前概览"，不该为此把整个外壳再拉进来一遍。

export const app = {
  overview: null,   // /api/m/overview 的结果
  unread: 0,
  online: false,    // SSE 是否在线
  sse: null,
  current: null,    // 当前视图实例 { name, params, destroy, onEvent }
  listeners: new Set()
};

/** 由 app.js 注入：让视图改完未读后能刷新底部角标。 */
export const hooks = {
  refreshBadge: () => {},
  setUnread: () => {}
};
