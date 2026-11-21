/* 「剧情」页签：把剧情页嵌进主界面（默认电影模式 story-cinematic.html，可切回经典 story.html）。
   · 第一次切到剧情页才加载（剧情素材多，不拖慢启动）；
   · 切走页签时通知剧情页「隐藏」，让它暂停计时 / 音乐并自动存档（剧情侧见 story/embed-bridge.js）；
   · 剧情里点「返回 QQ Agent / 退出剧情」→ 切回主界面，并把剧情页重置回标题画面。 */
(() => {
  'use strict';
  const frame = document.getElementById('story-frame');
  if (!frame) return;
  // 默认电影模式（story-cinematic.html）；在剧情目录里选过「经典界面」就记住（localStorage qqa-story-ui = classic）
  const src = () => { try { return localStorage.getItem('qqa-story-ui') === 'classic' ? '/story.html' : '/story-cinematic.html'; } catch { return '/story-cinematic.html'; } };
  const isOpen = () => document.getElementById('view-story')?.classList.contains('active');
  function post(hidden) {
    try { frame.contentWindow?.postMessage({ type: 'qqa-story-visibility', hidden }, location.origin); } catch {}
  }
  document.addEventListener('workspace-tabchange', (event) => {
    const open = event.detail === 'story';
    if (open && !frame.getAttribute('src')) frame.src = src();
    post(!open);
    if (open) frame.focus();
  });
  frame.addEventListener('load', () => post(!isOpen()));
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type !== 'qqa-story-exit') return;
    document.querySelector('#tabs .tab[data-tab="lobby"]')?.click();
    frame.src = src();
  });
})();
