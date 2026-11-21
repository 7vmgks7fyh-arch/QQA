/* 日程表 · D 方案结构调整（2026-10-31，样式见 schedule-d.css）。
   只挪动 / 补充元素，不改 id：schedule-app.js 照常按 id 刷新时钟、当前事项和列表。
     · 时钟、日期挪进顶部卡片最左边，右边加她的半身像
     · 「心里挂着的」从顶部卡片挪到右栏，单独一张卡
     · 朋友列表每人加一个首字头像（列表会被重绘，用 MutationObserver 补） */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const hero = $('#hero'), clock = $('#clock'), date = $('#now-date');
  if (!hero || !clock) return;
  const box = document.createElement('div');
  box.className = 'wd-clockbox';
  box.append(clock);
  if (date) box.append(date);
  const div = document.createElement('span');
  div.className = 'wd-div';
  hero.prepend(box, div);

  const todo = $('#todo');
  const todoCol = todo?.parentElement;
  const right = document.querySelector('.grid .col:last-child');
  if (todo && todoCol && right) {
    const card = document.createElement('section');
    card.className = 'panel';
    card.innerHTML = '<h2>心里挂着的</h2>';
    card.append(todo);
    right.prepend(card);
    todoCol.remove();
  }
  const art = document.createElement('span');
  art.className = 'wd-art';
  art.setAttribute('aria-hidden', 'true');
  hero.append(art);
  // 看的是哪位角色的日程（?char=），半身像就换成谁
  const RIGS = ['deepseek', 'claude', 'gpt', 'qwen'];
  const rigOf = (r) => (RIGS.includes(r) ? r : 'deepseek');
  const myRig = rigOf(window.__SCHEDULE_DATA?.rig);
  art.style.backgroundImage = `url('/assets/workspace-characters/${myRig}/01-wave.webp')`;

  const COLORS = [['#ffd57a', '#e6913a'], ['#ff8fb1', '#d6457a'], ['#7ee0d0', '#2c9c8f'], ['#b49cff', '#6f4fd6'], ['#6cc6ff', '#2f6fd6'], ['#ffb38a', '#d66a3a']];
  const friends = $('#friends');
  function avatars() {
    if (!friends) return;
    friends.querySelectorAll('.fr').forEach((fr, i) => {
      if (fr.querySelector('.wd-fav')) return;
      const name = fr.querySelector('.nm')?.textContent.trim() || '';
      const [a, b] = COLORS[i % COLORS.length];
      const av = document.createElement('span');
      av.className = 'wd-fav';
      // 朋友是另外几位角色：用她们的脸；老数据里的普通朋友还是首字头像
      const f = (window.__SCHEDULE_DATA?.friends || []).find((x) => x.name === name);
      if (f?.rig) {
        av.classList.add('face');
        av.style.background = `#1a2f47 url('/assets/workspace-characters/${rigOf(f.rig)}/01-wave.webp') 50% 7.5% / 300% auto no-repeat`;
      } else {
        av.style.background = `linear-gradient(135deg,${a},${b})`;
        av.textContent = Array.from(name).slice(-1)[0] || '友';
      }
      fr.prepend(av);
    });
  }
  avatars();
  if (friends) new MutationObserver(avatars).observe(friends, { childList: true });
})();
