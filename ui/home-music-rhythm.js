/* Playback-linked decorative equalizer; not a measured audio spectrum. */
(()=>{
const chat=document.querySelector('.companion-composer'),audio=document.querySelector('#music-audio');
if(!chat||!audio)return;
const style=document.createElement('style');style.textContent=`
.chat-music-rhythm{position:absolute;left:184px;right:14px;top:-69px;height:67px;display:flex;align-items:flex-end;justify-content:space-between;gap:3px;pointer-events:none;overflow:visible;filter:drop-shadow(0 0 6px #9ddde54d)}
.chat-music-rhythm i{display:block;flex:1;max-width:5px;height:var(--peak);border-radius:4px 4px 1px 1px;background:linear-gradient(to top,hsl(var(--hue) 95% 57% / .85),hsl(var(--hue) 100% 80%));box-shadow:0 0 7px hsl(var(--hue) 95% 65% / .45);transform-origin:center bottom;transform:scaleY(.045);opacity:.35;transition:opacity .5s,transform .5s}
.chat-music-rhythm.active i{opacity:.95;animation:chat-music-beat var(--speed) ease-in-out var(--delay) infinite alternate}
@keyframes chat-music-beat{0%{transform:scaleY(.18)}28%{transform:scaleY(.72)}51%{transform:scaleY(.35)}76%{transform:scaleY(1)}100%{transform:scaleY(.48)}}
.effects-off .chat-music-rhythm.active i{animation:none!important;transform:scaleY(.3)}
@media(prefers-reduced-motion:reduce){.chat-music-rhythm.active i{animation:none!important;transform:scaleY(.3)}}
`;document.head.append(style);
const rhythm=document.createElement('div');rhythm.className='chat-music-rhythm';rhythm.setAttribute('aria-hidden','true');rhythm.title='音乐播放律动';
for(let i=0;i<48;i++){const bar=document.createElement('i');bar.style.setProperty('--peak',(30+((i*13+7)%36))+'px');bar.style.setProperty('--hue',String(Math.round(i/47*320)));bar.style.setProperty('--speed',(550+(i*137)%650)+'ms');bar.style.setProperty('--delay',(-i*113)+'ms');rhythm.append(bar);}chat.append(rhythm);
let running=false;function refresh(){rhythm.classList.toggle('active',running&&!document.hidden);}
audio.addEventListener('playing',()=>{running=true;refresh();});for(const event of ['pause','ended','error','waiting','emptied'])audio.addEventListener(event,()=>{running=false;refresh();});document.addEventListener('visibilitychange',refresh);
})();
