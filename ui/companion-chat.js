'use strict';
(() => {
 const q=s=>document.querySelector(s), input=q('#companion-input'), bubble=q('#companion-bubble'), reply=q('#companion-reply');
 const names={deepseek:'DeepSeek',claude:'Claude',gpt:'GPT',qwen:'Qwen'};
 const shared={messages:[],draft:'',reply:'',lastAssistantId:null,model:'',pendingId:'',ownerQQ:'',personaName:''};
 let historyRevision=0, replyHistorySync=null;
 let current=document.body.dataset.companion||'deepseek', controller=null, serial=0, typing=null, syncing=false, closing=false;
 let touchTimer=null,touchActive=false,hideTimer=null;
 function hideBubble(){clearTimeout(hideTimer);hideTimer=null;bubble.hidden=true;}
 function finishBubble(){clearTimeout(hideTimer);hideTimer=setTimeout(()=>{hideTimer=null;bubble.hidden=true;},2000);}
 const pendingKey='qqa-owner-chat-pending';
 // 角色说日语：模型偶尔会漏成中文，朗读层只吃日语。这里给中文回复补一句角色口吻的日语，
 // 拼在原文后面，既不改气泡里显示的内容，也不让 voice 层白跑一次合成。
 const JA_LINE=/[\u3041-\u309F\u30A0-\u30FF]/;
 function localizeReply(text){
  const s=String(text||'');
  if(!s||JA_LINE.test(s))return s;
  const t=s.replace(/[\s。！？…~～]+$/,'');
  let ja='';
  if(/在|嗯|在的|这边/.test(t)&&t.length<=12)ja='うん、ここにいるよ。';
  else if(/晚安|睡/.test(t))ja='おやすみ。ゆっくり休んでね。';
  else if(/早/.test(t))ja='おはよう。今日も一緒にいようね。';
  else if(/[?？]/.test(s))ja='どうしたの？聞かせて。';
  else if(/喜欢|爱/.test(t))ja='わたしも、あなたのことが大好きだよ。';
  else ja='うん、ちゃんと聞いてるよ。';
  // 先日语后中文：气泡和角色嘴里一致，别让「DeepSeek在的怎么了？…」这种中文打头。
  return ja+' '+s;
 }
 function savedRequest(){try{const value=JSON.parse(sessionStorage.getItem(pendingKey)||'null');return value&&typeof value.requestId==='string'&&(!value.ownerQQ||!shared.ownerQQ||value.ownerQQ===shared.ownerQQ)?value:null;}catch{return null;}}
 function forgetRequest(id){try{const value=JSON.parse(sessionStorage.getItem(pendingKey)||'null');if(!id||value?.requestId===id)sessionStorage.removeItem(pendingKey);}catch{}}
 function clearTouch(restore=false){
  clearTimeout(touchTimer);touchTimer=null;
  if(!touchActive)return;
  touchActive=false;delete document.body.dataset.companionTouch;delete bubble.dataset.touch;window.WorkspaceRig?.talk(false);
  if(restore){hideBubble();q('#companion-status').textContent='主人会话';positionBubble();}
 }
 document.addEventListener('workspace-touch',e=>{
  const d=e.detail;if(!d||d.id!==current||controller||typing||document.body.classList.contains('workspace-panel-open'))return;
  if(savedRequest()){q('#companion-feedback').textContent='上一条发送结果待确认，请先查看记录';return;}
  clearTouch();touchActive=true;document.body.dataset.companionTouch='true';bubble.dataset.touch=d.part;
  q('#companion-status').textContent=d.label+' · 正在回应';d.accepted=true;
  void sendMessage(`（界面互动）我轻轻点击了${d.label}。请自然回应。`,{type:'touch',part:d.part,poseIndex:d.poseIndex??-1});positionBubble();
 });
 const tail=document.createElementNS('http://www.w3.org/2000/svg','svg');
 tail.classList.add('companion-mouth-tail');tail.setAttribute('aria-hidden','true');
 const triangle=document.createElementNS(tail.namespaceURI,'polygon');tail.append(triangle);bubble.prepend(tail);
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 function fallbackMouth(){
  const im=q('#workspace-character-image'),r=im.getBoundingClientRect();
  const spec=window.WORKSPACE_RIG_DATA?.find(s=>s.id===current);if(!spec||!im.naturalWidth)return null;
  const scale=Math.min(r.width/im.naturalWidth,r.height/im.naturalHeight);
  return {x:r.left+(r.width-im.naturalWidth*scale)/2+spec.mouth[0]/1024*im.naturalWidth*scale,y:r.bottom-im.naturalHeight*scale+spec.mouth[1]/1536*im.naturalHeight*scale};
 }
 function positionBubble(anchor){
  if(bubble.hidden||document.hidden||document.body.classList.contains('workspace-panel-open'))return;
  const live=window.WorkspaceRig?.mouthAnchor();
  const mouth=anchor?.id===current?anchor:live?.id===current?live:fallbackMouth();if(!mouth)return;
  // D 方案（body.home-d）：左边是欢迎语、右边是信息栏，气泡固定放在脸的右侧，宁可盖住一点信息栏也不挡欢迎语
  const homeD=document.body.classList.contains('home-d');
  const margin=12,side=homeD||innerWidth-mouth.x>=mouth.x?'right':'left';
  const menu=q('.wl-menu').getBoundingClientRect(),edge=innerWidth>=1100&&menu.left>mouth.x+180?menu.left-12:innerWidth-margin;
  const available=side==='right'?edge-mouth.x-52:mouth.x-52-margin;
  const width=Math.min(innerWidth-24,Math.max(innerWidth<550?170:220,Math.min(300,available)));
  bubble.style.width=width+'px';
  const height=bubble.offsetHeight,base=side==='right'?0:width;
  const x=clamp(side==='right'?mouth.x+60:mouth.x-width-60,margin,innerWidth-width-margin);
  // D 方案的导航是整列侧栏，它的 bottom 就是窗口底；上边界改看顶栏下面那条伙伴跑道
  const topbar=(homeD?q('#companion-road'):q('#tabs')).getBoundingClientRect().bottom+10;
  const y=clamp(mouth.y-54,Math.max(12,Math.min(topbar,mouth.y-20)),Math.max(topbar,innerHeight-height-12));
  bubble.style.left=x+'px';bubble.style.top=y+'px';
  const tipX=mouth.x-x+(side==='right'?8:-8),tipY=mouth.y-y,baseY=clamp(tipY,30,Math.max(30,height-25));
  triangle.setAttribute('points',`${base},${baseY-10} ${tipX},${tipY} ${base},${baseY+10}`);
  bubble.dataset.mouthX=String(mouth.x);bubble.dataset.mouthY=String(mouth.y);
 }
 document.addEventListener('workspace-mouthmove',e=>positionBubble(e.detail));
 new ResizeObserver(()=>positionBubble()).observe(bubble);
 q('#workspace-character-image').addEventListener('load',()=>positionBubble());
 function display(text){clearTimeout(hideTimer);hideTimer=null;reply.textContent=text;bubble.hidden=!text;positionBubble();}
 function cancel(){clearTouch();window.WorkspaceRig?.talk(false);serial++;controller?.abort();controller=null;clearInterval(typing);typing=null;q('#companion-send').hidden=false;q('#companion-stop').hidden=true;q('#companion-status').textContent='主人会话';}
 function render(){
  document.body.dataset.companion=current;const name=shared.personaName||names[current];q('#companion-chat-title').textContent=`和 ${name} 聊聊`;q('#workspace-dialogue-name').textContent=name;
  if(!controller&&!typing)hideBubble();input.value=shared.draft;q('#companion-model').textContent=shared.model||'';
  bubble.classList.remove('expanded');q('#companion-expand').setAttribute('aria-expanded','false');q('#companion-expand').textContent='展开';positionBubble();
 }
 document.addEventListener('workspace-characterchange',e=>{if(!Object.hasOwn(names,e.detail?.id))return;shared.draft=input.value;if(current!==e.detail.id)clearTouch();current=e.detail.id;render();});
 input.addEventListener('input',()=>{shared.draft=input.value;});
 input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();q('#companion-form').requestSubmit();}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&touchActive)clearTouch();if(!document.hidden)void syncHistory();});
 q('#workspace-motion').addEventListener('click',()=>{if(document.body.classList.contains('wl-motion-off'))clearTouch(true);});
 async function apiOwner(url,options={}){
  const response=await fetch(url,{...options,headers:{'content-type':'application/json','x-console-token':'qq-agent-console'},cache:'no-store'});
  const data=await response.json();if(!response.ok){const error=Error(data.error||'主人会话请求失败');error.status=response.status;throw error;}return data;
 }
 async function restoreHistory(){
  const revision=++historyRevision,data=await apiOwner('/api/companion/chat',{signal:AbortSignal.timeout(10000)});
   if(revision!==historyRevision)return null;
   const changed=shared.ownerQQ&&shared.ownerQQ!==data.ownerQQ;
  shared.ownerQQ=data.ownerQQ;shared.personaName=data.personaName||'机器人';shared.messages=(data.messages||[]).map(m=>({id:m.id,role:m.role,content:m.content,media:m.media||[]}));
  const latest=shared.messages.filter(m=>m.role==='assistant'&&m.content).at(-1);
   shared.reply=latest?.content||'';shared.lastAssistantId=latest?.id??null;
  if(changed){shared.pendingId='';shared.model='';forgetRequest();}
  q('#companion-chat-title').textContent=`和 ${shared.personaName} 聊聊`;q('#workspace-dialogue-name').textContent=shared.personaName;return data;
 }
 async function waitReply(id,signal){
  for(;;){
   const data=await apiOwner('/api/companion/chat?requestId='+encodeURIComponent(id),{signal});
   if(data.finished)return data;
   q('#companion-status').textContent=data.status==='waiting'?'等待主人会话处理…':'插件与模型处理中…';
   await new Promise((resolve,reject)=>{if(signal.aborted)return reject(new DOMException('停止等待','AbortError'));const stop=()=>{clearTimeout(timer);reject(new DOMException('停止等待','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},1200);signal.addEventListener('abort',stop,{once:true});});
  }
 }
 async function syncHistory(){
  if(syncing||controller||typing||replyHistorySync||document.hidden||closing)return;syncing=true;
  try{
   const previousId=shared.lastAssistantId,previousOwner=shared.ownerQQ,data=await restoreHistory();if(!data||controller||typing||closing)return;
   if(previousId!==null&&previousOwner===shared.ownerQQ&&shared.lastAssistantId!==previousId&&shared.reply){display(shared.reply);finishBubble();}q('#companion-model').textContent=shared.model||'';
   const saved=savedRequest(),pendingId=data.pending?.requestId||saved?.requestId;
   if(pendingId){shared.pendingId=pendingId;void runRequest({requestId:pendingId,text:saved?.text,interaction:saved?.interaction||null},false);}
   else{shared.pendingId='';q('#companion-stop').hidden=true;}
  }catch(error){if(!controller&&!closing)q('#companion-feedback').textContent=error.message;}
  finally{syncing=false;}
 }
 async function sendMessage(text,interaction=null){
  if(controller||typing||!text||text.length>4000)return;
  if(!interaction)clearTouch(true);
  const previous=savedRequest();
  if(previous&&(previous.text!==text||JSON.stringify(previous.interaction||null)!==JSON.stringify(interaction))){q('#companion-feedback').textContent='上一条发送结果待确认；请先查看记录或重试原消息，避免重复发送';return;}
  const requestId=previous?.requestId||crypto.randomUUID(),envelope={requestId,text,interaction,ownerQQ:shared.ownerQQ};
  try{sessionStorage.setItem(pendingKey,JSON.stringify(envelope));}catch{}
  return runRequest(envelope,true);
 }
 async function runRequest(envelope,submit){
  if(controller||typing||closing)return;
  const {requestId,text,interaction}=envelope,record=shared,request=++serial;
   historyRevision++; // An older background snapshot must not overwrite a new request.
  controller=new AbortController();const localController=controller,timeout=setTimeout(()=>localController.abort(),300000);
  shared.pendingId=requestId;q('#companion-send').hidden=true;q('#companion-stop').hidden=false;q('#companion-status').textContent=submit?'接入主人私聊…':'续接主人会话…';
  hideBubble();reply.textContent='';q('#companion-feedback').textContent='';
  try{
   if(submit)await apiOwner('/api/companion/chat',{method:'POST',body:JSON.stringify({requestId,text,...(interaction?{interaction}:{})}),signal:localController.signal});
   const data=await waitReply(requestId,localController.signal);if(request!==serial)return;
   forgetRequest(requestId);shared.pendingId='';
   replyHistorySync=restoreHistory().catch(()=>null).finally(()=>{replyHistorySync=null;});
   window.dispatchEvent(new Event('companion-statechange'));
   if(request!==serial)return;
   if(data.error)throw Error(data.error);
   if(['aborted','interrupted'].includes(data.status))throw Error('本轮已停止或服务重启；已留存的消息可在记录中查看');
   if(!data.reply){hideBubble();q('#companion-feedback').textContent='本轮没有文字回复；请在会话页查看图片、语音或工具结果';return;}
   document.dispatchEvent(new CustomEvent('workspace-chat-reply',{detail:{text:localizeReply(data.reply)}}));
    record.reply=data.reply;record.model=data.model||'';
   if(!interaction&&typeof text==='string'&&input.value.trim()===text){record.draft='';input.value='';}
   q('#companion-model').textContent=record.model||'主人会话 · 主模型';q('#companion-status').textContent='正在对你说';q('#companion-feedback').textContent=data.localOnly?'回复已显示；QQ 同步暂未成功':'';
   const chars=Array.from(data.reply);let index=0;display('');window.WorkspaceRig?.talk(true);
   const complete=()=>{if(interaction)clearTouch();window.WorkspaceRig?.talk(false);clearInterval(typing);typing=null;display(data.reply);finishBubble();q('#companion-status').textContent='';q('#companion-send').hidden=false;q('#companion-stop').hidden=true;document.dispatchEvent(new CustomEvent('workspace-chat-done',{detail:{text:localizeReply(data.reply),model:record.model||''}}));};
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)complete();else typing=setInterval(()=>{index+=Math.max(1,Math.ceil(chars.length/55));display(chars.slice(0,index).join(''));if(index>=chars.length)complete();},22);
  }catch(error){
   if(error.status&&error.status<500){forgetRequest(requestId);shared.pendingId='';}
   if(request!==serial)return;if(interaction)clearTouch();hideBubble();
   q('#companion-feedback').textContent=error.name==='AbortError'?'已停止等待；后台可能仍在处理，页面会自动同步结果':error.message;q('#companion-status').textContent='主人会话';
  }finally{clearTimeout(timeout);if(request===serial){controller=null;if(!typing){if(!reply.textContent)hideBubble();q('#companion-send').hidden=false;q('#companion-stop').hidden=!shared.pendingId;}}}
 }
 q('#companion-form').addEventListener('submit',e=>{e.preventDefault();void sendMessage(input.value.trim());});
 q('#companion-stop').addEventListener('click',async()=>{
  const id=shared.pendingId;if(!id){cancel();hideBubble();return;}
  const button=q('#companion-stop');button.disabled=true;
  try{await apiOwner('/api/companion/chat',{method:'POST',body:JSON.stringify({action:'stop',requestId:id}),signal:AbortSignal.timeout(10000)});forgetRequest(id);shared.pendingId='';cancel();hideBubble();q('#companion-feedback').textContent='已请求停止主人会话；已发到 QQ 的消息保留';}
  catch(error){q('#companion-feedback').textContent=error.message;}finally{button.disabled=false;}
 });
 q('#companion-new').textContent='清空输入';q('#companion-new').title='仅清空输入，不删除主人 QQ 的聊天记录';
 q('#companion-new').addEventListener('click',()=>{shared.draft='';input.value='';q('#companion-feedback').textContent='输入已清空；主人历史和长期记忆保持不变';});
 q('#companion-expand').addEventListener('click',()=>{const open=bubble.classList.toggle('expanded');q('#companion-expand').setAttribute('aria-expanded',String(open));q('#companion-expand').textContent=open?'收起':'展开';});
 q('#companion-history').addEventListener('click',async()=>{
  const content=q('#companion-history-content');content.textContent='读取主人 QQ 历史…';q('#companion-history-dialog').showModal();
  try{await restoreHistory();content.replaceChildren();for(const m of shared.messages){const article=document.createElement('article'),label=document.createElement('strong'),text=document.createElement('p');label.textContent=m.role==='user'?'主人':'机器人';text.textContent=m.content||(m.media.length?'[图片、语音或其他媒体]':'[非文字消息]');article.append(label,text);content.append(article);}if(!shared.messages.length)content.textContent='暂无主人私聊记录。';}
  catch(error){content.textContent=error.message;}
 });
 q('#companion-history-close').addEventListener('click',()=>q('#companion-history-dialog').close());
 window.addEventListener('resize',positionBubble);window.addEventListener('pagehide',()=>{closing=true;clearInterval(syncTimer);cancel();});
 window.addEventListener('pageshow',()=>{if(closing){closing=false;syncTimer=setInterval(()=>void syncHistory(),15000);void syncHistory();}});
 document.addEventListener('workspace-tabchange',()=>{if(document.body.classList.contains('workspace-panel-open'))clearTouch();else{positionBubble();void syncHistory();}});
 render();q('#companion-feedback').textContent='';
 let syncTimer=setInterval(()=>void syncHistory(),15000);void syncHistory();
})();
