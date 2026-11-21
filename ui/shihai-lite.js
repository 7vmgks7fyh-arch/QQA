/* 识海 · 提速层（2026-11-03），配合 shihai-lite.css：
   · 标题跟着当前角色改成「识海 · 某某的记忆」（原来写死成别的项目的名字）
   · 演示页签（整体框架 / 功能规划 / 验收清单 / 生成剧本 / 工作日志）默认藏起来；地址带 ?dev=1 时显示 */
(function(){
  'use strict';
  var meta=(window.__SHIHAI_DATA||{}).meta||{};
  var name=String(meta.name||'小鲸鱼');
  document.title='识海 · '+name+'的记忆';
  // 数据最后更新时间：以前识海停更了也看不出来；超过两天没更新就标黄
  var at=meta.at?new Date(String(meta.at).replace(' ','T')):null;
  var stats=document.querySelector('.mn-stats');
  if(stats&&at&&!isNaN(at)){
    var days=Math.floor((Date.now()-at.getTime())/86400000);
    var pad=function(n){ return ('0'+n).slice(-2); };
    var tag=document.createElement('span');
    tag.className='mn-updated';
    tag.textContent=' · 更新于 '+pad(at.getMonth()+1)+'-'+pad(at.getDate())+' '+pad(at.getHours())+':'+pad(at.getMinutes())+(days>=2?'（'+days+' 天没更新）':'');
    tag.title='识海数据由记忆整理自动生成；聊天产生新记忆后约 1 分钟内刷新';
    tag.style.cssText='margin-left:6px;color:'+(days>=2?'#ffcf70':'#8fa0bd');
    stats.appendChild(tag);
  }
  if(/(?:^|[?&])dev=1(?:&|$)/.test(location.search)){
    var tabs=document.querySelectorAll('.mn-dev-tab');
    for(var i=0;i<tabs.length;i++) tabs[i].hidden=false;
  }
})();
