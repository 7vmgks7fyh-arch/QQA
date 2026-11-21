/* Scoped visual polish for the preview player; all decorative layers ignore input. */
(()=>{
const panel=document.querySelector('.music-player'),audio=document.querySelector('#music-audio');if(!panel||!audio)return;
const style=document.createElement('style');style.textContent=`
#view-lobby .music-player{isolation:isolate;border-radius:20px;border-color:#cceaf572;background:linear-gradient(125deg,#c7f4ff12,#17374b12 55%,#b6a8ea12);box-shadow:inset 0 1px 0 #efffff70,inset 0 -1px 0 #bde2f126,0 12px 32px #031b2c2b;transition:border-color .35s,box-shadow .35s}
#view-lobby .music-player:focus-within{border-color:#c6f9e6b3;box-shadow:inset 0 1px 0 #ffffff80,0 0 22px #b0ffe322,0 12px 32px #031b2c2b}
#view-lobby .music-player button{position:relative;overflow:hidden;background:linear-gradient(135deg,#d3fff026,#95c8f51a);border-color:#c8f4e966;box-shadow:inset 0 1px 0 #ffffff30;transition:transform .25s,box-shadow .25s}
#view-lobby .music-player button:not(:disabled):hover{transform:translateY(-1px);box-shadow:0 0 17px #b9ffe43d}#view-lobby .music-player button:not(:disabled):active{transform:scale(.96)}
.player-glass-ripple{position:absolute;left:50%;top:50%;width:90px;height:90px;background:radial-gradient(circle,#eaffff99,transparent 65%);border-radius:50%;pointer-events:none;animation:player-glass-ripple .65s ease-out forwards}
@keyframes player-glass-ripple{from{transform:translate(-50%,-50%) scale(.05);opacity:1}to{transform:translate(-50%,-50%) scale(1.8);opacity:0}}
.effects-off .player-glass-ripple{display:none}@media(prefers-reduced-motion:reduce){.player-glass-ripple{display:none}}
.music-player .player-aura{position:absolute;inset:0;border-radius:inherit;overflow:hidden;pointer-events:none;z-index:-1;background:radial-gradient(ellipse at 6% 0%,#8ff8de1a,transparent 55%),radial-gradient(ellipse at 95% 100%,#b2a4ff1c,transparent 50%)}
.music-player .player-aura:before{content:'';position:absolute;inset:0;border-radius:inherit;background:linear-gradient(110deg,transparent 25%,#dfffff12 48%,transparent 65%);background-size:300% 100%;animation:player-sheen 12s ease-in-out infinite}
.music-player .player-aura i{position:absolute;width:2px;height:2px;border-radius:50%;background:#d5fff8;left:var(--x);top:var(--y);box-shadow:0 0 7px #9ef9ee;opacity:.35;animation:player-spark var(--period) ease-in-out var(--delay) infinite}
.music-player .music-disc{position:relative;width:38px;height:38px;background:radial-gradient(circle,#d9fff4 0 7%,#3b7a88 8% 13%,#142e43 14% 24%,#7cd2da 25% 27%,#224653 28% 40%,#78a2be 41% 43%,#122d46 44% 55%,#c3a3d5 56% 58%,#183f56 59%);box-shadow:0 0 0 3px #bcf5ed10,0 0 12px #86e4df38}
.music-player .music-disc:after{content:'';position:absolute;inset:-4px;border:1px solid #9cf0df80;border-right-color:#c3a4efaa;border-bottom-color:transparent;border-radius:50%;animation:music-spin 12s linear infinite;animation-play-state:paused}
.music-player .music-title{color:#efffff;letter-spacing:.3px;text-shadow:0 0 9px #bceee52a}.music-player #music-open{border-radius:12px;color:#defff8;border-color:#b8f2e35c}
.music-player .player-mini-spectrum{display:flex;align-items:center;gap:2px;height:17px;width:43px;margin-left:2px;pointer-events:none}
.player-mini-spectrum i{width:3px;height:var(--height);background:linear-gradient(#d2baff,#87e8d4);border-radius:2px;transform:scaleY(.22);opacity:.5;transform-origin:center;transition:transform .5s}
#view-lobby .music-player #music-play{border-radius:50%;width:30px;height:30px;padding:0;background:linear-gradient(135deg,#c9f9ed6b,#a8ccf537);border-color:#c7fff3a1;box-shadow:0 0 10px #9ee8d424;transition:box-shadow .3s,transform .2s}
#view-lobby .music-player #music-play:not(:disabled):hover{transform:scale(1.09);box-shadow:0 0 16px #acffdf66}
.music-player.fx-playing{border-color:#bbf4e4b3;box-shadow:inset 0 1px 0 #ffffff66,0 0 19px #7ce7da26,0 9px 26px #05263a30}
.music-player.fx-playing .music-disc:after{animation-play-state:running}.music-player.fx-playing .player-mini-spectrum i{opacity:.9;animation:player-meter var(--period) ease-in-out var(--delay) infinite alternate}.music-player.fx-playing .player-aura{animation:player-aura 5s ease-in-out infinite alternate}
@keyframes player-sheen{0%,20%{background-position:180% 0}65%,100%{background-position:-100% 0}}
@keyframes player-spark{0%,100%{opacity:.08;transform:translateY(2px)}50%{opacity:.65;transform:translateY(-4px)}}
@keyframes player-meter{0%{transform:scaleY(.25)}40%{transform:scaleY(.85)}65%{transform:scaleY(.45)}100%{transform:scaleY(1)}}
@keyframes player-aura{from{filter:hue-rotate(-12deg);opacity:.65}to{filter:hue-rotate(25deg);opacity:1}}
.effects-off .music-player *,.effects-off .music-player *:before,.effects-off .music-player *:after{animation:none!important}
@media(prefers-reduced-motion:reduce){.music-player *,.music-player *:before,.music-player *:after{animation:none!important}}
`;document.head.append(style);
const aura=document.createElement('div');aura.className='player-aura';aura.setAttribute('aria-hidden','true');for(let i=0;i<10;i++){const dot=document.createElement('i');dot.style.cssText=`--x:${8+(i*29)%85}%;--y:${10+(i*19)%75}%;--period:${3+i%4}s;--delay:-${i*.7}s`;aura.append(dot);}panel.prepend(aura);
const meter=document.createElement('span');meter.className='player-mini-spectrum';meter.setAttribute('aria-hidden','true');for(let i=0;i<8;i++){const bar=document.createElement('i');bar.style.cssText=`--height:${7+(i*7)%11}px;--period:${500+(i*137)%500}ms;--delay:-${i*91}ms`;meter.append(bar);}panel.querySelector('.music-transport').insertBefore(meter,panel.querySelector('.music-transport .music-sub'));
for(const button of panel.querySelectorAll('button'))button.addEventListener('click',()=>{if(document.body.classList.contains('effects-off')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;const dot=document.createElement('i');dot.className='player-glass-ripple';button.append(dot);setTimeout(()=>dot.remove(),700);});
let running=false;function sync(){panel.classList.toggle('fx-playing',running&&!document.hidden);}audio.addEventListener('playing',()=>{running=true;sync();});for(const event of ['pause','waiting','ended','emptied','error'])audio.addEventListener(event,()=>{running=false;sync();});document.addEventListener('visibilitychange',sync);
})();
