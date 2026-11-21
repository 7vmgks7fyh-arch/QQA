/* Reference-layout companion console. Live reads only; EmotionPage owns config edits. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const routes = { overview:'/api/remote/state', daily:'/api/remote/daily', diary:'/api/remote/diary', brain:'/api/emotion/brain', body:'/api/remote/body', continuity:'/api/emotion/continuity' };
  const titles = { overview:'情绪动态', daily:'日常生活', diary:'日记与记忆', config:'全部功能配置', brain:'认知脑视图', body:'她的身体', continuity:'事情延续' };
  let brainChat='', brainTurn='', brainNode='attention';
  const brainCoords={perception:[156,276],attention:[246,127],body:[480,284],memory:[445,364],language:[166,356],imagination:[402,171],time:[209,414],thought:[233,204],judgment:[188,155],learning:[455,207],execution:[274,284],emotion:[401,289],motivation:[246,348],value:[277,180],intention:[387,229],self:[371,117],social:[489,347],expression:[185,217],unconscious:[394,424],metacognition:[436,127],sleep:[325,479]};
  const brainPlayer={key:'',data:null,events:[],cursor:0,playing:false,follow:true,speed:1,timing:'compressed',elapsed:0,last:0,frame:null,active:new Map(),signals:[],selected:null,zoom:1,x:0,y:0,detached:false};
  const brainEl=selector=>host()?.querySelector(selector);
  const brainDelay=i=>{const b=brainPlayer;const gap=i>0?Math.max(0,Number(b.events[i]?.at)-Number(b.events[i-1]?.at)):0;return (b.timing==='actual'?gap:Math.max(180,Math.min(1500,gap)))/b.speed;};
  function stopBrain(){const b=brainPlayer;if(b.frame!==null)clearTimeout(b.frame);b.frame=null;b.last=0;b.detached=true;}
  function resumeBrain(){const b=brainPlayer;if(b.frame===null&&b.playing&&!paused&&!document.hidden&&mode==='brain'&&!b.detached)b.frame=setTimeout(()=>brainTick(performance.now()),40);}
  function brainTick(now){const b=brainPlayer;b.frame=null;if(!b.playing||paused||document.hidden||mode!=='brain'||b.detached){b.last=0;return;}if(b.last)b.elapsed+=Math.min(250,now-b.last);b.last=now;
    let count=0;while(b.cursor<b.events.length&&b.elapsed>=brainDelay(b.cursor)&&count++<100){b.elapsed-=brainDelay(b.cursor);fireBrain(b.events[b.cursor++],now);}
    renderBrainActivity(now);
    if(b.cursor===b.events.length&&!b.follow&&!b.active.size&&!b.signals.length)b.playing=false;
    syncBrainControls();
    if(b.playing&&(b.cursor<b.events.length||b.active.size||b.signals.length))resumeBrain();else b.last=0;
  }
  function fireBrain(e,now){const b=brainPlayer;const a=b.active.get(e.chain);b.active.set(e.chain,{at:now,count:Math.min(5,(a?.count||0)+1),status:e.status});b.selected=e;
    // Animate only explicit runtime provenance. A design edge or adjacent timestamp is not evidence.
    for(const id of e.causeIds||[]){const source=b.events.find(x=>x.id===id);if(source&&source.chain!==e.chain&&source.turnId===e.turnId&&source.at<=e.at)b.signals.push({from:source.chain,to:e.chain,at:now});}
    const label=brainEl('[data-brain-playback]');if(label)label.textContent=(b.follow?'实时队列':'历史回放')+' · '+(b.data.chains.find(x=>x.id===e.chain)?.label||e.chain)+'：'+e.summary;
    paintBrainDetail();
  }
  function renderBrainActivity(now=performance.now()){
    const b=brainPlayer;brainEl('.brain-graph')?.querySelectorAll('[data-brain-node]').forEach(n=>{const a=b.active.get(n.dataset.brainNode),age=a?now-a.at:Infinity,live=age<1800;n.classList.toggle('firing',live);n.style.setProperty('--activity',live?String((1-age/1800)*Math.min(.7,.18+a.count*.1)):'0');if(!live)b.active.delete(n.dataset.brainNode);});
    brainEl('.brain-regions')?.querySelectorAll('[data-region]').forEach(n=>{let level=0;for(const c of b.data?.chains||[]){if(c.region!==n.dataset.region)continue;const a=b.active.get(c.id);if(a)level+=Math.max(0,1-(now-a.at)/1800)*a.count;}n.style.opacity=effects&&!reduced()?String(Math.min(.65,level*.16)):'0';});
    b.signals=b.signals.filter(x=>now-x.at<850);const layer=brainEl('.brain-signals');if(layer)layer.innerHTML=effects&&!reduced()?b.signals.map(x=>{const p=brainCoords[x.from],q=brainCoords[x.to];if(!p||!q)return '';const t=Math.min(1,(now-x.at)/850),u=1-t;return '<circle class="brain-signal" r="3.5" cx="'+(u*u*p[0]+2*u*t*325+t*t*q[0])+'" cy="'+(u*u*p[1]+2*u*t*((p[1]+q[1])/2-35)+t*t*q[1])+'"/>';}).join(''):'';
  }
  function ingestBrain(d){const b=brainPlayer,key=d.chatKey+':'+(d.turn?.id||'empty'),items=(d.events||[]).slice().reverse(),changed=b.key!==key;b.data=d;
    if(changed){stopBrain();Object.assign(b,{key,events:items,cursor:0,elapsed:0,active:new Map(),signals:[],selected:null,playing:true,follow:!brainTurn});}
    else{const ids=new Set(b.events.map(e=>e.id));for(const e of items)if(!ids.has(e.id)){b.events.push(e);ids.add(e.id);}if(b.events.length>500&&b.cursor>200){const trim=b.cursor-100;b.events.splice(0,trim);b.cursor-=trim;}}
    b.detached=false;const notice=brainEl('.brain-notice');if(notice)notice.innerHTML=esc((d.notice||'')+(!d.enabled?' · 认知记录已关闭，显示存档':'')+(d.health?.error?' · 日志读取异常：'+d.health.error:''))+brainCapabilityStatus(d);brainEl('.brain-graph')?.querySelectorAll('[data-brain-node]').forEach(n=>{const status=d.turn?.nodes?.[n.dataset.brainNode]?.status||'idle';for(const name of ['completed','running','waiting','skipped','error','idle'])n.classList.toggle(name,name===status);});paintBrainDetail();syncBrainControls();resumeBrain();
  }
  function syncBrainControls(){const b=brainPlayer,states=new Map(b.events.slice(0,b.cursor).map(e=>[e.chain,e.status]));brainEl('.brain-graph')?.querySelectorAll('[data-brain-node]').forEach(n=>{const status=states.get(n.dataset.brainNode)||'idle';for(const name of ['completed','running','waiting','skipped','error','idle'])n.classList.toggle(name,name===status);const chain=b.data?.chains?.find(x=>x.id===n.dataset.brainNode);n.setAttribute('aria-label',(chain?.label||n.dataset.brainNode)+' '+(brainStatus[status]||'未触发'));});const slider=brainEl('[data-brain-seek]');if(slider){slider.max=b.events.length;slider.value=b.cursor;slider.setAttribute('aria-valuetext',b.cursor+' / '+b.events.length+' 个事件');}const count=brainEl('[data-brain-progress]');if(count)count.textContent=b.cursor+' / '+b.events.length;const play=brainEl('[data-brain-play]');if(play)play.textContent=b.playing?'暂停播放':'继续播放';const follow=brainEl('[data-brain-follow]');if(follow)follow.textContent=b.follow?'实时跟随中':'返回实时';const event=b.events[b.cursor-1],time=brainEl('[data-brain-time]');if(time)time.textContent=event?new Date(event.at).toLocaleTimeString('zh-CN'):'尚未开始';const compressed=brainEl('[data-brain-compression]');if(compressed)compressed.textContent=b.timing==='compressed'?'长等待压缩至 1.5 秒；同时间事件展开':'真实记录间隔（按倍速缩放）';}
  function seekBrain(value){const b=brainPlayer;b.cursor=Math.max(0,Math.min(b.events.length,Number(value)||0));b.elapsed=0;b.last=0;b.active.clear();b.signals=[];b.selected=b.events[b.cursor-1]||null;renderBrainActivity();paintBrainDetail();syncBrainControls();}
  function paintBrainDetail(){const b=brainPlayer,d=b.data;if(!d)return;const chain=d.chains?.find(x=>x.id===brainNode),current=b.selected?.chain===brainNode?b.selected:null,recorded=current||(b.events.slice(0,b.cursor).reverse().find(x=>x.chain===brainNode)),n=recorded,old=recorded&&!Object.hasOwn(recorded,'output'),out=old?null:n?.output;let cards='';
    if(out?.changes)cards+='<div class="brain-evidence"><b>情绪变化 · 对比上轮快照</b>'+out.changes.map(x=>'<div>'+esc(x.label)+' '+esc(x.before)+' → '+esc(x.after)+' ('+(x.delta>0?'+':'')+esc(x.delta)+')</div>').join('')+(out.comparison==='no-baseline'?'<p>首次快照，无对比基线</p>':'')+'</div>';
    if(out?.dominant)cards+='<div class="brain-evidence"><b>当前情绪 · 角色模拟</b>'+out.dominant.map(x=>'<span>'+esc(x.label)+' '+esc(x.value)+'</span>').join('')+'</div>';
    if(out?.hits)cards+='<div class="brain-evidence"><b>同会话检索 · '+out.hits.length+' 条</b>'+out.hits.map(x=>'<p>'+esc(x.text)+'<small>'+esc(typeof x.source==='object'?JSON.stringify(x.source):x.source)+'</small></p>').join('')+'</div>';
    const allocation=out?.unit?out:out?.selection;if(allocation)cards+='<div class="brain-evidence"><b>统一注入预算</b><p>'+esc(allocation.used)+' / '+esc(allocation.budget)+' UTF-8 字节</p><p>本轮省略 '+esc(allocation.omitted?.length||0)+' 项 · 持久化记忆删除 '+esc(allocation.memoryDeleted||0)+' 条</p>'+(allocation.omitted||[]).slice(0,12).map(x=>'<p>'+esc(x.kind)+' · '+esc(x.reason)+'</p>').join('')+'</div>';
    if(out?.candidates)cards+='<div class="brain-evidence"><b>行动选择 · '+esc(out.selected||'候选')+'</b>'+out.candidates.map(x=>'<p>'+esc(x.id)+' · '+esc(x.score)+' · '+(x.eligible?'适用':'条件未满足')+'<small>'+esc((x.reasons||[]).join('；'))+'</small></p>').join('')+'</div>';
    if(out?.prediction)cards+='<div class="brain-evidence"><b>事前预测 · 非完成证明</b><p>'+esc(out.prediction.action)+' · 明确反馈条件下正向概率 '+esc(Number(out.prediction.feedback?.probability||0).toFixed(2))+' · 样本 '+esc(out.prediction.feedback?.samples||0)+'</p></div>';
    if(out?.neural||out?.experienceSelf?.neural){const n=out.neural||out.experienceSelf.neural;cards+='<div class="brain-evidence"><b>实验性脉冲网络 · '+esc(n.enabled===false?'已关闭':'决策记录')+'</b><p>48个循环LIF单元 · 兴奋36 / 抑制12 · 有来源反馈调节输出连接</p>'+(n.states||[{lastTrace:n}]).map(s=>{const t=s.lastTrace||{};return '<p>'+esc(s.context||'本轮候选排序')+'<small>循环连接 '+esc(s.recurrentSynapses||t.recurrentSynapses||384)+' · 反馈学习 '+esc(s.learningCount??t.learningIds?.length??0)+' · 内部学习 '+esc(s.recurrentLearningCount??t.recurrentLearningIds?.length??0)+' · 表征 '+esc(t.representationVersion||'legacy-context-bucket-v1')+' · 时距 '+esc(t.timeAware?String(t.elapsedMs||0)+'ms':'离散步')+' · 冻结 '+esc(t.learningFrozen?'是':'否')+' · 已撤回 '+esc(s.retractedLearning??t.retractedLearning??0)+'<br>选择 '+esc(t.selected||'暂无')+' · 原选择 '+esc(t.baseSelected||'暂无')+' · 变更 '+esc(t.changedSelection?'是':'否')+'<br>决策ID '+esc(t.decisionId||s.lastDecisionId||'暂无')+'</small></p>';}).join('')+'<p>状态跨决策保留；仅调整可用候选排序，不证明主观体验。</p></div>';}
    if(brainNode==='self'&&out?.tools)cards+='<div class="brain-evidence"><b>能力自我模型 · 仅当前可用工具</b>'+out.tools.slice(0,20).map(x=>'<p>'+esc(x.id)+' · 回执概率 '+esc(Number(x.probability).toFixed(2))+' · 样本 '+esc(x.samples)+'<small>95%近似区间 '+esc((x.interval||[]).map(v=>Number(v).toFixed(2)).join('–'))+' · '+(x.uncertain?'样本不足，保持不确定':'基于历史宿主回执；不代表结果正确')+'</small></p>').join('')+'</div>';
    {const k=out?.cognitiveKernel||out?.experienceSelf?.cognition;if(k){const w=k.workspace||{},pending=k.pending||[];cards+='<div class="brain-evidence"><b>统一事件闭环 · v'+esc(k.revision||0)+'</b><p>世界主张 '+esc(k.world?.claims??(Array.isArray(k.world)?k.world.length:0))+' · 核验事实 '+esc(k.world?.facts||0)+' · 工作空间 '+esc(w.items?.length||0)+'</p><p>语义模式 '+esc(k.semanticMode||k.budget?.semanticAdapter||'lexical-fallback')+' · 规则候选与主模型解释保留不确定性</p>'+(w.items||[]).map(x=>'<p>'+esc(x.title)+'<small>'+esc(x.id)+' · '+esc(x.status)+' / '+esc(x.state)+'<br>依赖 '+esc((x.dependsOn||[]).join(', ')||'无')+'</small></p>').join('')+'<p>未结算动作 '+esc(pending.filter(x=>['pending','uncertain'].includes(x.status)).length)+(k.health?.lastError?' · '+esc(k.health.lastError):'')+'</p><p>发送、用户确认、客观核验分离；原事件可通过 cognitive_event event 按ID展开。</p></div>';}}
    if(out?.experienceSelf){const sm=out.experienceSelf,p=sm.persistent||{};cards+='<div class="brain-evidence"><b>长期经历与可修订自我</b><p>'+esc(p.backend||sm.mode)+' · 原话 '+esc(p.messages||0)+' · 记忆 '+esc(p.records||0)+' · 经历 '+esc(p.experiences||0)+' · 判断 '+esc(p.claims||0)+'</p>'+(sm.claims||[]).map(x=>'<p>'+esc(x.statement)+'<small>'+esc(x.category)+' · '+esc(x.status)+' · v'+esc(x.version)+' · 行为权重 '+esc(x.behaviorWeight||0)+'<br>支持：'+esc((x.supportIds||[]).join(', ')||'暂无')+'<br>反例：'+esc((x.counterIds||[]).join(', ')||'暂无')+'<br>ID：'+esc(x.id)+'</small></p>').join('')+(p.lastError?'<p>持久化异常：'+esc(p.lastError)+'</p>':'')+'<p>证据可用 self_memory evidence 按 ID 展开；功能性自我状态不证明主观体验。</p></div>';}
    if(out?.operational)cards+='<div class="brain-evidence"><b>运行质量 · 本会话</b><p>轮次 '+esc(out.operational.turns)+' · 相同回复候选（非确证错误） '+esc(out.operational.duplicateReplies)+' · 工具异常 '+esc(out.operational.toolFailures)+'</p><p>反馈归因错误率：尚未测定（需标注回放） · 反馈未采纳 '+esc(out.operational.feedbackRejected||0)+' 次</p><p>待对账 '+esc(out.operational.uncertainOperations?.length||0)+' 项 · 真实QQ长期覆盖须另行验证</p></div>';
    if(out?.predictive)cards+='<div class="brain-evidence"><b>场景学习与策略版本</b><p>'+esc(out.predictive.context)+'</p>'+Object.entries(out.predictive.actions||{}).slice(0,6).map(([id,x])=>'<p>'+esc(id)+' · 样本 '+esc(x.samples)+' / 有效 '+esc(Number(x.effectiveSamples).toFixed(1))+'<small>95%近似区间 '+esc((x.interval||[]).map(v=>Number(v).toFixed(2)).join('–'))+' · 版本 '+esc(x.policyVersion)+(x.rollback?' · 有界行为配置已回退':'')+'</small></p>').join('')+'</div>';
    if(out?.predictionUpdate)cards+='<div class="brain-evidence"><b>预测误差 → 更新</b>'+(out.predictionUpdate.tools||[]).map(x=>'<p>'+esc(x.tool)+' · 预测 '+esc(Number(x.expected).toFixed(2))+' → 观测 '+esc(x.observed)+'<small>误差 '+esc(Number(x.error).toFixed(2))+' · 后验 '+esc(Number(x.posterior).toFixed(2))+'</small></p>').join('')+'<p>仅核对回执；目标满足仍需单独验收</p></div>';
    if(out?.predictionUpdates?.length)cards+='<div class="brain-evidence"><b>明确反馈学习</b>'+out.predictionUpdates.map(x=>'<p>'+esc(x.action)+' · 样本 '+esc(x.samples)+'<small>预测 '+esc(Number(x.expected).toFixed(2))+' → 反馈 '+esc(x.observed)+' · 后验 '+esc(Number(x.posterior).toFixed(2))+'</small></p>').join('')+'</div>';
    if(out?.affect)cards+='<div class="brain-evidence"><b>多时间尺度 · 角色模拟</b><p>瞬时 '+esc(Number(out.affect.fast).toFixed(2))+' · 心境 '+esc(Number(out.affect.mood).toFixed(2))+' · '+esc(out.affect.mode)+'</p>'+(out.appraisal?.events||[]).map(x=>'<p>'+esc(x.text)+'<small>'+esc(x.subject)+' / '+esc(x.mode)+' / 置信度 '+esc(x.confidence)+'</small></p>').join('')+'</div>';
    if(out?.goal)cards+='<div class="brain-evidence"><b>目标依赖与验收</b><p>'+esc(out.goal.status)+' · 下一步 '+esc(out.goal.nextStepId||'无')+'</p>'+(out.goal.steps||[]).map(x=>'<p>'+esc(x.text)+' · '+esc(x.status)+'<small>依赖 '+esc((x.dependsOn||[]).join(',')||'无')+'</small></p>').join('')+(out.goal.disagreement?'<p>客观检查与用户反馈存在分歧，保留两方记录</p>':'')+'</div>';
    if(out?.knowledge)cards+='<div class="brain-evidence"><b>空闲整固</b><p>索引 '+esc(out.knowledge.indexedRecords)+' 条 · 来源摘要 '+esc(out.knowledge.summaries?.length||0)+' 条 · 待复核矛盾 '+esc(out.knowledge.contradictions?.length||0)+' 项</p><p>原始记忆删除 '+esc(out.knowledge.memoryDeleted)+' 条</p></div>';
    if(brainNode==='execution'||brainNode==='metacognition'){const tools=b.events.slice(0,b.cursor).filter(e=>e.chain==='execution'&&e.output?.latest).map(e=>e.output.latest);cards+='<div class="brain-evidence"><b>工具回执 · '+tools.length+' 次</b>'+tools.map(x=>'<p>'+esc(x.name)+' · '+(x.ok?'成功':'异常')+' · '+(Number.isFinite(x.durationMs)?esc(x.durationMs)+' ms':'耗时未记录')+'</p>').join('')+(Number.isFinite(out?.durationMs)?'<p>整轮耗时 '+esc(out.durationMs)+' ms</p>':'')+'</div>';}
    const el=brainEl('.brain-detail');if(el)el.innerHTML='<h3>'+esc(chain?.label||'选择节点')+'</h3><p>'+esc(chain?.description)+'</p><p>'+esc(n?.summary||'此轮尚无该节点事件')+'</p>'+(recorded?'<small>'+esc(new Date(recorded.at).toLocaleTimeString('zh-CN'))+' · 事件快照</small>':'')+cards+'<details open><summary>记录原文</summary><pre>'+esc(old?'旧事件未保存独立输出；不以最新值冒充历史值':JSON.stringify(out||{},null,2))+'</pre></details>';
    brainEl('.brain-graph')?.querySelectorAll('[data-brain-node]').forEach(n=>n.classList.toggle('selected',n.dataset.brainNode===brainNode));
  }
  function applyBrainView(){const b=brainPlayer,svg=brainEl('.brain-graph');if(svg)svg.setAttribute('viewBox',[b.x,b.y,650/b.zoom,585/b.zoom].join(' '));}
  function wireBrain(){const b=brainPlayer,click=(q,f)=>{const e=brainEl(q);if(e)e.onclick=f;};
    click('[data-brain-play]',()=>{b.playing=!b.playing;b.last=0;syncBrainControls();resumeBrain();});
    const pinHistory=()=>{b.follow=false;brainTurn=b.data?.turn?.id||'';const select=brainEl('[data-brain-turn]');if(select)select.value=brainTurn;};
    click('[data-brain-replay]',()=>{pinHistory();seekBrain(0);b.playing=true;syncBrainControls();resumeBrain();});
    click('[data-brain-step]',()=>{pinHistory();b.playing=false;b.elapsed=0;b.last=0;if(b.cursor<b.events.length){fireBrain(b.events[b.cursor++],performance.now());renderBrainActivity();}syncBrainControls();});
    click('[data-brain-follow]',()=>{brainTurn='';b.follow=true;b.playing=true;b.last=0;syncBrainControls();resumeBrain();refresh(true);});
    brainEl('[data-brain-seek]').oninput=e=>{pinHistory();b.playing=false;seekBrain(e.target.value);};
    brainEl('[data-brain-speed]').value=String(b.speed);brainEl('[data-brain-speed]').onchange=e=>{b.speed=Number(e.target.value);b.elapsed=0;};
    brainEl('[data-brain-timing]').value=b.timing;brainEl('[data-brain-timing]').onchange=e=>{b.timing=e.target.value;b.elapsed=0;syncBrainControls();};
    const zoom=factor=>{const old=b.zoom;b.zoom=Math.max(.6,Math.min(3,b.zoom*factor));b.x+=325/old-325/b.zoom;b.y+=292.5/old-292.5/b.zoom;applyBrainView();};
    click('[data-brain-in]',()=>zoom(1.2));click('[data-brain-out]',()=>zoom(1/1.2));click('[data-brain-fit]',()=>{b.zoom=1;b.x=b.y=0;applyBrainView();});
    click('[data-brain-full]',async()=>{const stage=brainEl('.brain-stage');try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen();}catch{const label=brainEl('[data-brain-playback]');if(label)label.textContent='当前窗口未进入全屏，可使用适应窗口与缩放';}});
    const svg=brainEl('.brain-graph');svg.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY<0?1.1:1/1.1);},{passive:false});let drag=null;
    svg.onpointerdown=e=>{if(e.target.closest('[data-brain-node]')||e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:b.x,oy:b.y};svg.setPointerCapture(e.pointerId);};
    svg.onpointermove=e=>{if(!drag)return;const rect=svg.getBoundingClientRect();const unit=Math.max(650/b.zoom/rect.width,585/b.zoom/rect.height);b.x=drag.ox-(e.clientX-drag.x)*unit;b.y=drag.oy-(e.clientY-drag.y)*unit;applyBrainView();};svg.onpointerup=svg.onpointercancel=()=>{drag=null;};
    svg.onkeydown=e=>{if(e.target!==svg)return;if(e.key==='+'||e.key==='=')zoom(1.2);else if(e.key==='-')zoom(1/1.2);else if(e.key==='0'){b.zoom=1;b.x=b.y=0;applyBrainView();}else return;e.preventDefault();};applyBrainView();
  }
  function brainSurface(){
    const hemisphere='M315 66 C292 39 257 44 240 62 C211 43 180 61 169 88 C131 86 108 112 110 144 C77 158 69 193 83 221 C55 245 64 283 79 302 C56 331 77 363 94 376 C85 410 108 438 135 443 C145 479 181 487 203 473 C235 498 274 481 291 458 C312 435 305 396 312 371 C323 342 310 310 315 283 C325 249 310 224 315 196 C323 164 312 145 317 119 C323 99 322 80 315 66 Z';
    const folds=['M240 62 C258 87 274 86 285 113 S265 153 287 176','M169 88 C198 98 181 126 212 139 S250 125 258 158','M110 144 C140 135 155 158 146 181 S180 208 201 188 S233 168 254 196','M83 221 C111 213 133 231 137 252 S173 267 192 243 S226 223 245 244','M79 302 C111 284 136 307 155 298 S178 276 201 292 S239 278 263 308','M94 376 C108 352 132 365 148 345 S188 320 204 342 S234 360 267 341','M135 443 C148 416 161 427 180 404 S214 396 234 415 S269 409 287 389','M203 473 C199 453 223 451 241 454 S270 444 280 427','M117 191 C101 172 119 164 127 160','M179 111 C154 108 146 129 153 143','M108 263 C87 249 96 235 105 231','M116 324 C96 336 106 349 118 352','M213 210 C192 218 184 206 181 198','M247 365 C267 366 275 381 271 394'];
    return `<defs><radialGradient id="brain-tissue" cx="38%" cy="28%" r="90%"><stop stop-color="#6187a6" stop-opacity=".9"/><stop offset=".42" stop-color="#374d71" stop-opacity=".88"/><stop offset="1" stop-color="#171e3b"/></radialGradient><radialGradient id="brain-halo"><stop stop-color="#68cfcb" stop-opacity=".18"/><stop offset="1" stop-color="#68cfcb" stop-opacity="0"/></radialGradient><filter id="brain-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3"/></filter></defs><ellipse cx="325" cy="290" rx="285" ry="275" fill="url(#brain-halo)"/><g class="brain-anatomy"><path d="M302 442 Q307 488 310 525 Q325 543 340 525 L348 442" fill="#34465c" stroke="#799ab0"/><path d="${hemisphere}"/><path d="${hemisphere}" transform="translate(650 0) scale(-1 1)"/><g class="brain-folds">${folds.map(p=>`<path d="${p}"/><path d="${p}" transform="translate(650 0) scale(-1 1)"/>`).join('')}</g><path class="brain-midline" d="M325 73 Q314 160 325 241 T325 437"/></g><text class="brain-orientation" x="325" y="30">FRONT / 前</text><text class="brain-orientation" x="325" y="566">功能示意 · 非解剖定位</text>`;
  }
  const brainStatus={completed:'已记录',running:'运行中',waiting:'等待',skipped:'已跳过',error:'异常',done:'已结束',noreply:'无回复',interrupted:'已中断',aborted:'已中止'};
  const tones = ['#789f83','#7caaa5','#88a3b7','#b29bb3','#a4abb9','#b8a07c'];
  const cache = {}, points = new Map(), events = [], deltas = new Map();
  let refreshQueued = false;
  let mode = 'overview', selectedGroup = '', pending = null, timer = null, request = null, paused = false;
  let effects = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let groups = [], lastValues = new Map(), animation = 0;
  const page = () => document.getElementById('emotion-page');
  const host = () => page()?.querySelector('[data-emotion-dashboard]');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function log(text, label = '状态快照') {
    events.unshift({text,label,at:Date.now()}); events.length = Math.min(events.length, 20);
  }
  function groupName(id, title) {
    if (id === 'inner-world') {
      if (['定时问候','天气感知','延迟关心'].includes(title)) return '问候、关心与天气';
      if (['自拍与生图','主动触发与时段'].includes(title)) return '自拍与主动触发';
      return title;
    }
    return ({'身份、情绪与记忆':'身份与记忆','互动选项':'亲密互动 · 姿势与玩法'})[title] || title;
  }
  function applyGroups() {
    const p = page(); if (!p) return;
    const query = p.querySelector('[data-search-input]')?.value.trim();
    p.classList.toggle('emotion-searching', !!query);
    for (const g of groups) {
      const shown = mode === 'config' && (!selectedGroup || selectedGroup === g.key || !!query);
      g.nodes.forEach(n => { n.classList.toggle('emotion-category-hidden', !shown); if (shown && selectedGroup && !query) n.open = true; });
    }
    p.querySelectorAll('[data-module-section]').forEach(m => {
      const visible = [...m.querySelectorAll('.emotion-group')].some(g => !g.hidden && !g.classList.contains('emotion-category-hidden'));
      m.classList.toggle('emotion-category-hidden', mode !== 'config' || !visible);
    });
  }
  function select(key, category = '') {
    if (!Object.hasOwn(titles,key)) return;
    stopBrain(); mode = key; selectedGroup = category;
    const p = page(); if (!p || !host()) return;
    p.dataset.emotionMode = mode;
    p.querySelectorAll('[data-emotion-mode]').forEach(b => {
      const on = b.dataset.emotionMode === mode && (b.dataset.emotionCategory || '') === selectedGroup;
      b.setAttribute('aria-selected', String(on)); b.classList.toggle('on', on);
    });
    const selected = groups.find(g => g.key === selectedGroup);
    p.querySelector('[data-section-title]').textContent = selected?.title || titles[mode];
    p.querySelector('[data-section-subtitle]').textContent = mode === 'config' ? '配置按功能分类；改动仅在保存后生效。' : mode === 'brain' ? '查看真实运行事件、工作空间与整轮结果。' : mode === 'body' ? '器官、神经、血流和生命体征，跟着她此刻的身体变化。' : mode === 'overview' ? '每一点变化，都有回应。' : '把日常，慢慢过好。';
    const module = p.querySelector(`[data-module-section="${selected?.id || 'emotion-life'}"]`);
    p.querySelector('[data-module-version]').textContent = module?.querySelector('header > span')?.textContent || '已安装插件';
    p.querySelector('[data-module-mark]').textContent = selected?.id === 'inner-world' ? '内心世界' : '情绪与生活';
    updateEnabled(); applyGroups(); paint();
    if (routes[mode]) refresh();
  }
  function updateEnabled() {
    const id = groups.find(g => g.key === selectedGroup)?.id || 'emotion-life';
    const el = page()?.querySelector(`[data-enable="${id}"]`);
    const badge = page()?.querySelector('[data-live-enabled]');
    if (badge) { badge.textContent = el ? (el.checked ? '● 插件已启用' : '○ 插件已关闭') : '○ 插件未安装'; badge.classList.toggle('is-off', !el?.checked); }
  }
  function mount() {
    const p = page(); if (!p || host()) return;
    groups = [];
    for (const module of p.querySelectorAll('[data-module-section]')) {
      const id = module.dataset.moduleSection;
      for (const node of module.querySelectorAll('.emotion-group')) {
        const title = groupName(id,node.dataset.groupTitle || node.querySelector('summary').childNodes[0].textContent.trim());
        const key = id + ':' + title;
        let group = groups.find(g => g.key === key);
        if (!group) { group = { key,id,title,nodes:[],count:0 }; groups.push(group); }
        group.nodes.push(node); group.count += node.querySelectorAll('.emotion-field').length;
      }
    }
    const heading = p.querySelector('.emotion-heading');
    heading.querySelector('small').textContent = 'COMPANION / PREFERENCES';
    heading.querySelector('p').textContent = '让情绪有回应，让生活有自己的节奏。';
    const wrapper = document.createElement('section'); wrapper.dataset.emotionDashboard = ''; wrapper.className = 'emotion-workspace';
    const nav = (key,title,badge='',category='') => `<button type="button" role="tab" data-emotion-mode="${key}" data-emotion-category="${esc(category)}">${esc(title)}<b>${esc(badge)}</b></button>`;
    wrapper.innerHTML = `<aside class="emotion-side"><nav role="tablist" aria-label="情绪功能分类" aria-orientation="vertical"><div class="emotion-side-title">情绪与生活</div>${nav('overview','情绪动态','LIVE')}${nav('brain','认知脑视图','21')}${nav('body','她的身体','LIVE')}${nav('continuity','事情延续','LIVE')}${groups.filter(g => g.id === 'emotion-life').map(g => nav('config',g.title,String(g.count).padStart(2,'0'),g.key)).join('')}<div class="emotion-side-title second">内心世界</div>${groups.filter(g => g.id === 'inner-world').map(g => nav('config',g.title,String(g.count).padStart(2,'0'),g.key)).join('')}<div class="emotion-side-title second">日常记录</div>${nav('daily','日常生活')}${nav('diary','日记与记忆')}${nav('config','全部功能配置',String(groups.reduce((sum,g)=>sum+g.count,0)))}</nav><p class="emotion-side-note">情绪变化清晰可见<br>断线保留最后一次状态</p></aside><section class="emotion-content"><header class="emotion-content-top"><div class="emotion-module-row"><span data-module-mark>情绪与生活</span><small data-module-version></small><span data-live-enabled></span></div><div class="emotion-content-title"><div><h2 data-section-title>情绪动态</h2><p data-section-subtitle>每一点变化，都有回应。</p></div><button type="button" data-open-search>⌕ 搜索全部设置…</button></div></header><div class="emotion-scroll"><section class="emotion-live" aria-label="情绪实时信息"><div class="emotion-live-label"><span><i></i>实时状态 <small>只读状态</small></span><span data-live-status role="status">等待同步</span></div><div data-live-content></div></section></div><footer class="emotion-live-footer"><span data-connection role="status">等待首次同步</span><button type="button" data-effects aria-pressed="${effects}">✧ 特效${effects?'已开启':'已关闭'}</button><button type="button" data-live-refresh>刷新状态</button><button type="button" data-live-pause>暂停同步</button></footer></section>`;
    const toolbar = p.querySelector('.emotion-toolbar'), modules = p.querySelector('[data-modules]'), footer = p.querySelector('.emotion-footer');
    heading.after(wrapper);
    wrapper.querySelector('.emotion-scroll').append(toolbar,modules);
    wrapper.querySelector('.emotion-content').append(footer);
    wrapper.querySelectorAll('[data-emotion-mode]').forEach(b => {
      b.onclick = () => select(b.dataset.emotionMode,b.dataset.emotionCategory);
      b.onkeydown = e => {
        if (!['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
        e.preventDefault(); const buttons = [...wrapper.querySelectorAll('[data-emotion-mode]')], i = buttons.indexOf(b);
        const next = buttons[e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length-1 : (i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]; next.click(); next.focus();
      };
    });
    wrapper.querySelector('[data-open-search]').onclick = () => { select('config'); toolbar.querySelector('input').focus(); };
    toolbar.querySelector('input').addEventListener('input', applyGroups);
    wrapper.querySelector('[data-live-refresh]').onclick = () => refresh(true);
    wrapper.querySelector('[data-live-pause]').onclick = e => { paused = !paused; if(paused){if(brainPlayer.frame!==null)clearTimeout(brainPlayer.frame);brainPlayer.frame=null;brainPlayer.last=0;}else resumeBrain(); e.target.textContent = paused ? '继续同步' : '暂停同步'; connection(); if (!paused) refresh(true); };
    wrapper.querySelector('[data-effects]').onclick = () => { effects = !effects; updateEffects(); };
    p.removeEventListener('change',updateEnabled); p.addEventListener('change',updateEnabled);
    wrapper.addEventListener('click',e => {
      const b = e.target.closest('button'); if (!b || !effects || reduced()) return;
      const r = b.getBoundingClientRect(), ripple = document.createElement('span'); ripple.className = 'emotion-ripple'; ripple.setAttribute('aria-hidden','true'); ripple.style.left = (e.detail?e.clientX-r.left:r.width/2)+'px'; ripple.style.top = (e.detail?e.clientY-r.top:r.height/2)+'px'; b.append(ripple); setTimeout(()=>ripple.remove(),650);
    });
    updateEffects(); select(mode,selectedGroup);
    if (!timer) timer = setInterval(() => { if (document.hidden || paused || page()?.closest('.view')?.classList.contains('active') === false || !routes[mode]) return; refresh(); },2000);
  }
  function updateEffects() {
    const p = page(); if (!p) return; p.classList.toggle('emotion-effects-off',!effects || reduced());
    const b = p.querySelector('[data-effects]'); if (b) { b.textContent = '✧ 特效'+(effects?'已开启':'已关闭'); b.setAttribute('aria-pressed',String(effects)); }
  }
  function list(title, items, format) {
    return `<section class="emotion-life-card"><h3>${esc(title)}</h3>${Array.isArray(items)&&items.length?'<ul>'+items.map(x=>'<li>'+esc(format(x))+'</li>').join('')+'</ul>':'<p class="emotion-empty">暂无记录</p>'}</section>`;
  }
  function stateItems(d) {
    const rows = ['emotion','body','life'].flatMap(group => (Array.isArray(d[group])?d[group]:[]).map(x=>({...x,group})));
    if (typeof d.libido === 'number') rows.push({key:'性欲值',value:d.libido,group:'intimacy'});
    return rows;
  }
  function spark(key) {
    const h = points.get(key) || [], lo = Math.min(...h)-2, hi = Math.max(...h)+2;
    if (h.length<2) return '';
    return h.map((v,i)=>`${(i/(h.length-1)*220).toFixed(1)},${(22-(v-lo)/(hi-lo)*20).toFixed(1)}`).join(' ');
  }
  function record(d) {
    const next = new Map(), changes = [];
    for (const x of stateItems(d)) {
      if (typeof x.value !== 'number' || !Number.isFinite(x.value)) continue;
      const key = x.group+':'+x.key, old = lastValues.get(key); next.set(key,x.value);
      if (old !== x.value) {
        const h = points.get(key) || (Array.isArray(x.trend) ? x.trend.filter(v=>typeof v==='number'&&Number.isFinite(v)).slice(-15) : []); if (h.at(-1)!==x.value) h.push(x.value); if(h.length>16)h.shift(); points.set(key,h);
        if (old !== undefined) { const delta = Number((x.value-old).toFixed(2)); deltas.set(key,delta); changes.push(`${x.key} ${delta>0?'+':''}${delta}`); }
      }
    }
    if (!lastValues.size && next.size) log('已接入插件真实状态，载入首次快照。','首次同步');
    else if (changes.length) log(changes.join(' · '),'数值变化');
    const previous = lastValues; lastValues = next; return previous;
  }
  function card(x,i,previous) {
    const key = x.group+':'+x.key, value = typeof x.value==='number'&&Number.isFinite(x.value)?x.value:null;
    const old = previous?.get(key), changed = value!==null && old!==undefined && value!==old;
    const delta = deltas.get(key) || 0;
    return `<article class="emotion-stat ${changed?'emotion-updated':''}" data-state-key="${esc(key)}" style="--tone:${tones[i%tones.length]}"><div class="emotion-stat-top"><label>${esc(x.key)}</label><small>${({emotion:'情绪',body:'身心',life:'生活',intimacy:'亲密'})[x.group]}</small></div><div class="emotion-value-row"><strong data-stat-value>${value===null?'—':esc(value)}</strong><small>/100</small><span class="emotion-change">${delta>0?'↑ +'+delta:delta<0?'↓ '+delta:'—'}</span></div><div class="emotion-stat-bar"><i style="width:${Math.max(0,Math.min(100,value??0))}%"></i></div><svg class="emotion-spark" viewBox="0 0 220 24" preserveAspectRatio="none" aria-label="${esc(x.key)}本页观测变化"><polyline points="${spark(key)}"/>${spark(key)?`<circle class="emotion-trend-dot" r="2.1"><animateMotion dur="3s" repeatCount="indefinite" path="M${spark(key).replaceAll(' ',' L')}"/></circle>`:''}</svg></article>`;
  }
  function history() {
    return `<div class="emotion-history-head"><h3>最近变化</h3><small>本页打开期间的真实变化</small></div><div class="emotion-history">${events.length?events.map(e=>`<div><i></i><time>${esc(new Date(e.at).toLocaleTimeString('zh-CN',{hour12:false}))}</time><p>${esc(e.text)}</p><span>${esc(e.label)}</span></div>`).join(''):'<p class="emotion-empty">等待首次状态快照。</p>'}</div><p class="emotion-live-note">ⓘ 数值由插件驱动，同一快照保持不动。断线保留最后状态，趋势仅记录本页观测到的变化。</p>`;
  }
  function brainEvents(d){return (d.events||[]).map(e=>'<div><time>'+esc(new Date(e.at).toLocaleTimeString('zh-CN'))+'</time><b>'+esc(d.chains?.find(x=>x.id===e.chain)?.label||e.chain)+'</b><span>'+esc(e.summary)+'</span></div>').join('')||'<p class="emotion-empty">等待真实事件</p>';}
  function brainCapabilityStatus(d){if(!d.turn)return '<small class="brain-capability-status" role="status">本轮：尚无认知记录</small>';const f=d.turnFeatures||{};return '<small class="brain-capability-status" role="status">本轮：能力自我模型'+(f.selfModel?'已记录':'未记录')+' · 长期自我'+(f.longTermSelf?'已记录':'未记录')+' · 认知内核'+(f.cognitiveKernel?'已记录':'未记录')+' · 神经回路'+(f.neuralCircuit?'已记录':'未记录')+'</small>'; }

  function paintBrain(content,d) {
    if(content.querySelector('.brain-stage')&&brainPlayer.key===d.chatKey+':'+(d.turn?.id||'empty')){ingestBrain(d);const summary=content.querySelector('.brain-summary');if(summary&&d.turn)summary.innerHTML='<b>'+esc(brainStatus[d.turn.status]||d.turn.status)+'</b><span>模型响应 '+(Number(d.turn.modelCalls)||0)+' 次 · 工具 '+(d.turn.tools?.length||0)+' 次</span><p>'+esc(d.turn.input)+'</p>';content.querySelector('.brain-events').innerHTML=brainEvents(d);return;}
    const t=d.turn, node=t?.nodes?.[brainNode], selected=(d.chains||[]).find(x=>x.id===brainNode);
    const positions=new Map((d.chains||[]).map(x=>[x.id,{x:(brainCoords[x.id]||[325,280])[0],y:(brainCoords[x.id]||[325,280])[1]}]));
    const lines=(d.edges||[]).map(([a,b])=>{const p=positions.get(a),q=positions.get(b);return p&&q?`<path data-brain-from="${esc(a)}" data-brain-to="${esc(b)}" d="M${p.x} ${p.y} Q325 ${(p.y+q.y)/2-35} ${q.x} ${q.y}" class="design-edge"/>`:'';}).join('');
    content.innerHTML=`<div class="brain-notice">${esc(d.notice)}${brainCapabilityStatus(d)}${!d.enabled?' · 认知记录已关闭，显示存档':''}${d.health?.error?' · 日志读取异常：'+esc(d.health.error):''}</div><div class="brain-controls"><label>会话 <select data-brain-chat aria-label="脑视图会话">${(d.chats||[]).map(c=>`<option value="${esc(c.key)}" ${c.key===d.chatKey?'selected':''}>${esc(c.key)} · ${c.turnCount} 轮</option>`).join('')||'<option value="">暂无会话</option>'}</select></label><label>轮次 <select data-brain-turn aria-label="脑视图轮次"><option value="">最新轮次 · 跟随更新</option>${(d.turns||[]).map(x=>`<option value="${esc(x.id)}" ${x.id===brainTurn?'selected':''}>${esc(new Date(x.at).toLocaleTimeString('zh-CN'))} · ${esc(brainStatus[x.status]||x.status)} · ${esc(x.input?.slice(0,22))}</option>`).join('')}</select></label></div>${t?`<div class="brain-summary"><b>${esc(brainStatus[t.status]||t.status)}</b><span>意图：${esc(t.intent)}（启发式）</span><span>模型响应 ${Number(t.modelCalls)||0} 次 · 工具 ${t.tools?.length||0} 次</span><p>${esc(t.input)}</p></div>`:'<p class="emotion-empty">尚无认知运行记录。启用认知工作空间后，新聊天将自动出现；旧聊天不补造事件。</p>'}<div class="brain-layout"><div class="brain-stage"><div class="brain-stage-toolbar"><span>NEURAL WORKSPACE</span><div class="brain-view-buttons"><button type="button" data-brain-fit>适应窗口</button><button type="button" data-brain-out aria-label="缩小">−</button><button type="button" data-brain-in aria-label="放大">＋</button><button type="button" data-brain-full>全屏</button></div></div><svg class="brain-graph" tabindex="0" viewBox="0 0 650 585" aria-label="动态大脑功能示意，光点显示真实事件的可视化回放">${brainSurface()}<g class="brain-regions" pointer-events="none">${[["入口",185,257,115,170],["表征",419,301,126,162],["加工",223,228,84,115],["驱动",366,243,120,158],["输出",230,395,112,65],["调节",410,460,84,60]].map(([name,x,y,rx,ry])=>`<ellipse data-region="${name}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`).join('')}</g><g class="brain-edges">${lines}</g>${(d.chains||[]).map(x=>{const p=positions.get(x.id),n=t?.nodes?.[x.id],s=n?.status||'idle';return `<g role="button" tabindex="0" data-brain-node="${esc(x.id)}" aria-label="${esc(x.label)} ${esc(brainStatus[s]||'未触发')}" class="brain-node ${esc(s)} ${x.id===brainNode?'selected':''}" transform="translate(${p.x},${p.y})"><circle class="brain-aura" r="26"/><circle class="brain-core" r="5"/><text x="0" y="-12">${esc(x.label)}</text><title>${esc(x.description)} · ${esc(brainStatus[s]||'未触发')}</title></g>`;}).join('')}<g class="brain-signals" pointer-events="none"></g></svg><div class="brain-playback" data-brain-playback role="status">等待事件</div><div class="brain-legend"><span>● 已记录</span><span>● 处理中</span><span>● 等待</span><span>● 异常</span><span>虚线：设计依赖</span></div><div class="brain-transport"><div><button type="button" data-brain-play>暂停播放</button><button type="button" data-brain-step>单步</button><button type="button" data-brain-replay>↻ 回放本轮</button><button type="button" data-brain-follow>实时跟随中</button></div><label>进度 <input type="range" min="0" max="0" value="0" data-brain-seek aria-label="事件时间轴"><output data-brain-progress>0 / 0</output></label><div><label>倍速 <select data-brain-speed><option value="0.5">0.5×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></label><label>间隔 <select data-brain-timing><option value="compressed">压缩等待</option><option value="actual">真实间隔</option></select></label><time data-brain-time></time></div><small data-brain-compression></small></div></div><section class="brain-detail"><h3>${esc(selected?.label||'选择节点')}</h3><p>${esc(selected?.description)}</p><p>${esc(node?.summary||'此轮尚无该节点事件')}</p><pre>${esc(node?JSON.stringify(node.output,null,2):'{}')}</pre></section></div><p class="emotion-live-note">大脑外形是功能示意，不代表真实脑区定位。亮度依据已记录事件频次并逐渐衰减。虚线只表示设计依赖；光点仅沿有明确来源事件 ID 的路径传递，旧记录缺少关联时只亮区。动画并非神经信号。</p><h3>运行事件</h3><div class="brain-events">${brainEvents(d)}</div>`;
    ingestBrain(d);wireBrain();
    content.querySelector('[data-brain-chat]').onchange=e=>{brainChat=e.target.value;brainTurn='';refresh(true);};
    content.querySelector('[data-brain-turn]').onchange=e=>{brainTurn=e.target.value;refresh(true);};
    content.querySelectorAll('[data-brain-node]').forEach(el=>{const choose=()=>{brainNode=el.dataset.brainNode;paintBrainDetail();};el.onclick=choose;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}};});
  }
  function paint(previous) {
    const h = host(); if (!h) return;
    const content = h.querySelector('[data-live-content]'); if (mode==='config') return;
    const result = cache[mode];
    if (!result?.data) { content.innerHTML = `<p class="emotion-empty">${esc(result?.error || '正在读取真实数据…')}</p>`; connection(); return; }
    const d = result.data;
    if(mode==='continuity'){
      const label={idea:'想法',planned:'准备',active:'进行中',paused:'暂停',completed:'完成',cancelled:'取消',closed:'已归档',pending:'等待',generating:'生成中',sending:'发送中',sent:'已发送',uncertain:'结果待对账',expired:'过期',failed:'失败'};
      const time=n=>n?new Date(n).toLocaleString('zh-CN',{hour12:false}):'—';
      content.innerHTML='<p class="emotion-live-note">只展示实际保存的事情、调度理由和回执，不是模型编造的内心故事。新消息到来会取消旧续聊。</p><div class="emotion-life-grid">'+list('调度状态',[{text:(d.enabled?'续聊已开启':'续聊已关闭')+' · '+(d.pausedReason||'等待机会')},{text:'下次检查：'+time(d.nextCheckAt)},{text:'最近发送：'+(d.lastDelivery?.status||'暂无')+' '+(d.lastDelivery?.reason||'')}],x=>x.text)+list('正在延续的事情',d.threads,x=>x.title+' · '+(label[x.status]||x.status)+' · '+x.actor+'/'+x.realm+' · '+(x.evidence?.at(-1)?.quote||''))+list('接话机会',d.opportunities,x=>(label[x.status]||x.status)+' · '+(x.kind||'delivery')+' · '+time(x.dueAt)+' · '+(x.reason||''))+list('最近运行依据',d.audit,x=>time(x.at)+' · '+x.event+' · '+(x.reason||''))+'</div>';
      const unresolved=(d.opportunities||[]).filter(x=>x.status==='uncertain');
      if(unresolved.length){const box=document.createElement('section');box.className='emotion-effects-info';box.innerHTML='<b>发送结果待确认</b><p>请先核对实际聊天。解除暂停只登记结果，不会自动重发这条消息。</p>'+unresolved.map(x=>'<div><span>'+esc(x.id)+'</span> <button type="button" data-reconcile-id="'+esc(x.id)+'" data-reconcile-outcome="confirmed-sent">确认已收到</button> <button type="button" data-reconcile-id="'+esc(x.id)+'" data-reconcile-outcome="confirmed-not-sent">确认未收到</button> <button type="button" data-reconcile-id="'+esc(x.id)+'" data-reconcile-outcome="dismiss-unknown">保留未知并解除暂停</button></div>').join('');content.appendChild(box);box.querySelectorAll('[data-reconcile-id]').forEach(button=>{button.onclick=async()=>{if(!window.confirm('确认按所选结果登记？这不会重新发送原消息。'))return;button.disabled=true;try{const response=await fetch('/api/emotion/continuity/reconcile',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:button.dataset.reconcileId,outcome:button.dataset.reconcileOutcome})});const result=await response.json();if(!response.ok)throw Error(result.error||'对账失败');await refresh(true);}catch(error){window.alert(error.message);button.disabled=false;}};});}
    }
    else if (mode==='brain') { paintBrain(content,d); }
    else if (mode==='body') { if(window.BodyDashboard)window.BodyDashboard.paint(content,d);else content.innerHTML='<p class="emotion-empty">身体看板脚本没有加载</p>'; }
    else if (mode==='overview') {
      const items = stateItems(d), focusNames = ['开心','安心','精力','依恋','难过','疲惫'];
      const primary = focusNames.map(k=>items.find(x=>x.key===k)).filter(Boolean);
      if (!primary.length) primary.push(...items.slice(0,6));
      const extras = items.filter(x=>!primary.includes(x));
      const wasOpen = content.querySelector('.emotion-all-states')?.open;
      content.innerHTML = items.length ? `<div class="emotion-stat-grid">${primary.map((x,i)=>card(x,i,previous)).join('')}</div>${extras.length?`<details class="emotion-all-states" ${wasOpen?'open':''}><summary>查看全部状态 · ${items.length} 项</summary><div class="emotion-stat-grid">${extras.map((x,i)=>card(x,i+6,previous)).join('')}</div></details>`:''}<div class="emotion-effects-info"><b>情绪变化，轻轻看见</b><p>数值过渡 · 变化趋势 · 微光反馈；仅在真实状态变化时触发。</p></div>${history()}` : '<p class="emotion-empty">尚无会话状态，请先配置主人 QQ 并与机器人聊天。</p>';
      animate(previous);
    } else if (mode==='daily') content.innerHTML = '<div class="emotion-life-grid">'+list('今日穿搭',d.wardrobe?[d.wardrobe]:[],x=>[x.name,x.season,x.style].filter(Boolean).join(' · '))+list('饮食与用餐',d.meals,x=>[x.label,x.name,x.statusLabel].filter(Boolean).join(' · '))+list('心事',d.heart,x=>[x.text,x.mood,x.held].filter(Boolean).join(' · '))+list('当下的小动作',d.micro,x=>x.text)+list('此刻正在做',d.life?.current?[d.life.current]:[],x=>x.title+' · '+x.status+' · '+Math.round((x.progress||0)*100)+'%'+(x.outcome?' · '+x.outcome.text:''))+list('她的持续项目',d.life?.projects,x=>x.title+' · '+x.status+' · 下一步：'+x.nextStep+(x.obstacle?' · '+x.obstacle:''))+list('生活与心情的来由',d.life?.events,x=>new Date(x.at).toLocaleTimeString('zh-CN')+' · '+x.text+(x.appraisal?' · '+(x.appraisal.predictionError>=0?'有所满足':'略有失落')+'（角色模拟）':''))+list('待回复与注意力',(d.attention?.receipts||[]).filter(x=>x.status!=='delivered'),x=>x.messageId+' · '+x.status+' · '+x.reason+' · 最晚 '+new Date(x.deadline).toLocaleTimeString('zh-CN'))+list('想分享的进展',(d.sharing?.queue||[]).filter(x=>!x.terminal||x.status==='uncertain'),x=>x.text+' · '+x.status)+list('生活中的约定',d.life?.commitments,x=>x.text+' · '+x.status)+'</div>';
    else content.innerHTML = '<div class="emotion-life-grid">'+list('她的日记',d.diary,x=>(x.at?new Date(x.at).toLocaleString('zh-CN')+' · ':'')+(x.title?x.title+'\n':'')+x.text)+list('正在进行的事',d.ongoing,x=>[x.title,x.latest].filter(Boolean).join(' · '))+list('未兑现的约定',d.promises,x=>x.text||x.title||x.content||'约定记录')+list('纪念日',d.anniversaries,x=>[x.name||x.label,x.date].filter(Boolean).join(' · '))+'</div>';
    connection();
  }
  function animate(previous) {
    const turn = ++animation; if (!previous || !effects || reduced()) return;
    host().querySelectorAll('.emotion-updated').forEach(c => {
      const key = c.dataset.stateKey, from = previous.get(key), to = lastValues.get(key), label = c.querySelector('[data-stat-value]'), bar = c.querySelector('.emotion-stat-bar i');
      if (from===undefined || to===undefined) return;
      bar.style.width = Math.max(0,Math.min(100,from))+'%';
      let start, finished=false;
      const draw = now => { if(finished || turn!==animation || !c.isConnected)return; start??=now; const t = Math.min(1,(now-start)/850); label.textContent=String(Number((from+(to-from)*(1-Math.pow(1-t,3))).toFixed(2))); if(t<1)requestAnimationFrame(draw); };
      requestAnimationFrame(now=>{bar.style.width=Math.max(0,Math.min(100,to))+'%';draw(now);});
      setTimeout(()=>{finished=true;if(turn===animation&&c.isConnected){label.textContent=String(to);bar.style.width=Math.max(0,Math.min(100,to))+'%';}},900);
      ['✧','·','✦'].forEach((symbol,i)=>{const particle=document.createElement('span');particle.className='emotion-particle';particle.textContent=symbol;particle.setAttribute('aria-hidden','true');particle.style.cssText=`left:${65+i*10}%;top:${48+i*7}%;--drift:${i*12-12}px;animation-delay:${i*80}ms`;c.append(particle);setTimeout(()=>particle.remove(),1600);});
    });
  }
  function connection() {
    const h = host(); if(!h)return; const result=cache[mode], lost=!!result?.error;
    h.classList.toggle('emotion-offline',lost);
    const qqOffline=result?.data?.connected===false;
    h.querySelector('[data-live-status]').textContent = result?.error ? (result.data?'连接中断 · 保留最后快照':'连接待恢复') : result?.at ? (qqOffline?'QQ 离线 · ':'更新于 ')+new Date(result.at).toLocaleTimeString('zh-CN',{hour12:false}) : '等待同步';
    h.querySelector('[data-connection]').textContent = paused?'◌ 同步已暂停 · 保留最后状态':lost?'◌ '+(result.data?'连接中断 · 已保留最后数值':result.error):result?.at?'◉ 实时事件联动 · 2 秒兜底同步':'等待首次同步';
    h.querySelector('[data-live-pause]').textContent=paused?'继续同步':'暂停同步';
  }
  async function refresh(force=false) {
    if(pending){if(force)refreshQueued=true;return pending;} if(!host() || !routes[mode] || (paused&&!force))return;
    const requested=mode; if(!force&&cache[requested]?.at&&Date.now()-cache[requested].at<1000)return;
    host().querySelector('[data-live-status]').textContent='同步中…'; request=new AbortController(); const controller=request;
    pending=(async()=>{const timeout=setTimeout(()=>controller.abort(),10000);try{
      const endpoint=routes[requested]+(requested==='brain'?'?'+new URLSearchParams({chatKey:brainChat,turnId:brainTurn}):'');
      const res=await fetch(endpoint,{cache:'no-store',credentials:'same-origin',signal:controller.signal}); if(!res.ok)throw Error('HTTP '+res.status);
      const data=await res.json(); if(!data || typeof data!=='object' || data.error)throw Error(data?.error || '状态数据格式错误');
      const previousError=cache[requested]?.error, unchanged=JSON.stringify(cache[requested]?.data)===JSON.stringify(data); cache[requested]={data,at:Date.now()};
      let before; if(requested==='overview'&&!unchanged){if(previousError)log('状态连接恢复，继续同步。','连接状态');before=record(data);}
      else if(requested==='overview'&&previousError)log('状态连接恢复，继续同步。','连接状态');
      if(mode===requested){if(unchanged&&!previousError)connection();else paint(before);}
    }catch(e){const old=cache[requested];cache[requested]={...old,error:'数据暂未连接，请检查服务后重试'};if(requested==='overview'&&!old?.error)log('状态连接中断，保留最后一次快照。','连接状态');if(mode===requested)paint();}
    finally{clearTimeout(timeout);pending=null;if(refreshQueued){refreshQueued=false;refresh(true);}else if(routes[mode]&&mode!==requested)refresh();}})();return pending;
  }
  const liveRefresh = () => { if(!document.hidden&&!paused&&page()?.closest('.view')?.classList.contains('active')!==false&&routes[mode])void refresh(true); };
  window.addEventListener('companion-statechange',liveRefresh);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){if(brainPlayer.frame!==null)clearTimeout(brainPlayer.frame);brainPlayer.frame=null;brainPlayer.last=0;}else{resumeBrain();liveRefresh();}});
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',updateEffects);
  window.addEventListener('beforeunload',()=>{clearInterval(timer);stopBrain();request?.abort();});
  window.EmotionDashboard={mount,refresh,select};
})();
