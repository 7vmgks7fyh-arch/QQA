/* 角色切换（2026-10-31）：日程表 / 小屋 / 识海 这几个 iframe 页面按 ?char=<角色id> 读对应角色的数据。
   用法：<script src="cast-pick.js" data-kind="schedule|shihai"></script> 放在原来的数据脚本位置。
   · 没带 char、或者 char 是小鲸鱼：照旧读 schedule-data.js / shihai-data.js
   · 其他角色：读 cast-data/schedule-<id>.js / cast-data/shihai-<id>.js（her-world / cast-life 写的）
   解析阶段用 document.write 插进同步脚本，后面的页面脚本拿到的就是这位角色的数据。 */
(function () {
  'use strict';
  var me = document.currentScript;
  var kind = (me && me.dataset.kind) || 'schedule';
  var id = new URLSearchParams(location.search).get('char') || '';
  if (!/^[a-z0-9_-]{1,32}$/.test(id) || id === 'xiaojingyu') id = '';
  window.__CAST_CHAR = id;
  var src;
  if (kind === 'shihai') {
    if (id) window.__SHIHAI_DATA = { cl: [], meta: { at: '', char: id } };   // 她的识海还没生成时，别回落到小鲸鱼的内联快照
    src = id ? 'cast-data/shihai-' + id + '.js' : 'shihai-data.js';
    window.__SHIHAI_SRC = '/' + src;
  } else {
    // 她的日程文件还没生成（或者暂时读不到）时的占位：至少立绘、户型是她自己的，不会回落成小鲸鱼
    var rig = new URLSearchParams(location.search).get('rig') || '';
    if (id) window.__SCHEDULE_DATA = { char: id, rig: /^(deepseek|claude|gpt|qwen)$/.test(rig) ? rig : '', placeholder: true, events: [], unfinished: [], todo: [], friends: [], places: [] };
    src = id ? 'cast-data/schedule-' + id + '.js' : 'schedule-data.js';
    window.__SCHEDULE_SRC = src;
  }
  document.write('<script src="' + src + '?t=' + Date.now() + '"><\/script>');
})();
