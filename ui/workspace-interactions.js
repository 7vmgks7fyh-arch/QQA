/* Local, non-network touch responses. Hit regions follow the rendered mesh. */
'use strict';
(() => {
 const host=document.querySelector('#workspace-character');if(!host)return;
 const labels={head:'头发',cheek:'脸颊',shoulder:'肩膀',hand:'手',outfit:'衣装',foot:'鞋子',hair:'发梢',character:'角色',mouth:'嘴唇',chest:'胸口',groin:'腿间',['foot-left']:'左脚',['foot-right']:'右脚',
  forehead:'额头',['eye-left']:'左眼',['eye-right']:'右眼',['cheek-left']:'左脸颊',['cheek-right']:'右脸颊',neck:'颈部',waist:'腰部',['knee-left']:'左膝',['knee-right']:'右膝',['shoulder-left']:'左肩',['shoulder-right']:'右肩',['hand-left']:'左手',['hand-right']:'右手'};
 // 新增精细部位共用基础部位台词，左右侧不重复写。
 const BASE={'eye-left':'eye','eye-right':'eye','cheek-left':'cheek','cheek-right':'cheek','knee-left':'knee','knee-right':'knee','shoulder-left':'shoulder','shoulder-right':'shoulder','hand-left':'hand','hand-right':'hand'};
 const fine={
  deepseek:{forehead:['listen','shy',['额头这里……被你碰到就会想靠过去。','嗯，这样很舒服，可以再待一会儿吗？']],eye:['blink','shy',['眼睛被盯着看，会不好意思的。','别看太久啦，我会眨眼的。']],cheek:['surprise','shy',['脸颊好烫，是你手指的原因吧。','轻轻一下就好，别捏。']],neck:['shy','surprise',['脖子那里……有点敏感，别乱碰。','唔，被碰到的时候整个人都僵了一下。']],waist:['surprise','shy',['腰、腰不行，会站不住的。','抱一下可以，别掐那里。']],knee:['shy','settle',['膝盖撞到会疼的，小心一点。','蹲久了这里会酸，你倒是找到了。']],shoulder:['listen','nod',['肩膀借你靠一下，我正好也累了。','拍肩膀就知道是你在叫我。']],hand:['shy','happy',['手给你牵着，别松开。','掌心有点凉，帮我捂一下。']]},
  claude:{forehead:['lean','listen',['额头相触的时候，思路会忽然安静下来。','这样的距离，我允许。']],eye:['blink','shy',['你在看我的眼睛？那我先移开一会儿。','眼神这种东西，藏不住的。']],cheek:['blink','shy',['脸颊的热度，大概瞒不过你。','这样的触碰，值得记一笔。']],neck:['shy','listen',['颈侧需要谨慎对待，你懂的。','呼吸会乱，别怪我没提醒。']],waist:['surprise','think',['腰间的手，位置再往下就失礼了。','这样扶着，我反而更站不稳。']],knee:['surprise','settle',['膝盖是很诚实的部位，会先软下来。','走久了，这里确实需要休息。']],shoulder:['listen','nod',['肩上的重量，我接得住。','靠过来就好，不必解释。']],hand:['shy','listen',['手可以借你一会儿，翻页的时候要还我。','指尖相触，比言语更快。']]},
  gpt:{forehead:['happy','nod',['额头碰额头——同步完成！','这一下算充电，能量回满了。']],eye:['happy','laugh',['眼睛是镜头，别用手指戳啦。','对视三秒，我赢了吧？']],cheek:['surprise','laugh',['脸颊软软的，对吧？我知道。','捏一下要付表情包版权费。']],neck:['surprise','laugh',['脖子是方向盘，别乱转！','那里一碰我就想笑。']],waist:['surprise','laugh',['腰是敏感区，警告一次！','再挠我就真的跳起来了。']],knee:['happy','shake',['膝盖可是我弹跳的发动机。','蹲下的时候要扶着我哦。']],shoulder:['nod','happy',['肩膀随便拍，组队信号收到。','累的话靠一会儿，我不介意。']],hand:['happy','shy',['手伸出来——击掌！','握住就别放，我带你冲。']]},
  qwen:{forehead:['shy','nod',['额头……你靠得好近。','这样碰一下，心跳都乱了。']],eye:['shy','blink',['眼睛别盯着看啦，会想躲的。','眨一下就算回应了。']],cheek:['surprise','shy',['脸、脸颊很烫，你手凉凉的。','戳这里要打招呼的。']],neck:['shy','surprise',['脖子那里不可以，太痒了。','唔，别往那儿吹气。']],waist:['surprise','shy',['腰被碰到会缩起来的。','手放这里，我会不好意思。']],knee:['shy','happy',['膝盖蹲久了会酸，你也知道呀。','扶着我的话，就不那么累了。']],shoulder:['listen','nod',['肩膀借你，靠一会儿没关系。','有事就说，我在听。']],hand:['shy','happy',['手给你牵着走，慢一点。','袖子里藏着手也被你找到了。']]}};

 Object.assign(labels,window.WORKSPACE_TOUCH_CALIBRATION_DATA?.labels||{});
 const ordinary={forehead:['blink','happy',['是在看我有没有发烧吗？','额前的头发要被弄乱啦。']],neck:['listen','nod',['我在呢，有什么想说的？','这里有点痒，轻一点。']],waist:['lean','settle',['我调整一下站姿。','休息一下，再一起散步吧。']]};
 const ordinaryAlias={'eye-left':'cheek','eye-right':'cheek','cheek-left':'cheek','cheek-right':'cheek','knee-left':'foot','knee-right':'foot','shoulder-left':'shoulder','shoulder-right':'shoulder','hand-left':'hand','hand-right':'hand'};
 const intimate={
  deepseek:{mouth:['shy','shy',['唔……嘴巴的话，要等我准备好呀。','亲一下？那、那要先闭上眼睛。']],chest:['surprise','shy',['呀！那里……你怎么找到的。','胸口好热，是因为你一直看着吧。']],groin:['surprise','shy',['笨蛋，那里不可以随便碰啦……','别、别一直戳那里，我会站不稳的。']],['foot-left']:['shy','happy',['脚也一样会痒的哦。','要帮我揉揉吗？就一下下。']],['foot-right']:['shy','shake',['轻一点，脚背很敏感的。','被你碰到了，整条腿都软了一下。']]},
  claude:{mouth:['blink','shy',['嘴唇上的触碰……我会记很久。','这样打断我的话，我倒是并不介意。']],chest:['surprise','listen',['你把手放在这里，我就没法专心了。','心跳很快，你听得见吗？']],groin:['blink','shy',['那里……你确定要继续吗？','这种试探有点危险，我并不讨厌。']],['foot-left']:['surprise','settle',['脚踝很脆弱，请温柔一些。','散步之后，这里确实有些累了。']],['foot-right']:['shy','listen',['这样一碰，我就要靠着你站了。','重心被你弄乱了。']]},
  gpt:{mouth:['happy','shy',['哦——直接进攻嘴巴！有趣。','亲一下就算打卡完成啦。']],chest:['surprise','laugh',['那里是引擎盖，别乱拆！','咳，被你按到的话会有点喘不上气。']],groin:['surprise','shy',['喂喂，那里是禁区诶！','你胆子真大……不过我不拦你。']],['foot-left']:['happy','laugh',['脚底板怕痒啦，别再挠了！','我的鞋可是认真挑的。']],['foot-right']:['laugh','shake',['再碰就要跳起来了！','好啦好啦，脚交给你一会儿。']]},
  qwen:{mouth:['shy','blink',['唔——嘴、嘴唇不行啦……','要说话就好好说呀。']],chest:['surprise','shy',['那里……你怎么一碰就找到了。','衣袖挡不住了，不许看。']],groin:['surprise','blink',['别、别碰那里！太近了。','你手放哪呢，给我收回去……先别收。']],['foot-left']:['shy','happy',['裙摆下面，你倒是很会找地方。','脚被你握住，跑不掉了。']],['foot-right']:['blink','shake',['轻点，站了这么久有点酸。','再碰我就踢你——只是说说。']]}};
 const profiles={
  deepseek:{head:['shy','happy',['呜……头发要被摸乱啦。不过，再一下也可以。','鲸鱼娘收到摸头奖励，今天也会认真陪着你。']],cheek:['surprise','shy',['咦？脸颊不是按钮啦……你是不是在逗我？','被你发现了，我刚刚有一点点脸红。']],shoulder:['listen','nod',['我在呢。肩膀轻轻一碰，就知道是你来了。','辛苦啦。要不要先把今天的烦恼告诉我？']],hand:['shy','happy',['手有点凉？那就这样，陪你待一会儿。','轻轻碰一下就好，我不会走开的。']],outfit:['lean','happy',['这条蝴蝶结是认真整理过的，好看吗？','女仆装检查通过！接下来想一起做什么？']],foot:['surprise','shake',['小心哦，别踩到我的鞋尖。','是在提醒我休息吗？那我们坐一会儿吧。']],hair:['lean','shy',['发梢像小浪花一样……轻一点，会痒。','这里可不是鲸鱼尾巴，不过也要温柔一点呀。']]},
  claude:{head:['lean','happy',['嗯？这是对认真思考的奖励吗？那我收下了。','头发被你弄乱之前，先让我记住这一刻。']],cheek:['blink','shy',['这样的突然袭击，会让我忘记刚才读到哪里。','脸有些热……也许不是窗边阳光的缘故。']],shoulder:['listen','nod',['我在听。你不必急着把话组织得很完美。','需要一个能依靠的同伴时，叫我就好。']],hand:['shy','listen',['这只手刚翻过书页，现在可以留给你一会儿。','慢一点。重要的事情，值得认真回应。']],outfit:['think','happy',['你是在研究衣服的纹样，还是在找话题？','领结没有歪吧？谢谢你替我留意这些细节。']],foot:['surprise','settle',['这里也能引起你的好奇心吗？小心别绊到。','散步的邀请，我会认真考虑。先把手头这页看完。']],hair:['lean','happy',['别拉发梢哦。它们今天已经很努力地保持整齐了。','这一缕总是不听话……你倒是一下就找到了。']]},
  gpt:{head:['happy','nod',['摸头充电中——好啦，今天的好心情满格！','白龙少女收到奖励！这次轮到我夸夸你。']],cheek:['surprise','laugh',['哇，偷袭！你是不是想看我笑？','脸颊检测：有一点烫。原因嘛……先保密。']],shoulder:['nod','happy',['叫我吗？随时待命！我们一起把事情搞定。','别一个人硬撑呀，拍一下肩膀就是组队成功。']],hand:['happy','shy',['击掌！今天也一起完成一件小事吧。','碰到啦！说好了，下一次冒险也要带上我。']],outfit:['lean','happy',['这可是我认真挑的搭配，眼光不错嘛！','衣装检查？没问题，但夸奖也要一起交上来。']],foot:['surprise','laugh',['嘿，鞋尖可不是启动按钮！','想叫我出去走走？这个提议我喜欢。']],hair:['surprise','happy',['小心我的发梢，它们今天有自己的想法！','被发现了！这一撮怎么梳都不肯乖乖待着。']]},
  qwen:{head:['shy','nod',['慢一点，发饰要歪啦……好吧，只许再摸一下。','这是夸奖吗？那我就当作是了。']],cheek:['surprise','shy',['你、你怎么突然戳这里！先打声招呼呀。','才没有害羞，只是……你离得有点近。']],shoulder:['listen','nod',['嗯，我在。遇到什么事了？我们一起想办法。','有话直说就好，不用一直轻轻拍我啦。']],hand:['shy','happy',['袖子里藏着手，也被你找到啦。','拉钩也可以，但答应的事要记得做到。']],outfit:['lean','happy',['这是汉服的系带，别弄松了哦。','你注意到衣纹了？看来今天的搭配没有白费心思。']],foot:['surprise','shake',['看路呀，别踩到裙摆。','想约我散步就直说嘛，绕这么大一个弯。']],hair:['shy','lean',['发带要轻轻碰，它可没有看起来那么结实。','别把发梢当书签啦。要我陪你读书，可以直接说。']]}
 };
 const counts=new Map(),actionBags=new Map(),previousActions=new Map();let last=null,lastAt=-Infinity,down=null;
 function nextAction(id){
  let bag=actionBags.get(id)||[];
  if(!bag.length){
   bag=Object.keys(window.WorkspaceActions?.catalog||{}).filter(key=>!['idle','settle'].includes(key));
   for(let i=bag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
   if(bag.length>1&&bag[bag.length-1]===previousActions.get(id))[bag[0],bag[bag.length-1]]=[bag[bag.length-1],bag[0]];
  }
  const action=bag.pop()||'nod';actionBags.set(id,bag);previousActions.set(id,action);return action;
 }
   function inPolygon(x,y,polygon){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const [xi,yi]=polygon[i],[xj,yj]=polygon[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;}return inside;}
  function classify(hit){
   const {x,y,headBox:b,anatomy:a,faceVisible}=hit;
   if(!Number.isFinite(x)||!Number.isFinite(y))return 'character';
    if(Number.isInteger(hit.poseIndex)&&hit.poseIndex>=0){
     // Calibrated small landmarks take precedence; legacy regions remain intact.
      const calibrated=window.WorkspaceTouchCalibration?.hit(hit.id,hit.poseIndex,x,y);
      if(calibrated)return calibrated.part;
     const ero=window.WorkspaceTouchErogenous?.hit(hit.id,hit.poseIndex,x,y);
     if(ero)return ero.part;
     const painted=window.WorkspaceTouchRegions?.classify(hit.id,hit.poseIndex,x,y);
     if(painted)return painted;
     return 'outfit';
    }
    if(!b)return 'outfit';
   const [l,t,r,bottom]=b,w=r-l,h=bottom-t;
   const eyes=(hit.eyes||[]).map(e=>e.center).filter(p=>Array.isArray(p)&&p.every(Number.isFinite));
   if(faceVisible&&Array.isArray(hit.mouth)&&eyes.length){
    const mx=hit.mouth[0],my=hit.mouth[1],eyeY=eyes.reduce((s,p)=>s+p[1],0)/eyes.length;
    const cx=(mx+eyes.reduce((s,p)=>s+p[0],0)/eyes.length)/2,cy=(eyeY+my)/2;
    const rx=Math.max(w*.13,...eyes.map(p=>Math.abs(p[0]-cx)+w*.07)),ry=Math.max(h*.1,Math.abs(my-eyeY)*.85);
    if(((x-cx)/rx)**2+((y-cy)/ry)**2<=1)return 'cheek';
   }
   if(faceVisible&&x>=l&&x<=r&&y>=t&&y<=bottom)return 'head';
   // Pose-local masks above replace the old unmarked-pose exit.
   if(a?.hands&&a.hands.some(p=>Math.hypot(x-p[0],y-p[1])<64))return 'hand';
   if(a?.shoulders&&a.shoulders.some(p=>Math.hypot(x-p[0],y-p[1])<60))return 'shoulder';
   if(a?.feet&&a.feet.some(p=>Math.hypot(x-p[0],y-p[1])<85))return 'foot';
   if((hit.hairPolygons||[]).some(p=>inPolygon(x,y,p)))return 'hair';
   return 'outfit';
  }
  const indicator=document.createElement('div');indicator.className='workspace-touch-indicator';indicator.hidden=true;indicator.setAttribute('role','status');document.body.append(indicator);let indicatorTimer=null;
  function indicate(hit,clicked=false,accepted=false,line=''){
   clearTimeout(indicatorTimer);const part=classify(hit);
   indicator.textContent=part==='character'?'当前姿势：此处尚未标定部位':labels[part];
   if(clicked)indicator.textContent+=accepted?' · 已触发动作，等待模型回应':' · 已触发动作';
   if(clicked&&line)indicator.textContent+=' · '+(line.length>26?line.slice(0,26)+'…':line);
   indicator.hidden=false;indicatorTimer=setTimeout(()=>{indicator.hidden=true;},clicked?2600:900);
  }
function available(){return !document.hidden&&!document.body.classList.contains('workspace-panel-open')&&document.querySelector('#workspace-character-select')?.getAttribute('aria-busy')!=='true';}
 function pool(id,part){
   // 精细部位（额头/眼/颈/腰/膝/左右肩手）优先，其次沿用旧部位表。
   const f=fine[id]?.[BASE[part]||part];
   if(f)return {actions:[f[0],f[1]],lines:f[2]};
   const normal=ordinary[part];
   if(normal)return {actions:[normal[0],normal[1]],lines:normal[2]};
   if(ordinaryAlias[part]){const base=profiles[id]?.[ordinaryAlias[part]];if(base)return {actions:[base[0],base[1]],lines:base[2]};}
  const ero=intimate[id]?.[part];
  if(ero)return {actions:[ero[0],ero[1]],lines:ero[2]};
  const base=profiles[id]?.[part];
  if(base)return {actions:[base[0],base[1]],lines:base[2]};
  return null;
 }
 function respond(hit){
  if(!hit||!profiles[hit.id]||!available()||hit.id!==document.body.dataset.companion||performance.now()-lastAt<850)return false;
  const part=classify(hit),key=hit.id+':'+part,index=counts.get(key)||0,entry=pool(hit.id,part);
  const detail={id:hit.id,part,label:labels[part],poseIndex:hit.poseIndex??-1,accepted:false};
  document.dispatchEvent(new CustomEvent('workspace-touch',{detail}));
  const line=entry?entry.lines[index%entry.lines.length]:'';
  indicate(hit,true,detail.accepted,line);
  // Local feedback is independent of model acceptance and pending QQ requests.
  const action=entry?entry.actions[index%entry.actions.length]:nextAction(hit.id);
  counts.set(key,index+1);lastAt=performance.now();last={id:hit.id,part,text:line,action};
  host.dataset.touched=part;host.dataset.touchAction=action;
   document.dispatchEvent(new CustomEvent('workspace-touch-response',{detail:{id:hit.id,part,index,text:line,action}}));
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.body.classList.contains('wl-motion-off')){
    const response=last;
    const play=()=>{if(last===response&&available()&&document.body.dataset.companion===hit.id)window.WorkspaceRig?.sequence([action,'settle']);};
    const change=window.WorkspaceRandomActions?.click();
    if(change)Promise.resolve(change).then(play,play);else play();
   }
  return true;
 }
 host.addEventListener('pointerdown',e=>{if(e.button===0)down={id:e.pointerId,x:e.clientX,y:e.clientY};});
 host.addEventListener('pointermove',e=>{if(down||!available())return;const hit=window.WorkspaceRig?.hitTest(e.clientX,e.clientY);if(hit)indicate(hit);else indicator.hidden=true;});
  host.addEventListener('pointerleave',()=>{indicator.hidden=true;});
  host.addEventListener('pointercancel',()=>{down=null;});
 host.addEventListener('click',e=>{
  if(e.detail===0){const g=window.WorkspaceRig?.interactionGeometry();if(g)respond({...g,x:(g.headBox[0]+g.headBox[2])/2,y:g.headBox[1]+(g.headBox[3]-g.headBox[1])*.25});return;}
  const start=down;down=null;if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)return;
  respond(window.WorkspaceRig?.hitTest(e.clientX,e.clientY));
 });
 document.addEventListener('workspace-characterchange',()=>{delete host.dataset.touched;down=null;});
 host.title='点击切换随机动作，并由已配置模型回应点击部位（可能产生 API 费用）';
 window.WorkspaceInteractions={classify,pool,inspect:()=>({last:last?{...last}:null,regions:{...labels},characters:Object.keys(profiles)})};
})();

