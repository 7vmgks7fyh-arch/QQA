/* ========================================
   识海 · 炫酷特效层（2026-10-30）
   - 画布星空：三层景深 + 十字星芒 + 流星，拖动星图 / 移动鼠标有视差
   - 记忆星：按情绪色加柔光晕、选中时的扩散涟漪
   - 只做装饰，不碰识海的数据和交互；删掉 shihai.html 里引用本文件的那行即可关闭
   ======================================== */
(function(){
  'use strict';

  var root=document.getElementById('memory-nebula');
  var starsEl=document.getElementById('mn-stars');
  if(!root||!starsEl) return;
  var reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SVGNS='http://www.w3.org/2000/svg';

  /* ===== 一、画布星空 ===== */
  var cv=document.createElement('canvas');
  cv.className='fx-sky';
  cv.setAttribute('aria-hidden','true');
  starsEl.appendChild(cv);
  var ctx=cv.getContext('2d');
  // 2026-11-03：应用关了硬件加速，整屏画布按 2 倍分辨率每帧重画太费 CPU；星点本身是柔光，1 倍看不出差别
  var W=0, H=0, DPR=1, dirty=true;

  // 预渲染的星点贴图：柔光圆点，按颜色各一张
  var COLORS=['#ffffff','#cfe0ff','#a8d8ff','#ffe6c4','#e3d2ff'];
  function dotSprite(color){
    var s=document.createElement('canvas'); s.width=s.height=32;
    var c=s.getContext('2d'), g=c.createRadialGradient(16,16,0,16,16,16);
    g.addColorStop(0,'#ffffff'); g.addColorStop(0.18,color);
    g.addColorStop(0.45,hexA(color,0.25)); g.addColorStop(1,hexA(color,0));
    c.fillStyle=g; c.fillRect(0,0,32,32); return s;
  }
  // 十字星芒贴图
  function flareSprite(color){
    var s=document.createElement('canvas'); s.width=s.height=96;
    var c=s.getContext('2d');
    var g=c.createRadialGradient(48,48,0,48,48,22);
    g.addColorStop(0,'#ffffff'); g.addColorStop(0.2,hexA(color,0.9)); g.addColorStop(1,hexA(color,0));
    c.fillStyle=g; c.fillRect(0,0,96,96);
    c.globalCompositeOperation='lighter';
    [[0,1],[1,0]].forEach(function(d){
      var lg=d[0]?c.createLinearGradient(0,48,96,48):c.createLinearGradient(48,0,48,96);
      lg.addColorStop(0,hexA(color,0)); lg.addColorStop(0.5,hexA('#ffffff',0.95)); lg.addColorStop(1,hexA(color,0));
      c.fillStyle=lg;
      if(d[0]) c.fillRect(0,47,96,2); else c.fillRect(47,0,2,96);
    });
    return s;
  }
  function hexA(hex,a){
    var n=parseInt(hex.slice(1),16);
    return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';
  }
  var DOTS=COLORS.map(dotSprite);
  var FLARES=['#cfe0ff','#a8d8ff','#ffe6c4'].map(flareSprite);

  // 三层景深：越近越大、越亮、视差越明显
  var LAYERS=[
    { n:240, size:[0.6,1.4], alpha:[0.25,0.6], depth:0.03, tw:[0.4,1.2] },
    { n:110, size:[1.2,2.4], alpha:[0.4,0.85], depth:0.08, tw:[0.6,1.8] },
    { n:36,  size:[2.2,3.6], alpha:[0.55,1],   depth:0.16, tw:[0.8,2.4] }
  ];
  var stars=[], flares=[];
  function rnd(a,b){ return a+Math.random()*(b-a); }
  function seed(){
    stars=[];
    LAYERS.forEach(function(L){
      for(var i=0;i<L.n;i++){
        stars.push({ x:Math.random(), y:Math.random(), s:rnd(L.size[0],L.size[1]), a:rnd(L.alpha[0],L.alpha[1]),
          d:L.depth, sp:rnd(L.tw[0],L.tw[1]), ph:Math.random()*6.28, img:DOTS[(Math.random()*DOTS.length)|0] });
      }
    });
    flares=[];
    for(var k=0;k<9;k++){
      flares.push({ x:Math.random(), y:Math.random()*0.9, s:rnd(26,44), a:rnd(0.55,0.95),
        d:0.12, sp:rnd(0.5,1.1), ph:Math.random()*6.28, img:FLARES[k%FLARES.length] });
    }
  }
  seed();

  function resize(){
    var r=starsEl.getBoundingClientRect();
    W=Math.max(1,r.width); H=Math.max(1,r.height);
    cv.width=Math.round(W*DPR); cv.height=Math.round(H*DPR);
    cv.style.width=W+'px'; cv.style.height=H+'px';
    ctx.setTransform(DPR,0,0,DPR,0,0);
    dirty=true;
    if(reduced) draw(0);
  }
  if(window.ResizeObserver) new ResizeObserver(resize).observe(starsEl);
  else window.addEventListener('resize',resize);
  resize();

  // 视差来源：鼠标位置 + 星图的平移（拖动识海时背景跟着慢慢移动，产生纵深感）
  var mouse={x:0,y:0}, cam={x:0,y:0};
  root.addEventListener('pointermove',function(e){
    var r=root.getBoundingClientRect();
    mouse.x=(e.clientX-r.left)/r.width-0.5; mouse.y=(e.clientY-r.top)/r.height-0.5;
  });
  var vpEl=document.getElementById('mn-viewport');
  function viewportPan(){
    var t=vpEl&&vpEl.getAttribute('transform');
    if(!t) return {x:0,y:0,k:1};
    var m=/translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)/.exec(t), s=/scale\(\s*([-\d.e]+)/.exec(t);
    return { x:m?+m[1]:0, y:m?+m[2]:0, k:s?+s[1]:1 };
  }

  // 流星
  var meteors=[], nextMeteor=1800;
  function spawnMeteor(){
    var ang=rnd(2.45,2.75); // 往左下划
    meteors.push({ x:rnd(W*0.25,W*1.05), y:rnd(-20,H*0.35), vx:Math.cos(ang), vy:Math.sin(ang),
      sp:rnd(620,900), len:rnd(110,200), life:0, max:rnd(0.9,1.4),
      hue:['#cfe0ff','#a8d8ff','#e3d2ff','#ffe6c4'][(Math.random()*4)|0] });
  }

  function wrap(v,max){ v%=max; return v<0?v+max:v; }
  // 镜头跟随：返回这一帧镜头有没有明显移动（没动就不用重画星空）
  var deep=false;
  function stepCam(){
    var pan=viewportPan();
    var ox=pan.x-mouse.x*260, oy=pan.y-mouse.y*260;
    var v3=window.ShihaiView3D; // 3D 模式：背景星空跟着镜头一起转，并且更稀、更暗，像真正的深空
    var d3=!!(v3&&v3.on);
    if(d3!==deep){ deep=d3; dirty=true; }
    if(deep){ ox-=v3.yaw*900; oy+=(v3.pitch-0.36)*700; }
    var dx=(ox-cam.x)*0.06, dy=(oy-cam.y)*0.06;
    cam.x+=dx; cam.y+=dy;
    return Math.abs(dx)+Math.abs(dy)>0.05;
  }
  function draw(t){
    ctx.clearRect(0,0,W,H);
    var sec=t/1000;
    ctx.globalCompositeOperation='lighter';
    for(var i=0;i<stars.length;i++){
      if(deep&&(i%3===0)) continue;
      var s=stars[i];
      var x=wrap(s.x*W+cam.x*s.d, W), y=wrap(s.y*H+cam.y*s.d, H);
      // 2026-11-03：去掉逐帧闪烁（星空静止时就不用每帧重画），亮度取原来闪烁的中间值
      var tw=0.8;
      ctx.globalAlpha=s.a*tw*(deep?0.45:1);
      var sz=s.s*(deep?2.2:3.2);
      ctx.drawImage(s.img, x-sz/2, y-sz/2, sz, sz);
    }
    for(var j=0;j<flares.length&&!deep;j++){
      var f=flares[j];
      var fx=wrap(f.x*W+cam.x*f.d, W), fy=wrap(f.y*H+cam.y*f.d, H);
      var p=0.7;
      ctx.globalAlpha=f.a*(0.35+0.65*p);
      var fs=f.s*(0.8+0.25*p);
      ctx.drawImage(f.img, fx-fs/2, fy-fs/2, fs, fs);
    }
    for(var k=meteors.length-1;k>=0;k--){
      var m=meteors[k];
      var a=Math.sin(Math.PI*Math.min(1,m.life/m.max));
      var hx=m.x+m.vx*m.sp*m.life, hy=m.y+m.vy*m.sp*m.life;
      var tx=hx-m.vx*m.len, ty=hy-m.vy*m.len;
      var g=ctx.createLinearGradient(hx,hy,tx,ty);
      g.addColorStop(0,'rgba(255,255,255,'+(0.95*a)+')');
      g.addColorStop(0.15,hexA(m.hue,0.6*a));
      g.addColorStop(1,hexA(m.hue,0));
      ctx.globalAlpha=1; ctx.strokeStyle=g; ctx.lineWidth=1.6; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(hx,hy); ctx.lineTo(tx,ty); ctx.stroke();
      ctx.globalAlpha=a; ctx.drawImage(DOTS[0], hx-7, hy-7, 14, 14);
    }
    ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';
  }

  var last=0;
  function loop(t){
    requestAnimationFrame(loop);
    // 切到其它页签或窗口不可见时暂停，省电
    if(document.hidden||root.classList.contains('mn-mode-alt')){ last=t; return; }
    var dt=Math.min(0.05,(t-last)/1000||0); last=t;
    nextMeteor-=dt*1000;
    if(nextMeteor<=0){ spawnMeteor(); if(Math.random()<0.25) spawnMeteor(); nextMeteor=rnd(9000,18000); }
    var hadMeteors=meteors.length>0;
    for(var k=meteors.length-1;k>=0;k--){ meteors[k].life+=dt; if(meteors[k].life>meteors[k].max) meteors.splice(k,1); }
    // 只在镜头在动、有流星、或者刚换了尺寸 / 视图时重画；平时星空是一张静止的画，不占 CPU
    var moved=stepCam();
    if(moved||dirty||meteors.length||hadMeteors){ draw(t); dirty=false; }
  }
  if(!reduced) requestAnimationFrame(loop);

  /* ===== 二、记忆星：情绪色光晕 + 选中涟漪 ===== */
  var svg=document.getElementById('mn-svg');
  var nodesEl=document.getElementById('mn-nodes');
  if(!svg||!nodesEl) return;
  var defs=svg.querySelector('defs')||svg.insertBefore(document.createElementNS(SVGNS,'defs'),svg.firstChild);

  function gradFor(color){
    var id='fxg-'+String(color).replace(/[^a-z0-9]/gi,'');
    if(document.getElementById(id)) return id;
    var rg=document.createElementNS(SVGNS,'radialGradient');
    rg.setAttribute('id',id);
    [[0,0.5],[0.3,0.2],[0.65,0.06],[1,0]].forEach(function(st){
      var s=document.createElementNS(SVGNS,'stop');
      s.setAttribute('offset',st[0]); s.setAttribute('stop-color',color); s.setAttribute('stop-opacity',st[1]);
      rg.appendChild(s);
    });
    defs.appendChild(rg);
    return id;
  }
  // 3D 用的「贴边光晕」：中间透明，亮度峰值正好落在圆环上（光晕半径 = 圆环半径 × 3，所以在 1/3 处），
  // 再向外淡出——圆环本身保持锐利，内部不会被糊成一片白雾
  function ringGradFor(color){
    var id='fxr-'+String(color).replace(/[^a-z0-9]/gi,'');
    if(document.getElementById(id)) return id;
    var rg=document.createElementNS(SVGNS,'radialGradient');
    rg.setAttribute('id',id);
    [[0,0],[0.27,0],[0.335,0.55],[0.42,0.16],[0.62,0.04],[1,0]].forEach(function(st){
      var s=document.createElementNS(SVGNS,'stop');
      s.setAttribute('offset',st[0]); s.setAttribute('stop-color',color); s.setAttribute('stop-opacity',st[1]);
      rg.appendChild(s);
    });
    defs.appendChild(rg);
    return id;
  }
  function mixWhite(hex,k){
    var m=/^#?([0-9a-f]{6})$/i.exec(hex||''); if(!m) return 'rgba(225,230,240,.85)';
    var n=parseInt(m[1],16), r=(n>>16)&255, g=(n>>8)&255, b=n&255;
    return 'rgb('+Math.round(r+(236-r)*k)+','+Math.round(g+(240-g)*k)+','+Math.round(b+(248-b)*k)+')';
  }
  function circle(cls,attrs){
    var c=document.createElementNS(SVGNS,'circle');
    c.setAttribute('class',cls);
    for(var k in attrs) c.setAttribute(k,attrs[k]);
    return c;
  }
  function decorate(g){
    if(g.__fx) return;
    var ring=g.querySelector('.ring'); if(!ring) return;
    var color=ring.getAttribute('stroke')||'#cfe0ff';
    var r=parseFloat(ring.getAttribute('r'))||6;
    var frag=g.classList.contains('is-frag');
    var glow=circle('fx-glow',{ r:r*(frag?2.1:3), fill:'url(#'+gradFor(color)+')' });
    // 每颗星闪烁的快慢和起点都不一样，整片星空才像在呼吸
    glow.style.animationDuration=rnd(3.2,5.6).toFixed(2)+'s';
    glow.style.animationDelay=(-Math.random()*5).toFixed(2)+'s';
    glow.style.setProperty('--rg','url(#'+ringGradFor(color)+')');
    g.insertBefore(glow, g.firstChild);
    var after=ring.nextSibling;
    g.insertBefore(circle('fx-ripple',{ r:r+3, fill:'none', stroke:color }), after);
    g.insertBefore(circle('fx-ripple fx-ripple-2',{ r:r+3, fill:'none', stroke:color }), after);
    ring.style.color=color; // 让 CSS 里的 currentColor 取到情绪色
    // 3D 深空风格：大多数星画成近白的空心环，只带一丝情绪色
    ring.style.setProperty('--tint', mixWhite(color,0.85));
    g.__fx=true;
  }
  ringGradFor('#eef3ff'); // 3D 下普通星用的白色贴边光晕（shihai-fx.css 里 fill:url(#fxr-eef3ff)）
  function decorateAll(){
    var gs=nodesEl.querySelectorAll('g.mn-node'), rs=[];
    for(var i=0;i<gs.length;i++){ decorate(gs[i]); rs.push(parseFloat(gs[i].querySelector('.ring').getAttribute('r'))||0); }
    // 最重的约 15% 的星（圈最大的）保留情绪色和实心核，其余都是空心白环；
    // 其中最重的约 6% 常驻名字标签，其它星鼠标移上去或选中时才显示名字，免得字叠成一片
    rs.sort(function(a,b){ return b-a; });
    var cut=rs[Math.floor(rs.length*0.15)]||0, cutLabel=rs[Math.floor(rs.length*0.06)]||0;
    for(var j=0;j<gs.length;j++){
      var rj=parseFloat(gs[j].querySelector('.ring').getAttribute('r'))||0;
      gs[j].classList.toggle('fx-accent', rj>cut);
      gs[j].classList.toggle('fx-label', rj>cutLabel);
    }
  }
  decorateAll();
  // 「喂它一段记忆」等新长出来的星也补上
  new MutationObserver(function(list){
    for(var i=0;i<list.length;i++){ if(list[i].addedNodes.length){ decorateAll(); return; } }
  }).observe(nodesEl,{ childList:true });
})();
