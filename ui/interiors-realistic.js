// Detailed shop interiors; house.js remains the source of layouts and activity.
(function () {
  'use strict';
  window.__RealInterior = { create: create };
  function create(options) {
    const T = window.THREE, stage = options.stage, canvas = options.canvas;
    if (!T) throw Error('室内 3D 依赖未加载');
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: /[?&]still=1/.test(location.search) });
    // 2026-11-11 精细版：停下来时超采样出一张清晰的，拖动 / 缩放时降回低倍保证跟手（核显也转得动）
    const PR_MOVE = Math.min(devicePixelRatio || 1, 1.15), PR_REST = Math.min(Math.max(devicePixelRatio || 1, 1.5), 2);
    renderer.setPixelRatio(PR_REST);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const scene = new T.Scene(), camera = new T.OrthographicCamera(-8, 8, 6, -6, .1, 140);
    let active = false, disposed = false, current = null, frames = 0, pending = 0, editing = false, selected = null;
    let azimuth = .79, elevation = .66, zoom = 1, dirty = true;
    let panX = 0, panZ = 0, viewBox = null, moving = false, restTimer = 0;
    // 环境反射：一个柔和的「摄影棚」天空球 + 几块柔光箱，金属、陶瓷、玻璃上才有东西可映
    const pmrem = new T.PMREMGenerator(renderer);
    const envRT = (function () {
      const s = new T.Scene(), g = new T.SphereGeometry(30, 24, 12), p = g.attributes.position, col = [];
      const top = new T.Color('#dfe9f6'), mid = new T.Color('#f5efe3'), bot = new T.Color('#8f7c68');
      for (let i = 0; i < p.count; i++) { const t = p.getY(i) / 30, c = t > 0 ? mid.clone().lerp(top, Math.pow(t, .6)) : mid.clone().lerp(bot, Math.pow(-t, .5)); col.push(c.r, c.g, c.b); }
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); s.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
      const soft = (x, y, z, w, h, c, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
      soft(-12, 14, 10, 14, 10, '#fff3de', 3.2); soft(14, 10, -6, 10, 8, '#dfe9ff', 1.6); soft(0, 22, 0, 10, 10, '#ffffff', 1.4);
      const rt = pmrem.fromScene(s, .03); s.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); return rt;
    })();
    scene.environment = envRT.texture;
    const geometryCache = new Map(), materialCache = new Map(), textures = new Set();
    const FPI = { on: false, x: 0, z: 0, yaw: 0, pitch: 0, walk: 0, armed: 0, last: 0, ctl: null, extras: null, hud: null };   // 第一人称
    const fpCam = new T.PerspectiveCamera(68, 1, .05, 80);
    const buildings = new T.Group(), people = new T.Group(); scene.add(buildings, people);
    const hemi = new T.HemisphereLight('#eff5ff', '#8b7561', 1.5); scene.add(hemi);
    const sunlight = new T.DirectionalLight('#fff0d8', 3.3); sunlight.position.set(-3, 9, 6); sunlight.castShadow = true; scene.add(sunlight.target);
    const SHADOW = renderer.capabilities.maxTextureSize >= 8192 ? 4096 : 2048;
    sunlight.shadow.mapSize.set(SHADOW, SHADOW); sunlight.shadow.camera.left = -12; sunlight.shadow.camera.right = 12; sunlight.shadow.camera.top = 12; sunlight.shadow.camera.bottom = -12;
    sunlight.shadow.normalBias = .02; sunlight.shadow.bias = -.00015; sunlight.shadow.radius = 4; scene.add(sunlight);
    const fill = new T.DirectionalLight('#d3e1f4', 1.0); fill.position.set(7, 6, 2); scene.add(fill); scene.add(fill.target);
    const lampGroup = new T.Group(); scene.add(lampGroup);
    // 太阳对着房子正中打，阴影相机刚好罩住整间屋（以前对着原点，屋子右半边没有影子）
    let sunDir = new T.Vector3(-3, 9, 6).normalize();
    function aimSun() {
      if (!current) return; const vb = viewBox || { x0: 0, x1: current.W, z0: 0, z1: current.H }, cx = (vb.x0 + vb.x1) / 2, cz = (vb.z0 + vb.z1) / 2, R = Math.hypot(vb.x1 - vb.x0, vb.z1 - vb.z0) / 2 + 2.5;
      sunlight.target.position.set(cx, 0, cz); sunlight.position.set(cx, 0, cz).addScaledVector(sunDir, R + 14); sunlight.target.updateMatrixWorld();
      const sc = sunlight.shadow.camera; sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 1; sc.far = R * 2 + 30; sc.updateProjectionMatrix();
      fill.target.position.set(cx, 0, cz); fill.position.set(cx + 7, 6, cz - 4.5); fill.target.updateMatrixWorld();
    }
    const selection = new T.Box3Helper(new T.Box3(), '#aa8b54'); selection.visible = false; scene.add(selection);
    const raycaster = new T.Raycaster(), pointer = new T.Vector2(), floorPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    let buckets = new Map(), furnitureParts = new Map(), owner = null, ownerMatrix = new T.Matrix4(), models = [];
    const temp = new T.Object3D();
    const palettes = {
      artshop: { wall:'#e9e5dc', floor:'#b99872', wood:'#b39169', accent:'#3c514b', trim:'#f4f0e7', label:'MATERIALS / ATELIER', sub:'纸张 · 颜料 · 画笔' },
      cafe: { wall:'#e4ded1', floor:'#9e7855', wood:'#74543d', accent:'#38483d', trim:'#e5e0d5', label:'SLOW COFFEE', sub:'小满 · 手作咖啡' },
      bookstore: { wall:'#d9d1c0', floor:'#84664f', wood:'#75563f', accent:'#324439', trim:'#e1d5be', label:'THE OLD BOOKSHOP', sub:'旧书 · 新故事' },
      milktea: { wall:'#e6ded4', floor:'#d3c5b2', wood:'#b0987c', accent:'#6c7260', trim:'#f4e9d8', label:'TEA & DAILY', sub:'一杯奶茶 · 每日鲜制' },
      bakery: { wall:'#eadfca', floor:'#c1a382', wood:'#aa8054', accent:'#6c4c38', trim:'#eee4d3', label:'DAILY BAKERY', sub:'街角面包房 · 今日出炉' },
      florist: { wall:'#dfe1d5', floor:'#b6b2a4', wood:'#8d775e', accent:'#3f5745', trim:'#e7e5da', label:'FLOWER STUDIO', sub:'花与季节' },
      salon: { wall:'#dcd8d0', floor:'#aba69c', wood:'#86705d', accent:'#343c3e', trim:'#ebe8df', label:'HAIR STUDIO', sub:'剪发 · 日常护理' },
      pharmacy: { wall:'#e3e7e0', floor:'#c0c5be', wood:'#b9b9ac', accent:'#3c625a', trim:'#eef1e9', label:'NEIGHBORHOOD CARE', sub:'药品 · 健康咨询' },
      noodle: { wall:'#ddd7c9', floor:'#b0a594', wood:'#8f6b4e', accent:'#824632', trim:'#e1dacc', label:'NOODLE KITCHEN', sub:'老地方 · 一碗热面' },
      cinema: { wall:'#303336', floor:'#4e4a47', wood:'#4c4540', accent:'#793e36', trim:'#82776a', label:'SCREEN 03', sub:'星光影城 · 第三放映厅' }
    };
    const basePalette = { wall:'#e3e2db', floor:'#c0bdb2', wood:'#9b8c77', accent:'#435a52', trim:'#e7e7df', label:'NEIGHBORHOOD STORE', sub:'街区日常' };
    let palette = basePalette;
    function noise(i) { const n = Math.sin(i * 127.1 + 53.8) * 43758.5453; return n - Math.floor(n); }
    function texture(kind) {
      if (materialCache.has('tex:' + kind)) return materialCache.get('tex:' + kind);
      const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
      g.fillStyle = kind === 'oak' ? '#e5d4bb' : kind === 'stone' ? '#ddd9ce' : kind === 'fabric' ? '#d0ccc0' : '#eeece5'; g.fillRect(0,0,512,512);
      if (kind === 'oak') {
        for(let i=0;i<800;i++){g.strokeStyle='rgba(89,57,28,'+(.016+noise(i)*.075)+')';g.lineWidth=.35+noise(i+1)*1.3;g.beginPath();const y=noise(i+14)*512;g.moveTo(0,y);g.bezierCurveTo(140,y+noise(i+18)*7,330,y-noise(i+28)*8,512,y+noise(i+20)*3);g.stroke()}
        for(let j=0;j<8;j++){const x=noise(j+99)*512,y=noise(j+93)*512;g.strokeStyle='rgba(100,67,36,.045)';for(let k=0;k<8;k++){g.beginPath();g.ellipse(x,y,14+k*5,1+k*.4,.03,0,Math.PI*2);g.stroke()}}
      } else {
        const image=g.getImageData(0,0,512,512);for(let i=0;i<image.data.length;i+=4){const n=(noise(i)-.5)*(kind==='fabric'?22:kind==='plaster'?10:17);for(let k=0;k<3;k++)image.data[i+k]+=n}g.putImageData(image,0,0);
        if(kind==='stone')for(let i=0;i<1700;i++){g.fillStyle=['#b3afa3','#f1eadd','#9c9c90','#c8b69e'][i%4];g.globalAlpha=.38;g.fillRect(noise(i)*512,noise(i+7)*512,1+noise(i+3)*3,1+noise(i+4)*2)}
        if(kind==='fabric'){g.globalAlpha=.12;g.strokeStyle='#6f6e65';g.lineWidth=.6;for(let i=0;i<512;i+=3){g.beginPath();g.moveTo(i,0);g.lineTo(i,512);g.moveTo(0,i);g.lineTo(512,i);g.stroke()}}
      }
      const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;textures.add(t);materialCache.set('tex:'+kind,t);return t;
    }
    function mat(color, kind, opts) {
      const key=JSON.stringify([color,kind,opts]);if(materialCache.has(key))return materialCache.get(key);
      const m=new T.MeshStandardMaterial(Object.assign({color:color||'#cccccc',roughness:kind==='metal'?.29:kind==='glass'?.15:.78,metalness:kind==='metal'?.72:0,envMapIntensity:kind==='metal'?.9:kind==='glass'?.8:.3},opts||{}));
      if(['oak','stone','plaster','fabric'].includes(kind)){m.map=texture(kind);m.bumpMap=m.map;m.bumpScale=kind==='oak'?.008:.004}
      m.userData.env0=m.envMapIntensity;materialCache.set(key,m);return m;
    }
    function geo(kind) {
      if(geometryCache.has(kind))return geometryCache.get(kind);let g;
      if(kind==='box')g=new T.BoxGeometry(1,1,1);else if(kind==='ball')g=new T.SphereGeometry(1,18,12);else if(kind==='torus')g=new T.TorusGeometry(1,.11,6,24);else if(kind==='cone')g=new T.CylinderGeometry(.4,1,1,20);else if(kind==='pot')g=new T.CylinderGeometry(1,.75,1,16);else if(kind==='leaf'){
        g=new T.BufferGeometry();const v=[],uv=[],idx=[];for(let i=0;i<=8;i++){const t=i/8,w=Math.sin(t*Math.PI)*.23;v.push(-w,Math.sin(t*Math.PI)*.08,t,w,Math.sin(t*Math.PI)*.08,t);uv.push(0,t,1,t);if(i<8){const j=i*2;idx.push(j,j+1,j+2,j+1,j+3,j+2)}}g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
      }else g=new T.CylinderGeometry(1,1,1,20);geometryCache.set(kind,g);return g;
    }
    function add(kind,x,y,z,sx,sy,sz,m,rx,ry,rz) {
      temp.position.set(x,y,z);temp.scale.set(Math.max(.001,sx),Math.max(.001,sy),Math.max(.001,sz));temp.rotation.set(rx||0,ry||0,rz||0);temp.updateMatrix();const matrix=ownerMatrix.clone().multiply(temp.matrix);
      const key=kind+'|'+m.uuid;let b=buckets.get(key);if(!b){b={geometry:geo(kind),material:m,items:[]};buckets.set(key,b)}b.items.push({matrix,id:owner});
    }
    function box(x,y,z,w,h,d,m,ry){add('box',x,y,z,w,h,d,m,0,ry||0,0)}
    function cylinder(x,y,z,r,h,m){add('cyl',x,y,z,r,h,r,m)}
    function sphere(x,y,z,xr,yr,zr,m){add('ball',x,y,z,xr,yr,zr,m)}
    function rod(a,b,r,m){const from=new T.Vector3(...a),to=new T.Vector3(...b),mid=from.clone().add(to).multiplyScalar(.5);temp.position.copy(mid);temp.scale.set(r,from.distanceTo(to),r);temp.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),to.sub(from).normalize());temp.updateMatrix();const matrix=ownerMatrix.clone().multiply(temp.matrix),key='cyl|'+m.uuid;let bucket=buckets.get(key);if(!bucket){bucket={geometry:geo('cyl'),material:m,items:[]};buckets.set(key,bucket)}bucket.items.push({matrix,id:owner})}
    function print(text,w,h,bg,ink,small){
      const key='print:'+JSON.stringify([text,w,h,bg,ink,small]);if(materialCache.has(key))return materialCache.get(key);
      const c=document.createElement('canvas');c.width=768;c.height=Math.max(96,Math.min(768,Math.round(768*h/w)));const g=c.getContext('2d');g.fillStyle=bg||'#f4efe1';g.fillRect(0,0,c.width,c.height);g.fillStyle=ink||'#3f463e';g.textAlign='center';g.textBaseline='middle';const lines=String(text).split('\n');const fs=Math.min(c.height/(lines.length*1.7),c.width/(Math.max(...lines.map(s=>s.length))*.7+1));g.font=(small?'400 ':'500 ')+fs+'px "Microsoft YaHei",sans-serif';lines.forEach((s,i)=>g.fillText(s,c.width/2,c.height/2+(i-(lines.length-1)/2)*fs*1.6,c.width*.9));const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;textures.add(t);const m=new T.MeshStandardMaterial({map:t,roughness:.8});materialCache.set(key,m);return m;
    }
    function panel(text,x,y,z,w,h,bg,ink,ry){box(x,y,z,w,h,.012,print(text,w,h,bg,ink),ry)}
    function flush(){
      for(const b of buckets.values()){const m=new T.InstancedMesh(b.geometry,b.material,b.items.length);if(b.material.name==='cut')m.userData.cut=true;if(b.material.name==='cuthide')m.userData.cutHide=true;const ud=b.material.userData||{};m.castShadow=!b.material.transparent&&!ud.noCast;m.receiveShadow=!ud.noReceive;if(ud.order!=null)m.renderOrder=ud.order;if(ud.noPick)m.raycast=function(){};m.userData.ids=[];b.items.forEach((it,i)=>{m.setMatrixAt(i,it.matrix);m.userData.ids.push(it.id);if(it.id){let list=furnitureParts.get(it.id);if(!list){list=[];furnitureParts.set(it.id,list)}list.push({mesh:m,index:i,matrix:it.matrix.clone()})}});m.computeBoundingSphere();buildings.add(m);models.push(m)}buckets.clear();flushMerged();
    }
    function clearArchitecture(){models.forEach(m=>{m.removeFromParent();if(m.userData.ownGeo)m.geometry.dispose();m.dispose()});models=[];furnitureParts.clear();buckets.clear();lampSpecs.length=0;mergeItems.length=0}
    // ── 2026-11-11 精细建模接口：interior-kit-*.js 用这些把圆角家具、布艺、植物、院子搭出来 ──
    const lampSpecs=[],glowMats=[],viewMats=[],envHooks=[];
    // 任意几何体（按 key 缓存）+ 局部矩阵，照样走实例化批次，拖家具、点选都不用另写
    //   形状各不相同（圆角板、车削件、弯管、叶片），逐个实例化会有上千次绘制；所以按「哪件家具 + 哪种材质」烘成一块网格，
    //   一件家具几次绘制就画完，拖动时整块跟着走（仍然登记在 furnitureParts 里，沿用原来的拖动 / 点选逻辑）
    const mergeItems=[],IDENT=new T.Matrix4();
    function addM(key,make,matrix,m){let g=geometryCache.get(key);if(!g){g=make();geometryCache.set(key,g)}mergeItems.push({g,matrix:ownerMatrix.clone().multiply(matrix),m,id:owner})}
    function flushMerged(){
      const groups=new Map(),nm=new T.Matrix3();
      for(const it of mergeItems){const k=(it.id||'')+'|'+it.m.uuid;let a=groups.get(k);if(!a){a={m:it.m,id:it.id,items:[],nv:0,ni:0};groups.set(k,a)}a.items.push(it);const c=it.g.attributes.position.count;a.nv+=c;a.ni+=it.g.index?it.g.index.count:c}
      for(const a of groups.values()){
        const pos=new Float32Array(a.nv*3),nor=new Float32Array(a.nv*3),uv=new Float32Array(a.nv*2),idx=a.nv>65535?new Uint32Array(a.ni):new Uint16Array(a.ni);let vo=0,io=0;
        for(const it of a.items){const g=it.g,p=g.attributes.position.array,n=g.attributes.normal?g.attributes.normal.array:null,u=g.attributes.uv?g.attributes.uv.array:null,e=it.matrix.elements,cnt=g.attributes.position.count,flip=it.matrix.determinant()<0;nm.getNormalMatrix(it.matrix);const ne=nm.elements;
          for(let i=0;i<cnt;i++){const x=p[i*3],y=p[i*3+1],z=p[i*3+2],o=(vo+i)*3;pos[o]=e[0]*x+e[4]*y+e[8]*z+e[12];pos[o+1]=e[1]*x+e[5]*y+e[9]*z+e[13];pos[o+2]=e[2]*x+e[6]*y+e[10]*z+e[14];
            if(n){const a1=n[i*3],b1=n[i*3+1],c1=n[i*3+2],nx=ne[0]*a1+ne[3]*b1+ne[6]*c1,ny=ne[1]*a1+ne[4]*b1+ne[7]*c1,nz=ne[2]*a1+ne[5]*b1+ne[8]*c1,l=Math.hypot(nx,ny,nz)||1;nor[o]=nx/l;nor[o+1]=ny/l;nor[o+2]=nz/l}else nor[o+1]=1;
            if(u){uv[(vo+i)*2]=u[i*2];uv[(vo+i)*2+1]=u[i*2+1]}}
          if(g.index){const ia=g.index.array;if(flip)for(let i=0;i<ia.length;i+=3){idx[io+i]=ia[i]+vo;idx[io+i+1]=ia[i+2]+vo;idx[io+i+2]=ia[i+1]+vo}else for(let i=0;i<ia.length;i++)idx[io+i]=ia[i]+vo;io+=ia.length}else{for(let i=0;i<cnt;i++)idx[io+i]=vo+i;io+=cnt}
          vo+=cnt}
        const geom=new T.BufferGeometry();geom.setAttribute('position',new T.BufferAttribute(pos,3));geom.setAttribute('normal',new T.BufferAttribute(nor,3));geom.setAttribute('uv',new T.BufferAttribute(uv,2));geom.setIndex(new T.BufferAttribute(idx,1));
        const m=new T.InstancedMesh(geom,a.m,1),ud=a.m.userData||{};m.setMatrixAt(0,IDENT);m.userData.ownGeo=true;if(a.m.name==='cut')m.userData.cut=true;if(a.m.name==='cuthide')m.userData.cutHide=true;m.castShadow=!a.m.transparent&&!ud.noCast;m.receiveShadow=!ud.noReceive;if(ud.order!=null)m.renderOrder=ud.order;if(ud.noPick)m.raycast=function(){};m.userData.ids=[a.id];
        if(a.id){let list=furnitureParts.get(a.id);if(!list){list=[];furnitureParts.set(a.id,list)}list.push({mesh:m,index:0,matrix:IDENT.clone()})}
        m.computeBoundingSphere();buildings.add(m);models.push(m)}
      mergeItems.length=0;
    }
    function texx(key,w,h,draw,o){const k='tx:'+key;if(materialCache.has(k))return materialCache.get(k);const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h,c);const t=new T.CanvasTexture(c);if(!o||o.srgb!==false)t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=o&&o.clamp?T.ClampToEdgeWrapping:T.RepeatWrapping;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());if(o&&o.repeat)t.repeat.set(o.repeat[0],o.repeat[1]);textures.add(t);materialCache.set(k,t);return t}
    function matx(key,make){const k='mx:'+key;let m=materialCache.get(k);if(!m){m=make();if(m.userData.env0==null)m.userData.env0=m.envMapIntensity!=null?m.envMapIntensity:1;materialCache.set(k,m)}return m}
    // 会发光的东西（灯罩、屏幕、串灯）：白天一个亮度，夜里一个亮度，跟着天色走
    function glow(key,params,dayI,nightI,nightOnly){return matx('glow:'+key,()=>{const m=new T.MeshStandardMaterial(params);m.emissiveIntensity=dayI;glowMats.push({m,day:dayI,night:nightI,nightOnly:!!nightOnly});return m})}
    const K={T,add,addM,box,cylinder,sphere,rod,mat,geo,noise,print,panel,texx,matx,glow,viewMats,envHooks,renderer,ownerMatrix,
      lamp(x,y,z,color,intensity,dist){const v=new T.Vector3(x,y,z).applyMatrix4(ownerMatrix);lampSpecs.push({x:v.x,y:v.y,z:v.z,color,intensity,dist})},
      setView(b){viewBox=b},get palette(){return palette},get current(){return current},get env(){return envNow},get owner(){return owner},set owner(v){owner=v}};
    const kit=window.__InteriorKit?window.__InteriorKit(K):null;
    function isHome(D){return !!(kit&&D&&D.rooms&&D.rooms.length>1)}
    function buildLamps(){lampGroup.children.slice().forEach(l=>{lampGroup.remove(l);l.dispose()});lampSpecs.slice().sort((a,b)=>b.intensity-a.intensity).slice(0,11).forEach(s=>{const l=new T.PointLight(s.color,0,s.dist||6.5,1.7);l.position.set(s.x,s.y,s.z);l.userData.base=s.intensity;l.visible=false;lampGroup.add(l)})}
    const productColors=['#7d392d','#d4ad50','#627763','#5d6e85','#bbaa8d','#eee7d7','#39433e','#9a6a50'];
    function cup(x,y,z,r){const ceramic=mat('#eee9df');cylinder(x,y+.045,z,r||.045,.09,ceramic);add('torus',x+(r||.045),y+.05,z,.025,.025,.025,ceramic,0,Math.PI/2,0);cylinder(x,y+.092,z,(r||.045)*.84,.003,mat('#50382a'))}
    function bottle(x,y,z,color,scale){const s=scale||1;cylinder(x,y+.075*s,z,.033*s,.15*s,mat(color));cylinder(x,y+.164*s,z,.023*s,.028*s,mat('#bdb9aa','metal'));cylinder(x,y+.085*s,z,.0338*s,.054*s,mat('#f2ead9'));box(x,y+.085*s,z+.034*s,.034*s,.022*s,.002,mat(color))}
    function plant(x,y,z,size,flowers){
      const s=size||1;add('pot',x,y+.17*s,z,.19*s,.34*s,.19*s,mat('#bfb9a9','stone'));cylinder(x,y+.341*s,z,.17*s,.012,mat('#413d2b'));
      for(let i=0;i<(flowers?17:15);i++){const a=i*2.4,hh=(.65+noise(i+43)*.55)*s,xx=x+Math.sin(a)*.3*s,zz=z+Math.cos(a)*.3*s;rod([x,y+.28*s,z],[xx,y+hh,zz],.009*s,mat('#536449'));
        if(flowers){for(let k=0;k<5;k++){const aa=k*Math.PI*2/5;sphere(xx+Math.cos(aa)*.045*s,y+hh,zz+Math.sin(aa)*.045*s,.045*s,.022*s,.035*s,mat(['#e4d2b6','#d8b0a0','#c9c6aa'][i%3]))}sphere(xx,y+hh+.012*s,zz,.022*s,.022*s,.022*s,mat('#a68b49'))}
        else add('leaf',xx,y+hh,zz,.8*s,.65*s,.55*s,mat(['#425943','#586b46','#3c5547'][i%3],null,{side:T.DoubleSide}),-.4-noise(i)*.6,a,noise(i+11)*.5);
      }
    }
    function painting(x,y,z,w,h,ry,variant){
      const key='painting:'+variant;let m=materialCache.get(key);if(!m){const c=document.createElement('canvas');c.width=512;c.height=640;const g=c.getContext('2d');g.fillStyle='#e2d9c4';g.fillRect(0,0,512,640);
        const colors=variant%2?['#7b8f90','#b4aaa0','#4d665f','#55584c']:['#acaf9f','#d1bb8c','#7d8c79','#596c68'];
        colors.forEach((col,i)=>{g.fillStyle=col;g.beginPath();g.moveTo(0,280+i*70);for(let j=0;j<=12;j++)g.lineTo(j*48,290+i*70+Math.sin(j*.48+i)*52+noise(j+i)*27);g.lineTo(512,640);g.lineTo(0,640);g.fill()});
        for(let i=0;i<2600;i++){g.fillStyle=i%3?'#eee3cd':'#3b4e4b';g.globalAlpha=.035+noise(i)*.045;g.fillRect(noise(i+7)*512,noise(i+19)*640,1+noise(i+21)*8,.4+noise(i+14)*2)}const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;textures.add(t);m=new T.MeshStandardMaterial({map:t,roughness:.92});materialCache.set(key,m)}
      box(x,y,z,w+.06,h+.06,.05,mat('#89715a','oak'),ry);box(x+Math.sin(ry||0)*.03,y,z+Math.cos(ry||0)*.03,w,h,.015,mat('#f2eadb'),ry);box(x+Math.sin(ry||0)*.041,y,z+Math.cos(ry||0)*.041,w*.82,h*.83,.007,m,ry);
    }
    function shell(D){
      viewBox=null;
      if(isHome(D)){owner=null;ownerMatrix.identity();kit.shell(D);owner=null;ownerMatrix.identity();return}
      // 精细版店铺（2026-11-11）：地板、墙面装修、轨道灯、墙上物件、店外的人行道都交给 interior-kit-shops.js
      if(kit&&kit.shopShell){scene.background=new T.Color(D.id==='cinema'?'#2f2d36':'#d8d6cf');owner=null;ownerMatrix.identity();kit.shopShell(D);owner=null;ownerMatrix.identity();return}
      const W=D.W,H=D.H,wallH=3.2,wall=mat(palette.wall,'plaster'),edge=mat(palette.trim,'plaster'),wood=mat(palette.wood,'oak'),metal=mat('#5d615c','metal');
      owner=null;ownerMatrix.identity();scene.background=new T.Color(D.id==='cinema'?'#6a6965':'#d8d6cf');
      box(W/2,-.26,H/2,W+.42,.42,H+.42,mat('#b4afa3','stone'));
      box(W/2,-.035,H/2,W+.12,.055,H+.12,mat('#62594a'));
      const wooden=['artshop','cafe','bookstore','library','bakery'].includes(D.id);
      if(D.rooms&&D.rooms.length>1)homeFloors(D);else if(wooden){for(let j=0;j<Math.ceil(H/.23);j++){const d=Math.min(.226,H-j*.23);for(let x=-(j%3)*.54;x<W;x+=1.65){const left=Math.max(0,x),right=Math.min(W,x+1.643);if(right>left)box((left+right)/2,.009,j*.23+d/2,right-left,.028,d,mat(palette.floor,'oak'))}}}
      else {for(let x=0;x<W;x+=.64)for(let z=0;z<H;z+=.64){const w=Math.min(.632,W-x),d=Math.min(.632,H-z);box(x+w/2,.012,z+d/2,w,.035,d,mat(palette.floor,'stone'))}}
      box(W/2,wallH/2,-.075,W+.2,wallH,.16,wall);box(-.075,wallH/2,H/2,.16,wallH,H+.2,wall);
      box(W/2,wallH+.018,-.075,W+.25,.065,.22,edge);box(-.075,wallH+.018,H/2,.22,.065,H+.2,edge);
      box(W/2,.11,.024,W,.19,.05,wood);box(.024,.11,H/2,.05,.19,H,wood);
      box(W/2,.77,.012,W,.045,.04,edge);box(.012,.77,H/2,.04,.045,H,edge);
      for(let x=.22;x<W;x+=.42){box(x,.42,.022,.014,.55,.012,edge)}for(let z=.2;z<H;z+=.42)box(.022,.42,z,.012,.55,.014,edge);
      // Thin suspended track hardware, without a ceiling that hides the room.
      if(!(D.rooms&&D.rooms.length>1))for(const z of [1.02,H*.67]){box(W/2,3.07,z,W-.7,.035,.045,metal);for(let i=1;i<W-1;i+=1.6){cylinder(i,2.97,z,.028,.17,metal);add('cyl',i,2.85,z,.063,.16,.063,mat('#323a36'),.34,0,0);add('cyl',i,2.78,z+.025,.05,.008,.05,mat('#fff0cd',null,{emissive:'#ffdda2',emissiveIntensity:.9}),.34,0,0)}}
      // Wall identity is restrained typography on a real sign panel.
      if(D.id==='artshop'){
        painting(.05,2.08,H*.65,1.03,1.18,Math.PI/2,2);panel('纸张 / PAPER',.045,1.26,H*.65,.78,.12,'#e8e2d4','#635d4d',Math.PI/2);
        // A paper sample rack, individual swatches, and a small workbench accessory tray.
        for(let i=0;i<6;i++){box(W*.83+Math.sin(i*.2)*.01,1.82-i*.035,.071+i*.018,.56,.75,.015,mat(['#d2c6ad','#c9b999','#eee5d2'][i%3]),-.035+i*.009)}
      } else if(D.id==='cafe'){
        // Recessed glazing and fine mullions above the window seating.
        box(1.9,1.98,.05,3.05,1.62,.065,metal);box(1.9,1.98,.093,2.88,1.46,.025,mat('#a7c1bf','glass'));for(let i=0;i<4;i++)box(.48+i*.945,1.98,.125,.032,1.5,.028,edge);box(1.9,1.98,.126,2.96,.026,.028,edge);box(1.9,1.15,.23,3.22,.095,.45,wood);
      }else if(D.id==='salon'){
        for(let i=0;i<3;i++){const x=1.15+i*1.65;box(x,1.85,.07,1.13,1.74,.055,metal);box(x,1.85,.104,.99,1.59,.015,mat('#aebfc0','metal'));box(x,1.02,.26,1.2,.055,.48,wood);for(let j=0;j<3;j++)bottle(x-.33+j*.13,1.05,.25,['#4a5652','#e1d3b4','#716651'][j],.8)}
      }else if(D.id==='cinema'){
        box(W/2,1.88,.09,W*.82,1.95,.07,mat('#161d23'));box(W/2,1.88,.135,W*.76,1.76,.025,mat('#aec2c7',null,{emissive:'#566c79',emissiveIntensity:.3}));panel('星 光 影 城\n即 将 开 场',W/2,1.87,.153,W*.7,1.5,'#a6b8ba','#263d46');
        for(let z=.2;z<H;z+=.43){box(.028,1.72,z,.07,2.4,.28,mat('#3e4140','fabric'))}
      }
      wallDetails(D);
      // Low studio plinth and a softly lit neutral surround replace the lawn.
      box(W/2,-.53,H/2,200,.12,200,mat(D.id==='cinema'?'#6a6965':'#d8d6cf','plaster'));
    }
    // ── 2026-11-04 四个人的家（house-data.js / house-variants.js 的布局）：每间屋的地板、带门洞的隔墙、阳台玻璃门 ──
    function homeFloors(D){
      for(const r of D.rooms){const c1=r.floor||'#d9b68c',c2=r.floor2||'#cdbba0';
        if(r.tile==='wood'||r.tile==='deck'){const pw=r.tile==='deck'?.3:.2,pl=r.tile==='deck'?2.2:1.4;for(let j=0;j*pw<r.d-.001;j++){const z=r.y+j*pw,d=Math.min(pw-.006,r.y+r.d-z);for(let x=r.x-(j%3)*pl/3;x<r.x+r.w;x+=pl){const l=Math.max(r.x,x),rr=Math.min(r.x+r.w,x+pl-.008);if(rr>l)box((l+rr)/2,.009,z+d/2,rr-l,.028,d,mat(j%4===1?c2:c1,'oak'))}}}
        else{const t=r.tile==='check'?.45:.3;for(let x=r.x;x<r.x+r.w-.001;x+=t)for(let z=r.y;z<r.y+r.d-.001;z+=t){const w=Math.min(t-.012,r.x+r.w-x),d=Math.min(t-.012,r.y+r.d-z),k=Math.round((x-r.x)/t)+Math.round((z-r.y)/t);box(x+w/2,.012,z+d/2,w,.035,d,mat(r.tile==='check'&&k%2?c2:c1,'stone'))}}}
    }
    function homeWalls(D){
      const wall=mat(D.wallColor||palette.wall,'plaster',{name:'cut'}),edge=mat(palette.trim,'plaster',{name:'cut'}),frame=mat('#5f6660','metal',{name:'cut'}),glassM=mat('#bcd3d6','glass',{name:'cut',transparent:true,opacity:.35}),wallH=3.2,th=.12;
      for(const p of D.partitions||[]){const segs=p.gap?[[p.from,p.gap[0]],[p.gap[1],p.to]]:[[p.from,p.to]];const put=(a,b,y,h,m,t)=>{const mid=(a+b)/2,len=b-a;if(len<=.01)return;if(p.ax==='x')box(p.at,y+h/2,mid,t||th,h,len,m);else box(mid,y+h/2,p.at,len,h,t||th,m)};
        for(const [a,b] of segs){if(p.glass){put(a,b,0,.12,edge,.14);put(a,b,wallH-.12,.12,edge,.14);put(a,b,.12,wallH-.24,glassM,.03);for(let u=a;u<=b+.001;u+=Math.max(.6,(b-a)/Math.max(1,Math.round((b-a)/1.1))))put(u-.03,u+.03,0,wallH,frame,.08)}else{put(a,b,0,wallH,wall);put(a,b,.0,.18,edge,th+.03)}}
        if(p.gap){put(p.gap[0],p.gap[1],2.15,wallH-2.15,p.glass?edge:wall);for(const g of p.gap)put(g-.04,g+.04,0,2.15,edge,th+.04)}}
      // 前面两边也立半截矮墙，挡住房子外面
    }
    function wallDetails(D){
      for(const item of D.wallItems||[]){
        owner='@wall:'+item.id;const mid=(item.a+item.b)/2,w=item.b-item.a,y=((item.z1||40)+(item.z2||((item.z1||40)+28)))/72,h=Math.max(.18,((item.z2||((item.z1||40)+28))-(item.z1||40))/36),wood=mat(palette.wood,'oak');
        ownerMatrix.makeRotationY(item.wall==='x0'?Math.PI/2:0);ownerMatrix.setPosition(item.wall==='x0'?.055:mid,0,item.wall==='x0'?mid:.055);
        if(item.kind==='sign'){
          box(0,2.82,0,w,.49,.045,mat(palette.accent));panel(item.text||D.name,0,2.89,.028,w*.94,.21,palette.accent,'#ede5d5');panel(palette.label,0,2.69,.03,w*.93,.095,palette.accent,'#c7c7b6');
        }else if(item.kind==='menuboard'){
          box(0,y,0,w,h,.04,wood);panel([item.title||'今日',...(item.lines||[])].join('\n'),0,y,.026,w-.06,h-.06,palette.accent,'#e9e5d7');
        }else if(item.kind==='noticeboard'){
          box(0,y,0,w,h,.035,wood);box(0,y,.023,w-.05,h-.05,.008,mat('#b5a88e','fabric'));for(let i=0;i<3;i++){const x=-w*.28+i*w*.27;box(x,y+(i%2?-.055:.05),.04,w*.23,h*.58,.008,mat('#ece7d9'),(i-1)*.045);panel(i===0?'公告':i===1?'街区消息':'NOTICE',x,y+(i%2?-.02:.07),.047,w*.21,h*.26,'#ece7d9','#66705b');sphere(x,y+h*.27,.05,.012,.012,.006,mat('#697761'))}
        }else if(item.kind==='clock'){
          const r=Math.min(.22,w*.45);add('cyl',0,y,.015,r,.035,r,mat('#7c8275','metal'),Math.PI/2);add('cyl',0,y,.038,r*.89,.009,r*.89,mat('#e8e2d2'),Math.PI/2);const date=new Date(),a=((date.getHours()%12)+date.getMinutes()/60)*Math.PI/6,b=date.getMinutes()*Math.PI/30;add('box',Math.sin(a)*r*.23,y+Math.cos(a)*r*.23,.046,.012,r*.49,.008,mat('#53604d'),0,0,-a);add('box',Math.sin(b)*r*.33,y+Math.cos(b)*r*.33,.049,.008,r*.68,.008,mat('#53604d'),0,0,-b);
        }else if(item.kind==='shelfwall'){
          const rows=item.rows||1;for(let j=0;j<rows;j++){const yy=y+j*.29;box(0,yy,.08,w,.035,.28,wood);for(let i=0;i<Math.floor(w/.18);i++)bottle(-w/2+.13+i*.18,yy+.02,.06,productColors[i%8],.9)}
        }else if(item.kind==='lockers'){
          const rows=5,cols=4;for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){const x=-w/2+(i+.5)*w/cols,yy=.15+(j+.5)*.42;box(x,yy,.045,w/cols-.015,.402,.08,mat('#b8c0b6','metal'));box(x+w/cols*.31,yy,.092,.014,.07,.015,mat('#5e6c60'));panel(String(i*rows+j+1).padStart(2,'0'),x-.07,yy+.11,.09,.1,.05,'#d5d9cb','#5b6a5c')}
        }else if(item.kind==='frames'&&D.id!=='artshop'){
          for(let i=0;i<2;i++)painting(-w*.25+i*w*.5,y,0,w*.39,h*.82,0,i+1);
        }else if(item.kind==='window'){
          box(0,y,0,w,h,.06,mat('#f4f1ea','plaster'));box(0,y,.02,w-.1,h-.1,.02,mat('#a9c9d6','glass',{emissive:'#cfe6f2',emissiveIntensity:.35}));box(0,y,.045,.04,h-.1,.03,mat('#f4f1ea'));box(0,y,.045,w-.1,.04,.03,mat('#f4f1ea'));box(0,y-h/2-.03,.09,w+.16,.05,.2,mat('#e8e2d6','stone'));
          if(item.curtain){const cm=mat(item.curtain,'fabric');for(const sx of [-1,1]){box(sx*(w/2+.06),y+.04,.12,.26,h+.3,.05,cm);for(let k=0;k<3;k++)box(sx*(w/2+.06)+(k-1)*.08,y+.04,.15,.03,h+.3,.03,cm)}rod([-w/2-.3,y+h/2+.22,.14],[w/2+.3,y+h/2+.22,.14],.015,mat('#b9a88c','metal'))}
        }else if(item.kind==='painting'||item.kind==='poster'){painting(0,y,0,w,h,0,item.kind==='poster'?3:(item.id||'').length%2+1);if(item.kind==='painting')box(0,y,-.005,w+.08,h+.08,.03,wood)
        }else if(item.kind==='frames'){for(let i=0;i<2;i++)painting(-w*.25+i*w*.5,y,0,w*.39,h*.82,0,i+1)
        }else if(item.kind==='mirror'){box(0,y,0,w,h,.04,mat('#d9d3c6'));box(0,y,.025,w-.08,h-.08,.01,mat('#dfe9ec','metal',{roughness:.04,metalness:.95}));box(0,y-h/2-.08,.12,w*.9,.035,.22,mat('#f0ede6','stone'))
        }else if(item.kind==='heater'){for(let i=0;i<Math.floor(w/.09);i++)box(-w/2+.05+i*.09,y,.06,.06,h,.07,mat('#f2f1ec','metal',{roughness:.4,metalness:.2}));box(0,y-h/2+.04,.06,w,.05,.05,mat('#e6e4de','metal'))
        }else if(item.kind==='utensils'){rod([-w/2,y+h*.3,.05],[w/2,y+h*.3,.05],.012,mat('#9aa09a','metal'));for(let i=0;i<5;i++){const x=-w/2+.15+i*(w-.3)/4;rod([x,y+h*.3,.05],[x,y-h*.15,.05],.006,mat('#9aa09a','metal'));if(i%2)cylinder(x,y-h*.25,.06,.09,.02,mat('#3b3f42','metal'));else box(x,y-h*.2,.05,.06,.18,.01,mat('#c9a77c','oak'))}
        }else if(item.kind==='hood'){box(0,y,0+.25,w,.22,.5,mat('#c9cdcc','metal'));box(0,y+.11+(h-.22)/2,.12,w*.36,h-.22,.24,mat('#c9cdcc','metal'));box(0,y-.12,.3,w*.9,.02,.42,mat('#4a4e50'))
        }else if(item.kind==='lights'){rod([-w/2,y,.06],[w/2,y,.06],.006,mat('#3e3a33'));for(let i=0;i<Math.floor(w/.16);i++)sphere(-w/2+.08+i*.16,y-.04-(i%2)*.03,.07,.025,.025,.025,mat(['#ffe39a','#ffc4b0','#d9f0ff'][i%3],null,{emissive:['#ffd36a','#ff9e86','#bfe6ff'][i%3],emissiveIntensity:1.2}))
        }else if(item.kind==='shelf'){box(0,y,.12,w,.035,.24,wood);for(let i=0;i<Math.floor(w/.14);i++)i%3===2?plant(-w/2+.1+i*.14,y+.02,.12,.28):box(-w/2+.08+i*.14,y+.13,.12,.05,.22+noise(i)*.06,.17,mat(productColors[i%8]))
        }else if(item.kind==='bigwindow'&&D.id!=='cafe'){
          box(0,y,0,w,h,.045,mat('#6b766b','metal'));box(0,y,.03,w-.07,h-.07,.02,mat('#abc3bb','glass'));for(let i=1;i<4;i++)box(-w/2+i*w/4,y,.05,.023,h,.025,mat(palette.trim));box(0,y-h/2,.15,w+.1,.07,.33,wood);
        }
      }
      owner=null;ownerMatrix.identity();
    }
    function goods(type,w,d,h,seed){
      const rows=Math.max(1,Math.floor(h/.49)),shelfSpace=(h-.12)/rows;
      for(let row=0;row<rows;row++){
        const y=.13+row*shelfSpace;
        if(type==='paint'){
          const count=Math.floor((w-.13)/.105);for(let i=0;i<count;i++){const x=-w/2+.115+i*.105,c=productColors[(i+row*3)%productColors.length];
            box(x,y+.104,d*.18,.057,.16,.042,mat('#e6e3da','metal'));box(x,y+.063,d*.18+.024,.057,.052,.006,mat(c));box(x,y+.186,d*.18,.043,.024,.035,mat('#3b403c'));box(x,y+.015,d*.18,.064,.014,.046,mat('#acaea6','metal'));box(x,y+.13,d*.18+.025,.032,.018,.004,mat('#73786b'));
          }
          if(row===0)for(let i=0;i<4;i++){const x=-w*.3+i*w*.18;cylinder(x,y+.07,-d*.23,.043,.14,mat('#c4ac81'));for(let j=0;j<5;j++)rod([x+(j-2)*.012,y+.1,-d*.23],[x+(j-2)*.023,y+.35+noise(j)*.07,-d*.23],.006,mat(j%2?'#574e35':'#b9a17d'))}
        }else if(type==='brushes'){
          for(let i=0;i<Math.floor(w/.23);i++){const x=-w/2+.15+i*.23;cylinder(x,y+.06,0,.056,.12,mat('#b9ad90','metal'));for(let j=0;j<7;j++){const xx=x+(j-3)*.012,yy=y+.25+noise(i*7+j)*.12;rod([xx,y+.07,0],[xx+(j-3)*.006,yy,0],.005,mat(j%2?'#967445':'#514635'));box(xx+(j-3)*.006,yy+.019,0,.014,.04,.012,mat('#b7b6a4','metal'));box(xx+(j-3)*.006,yy+.048,0,.014,.022,.012,mat('#5e5137'))}}
        }else if(type==='books'){
          let x=-w/2+.085;for(let i=0;x<w/2-.08&&i<40;i++){const bw=.045+noise(i+row*22+seed)*.04,bh=Math.min(shelfSpace-.07,.24+noise(i+seed)*.17),c=productColors[(i+row*2)%8];box(x+bw/2,y+bh/2,0,bw,bh,d*.72,mat(c));box(x+bw/2,y+bh*.78,d*.365,bw*.55,.007,.004,mat('#d8cdb6'));box(x+bw/2,y+bh*.71,d*.365,bw*.5,.004,.004,mat('#c6b99e'));box(x+bw/2,y+.026,d*.365,bw*.65,.008,.004,mat('#d8cdb6'));x+=bw+.012}
        }else if(type==='parcels'){
          const count=Math.floor(w/.38);for(let i=0;i<count;i++){const x=-w/2+.23+i*.38,bh=Math.min(shelfSpace-.08,.21+noise(i+row)*.13);box(x,y+bh/2,0,.3,bh,d*.79,mat(i%2?'#aa8560':'#c1a278','plaster'));box(x,y+bh/2,d*.4,.095,bh,.003,mat('#d1bc94'));panel('运单',x+.07,y+bh*.63,d*.407,.09,.05,'#e4e0d2','#494e49')}
        }else if(type==='bread'){
          for(let i=0;i<Math.floor(w/.27);i++)pastry(-w/2+.18+i*.27,y+.045,.015,i+row);
        }else{
          for(let i=0;i<Math.floor(w/.15);i++){const x=-w/2+.12+i*.15,c=type==='medicine'?['#dadbca','#b1bdb6','#d2c3b6'][i%3]:productColors[(i+row)%8];
            if(type==='jars'||type==='bottles')bottle(x,y,.02,c,1.1);else{box(x,y+.12,0,.108,.235,d*.57,mat(c));box(x,y+.12,d*.29,.084,.077,.003,mat('#e4e1d5'));box(x,y+.124,d*.298,.047,.012,.003,mat(palette.accent))}
          }
        }
      }
    }
    function shelf(f,w,d,h){
      const wood=mat(palette.wood,'oak'),frame=mat(['store','station','pharmacy','supermarket'].includes(current.id)?'#858b83':palette.wood,['store','station','supermarket'].includes(current.id)?'metal':'oak');
      box(0,h/2,-d/2+.019,w,h,.036,mat(palette.trim,'oak'));for(const x of [-w/2+.025,w/2-.025]){box(x,h/2,0,.05,h,d,frame);for(let j=0;j<5;j++)sphere(x,h*.15+j*h*.17,d/2+.002,.008,.008,.003,mat('#726c5c','metal'))}
      const rows=Math.max(1,Math.floor(h/.49));for(let i=0;i<=rows;i++){const y=.095+i*(h-.12)/rows;box(0,y,0,w,.036,d,wood);box(0,y-.009,d/2+.006,w,.028,.018,frame);if(i<rows){panel(f.goods==='paint'?'COLOUR / '+String(i+1).padStart(2,'0'):f.goods==='books'?'LITERATURE / '+String(i+1).padStart(2,'0'):'精选 / '+String(i+1).padStart(2,'0'),0,y-.012,d/2+.019,Math.min(.7,w*.5),.027,'#ded7c4','#5c6254')}}
      box(0,.035,0,w-.08,.07,d-.07,frame);goods(current.id==='pharmacy'?'medicine':f.name.includes('画笔')?'brushes':f.goods||'books',w,d,h,f.id.charCodeAt(0));
    }
    function register(w,d,h,props){
      const wood=mat(palette.wood,'oak'),stone=mat('#e6e1d5','stone'),metal=mat('#858a83','metal');box(0,h*.46,0,w-.04,h*.92,d-.04,wood);box(0,h,0,w+.07,.065,d+.07,stone);
      for(let i=0;i<Math.max(2,Math.floor(w/.58));i++){const x=-w/2+.3+i*.58;box(x,h*.47,d/2+.006,.008,h*.75,.007,mat('#655b4b'));box(x+.17,h*.68,d/2+.022,.11,.014,.027,metal)}
      box(w*.22,h+.02,0,.29,.035,.24,mat('#3b4441'));rod([w*.22,h+.03,0],[w*.22,h+.21,-.035],.025,metal);add('box',w*.22,h+.23,-.01,.31,.22,.035,mat('#333c3b'),-.22,0,0);panel('收银 / READY',w*.22,h+.23,.013,.25,.12,'#223e3b','#c0d0ba');box(w*.33,h+.065,d*.25,.17,.06,.12,mat('#373e3a'));
      if(props==='sample'){box(-w*.25,h+.041,d*.06,.43,.015,.3,mat('#f0ece2'));for(let i=0;i<6;i++){box(-w*.39+i*.055,h+.051,d*.08,.014,.006,.18,mat(productColors[i]),-.18)}cylinder(-w*.38,h+.13,-d*.2,.055,.18,metal);for(let i=0;i<5;i++)rod([-w*.38,h+.15,-d*.2],[-w*.38+(i-2)*.024,h+.4-noise(i)*.08,-d*.2],.006,mat('#b9a17d'))}
      if(props==='books'){for(let i=0;i<4;i++)box(-w*.28+i*.015,h+.025+i*.035,0,.36,.032,.25,mat(productColors[i]))}
      if(props==='scanner'||props==='oden'){box(-w*.27,h+.08,0,.42,.16,.37,metal);for(let i=0;i<4;i++)cylinder(-w*.37+i*.067,h+.168,0,.028,.012,mat('#6c5a3c'))}
      box(-w*.02,h+.009,d*.28,.13,.005,.2,mat('#eeeadf'));
    }
    function pastry(x,y,z,i){
      const crust=mat(['#b17c3f','#c19254','#bb8b4b'][i%3]);sphere(x,y+.04,z,.11,.065,.08,crust);for(let j=0;j<3;j++)add('box',x-.045+j*.04,y+.098,z,.008,.008,.09,mat('#d9b97b'),0,-.38,0);
    }
    function coffeeBar(w,d,h,kind){
      register(w,d,h);const metal=mat('#adb1a8','metal'),black=mat('#343b37');
      if(kind==='cafebar'){
        box(-w*.16,h+.21,-d*.08,.83,.4,.44,metal);box(-w*.16,h+.43,-d*.08,.86,.035,.47,black);box(-w*.16,h+.12,d*.17,.78,.025,.19,black);
        for(let i=0;i<2;i++){const x=-w*.32+i*.3;add('torus',x,h+.29,d*.15,.04,.04,.04,black);rod([x,h+.2,d*.15],[x+.09,h+.18,d*.3],.014,black);cup(x,h+.13,d*.2,.041);cylinder(x,h+.49,-d*.16,.04,.09,mat('#ebe8dd'))}
        rod([-w*.44,h+.35,d*.14],[-w*.44,h+.14,d*.3],.009,metal);box(w*.06,h+.13,-d*.08,.22,.25,.25,black);add('pot',w*.06,h+.36,-d*.08,.1,.23,.1,mat('#aaafa2','glass'));cylinder(w*.06,h+.49,-d*.08,.106,.02,black);
      }else if(kind==='teabar'){
        box(-w*.22,h+.2,0,.3,.4,.37,metal);cylinder(-w*.22,h+.29,0,.11,.19,black);box(-w*.22,h+.43,.03,.37,.04,.41,metal);for(let i=0;i<5;i++)bottle(w*.05+i*.13,h+.04,-d*.22,productColors[i],.9);
        for(let i=0;i<3;i++)cylinder(-w*.02+i*.15,h+.12,d*.2,.045,.2,mat('#decfaf'));
      }else{
        for(let i=0;i<3;i++){const x=-w*.34+i*.55;cylinder(x,h+.03,0,.18,.035,black);cylinder(x,h+.16,0,.16,.24,metal);add('torus',x,h+.285,0,.15,.15,.15,metal,Math.PI/2,0,0);cylinder(x,h+.29,0,.145,.01,mat('#ad9c74'))}
        for(let i=0;i<3;i++)bottle(w*.22+i*.12,h+.04,-d*.2,['#6e5235','#493c2c','#9e6c35'][i],.8);
      }
      // Fluted front joinery is actual geometry rather than a flat rectangle.
      for(let x=-w/2+.035;x<w/2;x+=.075)box(x,h*.46,d/2+.03,.02,h*.83,.024,mat(palette.wood,'oak'));
    }
    function chair(w,d,h,kind){
      const wood=mat(palette.wood,'oak'),metal=mat('#555c57','metal'),seat=mat(kind==='salonchair'?'#454b44':palette.accent,'fabric');
      const salon=kind==='salonchair';
      if(salon){cylinder(0,.045,0,.29,.055,metal);cylinder(0,h*.45,0,.055,h*.8,metal);box(0,h,0,w*.9,.14,d*.86,seat);box(0,h+.35,-d*.39,w*.9,.66,.14,seat);for(const x of [-w*.5,w*.5]){box(x,h+.25,0,.08,.055,d*.75,wood);rod([x,h,.1],[x,h+.25,.1],.017,metal)}rod([0,.23,d*.25],[0,.16,d*.75],.022,metal);box(0,.16,d*.71,w*.65,.03,.18,metal);return}
      box(0,h,0,w,.065,d,kind==='stool'?wood:seat);
      for(const x of [-w*.37,w*.37])for(const z of [-d*.34,d*.34])rod([x,h-.02,z],[x*1.13,.015,z*1.13],.023,wood);
      if(kind!=='stool'){for(const x of [-w*.43,w*.43])rod([x,h*.7,-d*.38],[x,h+.51,-d*.48],.02,wood);box(0,h+.39,-d*.46,w,.19,.04,wood)}
      if(kind==='stool')for(const z of [-d*.34,d*.34])rod([-w*.37,h*.38,z],[w*.37,h*.38,z],.012,wood);
    }
    function furniture(f){
      // 精细版：家里的每件家具、店里通用的几样（椅子、沙发、绿植、地毯、灯、猫）交给 kit 画；朝向按靠哪面墙自动定
      if(kit&&kit.furniture[f.kind]&&(isHome(current)||kit.shop.has(f.kind))){const o=kit.place(f,current);owner=f.id;ownerMatrix.makeRotationY(o.yaw);ownerMatrix.setPosition(f.x+f.w/2,0,f.y+f.d/2);try{kit.furniture[f.kind](f,o.w,o.d,Math.max(.035,(f.h||24)/32),o)}catch(e){console.warn('[精细家具]',f.kind,e)}owner=null;ownerMatrix.identity();return}
      owner=f.id;ownerMatrix.makeRotationY(f.rot?Math.PI/2:0);ownerMatrix.setPosition(f.x+f.w/2,0,f.y+f.d/2);let w=f.rot?f.d:f.w,d=f.rot?f.w:f.d,h=Math.max(.035,(f.h||24)/32);const wood=mat(palette.wood,'oak'),metal=mat('#8b9088','metal'),cloth=mat(f.color||palette.accent,'fabric');
      switch(f.kind){
        case 'shelfunit':shelf(f,w,d,h);break;
        case 'cashier':register(w,d,h,f.props);break;
        case 'cafebar':case 'teabar':case 'noodlebar':coffeeBar(w,d,h,f.kind);break;
        case 'chair':case 'stool':case 'salonchair':chair(w,d,h,f.kind);break;
        case 'table':case 'longtable':case 'roundtable':
          if(f.kind==='roundtable'){cylinder(0,h,0,w*.5,.055,mat(palette.trim,'stone'));cylinder(0,h/2,0,.034,h,metal);cylinder(0,.03,0,w*.29,.045,metal)}else{box(0,h,0,w,.06,d,wood);for(const x of [-w*.42,w*.42])for(const z of [-d*.37,d*.37])box(x,h/2,z,.045,h,.045,metal)}
          if(current.id==='cafe'){cup(0,h+.03,0,.045);box(w*.17,h+.034,-d*.18,.16,.016,.21,mat('#d8cfb7'))}else if(current.id==='library'){box(0,h+.038,0,.32,.015,.23,mat('#ede4ce'));rod([w*.3,h+.03,0],[w*.3,h+.43,0],.012,metal);add('cone',w*.3,h+.42,0,.1,.13,.1,cloth)}else if(current.id==='noodle'){cylinder(0,h+.07,0,.105,.1,mat('#e8e2d5'));cylinder(0,h+.124,0,.09,.005,mat('#a39165'));rod([-.1,h+.13,-.06],[.12,h+.13,.08],.004,wood)}break;
        case 'bench':case 'sofa':
          box(0,h,0,w,.12,d,f.kind==='sofa'?cloth:wood);for(const x of [-w*.4,w*.4])for(const z of [-d*.3,d*.3])box(x,h/2,z,.04,h,.04,metal);box(0,h+.29,-d*.4,w,.45,.1,f.kind==='sofa'?cloth:wood);if(f.kind==='sofa'){for(const x of [-w/2,w/2])box(x,h+.15,0,.14,.3,d,cloth)}break;
        case 'rug':box(0,.045,0,w,.016,d,mat(palette.accent,'fabric'));for(const x of [-w*.47,w*.47])box(x,.054,0,.018,.002,d*.94,mat('#b4b09d','fabric'));break;
        case 'bigplant':case 'flowers':plant(0,0,0,f.kind==='flowers'?.6:Math.min(1.2,Math.max(.8,w*1.7)),f.kind==='flowers');break;
        case 'flowerbuckets':for(let i=0;i<3;i++)plant(-w*.3+i*w*.3,0,0,.62,true);break;
        case 'easel':{
          const height=Math.min(2.02,h);rod([-w*.47,.015,d*.35],[-w*.07,height,-d*.15],.023,wood);rod([w*.47,.015,d*.35],[w*.07,height,-d*.15],.023,wood);rod([0,height*.8,-d*.16],[0,.015,-d*.6],.025,wood);box(0,height*.38,d*.12,w*.95,.045,.15,wood);painting(0,height*.64,d*.05,w*.86,height*.53,0,f.id==='e1'?1:2);box(0,height*.94,d*.015,.12,.045,.07,wood);break}
        case 'paperrolls':
          add('pot',0,.14,0,w*.45,.28,w*.45,metal);for(let i=0;i<8;i++){const a=i*2.4,r=.04+i*.012,hh=.65+noise(i)*.28,x=Math.cos(a)*r,z=Math.sin(a)*r;cylinder(x,.2+hh/2,z,.033,hh,mat(i%2?'#e7dcc3':'#d2c5aa'));cylinder(x,.2+hh,z,.021,.005,mat('#8d806b'))}break;
        case 'bookpile':for(let i=0;i<9;i++){box(Math.sin(i)*.015,.03+i*.045,0,w*.75,.039,d*.76,mat(productColors[i%8]),Math.sin(i*.4)*.1);box(.003,.03+i*.045,d*.385,w*.65,.025,.003,mat('#d4cbb5'))}break;
        case 'bed':{const fr=mat(f.color&&f.color!=='#f6f2ec'?f.color:'#c9a47c','oak');box(0,.15,0,w,.3,d,fr);box(0,.42,0,w-.06,.24,d-.08,mat('#f6f2ec','fabric'));box(0,.57,d*.1,w-.02,.08,d*.66,mat(palette.accent==='#435a52'?'#e7b8b5':palette.accent,'fabric'));for(const sx of [-w*.22,w*.22])box(sx,.6,-d*.36,w*.36,.12,d*.18,mat('#fbf8f2','fabric'));box(0,.55,-d/2+.05,w,1.1,.1,fr);break}
        case 'nightstand':{const m0=mat(f.color||palette.wood,'oak');box(0,h/2,0,w,h,d,m0);box(0,h*.55,d/2+.005,w*.8,.012,.01,mat('#7a6a55'));sphere(0,h*.7,d/2+.02,.018,.018,.018,mat('#b9a88c','metal'));cylinder(-w*.15,h+.02,0,.06,.04,mat('#e9e3d6'));add('cone',-w*.15,h+.26,0,.11,.16,.11,mat('#f3e7cf',null,{emissive:'#f1d9a6',emissiveIntensity:.4}));rod([-w*.15,h+.04,0],[-w*.15,h+.2,0],.008,metal);break}
        case 'desk':{const m0=mat(f.color||palette.wood,'oak');box(0,h,0,w,.05,d,m0);for(const x of [-w*.46,w*.46])box(x,h/2,0,.05,h,d*.9,m0);box(w*.28,h*.55,0,w*.36,h*.5,d*.85,m0);box(-w*.1,h+.22,-d*.3,.5,.32,.03,mat('#25292c','metal'));box(-w*.1,h+.22,-d*.28,.46,.28,.01,mat('#5d7990',null,{emissive:'#8fb3d0',emissiveIntensity:.5}));box(-w*.1,h+.03,-d*.3,.1,.06,.08,mat('#3a3e40','metal'));box(-w*.1,h+.03,d*.05,.42,.015,.14,mat('#e9e7e2'));for(let i=0;i<4;i++)box(w*.33,h+.03+i*.03,-d*.2,.22,.025,.3,mat(productColors[i]));break}
        case 'shelf':case 'lowshelf':case 'cabinet':{const m0=mat(f.color||palette.wood,'oak'),rows=Math.max(1,Math.round(h/.45));box(0,h/2,-d*.45,w,h,.03,m0);for(const x of [-w/2+.02,w/2-.02])box(x,h/2,0,.04,h,d,m0);for(let r=0;r<=rows;r++)box(0,r*h/rows,0,w,.035,d,m0);if(f.kind==='cabinet'){box(0,h/2,d/2,w-.02,h-.04,.025,m0);rod([w*.1,h*.5,d/2+.03],[w*.1,h*.6,d/2+.03],.01,metal)}else for(let r=0;r<rows;r++){let x=-w/2+.06;while(x<w/2-.08){const bw=.035+noise(x*13+r)*.04;box(x+bw/2,r*h/rows+.035+h/rows*.35,0,bw,h/rows*(.55+noise(x*7+r)*.25),d*.7,mat(productColors[Math.floor(noise(x*5+r)*8)]));x+=bw+.006}}break}
        case 'pothos':case 'succulent':plant(0,0,0,f.kind==='succulent'?.32:.5,false);break;
        case 'roundrug':cylinder(0,.045,0,w*.5,.016,mat(f.color||palette.accent,'fabric'));break;
        case 'beanbag':sphere(0,.26,0,w*.48,.28,d*.48,mat(f.color||palette.accent,'fabric'));break;
        case 'cushion':box(0,.1,0,w,.2,d,mat(f.color||palette.accent,'fabric'));break;
        case 'toilet':{const c=mat('#f6f6f2',null,{roughness:.2});box(0,.2,d*.1,w*.62,.4,d*.62,c);sphere(0,.4,d*.12,w*.32,.04,d*.3,c);box(0,.55,-d*.36,w*.8,.5,d*.26,c);break}
        case 'tub':{const c=mat('#f6f6f2',null,{roughness:.2});box(0,.28,0,w,.56,d,c);box(0,.5,0,w-.14,.1,d-.14,mat('#cfe4ea','glass',{transparent:true,opacity:.7}));rod([w*.38,.56,-d*.4],[w*.38,.8,-d*.4],.015,metal);break}
        case 'basin':{box(0,h*.45,0,w,h*.9,d,mat(f.color||'#e8e3da','oak'));box(0,h,0,w+.02,.05,d+.02,mat('#f4f3ef','stone'));sphere(0,h+.02,0,w*.3,.04,d*.3,mat('#dfe3e3','metal'));rod([0,h,-d*.3],[0,h+.22,-d*.3],.012,metal);break}
        case 'counter':{const m0=mat(f.color||'#e9e4da','oak');box(0,h*.47,0,w,h*.94,d,m0);box(0,h,0,w+.03,.05,d+.03,mat('#d9d6cc','stone'));for(let x=-w/2+.3;x<w/2;x+=.6)box(x,h*.47,d/2+.005,.56,h*.85,.012,m0);cylinder(-w*.25,h+.03,0,.12,.02,mat('#2e3133','metal'));cylinder(-w*.25+.3,h+.03,0,.1,.02,mat('#2e3133','metal'));cylinder(w*.2,h+.08,0,.09,.12,mat('#c8ccc9','metal'));box(w*.36,h+.03,0,.3,.04,.22,mat('#c9a77c','oak'));break}
        case 'fridge':{const m0=mat(f.color||'#eef0ee',null,{roughness:.3});box(0,h/2,0,w,h,d,m0);box(0,h*.62,d/2+.005,w-.02,.01,.01,mat('#c6cac8'));rod([w*.38,h*.7,d/2+.03],[w*.38,h*.9,d/2+.03],.012,metal);rod([w*.38,h*.3,d/2+.03],[w*.38,h*.55,d/2+.03],.012,metal);box(-w*.15,h*.8,d/2+.01,.1,.12,.005,mat('#f2b45c'));break}
        case 'rattan':{const r=mat(f.color||'#b8956a','fabric');sphere(0,h*.75,-d*.05,w*.5,h*.55,d*.48,r);box(0,h*.45,d*.05,w*.8,.12,d*.7,mat('#efe6d6','fabric'));cylinder(0,h*.2,0,.04,h*.4,r);cylinder(0,.02,0,w*.35,.03,r);break}
        case 'clothesline':{for(const x of [-w/2,w/2])rod([x,0,0],[x,1.75,0],.02,metal);rod([-w/2,1.7,0],[w/2,1.7,0],.01,metal);for(let i=0;i<4;i++){const x=-w/2+.35+i*(w-.7)/3;box(x,1.38,0,.36,.6,.015,mat(['#f2c4c0','#cfe0f1','#f4f1ea','#e8d6a8'][i],'fabric'))}break}
        case 'lamp':cylinder(0,.025,0,.17,.04,metal);cylinder(0,h*.46,0,.015,h*.91,metal);add('cone',0,h*.91,0,.23,.28,.23,mat('#ded3b9'));cylinder(0,h*.85,0,.1,.015,mat('#ffdf9d',null,{emissive:'#e9cb83',emissiveIntensity:.55}));break;
        case 'pendant':{const top=Math.min(3.05,(f.top||116)/36);cylinder(0,(top+h*.7)/2,0,.009,Math.max(.05,top-h*.7),metal);add('cone',0,h*.7,0,.18,.18,.18,mat(palette.accent,'metal'));cylinder(0,h*.7-.085,0,.13,.01,mat('#f4dfa9',null,{emissive:'#edc78f',emissiveIntensity:.6}));break}
        case 'cooler':
          box(0,h/2,-d*.47,w,h,.045,mat('#d3d5cb','metal'));for(const x of [-w*.48,w*.48])box(x,h/2,0,.045,h,d,mat('#bfc3ba','metal'));for(const yy of [.04,h-.04])box(0,yy,0,w,.08,d,metal);
          goods('bottles',w*.9,d*.77,h*.9,4);for(let yy=.1;yy<h-.2;yy+=.48){box(0,yy,0,w*.91,.025,d*.86,mat('#b4c8bf','glass'));panel('冷藏 / FRESH',0,yy-.018,d*.45,w*.65,.033,'#dbdfce','#54685b')}
          for(const x of [-w*.46,w*.46])box(x,h*.51,d*.51,.025,h*.88,.035,metal);for(const yy of [.12,h*.91])box(0,yy,d*.51,w*.93,.025,.035,metal);box(0,h*.51,d*.5,w*.88,h*.77,.007,mat('#b9d4cc','glass',{transparent:true,opacity:.12}));box(w*.3,h*.49,d*.56,.022,.32,.035,metal);box(0,h*.94,d*.51,w*.9,.025,.02,mat('#f2f3db',null,{emissive:'#d8e6d2',emissiveIntensity:.5}));break;
        case 'crate':
          for(let i=0;i<4;i++){box(0,.055+i*.067,-d/2,w,.045,.035,wood);box(0,.055+i*.067,d/2,w,.045,.035,wood);for(const x of [-w/2,w/2])box(x,.055+i*.067,0,.035,.045,d,wood)}box(0,.02,0,w,.03,d,wood);if(f.goods==='parcel'){box(0,.42,0,w*.8,.33,d*.8,mat('#b4936b'));box(0,.42,d*.405,.08,.3,.004,mat('#d2b992'))}else for(let i=0;i<12;i++)sphere((noise(i)-.5)*w*.7,.29+noise(i+1)*.08,(noise(i+2)-.5)*d*.7,.065,.065,.065,mat(f.goods==='fruit'?'#b98b3d':'#66804b'));break;
        case 'stall':
          register(w,d,h);for(let j=0;j<3;j++){const x=-w*.32+j*w*.32;box(x,h+.055,0,w*.29,.08,d*.81,wood);for(let i=0;i<9;i++)sphere(x+(noise(i)-.5)*w*.22,h+.14+noise(i+3)*.04,(noise(i+1)-.5)*d*.65,.07,.06,.07,mat(f.goods==='fruit'?'#b4823e':f.goods==='meat'?'#b68170':f.goods==='tofu'?'#dbd0ae':'#6d7d50'))}break;
        case 'fishtank':
          box(0,h*.23,0,w,h*.46,d,wood);box(0,h*.71,0,w*.96,h*.51,d*.95,mat('#7eaaa4','glass', {transparent:true,opacity:.57}));for(const x of [-w/2,w/2])box(x,h*.7,0,.025,h*.6,d,metal);box(0,h,0,w,.04,d,metal);for(let i=0;i<4;i++)sphere((i-1.5)*w*.18,h*.71,0,.11,.045,.035,mat('#a1a297'));break;
        case 'cakecase':
          box(0,h*.3,0,w,h*.6,d,wood);for(let j=0;j<2;j++){box(0,h*.5+j*.3,0,w*.92,.025,d*.9,metal);for(let i=0;i<Math.floor(w/.28);i++)pastry(-w*.43+i*.28,h*.52+j*.3,0,i)}for(const x of [-w*.48,w*.48])box(x,h*.76,0,.02,h*.58,d,metal);box(0,h*1.07,0,w,.02,d,metal);box(0,h*.8,d*.49,w,h*.53,.009,mat('#b9d4cc','glass',{transparent:true,opacity:.2}));break;
        case 'washer':
          box(0,h/2,0,w,h,d,mat('#d5d8d0','metal'));box(0,h*.87,d*.503,w*.85,h*.13,.018,mat('#767f78','metal'));add('torus',0,h*.46,d*.52,w*.32,w*.32,w*.32,metal);cylinder(0,h*.46,d*.52,w*.26,.04,metal);add('cyl',0,h*.46,d*.53,w*.26,.035,w*.26,mat('#263e3b','glass'),Math.PI/2,0,0);panel('40°  /  WASH',0,h*.87,d*.517,w*.62,h*.09,'#394a44','#dce6cf');break;
        case 'sink':
          box(0,h*.45,0,w,h*.9,d,wood);box(0,h,0,w+.03,.06,d+.03,mat('#d5d2c4','stone'));sphere(0,h+.025,0,w*.33,.035,d*.32,mat('#727d73','metal'));rod([0,h,-d*.28],[0,h+.28,-d*.28],.015,metal);rod([0,h+.28,-d*.28],[0,h+.28,-d*.05],.015,metal);break;
        case 'seatrow':{const count=Math.max(2,Math.round(w/.7));for(let i=0;i<count;i++){const x=-w/2+(i+.5)*w/count;box(x,.38,0,w/count*.79,.16,d*.69,cloth);box(x,.76,-d*.32,w/count*.8,.67,.17,cloth);for(const xx of [-.28,.28]){box(x+xx,.62,0,.075,.045,d*.75,mat('#4a4943'));cylinder(x+xx,.649,d*.22,.035,.008,mat('#1f2726'))}box(x,.17,0,.035,.29,.3,metal)}break}
        case 'popcorn':box(0,.12,0,w*.7,.24,d*.7,mat('#ad8e6d'));for(let i=0;i<12;i++)sphere((noise(i)-.5)*w*.6,.26+noise(i+1)*.035,(noise(i+2)-.5)*d*.6,.027,.024,.03,mat('#e7d7ac'));break;
        case 'cat':sphere(0,.16,0,.2,.13,.13,mat('#ad8860','fabric'));sphere(.15,.2,.04,.075,.07,.065,mat('#ad8860','fabric'));break;
        default:box(0,h/2,0,w,h,d,wood);
      }
      owner=null;ownerMatrix.identity();
    }
    const movingCanvas=document.createElement('canvas');movingCanvas.className='real-interior-motion';movingCanvas.setAttribute('aria-hidden','true');canvas.after(movingCanvas);
    const movingRenderer=new T.WebGLRenderer({canvas:movingCanvas,antialias:true,alpha:true,powerPreference:'low-power',preserveDrawingBuffer:/[?&]still=1/.test(location.search)});movingRenderer.setPixelRatio(renderer.getPixelRatio());movingRenderer.outputColorSpace=T.SRGBColorSpace;movingRenderer.toneMapping=T.ACESFilmicToneMapping;movingRenderer.toneMappingExposure=1.12;movingRenderer.setClearColor(0,0);
    const movingScene=new T.Scene(),depthMaterial=new T.MeshBasicMaterial({colorWrite:false}),actorModels=new Map(),actorTextures=new Map();let depthMesh=null,movingFrames=0,hero=null,lastHeroSignature='',lastNPCSignature='';
    const heroLabel=document.createElement('button');heroLabel.className='real-interior-person';heroLabel.type='button';heroLabel.hidden=true;stage.appendChild(heroLabel);heroLabel.addEventListener('click',e=>options.onHero?.(e));
    function depthMasks(){
      if(depthMesh){depthMesh.removeFromParent();depthMesh.dispose()}
      const list=current.furniture.filter(f=>!f.hidden&&!['pendant','rug','flowers','cat','lamp','bigplant','flowerbuckets'].includes(f.kind));
      depthMesh=new T.InstancedMesh(geo('box'),depthMaterial,Math.max(1,list.length));depthMesh.renderOrder=-10;
      list.forEach((f,i)=>{temp.position.set(f.x+f.w/2,(f.h||20)/64,f.y+f.d/2);temp.scale.set(f.w*.92,(f.h||20)/32,f.d*.9);temp.rotation.set(0,0,0);temp.updateMatrix();depthMesh.setMatrixAt(i,temp.matrix)});if(!list.length){temp.scale.set(0,0,0);temp.updateMatrix();depthMesh.setMatrixAt(0,temp.matrix)}depthMesh.computeBoundingSphere();movingScene.add(depthMesh);
    }
    function actor(key,data){
      let model=actorModels.get(key);if(!model){const sprite=new T.Sprite(new T.SpriteMaterial({transparent:true,alphaTest:.04}));sprite.center.set(.5,0);sprite.visible=false;sprite.userData.actor=key;movingScene.add(sprite);model={sprite,url:'',data:null};actorModels.set(key,model)}model.data=data;
      if(!data||data.visible===false){model.sprite.visible=false;return}
      const seated=data.on&&current.furniture.find(f=>f.id===data.on&&!f.hidden);const height=seated?1.43:1.69;model.sprite.position.set(data.x,seated?Math.max(0,seated.h/32-.52):.025,data.y+.06);model.sprite.visible=true;
      const url=data.url||('assets/workspace-characters/'+data.rig+'/'+(data.pose||'17-hands-back')+'.webp');const cacheKey=url+(seated?':seated':'');
      if(model.url!==cacheKey){model.url=cacheKey;let entry=actorTextures.get(cacheKey);if(!entry){entry={texture:null,ratio:.65};actorTextures.set(cacheKey,entry);const img=new Image();img.onload=()=>{if(disposed)return;let source=img;
            if(seated&&data.mask){const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext('2d');g.drawImage(img,0,0);for(const r of data.mask)g.clearRect(r[0]*c.width,r[1]*c.height,(r[2]-r[0])*c.width,(r[3]-r[1])*c.height);source=c}
            entry.ratio=img.naturalWidth/img.naturalHeight;entry.texture=new T.Texture(source);entry.texture.colorSpace=T.SRGBColorSpace;entry.texture.needsUpdate=true;for(const m of actorModels.values())if(m.url===cacheKey){m.sprite.material.map=entry.texture;m.sprite.material.needsUpdate=true;m.sprite.visible=true;m.sprite.scale.set(entry.ratio*(m.data?.on?1.43:1.69),m.data?.on?1.43:1.69,1)}schedule(false)};img.onerror=()=>{if(disposed)return;if(!url.endsWith('/17-hands-back.webp')){img.src='assets/workspace-characters/'+(data.rig||'deepseek')+'/17-hands-back.webp'}else model.sprite.visible=false};img.src=url}
        if(entry.texture){model.sprite.material.map=entry.texture;model.sprite.material.needsUpdate=true}else model.sprite.visible=false;
      }
      const entry=actorTextures.get(cacheKey);if(entry?.texture)model.sprite.scale.set(entry.ratio*height,height,1);
    }
    function npc(n,i){
      const key='npc:'+JSON.stringify(n.look||{})+n.who;let textureEntry=actorTextures.get(key);
      if(!textureEntry){const c=document.createElement('canvas');c.width=192;c.height=448;const g=c.getContext('2d'),look=n.look||{};g.shadowColor='#242b2926';g.shadowBlur=4;
        // Restrained, naturally proportioned silhouettes keep staff legible at shop scale.
        g.fillStyle=look.bottom||'#484f48';g.fillRect(67,285,23,128);g.fillRect(100,285,23,128);g.fillStyle='#343b35';g.beginPath();g.ellipse(77,419,19,9,0,0,7);g.ellipse(112,419,19,9,0,0,7);g.fill();
        g.fillStyle=look.top||'#c4bba5';g.beginPath();g.moveTo(67,122);g.quadraticCurveTo(45,135,48,205);g.lineTo(60,286);g.lineTo(131,286);g.lineTo(143,201);g.quadraticCurveTo(144,136,119,122);g.fill();
        if(look.apron){g.fillStyle=look.apron;g.fillRect(71,152,49,141);g.strokeStyle='#d9d1bd';g.lineWidth=4;g.strokeRect(80,230,31,23)}
        g.fillStyle='#ccb69e';g.fillRect(61,201,13,75);g.fillRect(119,201,13,75);g.beginPath();g.ellipse(96,84,32,42,0,0,Math.PI*2);g.fill();g.fillStyle=look.hair||'#493e32';g.beginPath();g.ellipse(96,61,33,27,0,Math.PI,2*Math.PI);g.lineTo(130,91);g.quadraticCurveTo(105,63,63,77);g.fill();g.fillStyle='#4b4a3d';g.fillRect(83,85,3,3);g.fillRect(108,85,3,3);
        const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;textures.add(t);textureEntry={texture:t,ratio:192/448};actorTextures.set(key,textureEntry)}
      const id='staff:'+i;let model=actorModels.get(id);if(!model){const sprite=new T.Sprite(new T.SpriteMaterial({map:textureEntry.texture,transparent:true,alphaTest:.05}));sprite.center.set(.5,0);sprite.userData.actor=id;movingScene.add(sprite);model={sprite};actorModels.set(id,model)}model.data=n;model.sprite.material.map=textureEntry.texture;model.sprite.position.set(n.x,.025,n.y);model.sprite.scale.set(.72,1.68,1);model.sprite.visible=true;
    }
    function updatePeople(data,npcs){
      hero=data;const signature=JSON.stringify(data);if(signature!==lastHeroSignature){lastHeroSignature=signature;actor('hero',data);schedule(false)}
      const ns=JSON.stringify(npcs||[]);if(ns!==lastNPCSignature){lastNPCSignature=ns;actorModels.forEach((m,k)=>{if(k.startsWith('staff:')||k.startsWith('cast:'))m.sprite.visible=false});(npcs||[]).forEach((n,i)=>n.rig?actor('cast:'+n.rig,{x:n.x,y:n.y,rig:n.rig,pose:n.pose||'17-hands-back',who:n.who,note:n.note,visible:true}):npc(n,i));schedule(false)}
    }
    function setRoom(data){
      if(disposed)return;const changed=!current||current.id!==data.id;current=data;palette=data.rooms&&data.rooms.length>1?Object.assign({},basePalette,{wall:data.wallColor||basePalette.wall,label:'HOME',sub:data.name||'家'}):palettes[data.id]||Object.assign({},basePalette,{label:({store:'DAILY CONVENIENCE',station:'PARCEL SERVICE',market:'FRESH MARKET',library:'PUBLIC LIBRARY',supermarket:'DAILY MARKET',laundry:'LAUNDRY ROOM'})[data.id]||basePalette.label});
      if(kit&&kit.shopPalette&&!isHome(data))palette=kit.shopPalette(data,palette);
      if(changed){azimuth=.79;elevation=.64;zoom=1;panX=panZ=0;lastNPCSignature='';actorModels.forEach(m=>m.sprite.visible=false)}
      clearArchitecture();shell(data);if(data.partitions&&data.partitions.length&&data.rooms&&data.rooms.length>1&&!isHome(data))homeWalls(data);data.furniture.filter(f=>!f.hidden).forEach(furniture);flush();buildLamps();aimSun();applyCut(FPI.on);depthMasks();setSelected(selected);if(envNow)applyEnv(envNow);resize();renderer.shadowMap.needsUpdate=true;dirty=true;schedule(true);
      {const wb=document.querySelector('[data-interior-view=walls]');if(wb)wb.hidden=!isHome(data)}document.getElementById('interior-label').textContent=palette.label;document.getElementById('interior-materials').textContent=data.id==='artshop'?'橡木 · 矿物涂料 · 亚麻画布':palette.sub;
    }
    // 隔墙：俯视时压矮到 42%，门楣这类只在走进去 / 拍照时才出现
    let cutK=.27;try{if(localStorage.getItem('house-interior-walls')==='high')cutK=.42}catch(e){}
    function applyCut(full){models.forEach(m=>{if(m.userData.cut)m.scale.y=full?1:(isHome(current)?cutK:.42);if(m.userData.cutHide)m.visible=!!full})}
    function positionCamera(){
      if(!current)return;const W=current.W,H=current.H,cx=W/2,cz=H/2,target=new T.Vector3(cx,1.12,cz),far=30;camera.position.set(cx+Math.sin(azimuth)*far,1.12+Math.sin(elevation)*far*1.13,cz+Math.cos(azimuth)*far);camera.lookAt(target);
      const aspect=stage.clientWidth/Math.max(1,stage.clientHeight);camera.left=-aspect;camera.right=aspect;camera.top=1;camera.bottom=-1;camera.zoom=1;camera.updateProjectionMatrix();camera.updateMatrixWorld();
      const vb=viewBox||{x0:-.35,x1:W+.35,z0:-.35,z1:H+.35,y0:-.5,y1:3.3};
      let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;for(const x of [vb.x0,vb.x1])for(const z of [vb.z0,vb.z1])for(const y of [vb.y0,vb.y1]){const p=new T.Vector3(x,y,z).project(camera);minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y)}
      // 画面对准整个包围盒的正中（院子前后留的边不一样宽），缩放围绕它；平移是把镜头整体挪开
      const size=Math.max((maxX-minX)/2/.94,(maxY-minY)/2/.92)/zoom,ox=viewBox?(minX+maxX)/2*aspect:0,oy=viewBox?(minY+maxY)/2:0;camera.left=ox-aspect*size;camera.right=ox+aspect*size;camera.top=oy+size;camera.bottom=oy-size;camera.updateProjectionMatrix();
      camera.position.x+=panX;camera.position.z+=panZ;camera.updateMatrixWorld();
    }
    function clampPan(){if(!current)return;const mx=current.W/2+2,mz=current.H/2+2;panX=Math.max(-mx,Math.min(mx,panX));panZ=Math.max(-mz,Math.min(mz,panZ))}
    function floorPoint(e){const p=new T.Vector3();return cast(e).ray.intersectPlane(floorPlane,p)?p:null}
    function interact(){moving=true;clearTimeout(restTimer);restTimer=setTimeout(()=>{moving=false;schedule(true)},240)}
    function schedule(staticDirty){if(staticDirty)dirty=true;if(!active||disposed||document.hidden||pending)return;pending=setTimeout(()=>{pending=0;render()},moving?16:40)}
    // ── 2026-11-04 店里 / 家里的第一人称：从门口进来，墙、隔墙、家具挡路；走回门口就出去 ──
    function fpBlockedI(x,z){const D=current;if(x<.22||z<.22||x>D.W-.22||z>D.H-.22)return true;
      for(const f of D.furniture){if(f.hidden||['rug','roundrug','pendant','lights','cushion','flowers','cat'].includes(f.kind)||(f.h||20)<7)continue;if(x>f.x-.18&&x<f.x+f.w+.18&&z>f.y-.18&&z<f.y+f.d+.18)return true}return false}
    function fpCrossI(x0,z0,x1,z1){for(const p of current.partitions||[]){const a0=p.ax==='x'?x0:z0,a1=p.ax==='x'?x1:z1,along=p.ax==='x'?(z0+z1)/2:(x0+x1)/2;if((a0-p.at)*(a1-p.at)<=0&&Math.abs(a0-p.at)+Math.abs(a1-p.at)>0&&along>p.from-.1&&along<p.to+.1){if(p.gap&&along>p.gap[0]+.18&&along<p.gap[1]-.18)continue;return true}if(Math.abs(a1-p.at)<.12&&along>p.from&&along<p.to&&!(p.gap&&along>p.gap[0]+.18&&along<p.gap[1]-.18))return true}return false}
    function fpDoorI(){const d=current.spots&&current.spots.door;return d?{x:d.x,z:d.y}:{x:current.W/2,z:current.H-.4}}
    function fpExtrasI(on){if(FPI.extras){FPI.extras.removeFromParent();FPI.extras.traverse(o=>o.geometry&&o.geometry.dispose());FPI.extras=null}if(!on)return;const g=new T.Group(),D=current,wm=mat(palette.wall,'plaster'),cm=mat(palette.trim,'plaster'),door=fpDoorI(),h=3.2;
      const bx=(x,y,z,w,hh,d,m)=>{const o=new T.Mesh(new T.BoxGeometry(w,hh,d),m);o.position.set(x,y+hh/2,z);o.receiveShadow=true;g.add(o)};
      bx(D.W/2,h,D.H/2,D.W+.3,.08,D.H+.3,(isHome(D)||(kit&&kit.shopShell&&D.id!=='cinema'))?mat('#f6f2ea',null,{emissive:'#d8d2c6',emissiveIntensity:.5}):cm);   // 家里的天花板自己带一点亮度：光都从上面的太阳来，照不到它的底面for(let x=.9;x<D.W;x+=2.2)for(let z=.9;z<D.H;z+=2.2){const l=new T.Mesh(new T.CylinderGeometry(.16,.16,.03,16),mat('#fff3d6',null,{emissive:'#ffe6b8',emissiveIntensity:1}));l.position.set(x,h-.02,z);g.add(l)}
      const wallAlong=(fixed,ax,len,gapC)=>{const segs=gapC==null?[[0,len]]:[[0,gapC-.55],[gapC+.55,len]];for(const [a,b] of segs){if(b-a<.02)continue;if(ax==='x')bx((a+b)/2,0,fixed,b-a,h,.14,wm);else bx(fixed,0,(a+b)/2,.14,h,b-a,wm)}if(gapC!=null){if(ax==='x')bx(gapC,2.2,fixed,1.1,h-2.2,.14,wm);else bx(fixed,2.2,gapC,.14,h-2.2,1.1,wm)}
        // 前墙上开一排窗
        for(let u=.8;u<len-.8;u+=1.9){if(gapC!=null&&Math.abs(u-gapC)<1.2)continue;const gl=new T.Mesh(new T.BoxGeometry(ax==='x'?1.2:.02,1.1,ax==='x'?.02:1.2),mat('#bfd8e2','glass',{emissive:'#e4f2f7',emissiveIntensity:.6}));gl.position.set(ax==='x'?u:fixed-.08,1.65,ax==='x'?fixed-.08:u);g.add(gl)}};
      const dz=Math.abs(door.z-D.H)<Math.abs(door.x-D.W);wallAlong(D.H+.07,'x',D.W,dz?door.x:null);wallAlong(D.W+.07,'z',D.H,dz?null:door.z);scene.add(g);FPI.extras=g}
    function fpEnterI(){if(!current)return;const d=fpDoorI(),cx=current.W/2,cz=current.H/2,l=Math.hypot(cx-d.x,cz-d.z)||1;FPI.x=d.x+(cx-d.x)/l*1.1;FPI.z=d.z+(cz-d.z)/l*1.1;for(let r=.2;r<3&&fpBlockedI(FPI.x,FPI.z);r+=.2){FPI.x=d.x+(cx-d.x)/l*(1.1+r);FPI.z=d.z+(cz-d.z)/l*(1.1+r)}
      const yaw=Math.atan2(-(cx-FPI.x),-(cz-FPI.z));if(!FPI.on){FPI.ctl=window.__FPControls.create(canvas,{yaw,pitch:-.12,speed:1.7,host:stage,onExit:()=>{fpExitI();options.onFpExit?.()},onInput:()=>schedule(true)});const hd=document.createElement('div');hd.className='fp-hud';hd.innerHTML='<b>第一人称</b><span>W/S/A/D 或方向键走 · 拖动看四周 · 走回门口就出去</span><button type="button">退出</button>';hd.querySelector('button').addEventListener('click',e=>{e.stopPropagation();fpExitI()});stage.appendChild(hd);FPI.hud=hd}else{FPI.ctl.yaw=yaw}
      FPI.on=true;FPI.armed=0;FPI.last=0;FPI.walk=0;applyCut(true);fpExtrasI(true);heroLabel.hidden=true;renderer.shadowMap.needsUpdate=true;schedule(true)}
    function fpExitI(){if(!FPI.on)return;FPI.on=false;FPI.ctl.dispose();FPI.ctl=null;FPI.hud?.remove();FPI.hud=null;fpExtrasI(false);applyCut(false);renderer.shadowMap.needsUpdate=true;schedule(true)}
    function fpStepI(now){const dt=Math.min(.1,Math.max(0,(now-(FPI.last||now))/1000));FPI.last=now;const r=FPI.ctl.read(dt);FPI.yaw=r.yaw;FPI.pitch=r.pitch;
      if(r.dx||r.dz){const nx=FPI.x+r.dx,nz=FPI.z+r.dz;if(!fpBlockedI(nx,FPI.z)&&!fpCrossI(FPI.x,FPI.z,nx,FPI.z))FPI.x=nx;if(!fpBlockedI(FPI.x,nz)&&!fpCrossI(FPI.x,FPI.z,FPI.x,nz))FPI.z=nz;const st=Math.hypot(r.dx,r.dz);FPI.walk+=st;FPI.armed+=st;
        const d=fpDoorI();if(FPI.armed>.4&&Math.hypot(d.x-FPI.x,d.z-FPI.z)<.55){FPI.armed=0;options.onFpExit?.()}}
      const bob=(r.dx||r.dz)?Math.sin(FPI.walk*6.2)*.025:0;fpCam.position.set(FPI.x,1.55+bob,FPI.z);fpCam.rotation.set(FPI.pitch,FPI.yaw,0,'YXZ');fpCam.aspect=stage.clientWidth/Math.max(1,stage.clientHeight);fpCam.updateProjectionMatrix();fpCam.updateMatrixWorld()}
    function render(){if(!active||disposed||!current||document.hidden)return;const cam=FPI.on?fpCam:camera;if(FPI.on){fpStepI(performance.now());dirty=true}if(dirty){const pr=moving||FPI.on?PR_MOVE:PR_REST;if(Math.abs(renderer.getPixelRatio()-pr)>.01)renderer.setPixelRatio(pr);if(!FPI.on)positionCamera();renderer.render(scene,cam);frames++;dirty=false;options.onFrame?.()}movingRenderer.render(movingScene,cam);if(FPI.on&&FPI.ctl&&FPI.ctl.active())schedule(true);movingFrames++;const m=actorModels.get('hero');if(hero?.visible&&m?.sprite.visible){const p=m.sprite.position.clone();p.y+=m.sprite.scale.y+.1;p.project(cam);heroLabel.hidden=FPI.on||Math.abs(p.x)>1||Math.abs(p.y)>1;heroLabel.textContent=hero.name+(hero.speech?' · '+hero.speech:'');heroLabel.style.left=((p.x+1)*stage.clientWidth/2)+'px';heroLabel.style.top=((1-p.y)*stage.clientHeight/2)+'px'}else heroLabel.hidden=true}
    function resize(){if(disposed)return;const w=stage.clientWidth,h=stage.clientHeight;if(w<2||h<2)return;renderer.setSize(w,h,false);movingRenderer.setSize(w,h,false);schedule(true)}
    function setSelected(id){selected=id;const f=current?.furniture.find(f=>f.id===id&&!f.hidden);selection.visible=!!f&&editing;if(f){selection.box.min.set(f.x-.025,.015,f.y-.025);selection.box.max.set(f.x+f.w+.025,Math.min(3.1,(f.h||20)/32)+.06,f.y+f.d+.025)}schedule(true)}
    function cast(e){const r=canvas.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera);return raycaster}
    function hitFurniture(e){const hits=cast(e).intersectObjects(buildings.children,false);for(const hit of hits){const id=hit.object.userData.ids?.[hit.instanceId];if(id&&(!editing||!id.startsWith('@wall:')))return id}return null}
    function pick(e){if(editing){options.onSelect?.(hitFurniture(e));return}for(const hit of cast(e).intersectObjects(movingScene.children,false)){if(hit.object===depthMesh)break;const id=hit.object.userData.actor;if(id){const m=actorModels.get(id);if(id==='hero')options.onHero?.(e);else options.onNPC?.(m?.data,e);return}}const id=hitFurniture(e);if(id?.startsWith('@wall:'))options.onWall?.(id.slice(6),e);else if(id)options.onFurniture?.(id,e);else options.onBlank?.()}
    let drag=null;
    function down(e){if(!current)return;canvas.setPointerCapture(e.pointerId);const point=new T.Vector3();cast(e).ray.intersectPlane(floorPlane,point);const id=editing&&e.button===0?hitFurniture(e):null;options.onSelect?.(editing?id:null);drag={id,x:e.clientX,y:e.clientY,point,az:azimuth,el:elevation,moved:false,button:e.button};if(id){const f=current.furniture.find(f=>f.id===id);drag.fx=f.x;drag.fy=f.y}}
    function move(e){if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)<4)return;drag.moved=true;
      if(drag.id){const point=new T.Vector3();cast(e).ray.intersectPlane(floorPlane,point);const f=current.furniture.find(f=>f.id===drag.id),nx=Math.max(0,Math.min(current.W-f.w,Math.round((drag.fx+point.x-drag.point.x)*4)/4)),ny=Math.max(0,Math.min(current.H-f.d,Math.round((drag.fy+point.z-drag.point.z)*4)/4));const delta=new T.Matrix4().makeTranslation(nx-drag.fx,0,ny-drag.fy),dirtyMeshes=new Set();for(const part of furnitureParts.get(f.id)||[]){part.mesh.setMatrixAt(part.index,delta.clone().multiply(part.matrix));dirtyMeshes.add(part.mesh)}dirtyMeshes.forEach(m=>{m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere()});drag.nx=nx;drag.ny=ny;selection.box.min.set(nx-.025,.015,ny-.025);selection.box.max.set(nx+f.w+.025,(f.h||20)/32+.06,ny+f.d+.025);
      }else if(drag.button!==0||e.shiftKey){   // 右键 / 中键 / Shift+拖：平移镜头（放大以后看角落里的细节）
        const p=floorPoint(e);if(p&&drag.point){panX+=drag.point.x-p.x;panZ+=drag.point.z-p.z;clampPan()}
      }else{azimuth=Math.max(.08,Math.min(1.49,drag.az-dx*.004));elevation=Math.max(.35,Math.min(1.0,drag.el+dy*.003))}interact();schedule(true);
    }
    function up(e){if(!drag)return;const old=drag;drag=null;if(old.id&&old.moved){const f=current.furniture.find(f=>f.id===old.id);options.onMove?.(old.id,old.nx??f.x,old.ny??f.y)}else if(!old.moved&&e.type!=='pointercancel'&&old.button===0)pick(e);renderer.shadowMap.needsUpdate=true;schedule(true)}
    function wheel(e){e.preventDefault();if(FPI.on)return;const before=floorPoint(e);zoom=Math.max(.75,Math.min(viewBox?4.2:1.85,zoom*Math.exp(-Math.max(-250,Math.min(250,e.deltaY))*.001)));
      // 以鼠标所在的位置为中心缩放：放大后鼠标底下还是原来那件东西
      positionCamera();const after=floorPoint(e);if(before&&after){panX+=before.x-after.x;panZ+=before.z-after.z;clampPan()}if(zoom<=1.02){panX*=.6;panZ*=.6}interact();schedule(true)}
    function prevent(e){e.preventDefault()}
    const events={pointerdown:down,pointermove:move,pointerup:up,pointercancel:up,contextmenu:prevent,wheel};for(const [name,fn]of Object.entries(events))canvas.addEventListener(name,fn,{passive:false});
    const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(stage);function visibility(){if(!document.hidden)schedule(true)}document.addEventListener('visibilitychange',visibility);
    function lost(e){e.preventDefault();options.onError?.(new Error('室内图形上下文已中断'))}canvas.addEventListener('webglcontextlost',lost);movingCanvas.addEventListener('webglcontextlost',lost);
    function dispose(){if(disposed)return;disposed=true;active=false;clearTimeout(pending);resizeObserver.disconnect();document.removeEventListener('visibilitychange',visibility);for(const [name,fn]of Object.entries(events))canvas.removeEventListener(name,fn);canvas.removeEventListener('webglcontextlost',lost);movingCanvas.removeEventListener('webglcontextlost',lost);clearArchitecture();geometryCache.forEach(g=>g.dispose());materialCache.forEach(m=>{if(m.isMaterial)m.dispose()});textures.forEach(t=>t.dispose());actorTextures.forEach(t=>t.texture?.dispose());actorModels.forEach(m=>m.sprite.material.dispose());depthMesh?.dispose();depthMaterial.dispose();selection.geometry.dispose();selection.material.dispose();clearTimeout(restTimer);lampGroup.children.forEach(l=>l.dispose());envRT.dispose();pmrem.dispose();movingRenderer.dispose();renderer.dispose();movingCanvas.remove();heroLabel.remove()}
    // ── 2026-11-04：窗外的天色和天气、节日的小布置、她在店里拍一张（env 来自 world-sky.js）──
    let envNow=null,decoKey='';const decoGroup=new T.Group();scene.add(decoGroup);const decoMats=[];
    const C=s=>new T.Color(s),clamp01=v=>Math.max(0,Math.min(1,v));
    // 玻璃上的雨痕 / 雪花（窗户材质换贴图）
    function viewTexture(kind){const key='view-tex:'+kind;if(materialCache.has(key))return materialCache.get(key);const c=document.createElement('canvas');c.width=512;c.height=256;const g=c.getContext('2d');
      let sky=g.createLinearGradient(0,0,0,130);sky.addColorStop(0,kind==='clear'?'#9fc3dd':'#b9c2c8');sky.addColorStop(1,kind==='clear'?'#dfe9ee':'#d9dddf');g.fillStyle=sky;g.fillRect(0,0,512,256);
      const blds=[[0,40,120,'#d9cdb8'],[118,70,90,'#b97c62'],[206,30,140,'#e2ddd2'],[344,58,96,'#c9b9a0'],[438,22,90,'#d6d2c8']];for(const [x,y,w,col] of blds){g.fillStyle=col;g.fillRect(x,y,w,200);for(let r=0;r<6;r++)for(let k=0;k<Math.floor(w/26);k++){g.fillStyle=(r+k)%5===0?'#5d6a70':'#3f4a50';g.fillRect(x+8+k*26,y+14+r*30,14,18);g.fillStyle='rgba(255,255,255,.18)';g.fillRect(x+8+k*26,y+14+r*30,14,4)}g.fillStyle='rgba(0,0,0,.12)';g.fillRect(x+w-6,y,6,200)}
      g.fillStyle='#8f9590';g.fillRect(0,196,512,60);g.fillStyle='#b8b6aa';g.fillRect(0,190,512,10);g.fillStyle='#6d7270';g.fillRect(0,214,512,42);
      for(const tx of [70,300]){g.fillStyle='#5b4a38';g.fillRect(tx+26,110,7,84);for(let k=0;k<26;k++){g.fillStyle=['#4f6b41','#5f7a49','#3f5a3a'][k%3];g.beginPath();g.ellipse(tx+30+(noise(k+tx)-.5)*80,95+(noise(k*3+tx)-.5)*60,18,13,k,0,7);g.fill()}}
      if(kind==='rain'){g.fillStyle='rgba(140,150,160,.25)';g.fillRect(0,0,512,256);for(let i=0;i<90;i++){const x=noise(i+3)*512,y=noise(i+9)*256,l=14+noise(i+5)*50;g.strokeStyle='rgba(225,232,238,'+(.35+noise(i)*.35)+')';g.lineWidth=1.2+noise(i+2)*1.8;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+3,y+l/2,x+1,y+l);g.stroke();g.fillStyle='rgba(240,245,250,.75)';g.beginPath();g.arc(x+1,y+l,2+noise(i+4)*2,0,7);g.fill()}}
      if(kind==='snow'){g.fillStyle='rgba(235,238,240,.35)';g.fillRect(0,0,512,256);g.fillStyle='#f2f4f5';g.fillRect(0,186,512,70);for(let i=0;i<220;i++){g.fillStyle='rgba(255,255,255,.95)';g.beginPath();g.arc(noise(i+3)*512,noise(i+9)*256,1+noise(i)*2.6,0,7);g.fill()}}
      const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;textures.add(t);materialCache.set(key,t);return t}
    function glassTexture(kind){const key='glass-tex:'+kind;if(materialCache.has(key))return materialCache.get(key);const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');g.fillStyle='#ffffff';g.fillRect(0,0,256,256);
      if(kind==='rain'){for(let i=0;i<70;i++){const x=noise(i+3)*256,y=noise(i+9)*256,l=10+noise(i+5)*46;g.strokeStyle='rgba(120,140,160,'+(.25+noise(i)*.3)+')';g.lineWidth=1+noise(i+2)*1.6;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+3,y+l/2,x+1,y+l);g.stroke();g.fillStyle='rgba(235,242,248,.7)';g.beginPath();g.arc(x+1,y+l,1.6+noise(i+4)*1.6,0,7);g.fill()}}
      else{for(let i=0;i<120;i++){g.fillStyle='rgba(255,255,255,.95)';g.beginPath();g.arc(noise(i+3)*256,noise(i+9)*256,1+noise(i)*2.4,0,7);g.fill()}const gr=g.createLinearGradient(0,200,0,256);gr.addColorStop(0,'rgba(255,255,255,0)');gr.addColorStop(1,'rgba(255,255,255,.95)');g.fillStyle=gr;g.fillRect(0,200,256,56)}
      const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;textures.add(t);materialCache.set(key,t);return t}
    function glasses(){const out=viewMats.slice();materialCache.forEach((m,k)=>{if(m&&m.isMaterial&&k.includes('"glass"'))out.push(m)});return out}
    // 屋外的背景：上浅下深的天色渐变 + 几团很淡的云（晴天）/ 星星（夜里）+ 一圈暗角
    let bdTex=null,bdKey='';
    function backdrop(top,bot,night,clear){
      const key=[top.getHexString(),bot.getHexString(),night.toFixed(2),clear.toFixed(2)].join();if(bdTex&&key===bdKey)return bdTex;bdKey=key;
      if(!bdTex){const c0=document.createElement('canvas');c0.width=1024;c0.height=640;bdTex=new T.CanvasTexture(c0);bdTex.colorSpace=T.SRGBColorSpace;textures.add(bdTex)}
      const c=bdTex.image,g=c.getContext('2d'),W=c.width,H=c.height,gr=g.createLinearGradient(0,0,0,H);gr.addColorStop(0,'#'+top.getHexString());gr.addColorStop(1,'#'+bot.getHexString());g.globalAlpha=1;g.fillStyle=gr;g.fillRect(0,0,W,H);
      if(clear>.05)for(let i=0;i<9;i++){const x=noise(i+31)*W,y=noise(i+57)*H*.9,r=90+noise(i+73)*150;for(let k=0;k<5;k++){const xx=x+(noise(i*7+k)-.5)*r*1.6,yy=y+(noise(i*5+k+3)-.5)*r*.35,rr=r*(.45+noise(i+k)*.4),rg=g.createRadialGradient(xx,yy,0,xx,yy,rr);rg.addColorStop(0,'rgba(255,255,255,'+(.2*clear)+')');rg.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=rg;g.fillRect(xx-rr,yy-rr,rr*2,rr*2)}}
      if(night>.3)for(let i=0;i<260;i++){g.globalAlpha=(night-.3)/.7*(.25+noise(i+5)*.7);g.fillStyle=i%9?'#f3f5ff':'#ffe9c4';const r=.5+noise(i+11)*1.2;g.beginPath();g.arc(noise(i+1)*W,noise(i+3)*H,r,0,7);g.fill()}
      g.globalAlpha=1;const vg=g.createRadialGradient(W/2,H/2,H*.35,W/2,H/2,W*.72);vg.addColorStop(0,'rgba(0,0,0,0)');vg.addColorStop(1,'rgba(20,24,40,.2)');g.fillStyle=vg;g.fillRect(0,0,W,H);
      bdTex.needsUpdate=true;return bdTex}
    function decoMat(color,emissive,night,day){const m=new T.MeshStandardMaterial({color,emissive:emissive||color,emissiveIntensity:day,roughness:.5});decoMats.push({m,night,day});return m}
    function buildDeco(f){decoGroup.children.slice().forEach(o=>{decoGroup.remove(o);o.dispose?.()});decoMats.splice(0).forEach(d=>d.m.dispose());decoKey=(f?.deco||'')+'|'+(current?.id||'');if(!f||!f.deco||!current)return;
      const W=current.W,H=isHome(current)&&K.home?Math.max(1.2,K.home.leftWall):current.H,ball=geo('ball'),cyl=geo('cyl'),bx=geo('box'),list=new Map(),o=new T.Object3D();
      const put=(g,m,x,y,z,sx,sy,sz,ry=0,rz=0)=>{const k=g.uuid+m.uuid;if(!list.has(k))list.set(k,{g,m,mm:[]});o.position.set(x,y,z);o.scale.set(sx,sy,sz);o.rotation.set(0,ry,rz);o.updateMatrix();list.get(k).mm.push(o.matrix.clone())};
      const lightCols={lights:['#ffe2a6'],christmas:['#ff4b3e','#4fd17a','#ffd25a','#f2f2ff'],love:['#ff8fb4','#ffd1e0'],halloween:['#ff9a2e','#b77bff'],sale:['#ff5a4a','#ffd25a']}[f.deco];
      if(lightCols){const ms=lightCols.map(c=>decoMat(c,c,2.6,.35));let k=0;for(let x=.25;x<W-.2;x+=.22,k++){const sag=Math.sin(x/W*Math.PI*3)*.05;put(ball,ms[k%ms.length],x,2.95-Math.abs(sag),.13,.03,.04,.03)}for(let z=.25;z<H-.2;z+=.22,k++){const sag=Math.sin(z/H*Math.PI*3)*.05;put(ball,ms[k%ms.length],.13,2.95-Math.abs(sag),z,.03,.04,.03)}}
      if(f.deco==='spring'||f.deco==='lanterns'){const red=decoMat(f.deco==='spring'?'#c8231b':'#e0782a',f.deco==='spring'?'#e0201a':'#ffb24a',f.deco==='spring'?1.1:1.8,.12),gold=new T.MeshStandardMaterial({color:'#c9a24a',metalness:.7,roughness:.35});decoMats.push({m:gold,night:0,day:0});for(const x of [W*.3,W*.7]){put(ball,red,x,2.48,1.02,.2,f.deco==='spring'?.25:.2,.2);put(cyl,gold,x,2.75,1.02,.09,.05,.09);put(cyl,gold,x,2.21,1.02,.08,.05,.08);put(cyl,red,x,2.05,1.02,.015,.18,.015);put(cyl,gold,x,2.88,1.02,.006,.2,.006)}}
      if(f.deco==='spring'){const fu=print('福',.4,.4,'#c21e1e','#f6d47a');put(bx,fu,.045,2.15,H*.42,.012,.36,.36);}
      if(f.banner&&(f.deco==='sale'||f.deco==='spring'||f.deco==='lanterns'||f.deco==='love'||f.deco==='flags'||f.deco==='duanwu'||f.deco==='lights')){const bg={sale:'#d21f26',spring:'#b5161b',lanterns:'#9b3a21',love:'#c34873',flags:'#c31d1d',duanwu:'#2f6a3c',lights:'#24345a'}[f.deco];const bm=print(f.banner,1.3,.3,bg,'#fff2d2');put(bx,bm,.06,2.62,H*.6,.01,.3,1.3)}
      if(f.deco==='christmas'){const g=new T.MeshStandardMaterial({color:'#2d5236',roughness:.85});decoMats.push({m:g,night:0,day:0});const cone=new T.ConeGeometry(1,1,12);[[.42,.5],[.33,.85],[.22,1.15]].forEach(([r,y])=>put(cone,g,.55,y,.55,r,.55,r));const bl=['#ff4b3e','#ffd25a','#5ac8ff'].map(c=>decoMat(c,c,2.4,.3));for(let i=0;i<24;i++){const t=i/24,a=t*Math.PI*9,r=.4*(1-t)+.05;put(ball,bl[i%3],.55+Math.cos(a)*r,.35+t*1.05,.55+Math.sin(a)*r,.025,.025,.025)}put(ball,decoMat('#ffe07a','#ffd24a',3,.6),.55,1.47,.55,.06,.06,.06)}
      if(f.deco==='halloween'){const pm=decoMat('#e2731d','#ff8a1c',1.6,.05);put(ball,pm,.35,.13,H-.45,.17,.13,.17);put(ball,pm,.62,.1,H-.3,.12,.09,.12)}
      if(f.deco==='flags'){const fm=new T.MeshStandardMaterial({color:'#d21d1d',roughness:.8,side:T.DoubleSide});decoMats.push({m:fm,night:0,day:0});for(let x=.4;x<W-.3;x+=.38)put(bx,fm,x,2.82,.14,.16,.12,.005,0,.0)}
      if(f.deco==='duanwu'){const g=new T.MeshStandardMaterial({color:'#4f7a3b',roughness:.9});decoMats.push({m:g,night:0,day:0});const cone=new T.ConeGeometry(1,1,10);put(cone,g,.08,2.0,H*.55,.08,.6,.08,0,Math.PI)}
      for(const b of list.values()){const im=new T.InstancedMesh(b.g,b.m,b.mm.length);b.mm.forEach((m,i)=>im.setMatrixAt(i,m));im.castShadow=true;im.computeBoundingSphere();decoGroup.add(im)}}
    function applyEnv(env){if(!env||!env.sky)return;envNow=env;const s=env.sky,w=env.weather||{kind:'clear',intensity:0},day=clamp01((s.sunAlt+6)/16),low=s.sunAlt>-6?clamp01(1-(s.sunAlt-2)/22):0;
      const cloud={clear:0,cloudy:.4,overcast:.75,rain:.85,storm:.9,snow:.7,fog:.6}[w.kind]||0,sunK=clamp01(s.sunAlt/14)*(1-cloud*.85);
      // 窗外进来的光（夜里换成店里暖色的灯）
      const home=isHome(current)||(!!kit&&!!kit.shopShell&&!!current&&current.id!=='cinema'),shop=home&&!isHome(current),wet=w.kind==='rain'||w.kind==='storm';
      if(home){
        // 家：白天靠窗外的太阳，傍晚金色的斜光拉出长影子；入夜大灯不开，只剩台灯、落地灯、串灯和一点月光
        const gold=low*(1-cloud)*day;
        sunDir.set(-3-gold*5,9-gold*5.2,6+gold*1.5).normalize();aimSun();
        sunlight.color.copy(C('#8ea6dc').lerp(C('#fff1dc').lerp(C('#ffb36b'),gold),day));sunlight.intensity=.5+day*(1.9+sunK*1.9);
        hemi.color.copy(C('#8a9bd0').lerp(C(cloud>.6?'#e6eaee':'#f1f6ff').lerp(C('#ffe6c8'),gold*.6),day));hemi.groundColor.copy(C('#4a4658').lerp(C('#a48c74'),day));hemi.intensity=.3+day*(.52-cloud*.06)+(shop?(1-day)*.4:0);   // 店里夜里照常营业，底光留多一点
        fill.color.copy(C('#7f93c8').lerp(C('#d3e1f4'),day));fill.intensity=.1+day*.3;
        const lampK=clamp01((1-day)*1.25+cloud*day*.12+(shop?.32:0));lampGroup.children.forEach(l=>{l.intensity=l.userData.base*lampK;l.visible=lampK>.04});
        renderer.toneMappingExposure=movingRenderer.toneMappingExposure=(shop?.93:1.02)+(1-day)*.1;if(shop)sunlight.intensity*=.88;   // 店里白墙白货架多，压一点才不发白
      }else{
        sunDir.set(-3,9,6).normalize();aimSun();
        sunlight.color.copy(C('#ffd8a8').lerp(C('#fff0d8').lerp(C('#ffb878'),low*(1-cloud)),day));sunlight.intensity=1.7+sunK*1.7;
        hemi.color.copy(C('#ffe9cf').lerp(C(cloud>.6?'#e4e9ee':'#eff5ff'),day));hemi.groundColor.set('#8b7561');hemi.intensity=1.05+day*(.5-cloud*.2);fill.color.copy(C('#9fb0d0').lerp(C('#d3e1f4'),day));fill.intensity=.45+day*.55;
        lampGroup.children.forEach(l=>{l.visible=false});
        renderer.toneMappingExposure=movingRenderer.toneMappingExposure=1.08-(1-day)*.06;
      }
      const lamp=materialCache.get(JSON.stringify(['#fff0cd',null,{emissive:'#ffdda2',emissiveIntensity:.9}]));if(lamp)lamp.emissiveIntensity=.9+(1-day)*1.8;
      // 环境反射、会发光的小东西都跟着天色走
      const envK=home?.2+.62*day:.75+.25*day;materialCache.forEach(m=>{if(m&&m.isMaterial&&m.userData.env0!=null)m.envMapIntensity=m.userData.env0*envK});
      glowMats.forEach(g=>{g.m.emissiveIntensity=g.day+(g.night-g.day)*(1-day);if(g.nightOnly)g.m.visible=day<.45});
      // 屋外的底色跟着天色走：一张上浅下深的渐变（白天淡蓝灰，傍晚偏暖，夜里深蓝），不再是一块平板色
      if(current?.id!=='cinema'){const out=C('#2c333d').lerp(C('#d8d6cf'),day).lerp(C('#c9a98e'),low*day*(1-cloud)*.45).lerp(C(day>.5?'#b8bdbf':'#2a3038'),cloud*.55);const plinth=materialCache.get(JSON.stringify(['#d8d6cf','plaster',undefined]));if(plinth)plinth.color.copy(out);
        const duskK=low*(1-cloud)*clamp01(day*1.7);   // 晚霞：上面淡紫、下面蜜桃色
        const skyTop=home?C('#141b33').lerp(C('#a9cbe6'),day).lerp(C('#8f7fb8'),duskK*.8).lerp(C(day>.5?'#b9c1c6':'#1c2130'),cloud*.6):out.clone().lerp(C('#ffffff'),.12);
        const skyBot=home?C('#232a45').lerp(C('#e9eef0'),day).lerp(C('#f9bf94'),duskK*.9).lerp(C(day>.5?'#d3d7d6':'#232836'),cloud*.6):out.clone().lerp(C('#000000'),.07);
        scene.background=backdrop(skyTop,skyBot,home?1-day:0,home&&!cloud?day:0)}
      // 窗玻璃：白天映天光，夜里发暗；下雨挂雨痕，下雪粘雪花
      const tex=viewTexture(wet?'rain':w.kind==='snow'?'snow':cloud>.5?'gray':'clear');glasses().forEach(m=>{m.userData.base=C('#f2f4f2');m.roughness=.08;m.color.copy(C('#1c2430').lerp(m.userData.base,.12+.88*day*(1-cloud*.3)));if(m.map!==tex){m.map=tex;m.needsUpdate=true}});
      envHooks.forEach(fn=>{try{fn(env,{day,low,cloud,sunK,wet,home})}catch(e){console.warn('[天色]',e)}});
      decoMats.forEach(d=>d.m.emissiveIntensity=d.day+(d.night-d.day)*(1-day));
      if(((env.festival?.deco||'')+'|'+(current?.id||''))!==decoKey){buildDeco(env.festival);decoMats.forEach(d=>d.m.emissiveIntensity=d.day+(d.night-d.day)*(1-day))}
      renderer.shadowMap.needsUpdate=true;schedule(true)}
    // 她在店里拍一张：站在她的位置、眼睛高度，朝店里最有内容的那个角（两面墙交界处）拍
    function photo(spec){if(!current)throw Error('店里还没加载好');const PW=1280,PH=960,W=current.W,H=current.H,cam=new T.PerspectiveCamera(spec.fov||62,PW/PH,.05,90);
      // 看哪儿：调用方可以传 spec.look（[x,y] 室内格子坐标）+ spec.lookH 指定她眼前的方向；
      // 不传就退回「房间最有内容的那个角」。之前这里是写死的常量，所以每次拍出来都一样（2026-11-06 改）
      const look=Array.isArray(spec.look)?new T.Vector3(spec.look[0],spec.lookH!=null?spec.lookH:1.25,spec.look[1]):new T.Vector3(W*.32,1.25,H*.3);
      let pos=new T.Vector3(Math.max(.6,Math.min(W+.6,spec.x)),spec.eye||1.5,Math.max(.6,Math.min(H+.6,spec.y)));
      // 离目标太近就往后退开一点，让画面有纵深；minD 由调用方按房间大小给（小房间退太多会穿墙）
      const dir=pos.clone().sub(look);dir.y=0;const minD=spec.minD||3.2;
      if(dir.length()<minD){pos=look.clone().add(dir.normalize().multiplyScalar(minD)).setY(spec.eye||1.5);
        // 退让不能退到屋外：房型是 0..W × 0..H，出界会拍到墙的背面（一片空）
        pos.x=Math.max(.45,Math.min(W-.45,pos.x));pos.z=Math.max(.45,Math.min(H-.45,pos.z));}
      cam.position.copy(pos);cam.lookAt(look);
      // 手机没端平：绕视线方向转一点，画面就会微微歪（这是"拿着手机拍"最直观的特征）
      if(spec.roll)cam.rotateZ(Number(spec.roll)||0);
      cam.updateMatrixWorld();
      // 她要不要入镜：手机拍照是她举着镜头拍眼前，画面里不该有她自己
      const m=actorModels.get('hero'),was=m?.sprite.visible;
      if(m){if(spec.keepHero){m.sprite.visible=true}else{m.sprite.visible=false}}
      // 拍人时把家具的深度遮罩关掉：她坐在沙发里/站在台面后本来会被挡住，照片里就什么都看不见了
      const depthWas=depthMesh?depthMesh.visible:null;
      if(spec.keepHero&&depthMesh)depthMesh.visible=false;
      // 屋里此刻有多暗：0 = 白天正常，1 = 关着灯。店的夜里也开着灯，所以默认不动；家由调用方按时间和她在干嘛给值
      let dark=Math.max(0,Math.min(1,Number(spec.dark)||0));
      // 精细版的家：夜色已经由天色决定（月光 + 台灯），不再重复压暗；白天拉着窗帘睡觉才压，夜里关灯睡觉就把小灯调暗
      const lampWas=lampGroup.children.map(l=>l.intensity);
      if(isHome(current)){const dayNow=envNow&&envNow.sky?clamp01((envNow.sky.sunAlt+6)/16):1;if(dark>=.7)lampGroup.children.forEach(l=>{l.intensity*=.3});dark*=dayNow}
      const keepLight=dark>0?{sun:sunlight.intensity,hemi:hemi.intensity,fill:fill.intensity,exp:renderer.toneMappingExposure,mexp:movingRenderer?movingRenderer.toneMappingExposure:null}:null;
      if(keepLight){sunlight.intensity*=1-dark*.72;hemi.intensity*=1-dark*.62;fill.intensity*=1-dark*.55;renderer.toneMappingExposure*=1-dark*.18;if(movingRenderer)movingRenderer.toneMappingExposure*=1-dark*.18}
      const size=new T.Vector2();renderer.getSize(size);const ratio=renderer.getPixelRatio();
      // 天花板要双面：手机仰拍时是从下往上看，单面材质会直接透出背景色（一片"天空"）
      const ceilMat=new T.MeshStandardMaterial({color:'#f2eee6',roughness:.95,emissive:'#d8d2c6',emissiveIntensity:.42,side:T.DoubleSide}),ceil=new T.Mesh(geo('box'),ceilMat);
      // ── 拍照是"站在屋里往四下看"，所以这一刻屋里得是封闭的（2026-11-06）──
      // 1) 平时俯视视图把墙压到 42%（1.34 米）免得挡视线；第一人称一抬头，墙外就是背景色。
      const cutWas=[];models.filter(m=>m.userData.cut).forEach(m=>{cutWas.push([m,m.scale.y]);m.scale.y=1});const hideWas=models.filter(m=>m.userData.cutHide).map(m=>[m,m.visible]);hideWas.forEach(p=>{p[0].visible=true});
      // 2) 房子是剖面模型，只画了 y0 / x0 两面墙；朝南、朝东看就直接看穿到屋外。
      //    拍照时临时补齐；阳台那一侧留空 —— 那是露台，外面本来就该是天。
      const shellMat=new T.MeshStandardMaterial({color:current.wallColor||'#efe9df',roughness:.96,side:T.DoubleSide});
      const shells=[];
      const put=(x,y,z,w,h,d)=>{const m=new T.Mesh(geo('box'),shellMat);m.position.set(x,y,z);m.scale.set(w,h,d);m.receiveShadow=true;scene.add(m);shells.push(m)};
      const BH=3.2,bal=(current.rooms||[]).filter(r=>r.id==='balcony')[0];
      (bal?[[0,bal.x],[bal.x+bal.w,W]]:[[0,W]]).forEach(([a,b])=>{if(b-a>.3)put((a+b)/2,BH/2,H+.07,b-a,BH,.14)});
      (bal&&bal.x+bal.w>=W-.3?[[0,bal.y],[bal.y+bal.d,H]]:[[0,H]]).forEach(([a,b])=>{if(b-a>.3)put(W+.07,BH/2,(a+b)/2,.14,BH,b-a)});
      if(bal){   // 露台三面挡矮墙，不然从屋里看出去是一整片背景
        put(bal.x+bal.w/2,.55,H+.07,bal.w,1.1,.12);
        if(bal.x<.3)put(-.07,.55,bal.y+bal.d/2,.12,1.1,bal.d);
        if(bal.x+bal.w>W-.3)put(W+.07,.55,bal.y+bal.d/2,.14,1.1,bal.d);
      }
      // 3) 万一还是露出背景（窗缝、露台外），别让它像块黑布
      const bgWas=scene.background,dayK=Math.max(0,Math.min(1,((envNow&&envNow.sky&&Number(envNow.sky.sunAlt))||0)/12));
      const bgTmp=new T.Color('#23262c').lerp(new T.Color('#cdc7ba'),dayK*.85+.15);scene.background=bgTmp;ceil.position.set(W/2,3.25,H/2);ceil.scale.set(W+.4,.08,H+.4);ceil.receiveShadow=true;scene.add(ceil);
      try{renderer.setPixelRatio(1);renderer.setSize(PW,PH,false);renderer.shadowMap.needsUpdate=true;renderer.render(scene,cam);renderer.autoClear=false;renderer.clearDepth();renderer.render(movingScene,cam);renderer.autoClear=true;
        const out=document.createElement('canvas');out.width=PW;out.height=PH;const q=out.getContext('2d');q.drawImage(canvas,0,0,PW,PH);window.__WorldSky?.stamp(q,PW,PH,spec.where,envNow?.date);return out.toDataURL('image/jpeg',.9)}
      finally{lampGroup.children.forEach((l,i)=>{l.intensity=lampWas[i]});scene.remove(ceil);ceilMat.dispose();shells.forEach(m=>m.removeFromParent());shellMat.dispose();cutWas.forEach(([m,v])=>{m.scale.y=v});hideWas.forEach(([m,v])=>{m.visible=v});scene.background=bgWas;if(depthMesh&&depthWas!=null)depthMesh.visible=depthWas;if(keepLight){sunlight.intensity=keepLight.sun;hemi.intensity=keepLight.hemi;fill.intensity=keepLight.fill;renderer.toneMappingExposure=keepLight.exp;if(movingRenderer&&keepLight.mexp!=null)movingRenderer.toneMappingExposure=keepLight.mexp}renderer.autoClear=true;renderer.setPixelRatio(ratio);renderer.setSize(size.x,size.y,false);if(m)m.sprite.visible=was;dirty=true;schedule(true)}}
    return {setRoom,updatePeople,resize,setSelected,dispose,setEnv:applyEnv,photo,get env(){return envNow},
      get heroState(){const m=actorModels.get('hero');return m?{visible:m.sprite.visible,hasMap:!!m.sprite.material.map,pos:[+m.sprite.position.x.toFixed(2),+m.sprite.position.y.toFixed(2),+m.sprite.position.z.toFixed(2)],scale:[+m.sprite.scale.x.toFixed(2),+m.sprite.scale.y.toFixed(2)],url:m.url,data:m.data&&{x:m.data.x,y:m.data.y,on:m.data.on,visible:m.data.visible,pose:m.data.pose}}:null},
      setActive(value){active=!!value;if(active)resize();else{clearTimeout(pending);pending=0;heroLabel.hidden=true}},
      setEditing(value){editing=!!value;setSelected(selected)},
      choose(value){if(value==='walls'){cutK=cutK>.3?.27:.42;try{localStorage.setItem('house-interior-walls',cutK>.3?'high':'low')}catch(e){}if(!FPI.on)applyCut(false);renderer.shadowMap.needsUpdate=true;schedule(true);return}if(value==='fp'){fpEnterI();return}if(FPI.on)fpExitI();panX=panZ=0;if(value==='detail'){zoom=isHome(current)?1.9:1.42;azimuth=.73;elevation=.51}else{zoom=1;azimuth=.79;elevation=.64}schedule(true)},
      setHour(hour){const night=hour<6||hour>=20;hemi.intensity=night?1.6:2.05;sunlight.intensity=night?1.8:3.3;sunlight.color.set(night?'#ffdaad':'#fff0d8');renderer.shadowMap.needsUpdate=true;schedule(true)},
      get active(){return active},get fp(){return FPI.on},get fpDebug(){return FPI.on?{x:FPI.x,z:FPI.z,door:fpDoorI(),W:current.W,H:current.H,armed:FPI.armed}:null},fpExit:fpExitI,
      project(x,z,y){const p=new T.Vector3(x,y||0,z).project(camera);return{x:(p.x+1)*stage.clientWidth/2,y:(1-p.y)*stage.clientHeight/2}},
      bench(n){const gl=renderer.getContext(),t0=performance.now();for(let i=0;i<(n||8);i++){azimuth+=.002;positionCamera();renderer.render(scene,camera);gl.finish()}azimuth-=.002*(n||8);dirty=true;schedule(true);return{ms:(performance.now()-t0)/(n||8),pr:renderer.getPixelRatio(),w:canvas.width,h:canvas.height,draws:renderer.info.render.calls,tris:renderer.info.render.triangles}},
      getSnapshot(){return{room:current?.id,frames,movingFrames,active,editing,selected,furniture:current?.furniture.filter(f=>!f.hidden).length,draws:renderer.info.render.calls,triangles:renderer.info.render.triangles,camera:{azimuth,elevation,zoom},actors:[...actorModels.values()].filter(m=>m.sprite.visible).length}}
    };
  }
})();
