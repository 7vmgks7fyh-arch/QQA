/* 剧情页被主界面「剧情」页签用 iframe 嵌入时的桥接（独立打开时什么都不做）。
   · 页签切走时 iframe 只是 display:none，document.hidden 仍为 false ——
     这里按主界面发来的消息改写 hidden / visibilityState 并补发 visibilitychange，
     剧情引擎、音乐、立绘动画就会照常走「页面隐藏」那条暂停 + 自动存档路径。
   · 「返回 QQ Agent / 退出剧情」改为通知主界面切回主界面，而不是在 iframe 里打开 start.html。
   必须先于 story-engine.js 执行。 */
(() => {
  'use strict';
  if (window.parent === window) return;
  document.documentElement.classList.add('story-embedded');
  const hiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  const stateDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
  let forcedHidden = false;
  if (hiddenDesc && stateDesc) {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden || hiddenDesc.get.call(document) });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (forcedHidden ? 'hidden' : stateDesc.get.call(document)) });
  }
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== window.parent) return;
    const data = event.data;
    if (!data || data.type !== 'qqa-story-visibility') return;
    const next = Boolean(data.hidden);
    if (next === forcedHidden) return;
    forcedHidden = next;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const exit = () => window.parent.postMessage({ type: 'qqa-story-exit' }, location.origin);
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href="/start.html"]');
    if (!link) return;
    event.preventDefault();
    exit();
  }, true);
  window.QQAStoryEmbed = { exit };
})();
