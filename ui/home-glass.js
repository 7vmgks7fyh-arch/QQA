/* Live homepage UI; no plugin-engine changes and no synthetic status values. */
(()=>{
'use strict';
const home=document.querySelector('#view-lobby'),nav=document.querySelector('#tabs');if(!home||!nav)return;
const q=s=>document.querySelector(s);
const edge=document.createElement('button');edge.id='home-nav-edge';edge.type='button';edge.title='展开导航';edge.textContent='☰ 导航';edge.setAttribute('aria-label','展开左侧导航');edge.setAttribute('aria-controls','tabs');edge.setAttribute('aria-expanded','false');document.body.append(edge);
const close=document.createElement('button');close.id='home-nav-close';close.type='button';close.textContent='‹';close.setAttribute('aria-label','收起导航');nav.prepend(close);
let navTimer;function drawer(open){clearTimeout(navTimer);/* D 方案：侧栏常驻，不再收起成抽屉 */if(document.body.classList.contains('home-d')){document.body.classList.remove('home-nav-open');edge.setAttribute('aria-expanded','true');nav.inert=false;return;}if(!open&&nav.contains(document.activeElement))edge.focus();document.body.classList.toggle('home-nav-open',open);edge.setAttribute('aria-expanded',String(open));nav.inert=!open;}
function later(){clearTimeout(navTimer);navTimer=setTimeout(()=>{if(!nav.matches(':hover')&&!nav.contains(document.activeElement))drawer(false);},320);}
edge.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch')drawer(true);});edge.onclick=()=>drawer(true);close.onclick=()=>drawer(false);edge.addEventListener('pointerleave',later);nav.addEventListener('pointerenter',()=>clearTimeout(navTimer));nav.addEventListener('pointerleave',later);nav.addEventListener('focusout',later);nav.addEventListener('focusin',()=>clearTimeout(navTimer));document.addEventListener('keydown',e=>{if(e.key==='Escape')drawer(false);});document.addEventListener('pointerdown',e=>{if(!nav.contains(e.target)&&e.target!==edge)drawer(false);});nav.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>drawer(false)));drawer(false);
function go(tab){const b=nav.querySelector('[data-tab="'+tab+'"]');if(b)b.click();}
const panel=document.createElement('section');panel.id='home-emotion';panel.setAttribute('aria-label','情绪速览');panel.innerHTML='<div class="home-aurora" aria-hidden="true"></div><header><span class="home-orbit" aria-hidden="true">✦</span><div><small>COMPANION / EMOTION</small><h2>情绪速览</h2></div><span id="home-emotion-status">等待连接</span></header><div class="home-summary"><span id="home-summary-text">读取真实情绪状态</span><button type="button" data-home-go="emotion">完整情绪面板 ↗</button></div><div class="home-metrics"></div><p id="home-emotion-log" role="status">尚未获取状态</p><div class="home-shortcuts"><button type="button" data-home-go="sessions"><b>↗</b>会话</button><button type="button" data-home-go="chats"><b>▤</b>存档</button><button type="button" data-home-go="memory"><b>◇</b>记忆</button><button type="button" data-home-go="plugins"><b>⊞</b>插件</button></div>';
home.append(panel);panel.querySelectorAll('[data-home-go]').forEach(b=>b.onclick=()=>go(b.dataset.homeGo));
const defs=[['开心','#a3d7b9'],['安心','#a1cfcb'],['精力','#a4c6e3'],['性欲值','#d3b4c5']];const cards=new Map();
for(const [key,tone]of defs){const card=document.createElement('article');card.className='home-metric';card.dataset.metric=key;card.style.setProperty('--tone',tone);const label=document.createElement('label');label.textContent=key==='性欲值'?'性欲':key;card.append(label);card.insertAdjacentHTML('beforeend','<div><strong>—</strong><small>/100</small></div><div class="home-meter"><i></i></div><svg viewBox="0 0 140 20" aria-hidden="true" preserveAspectRatio="none"><polyline></polyline></svg>');panel.querySelector('.home-metrics').append(card);cards.set(key,card);}
const options=document.createElement('div');options.id='home-options';options.innerHTML='<button type="button" id="home-refresh">✧ 刷新状态</button><button type="button" id="home-private" aria-pressed="false">◉ 隐藏私密值</button><button type="button" id="home-effects" aria-pressed="true">特效 · 开</button>';home.append(options);
let privateHidden=false;try{privateHidden=localStorage.getItem('qqa-home-private')==='true';if(localStorage.getItem('qqa-home-effects')==='false')document.body.classList.add('effects-off');}catch{}
let snapshot=null,busy=false,stopped=false,controller=null,queued=false;
const previousValues=new Map(),deltas=new Map(),histories=new Map(),motions=new Map();
const numberText=value=>String(Number(value.toFixed(1)));
const motionOn=()=>!document.body.classList.contains('effects-off')&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
function display(data){
 const values=new Map([...(data.emotion||[]),...(data.body||[]),...(data.life||[])].map(x=>[x.key,x]));
 if(typeof data.libido==='number'&&Number.isFinite(data.libido))values.set('性欲值',{value:data.libido});
 const changes=[];
 for(const [key,card]of cards){
  const entry=values.get(key),value=typeof entry?.value==='number'&&Number.isFinite(entry.value)?entry.value:null,old=previousValues.get(key),hidden=key==='性欲值'&&privateHidden;
  const changed=old!==undefined&&value!==null&&old!==value;
  if(changed){const delta=Number((value-old).toFixed(1));deltas.set(key,delta);if(!hidden)changes.push(key+' '+(delta>0?'+':'')+delta);}
  let badge=card.querySelector('.home-metric-delta');if(!badge){badge=document.createElement('span');badge.className='home-metric-delta';card.querySelector('label').after(badge);}
  const delta=deltas.get(key);badge.textContent=hidden||!delta?'':(delta>0?'↑ +':'↓ ')+delta;badge.hidden=hidden||!delta;
  const label=card.querySelector('strong'),text=hidden?'••':value===null?'—':numberText(value);
  const priorMotion=motions.get(key);if(priorMotion&&(changed||hidden||!motionOn())){cancelAnimationFrame(priorMotion.frame);clearTimeout(priorMotion.timer);motions.delete(key);}
  if(changed&&!hidden&&motionOn()){
   card.classList.remove('updated');void card.offsetWidth;card.classList.add('updated');
   const motion={frame:0,timer:0};motions.set(key,motion);let start;
   const step=now=>{if(motions.get(key)!==motion)return;start??=now;const t=Math.min(1,(now-start)/850);label.textContent=numberText(old+(value-old)*(1-Math.pow(1-t,3)));if(t<1)motion.frame=requestAnimationFrame(step);};
   motion.frame=requestAnimationFrame(step);motion.timer=setTimeout(()=>{if(motions.get(key)===motion){cancelAnimationFrame(motion.frame);label.textContent=text;motions.delete(key);}},900);
  }else if(!motions.has(key))label.textContent=text;
  card.querySelector('small').textContent=hidden?'':'/100';card.style.setProperty('--value',value===null||hidden?'0%':Math.max(0,Math.min(100,value))+'%');
  const trend=histories.get(key)||(Array.isArray(entry?.trend)?entry.trend.filter(Number.isFinite).slice(-14):[]);
  if(value!==null&&trend.at(-1)!==value){trend.push(value);if(trend.length>14)trend.shift();}histories.set(key,trend);if(value!==null)previousValues.set(key,value);
  const lo=Math.min(...trend)-2,hi=Math.max(...trend)+2;
  const svg=card.querySelector('svg'),line=card.querySelector('polyline');
  const plot=hidden||trend.length<2?'':trend.map((v,i)=>(i/(trend.length-1)*140).toFixed(1)+','+(19-(v-lo)/(hi-lo)*18).toFixed(1)).join(' ');
  if(line.getAttribute('points')!==plot){line.setAttribute('points',plot);svg.querySelector('.home-trend-dot')?.remove();if(plot){const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');dot.setAttribute('class','home-trend-dot');dot.setAttribute('r','2.1');const travel=document.createElementNS('http://www.w3.org/2000/svg','animateMotion');travel.setAttribute('dur','3s');travel.setAttribute('repeatCount','indefinite');travel.setAttribute('path','M'+plot.replaceAll(' ',' L'));dot.append(travel);svg.append(dot);}}
  if(hidden)svg.querySelector('.home-trend-dot')?.remove();
 }
 if(changes.length)q('#home-emotion-log').textContent='✧ '+new Date().toLocaleTimeString('zh-CN')+' · '+changes.join(' · ');
 q('#home-summary-text').textContent=data.error||'主人会话 · 实时情绪联动';
}
function prefs(){q('#home-private').textContent=privateHidden?'◉ 显示私密值':'◉ 隐藏私密值';q('#home-private').setAttribute('aria-pressed',String(privateHidden));const on=!document.body.classList.contains('effects-off');q('#home-effects').textContent=on?'特效 · 开':'特效 · 关';q('#home-effects').setAttribute('aria-pressed',String(on));}prefs();
q('#home-private').onclick=()=>{privateHidden=!privateHidden;try{localStorage.setItem('qqa-home-private',String(privateHidden));}catch{}prefs();if(snapshot)display(snapshot);};q('#home-effects').onclick=()=>{document.body.classList.toggle('effects-off');try{localStorage.setItem('qqa-home-effects',String(!document.body.classList.contains('effects-off')));}catch{}prefs();};
async function refresh(){if(stopped||document.hidden||!home.classList.contains('active'))return;if(busy){queued=true;return;}busy=true;controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),10000);try{const r=await fetch('/api/remote/state',{signal:controller.signal,cache:'no-store',credentials:'same-origin'});if(!r.ok)throw new Error('HTTP '+r.status);const data=await r.json();if(data.error)throw new Error(data.error);const first=!snapshot,recovering=q('#home-emotion-status').textContent==='连接待恢复';snapshot=data;display(data);panel.dataset.qqOffline=String(data.connected===false);q('#home-emotion-status').textContent=data.connected===false?'QQ 离线 · 状态可读':'实时同步';if(first||recovering)q('#home-emotion-log').textContent='✧ '+new Date().toLocaleTimeString('zh-CN')+' · '+(data.connected===false?'QQ 离线 · 显示已保存状态':recovering?'连接恢复':'已接入真实状态');}catch{q('#home-emotion-status').textContent='连接待恢复';q('#home-emotion-log').textContent=snapshot?'连接中断 · 保留上次状态，稍后自动重试':'状态暂未连接 · 请检查服务或点击刷新';}finally{clearTimeout(timeout);busy=false;if(queued){queued=false;void refresh();}}}
window.addEventListener('companion-statechange',()=>void refresh());
q('#home-refresh').onclick=refresh;const poll=setInterval(refresh,2000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});const observer=new MutationObserver(()=>refresh());observer.observe(home,{attributes:true,attributeFilter:['class']});refresh();
const composer=home.querySelector('.companion-composer');if(composer){composer.insertAdjacentHTML('afterbegin','<div class="home-aurora" aria-hidden="true"></div>');const orbit=document.createElement('span');orbit.className='home-orbit';orbit.textContent='✦';orbit.setAttribute('aria-hidden','true');composer.querySelector('header').prepend(orbit);}
window.addEventListener('beforeunload',()=>{stopped=true;clearInterval(poll);clearTimeout(navTimer);controller?.abort();observer.disconnect();});
window.HomeGlass={refresh,openNavigation:()=>drawer(true),closeNavigation:()=>drawer(false)};
})();
