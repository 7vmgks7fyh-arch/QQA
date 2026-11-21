'use strict';
(() => {
 const lane=document.querySelector('.companion-runners');
 if(!lane)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let held=null;
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const names=['DeepSeek','GPT','Qwen','Claude','洛丽塔'];
 const runners=Array.from(lane.querySelectorAll('.road-runner'));
 function release(cancelled=false){
  if(!held)return;
  const h=held;held=null;const runner=h.runner;
  const box=lane.getBoundingClientRect(),x=clamp(h.x-box.left,0,Math.max(0,box.width-64));
  runner.classList.remove('is-held');runner.style.cssText=h.original;
  // Restart the existing walking loop at the drop point rather than teleporting to the old position.
  if(reduced.matches){runner.style.left=x+'px';}
  else{
   runner.style.animation='none';void runner.offsetWidth;
   const lap=parseFloat(getComputedStyle(runner).getPropertyValue('--lap'))||35;
   runner.style.setProperty('--delay',(-((x+70)/(box.width+80))*lap)+'s');
   runner.style.animation='';
  }
  runner.classList.add('just-landed');setTimeout(()=>runner.classList.remove('just-landed'),420);
  document.body.classList.remove('companion-dragging');
  runner.setAttribute('aria-grabbed','false');
  if(runner.hasPointerCapture(h.pointerId))runner.releasePointerCapture(h.pointerId);
 }
 runners.forEach((runner,index)=>{
  runner.setAttribute('role','img');runner.setAttribute('aria-label',names[index]+'，按住鼠标可拖动');runner.title='按住拖动 · 松手回到跑道';
  runner.addEventListener('pointerdown',e=>{
   if(e.button!==0||held)return;
   const box=runner.querySelector('i').getBoundingClientRect();
   held={runner,pointerId:e.pointerId,dx:e.clientX-box.left,dy:e.clientY-box.top,x:box.left,y:box.top,original:runner.style.cssText,lastX:e.clientX};
   runner.setPointerCapture(e.pointerId);runner.classList.remove('just-landed');runner.classList.add('is-held');
   runner.style.setProperty('--grab-x',box.left+'px');runner.style.setProperty('--grab-y',box.top+'px');
   document.body.classList.add('companion-dragging');runner.setAttribute('aria-grabbed','true');e.preventDefault();
  });
  runner.addEventListener('pointermove',e=>{
   if(!held||held.runner!==runner||held.pointerId!==e.pointerId)return;
   held.x=clamp(e.clientX-held.dx,0,Math.max(0,innerWidth-64));held.y=clamp(e.clientY-held.dy,0,Math.max(0,innerHeight-64));
   const tilt=clamp((e.clientX-held.lastX)*.7,-18,18);held.lastX=e.clientX;
   runner.style.setProperty('--grab-x',held.x+'px');runner.style.setProperty('--grab-y',held.y+'px');runner.style.setProperty('--grab-tilt',tilt+'deg');
  });
  runner.addEventListener('pointerup',e=>{if(held?.runner===runner&&held.pointerId===e.pointerId)release()});
  runner.addEventListener('pointercancel',()=>{if(held?.runner===runner)release(true)});
  runner.addEventListener('lostpointercapture',()=>{if(held?.runner===runner)release(true)});
 });
 // Allow the held sprite outside the strip without putting a page-sized hit area over controls.
 lane.removeAttribute('aria-hidden');
 window.addEventListener('blur',()=>release(true));window.addEventListener('pagehide',()=>release(true));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)release(true)});
})();
