/* 经典剧情页 → 电影模式的切换入口。
   电影模式在目录里可以切回经典界面；这里补上反方向：标题菜单加一个「电影模式」按钮。
   选择记在 localStorage（qqa-story-ui），主界面「剧情」页签下次打开时按它加载。 */
(() => {
  'use strict';
  const add = () => {
    const menu = document.querySelector('.title-menu');
    if (!menu || menu.querySelector('[data-ui-switch]')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.uiSwitch = 'cinematic';
    btn.innerHTML = '电影模式 <small>CINEMATIC</small><span>↗</span>';
    btn.addEventListener('click', () => {
      try { localStorage.setItem('qqa-story-ui', 'cinematic'); } catch (e) { /* 记不住也照样切换 */ }
      location.href = '/story-cinematic.html';
    });
    menu.insertBefore(btn, menu.querySelector('a'));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add, { once: true });
  else add();
})();
