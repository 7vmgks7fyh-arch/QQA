// 〔页签切换 / 启动〕——M9 拆分第 12 段（末段）
'use strict';
// ── 标签页切换 ──
// ⚠️ 必须统一走 switchTab：曾经这里把切换逻辑 inline 复制了一份，
//    结果漏了 usage 分支 —— 点「用量」页签只切了视图、从不加载内容，
//    页面永远空白（轮询走的是"只更新数值"路径，骨架从未建立也救不回来）。
//    两条路径各维护一份必然再次分叉，所以这里只准调 switchTab。
$$('.tab').forEach((tab) => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
});

// 页签高亮、视图与 body 状态统一由 switchTab 维护。
function openLobbyTab() {
  const name = window.location.hash.slice(1) || 'lobby';
  const allowed = ['lobby', 'sessions', 'chats', 'story', 'memory', 'usage', 'skills', 'plugins', 'snowluma', 'settings', 'emotion', 'bio-archive'];
  switchTab(allowed.includes(name) ? name : 'lobby');
}
window.addEventListener('hashchange', () => { if (appReady) openLobbyTab(); });

// ── 启动 ──
(async function init() {
  try {
    // 主题：明/暗两档（跟随系统/？已移除）
    applyTheme(getThemePref());
    $('#theme-btn')?.addEventListener('click', cycleTheme);

    // 启动 loading：先等 HTTP 服务可用（页面可能先于服务打开）
    setLoadingStatus('正在启动 QQ Agent 服务…');
    await bootLoop();
    runUpdateCheck();                                 // 启动时静默查一次（失败不打扰）
    setInterval(() => runUpdateCheck(), 3600_000);    // 之后每小时查一次

    setLoadingProgress(70, '正在读取偏好与配置', 2);
    setLoadingStatus('终端已连接，正在读取你的配置…');
    // 主题：以后端配置为准（跨设备同步），仅当后端确实存过才覆盖本地
    try {
      const cfg0 = await api('/api/config', { signal: AbortSignal.timeout(8000) });
      const t = cfg0?.ui?.theme;
      if (THEME_VALUES.includes(t)) applyTheme(t);
    } catch { /* 接口不可用就用本地的 */ }

    setLoadingProgress(88, '正在准备工作台', 3);
    // 首启引导：关键配置（模型/白名单）没填就直接带去设置页
    try {
      const cfg = await api('/api/config', { signal: AbortSignal.timeout(8000) });
      const ready = !!cfg.api.model && ((cfg.allow.groups?.length || cfg.allow.private?.length) || cfg.allowAllWhenEmpty);
      if (!ready) {
        // 配置尚未完成也可使用本地角色互动；显式 hash 仍可直达设置。
        openLobbyTab();
        connectSSE();
        refreshStatus();
        startStatusPoller();
        return;
      }
    } catch { /* 按默认流程走 */ }
    refreshStatus();
    startStatusPoller();
    connectSSE();
    loadSessions();
    loadMemoryView();
    initSessionScrollLoader();
    openLobbyTab();
  } catch (err) {
    // 保留可见错误和重试按钮，不把连接失败伪装成加载完成。
    console.error('[init] 启动失败:', err);
    try { failLoading(`启动异常：${err?.message || err}`); } catch { /* ignore */ }
  } finally {
    if (!loadingFailed) { try { hideLoading(); } catch { /* ignore */ } }
  }
})();
