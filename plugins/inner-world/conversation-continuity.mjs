import {createHash} from 'node:crypto';
const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
const hash=s=>createHash('sha256').update(String(s)).digest('hex').slice(0,20);
const copy=x=>JSON.parse(JSON.stringify(x));
const terminal=new Set(['completed','cancelled','closed']);
export const CONTINUITY_DEFAULTS={continuityEnabled:true,continuityFirstMin:1.5,continuitySecondMin:4,continuityMaxShort:2,continuityGapMin:1,continuityThreadDays:7,continuityQuietHoldMin:120,continuityMaxAttempts:2,continuitySemanticEnabled:true};
const bounded=(v,d,min,max)=>Number.isFinite(Number(v))?Math.max(min,Math.min(max,Number(v))):d;
export function continuityConfig(cfg={}){return {...CONTINUITY_DEFAULTS,...cfg,continuityFirstMin:bounded(cfg.continuityFirstMin,1.5,0.5,30),continuitySecondMin:bounded(cfg.continuitySecondMin,4,1,60),continuityMaxShort:Math.floor(bounded(cfg.continuityMaxShort,2,0,2)),continuityGapMin:bounded(cfg.continuityGapMin,1,0.5,60),continuityThreadDays:bounded(cfg.continuityThreadDays,7,1,30),continuityQuietHoldMin:bounded(cfg.continuityQuietHoldMin,120,5,1440),continuityMaxAttempts:bounded(cfg.continuityMaxAttempts,2,1,3)};}
export function ensureContinuity(state,owner='',now=Date.now()){
 let c=state.continuity;
 if(!c||c.owner!==owner)c=state.continuity={schema:1,owner,revision:0,threads:[],opportunities:[],audit:[],receipts:[],processed:[],exchanges:[],preferences:[],lastIncomingAt:0,lastReplyAt:0,lastSentAt:0,quietUntil:0,seq:0};
 for(const k of ['threads','opportunities','audit','receipts','processed','exchanges','preferences'])c[k] ||= [];
 return c;
}
function audit(c,event,now,data={}){c.audit.push({at:now,event,...data});c.audit=c.audit.slice(-100);}
export function cancelOpportunities(c,why,now=Date.now()) {for(const o of c.opportunities)if(['pending','generating'].includes(o.status)){o.status='cancelled';o.reason=why;o.updatedAt=now;}}
export function recoverContinuity(c,now=Date.now(),cfg={}){
 const opt=continuityConfig(cfg);c.revision++;c.awaitingReply=false;
 for(const receipt of c.receipts.filter(r=>['sending','uncertain'].includes(r.status))){receipt.status='uncertain';let o=c.opportunities.find(x=>x.id===receipt.id);if(!o){o={id:receipt.id,threadId:null,createdAt:receipt.at};c.opportunities.push(o);}o.status='uncertain';o.reason='restart-needs-delivery-reconciliation';}
 for(const o of c.opportunities){if(['sending','uncertain'].includes(o.status)){o.status='uncertain';o.reason='restart-needs-delivery-reconciliation';}else if(o.status==='generating'){o.status='cancelled';o.reason='restart-generation-discarded';}else if(o.status==='pending'&&(o.expiresAt<=now||o.dueAt<now)){o.status='expired';o.reason='restart-no-backlog-burst';}else if(o.status==='pending')o.revision=c.revision;}
 expire(c,now,opt);audit(c,'recovered',now);
}
function expire(c,now,cfg){for(const t of c.threads)if(!terminal.has(t.status)&&now-t.updatedAt>cfg.continuityThreadDays*DAY){t.previousStatus=t.status;t.status='closed';t.reason='stale';}for(const o of c.opportunities)if(['pending','generating'].includes(o.status)&&(now>o.expiresAt||(terminal.has(c.threads.find(t=>t.id===o.threadId)?.status)&&o.kind!=='life'))){o.status='expired';o.reason='expired-or-thread-ended';}}
function detectedDuration(text){const m=text.match(/(\d+(?:\.\d+)?)\s*(小时|分钟|天)/),cn=text.match(/(半|一|两|二|三|四|五|六|七|八|九|十)个?小时/);if(m)return Math.min(30*DAY,Number(m[1])*(m[2]==='天'?DAY:m[2]==='小时'?HOUR:MIN));if(cn)return ({半:.5,一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}[cn[1]])*HOUR;return 0;}
const categories=[['meal','吃饭、面和口味',/吃面|煮面|面条|筷子|汤底|吃饭|午饭|晚饭|早餐|饿了|饭菜|面好了/],['cooking','买菜与做饭',/做饭|炒菜|煮饭|买菜|准备食材/],['movie','一起选片或看电影',/电影|选片|看剧|追剧/],['study','学习和作业',/学习|作业|考试|论文|上课/],['work','工作与项目',/工作|开会|项目|代码|上班/],['reading','阅读',/看书|读书|短篇|读完|读到|书签/],['hobby','兴趣与创作',/画画|绘画|速写|练琴|弹琴|练歌/],['travel','出门和行程',/出门|散步|出差|旅行|运动|洗澡|洗漱/]];
export function extractLocalThreads(text,role='user',active=[]){
 const s=String(text||'').trim();if(!s||s.length>3000)return [];
 if(/如果|假如|比如|他说|她说|他们说|“|「|"/.test(s))return [];
 const found=categories.filter(([, ,re])=>re.test(s));
 if(!found.length){if(/^(?:好[了啦]|弄完了|做完了|结束了|不做了|先不聊了)[。！!\s]*$/.test(s)&&active.length===1)return [{key:active[0].key,title:active[0].title,actor:active[0].actor,realm:active[0].realm,status:/不做|不聊/.test(s)?'cancelled':'completed',certainty:'explicit',quote:s}];return [];}
 const other=/^(?:他|她|他们|同事|朋友|妈妈|爸爸)/.test(s);if(other)return [];
 if(role==='assistant'&&/你(?:已经|刚刚|刚|都)?(?:吃完|做完|到家|开始|看完|学完)/.test(s))return [];
 const actor=role==='assistant'?(/一起|过来|坐过来|给你|我们/.test(s)?'both':'assistant'):/我们|一起|咱们/.test(s)?'both':'user';
 const realm=role==='assistant'?'roleplay':'real';
 let status=/不做|不去|不看|先不聊|不吃|取消/.test(s)?'cancelled':/吃完|做完|看完|画完|写完|结束|回来了|到家了/.test(s)?'completed':/先放|暂停|晚点|再说|先不|改天/.test(s)?'paused':/想|考虑|可能|也许/.test(s)?'idea':/准备|打算|一会|等会|去|明天|后天/.test(s)?'planned':'active';
 if(role==='user'&&/[?？]/.test(s)&&!/(?:我|我们|咱们)(?:准备|打算|要|想)/.test(s))return [];
 return found.map(([key,title])=>({key,title,actor,realm,status,certainty:/可能|也许|考虑/.test(s)?'tentative':'explicit',quote:s,durationMs:detectedDuration(s)}));
}
function validateExtract(x,source){if(!x||typeof x!=='object'||typeof x.quote!=='string'||!source.includes(x.quote)||x.quote.length<2)return null;if(!['user','assistant','both','third-party'].includes(x.actor)||x.actor==='third-party')return null;if(!['real','roleplay','simulated','unknown'].includes(x.realm))return null;if(!['idea','planned','active','paused','completed','cancelled','closed'].includes(x.status))return null;return {key:String(x.key||x.title||'').slice(0,60),title:String(x.title||'').slice(0,100),actor:x.actor,realm:x.realm,status:x.status,certainty:x.certainty==='tentative'?'tentative':'explicit',quote:x.quote.slice(0,600),durationMs:Math.max(0,Math.min(30*DAY,Number(x.durationMs)||0)),notBefore:Math.max(0,Number(x.notBefore)||0)};}
function applyThreads(c,items,{role,sourceId,text,now}){
 const touched=[];for(const raw of items.slice(0,8)){const x=validateExtract(raw,text);if(!x||!x.key||!x.title)continue;if(role==='assistant'&&x.actor==='user')continue;if(role==='assistant'&&x.realm==='real')x.realm='roleplay';if(role==='user'&&x.realm==='simulated')continue;
 let t=c.threads.find(t=>t.key===x.key&&t.realm===x.realm&&t.actor===x.actor&&!terminal.has(t.status));
 // Related food stages are linked, never silently merged across actor or reality.
 if(!t){t={id:'thread-'+(++c.seq),key:x.key,title:x.title,actor:x.actor,realm:x.realm,status:x.status,certainty:x.certainty,createdAt:now,updatedAt:now,evidence:[],sentAngles:[],unansweredQuestion:false,shortCount:0,visitCount:0};c.threads.push(t);}
 t.status=x.status;t.certainty=x.certainty;t.updatedAt=now;t.title=x.title;t.lastRole=role;t.durationMs=x.durationMs||t.durationMs||0;t.notBefore=x.notBefore||0;
 if(!x.notBefore&&/明天|后天|改成|改到|晚点|再晚/.test(x.quote))t.notBefore=Math.max(t.notBefore,now+(/后天/.test(x.quote)?2*DAY:/明天/.test(x.quote)?DAY:30*MIN));
 if(role==='user'){t.shortCount=0;t.visitCount=0;t.unansweredQuestion=false;t.lastUserAt=now;t.lastUserSourceId=sourceId;t.userRevision=c.revision;}
 if(role==='user'&&(x.status==='cancelled'||x.status==='completed'||x.status==='paused')){for(const linked of c.threads.filter(y=>y.key===t.key&&y.id!==t.id&&y.actor==='both'&&y.realm===t.realm&&!terminal.has(y.status))){linked.status=x.status;linked.reason='explicit-user-topic-change';}}
 t.evidence.push({role,sourceId,quote:x.quote,at:now});
 if(['meal','cooking'].includes(t.key)){const related=c.threads.filter(y=>y.id!==t.id&&['meal','cooking'].includes(y.key)&&y.realm===t.realm&&y.actor===t.actor).at(-1);if(related)t.relatedTo=related.id;}
 if(terminal.has(t.status))for(const o of c.opportunities)if(o.threadId===t.id&&['pending','generating'].includes(o.status)){o.status='cancelled';o.reason='thread-ended';}
 touched.push(t);
 }return touched;
}
export function receiveContinuity(c,{text='',id='',media=false,now=Date.now(),cfg={}}={}){
 const opt=continuityConfig(cfg);const key=String(id||hash(text+'|'+now));if(c.processed.includes('in:'+key))return false;c.processed.push('in:'+key);c.processed=c.processed.slice(-500);c.revision++;c.lastIncomingAt=now;c.silenceShortCount=0;c.awaitingReply=true;c.lastInputId=key;cancelOpportunities(c,'new-message',now);
 if(text){c.lastUserText=String(text).slice(0,3000);c.exchanges.push({role:'user',text:c.lastUserText,at:now,id:key});
 if(/(?:这会儿|现在|先|暂时|今天).{0,5}(?:别发|不要发|别给我发|别发消息)|^(?:别发消息了|别再发了)/.test(text))c.quietUntil=now+opt.continuityQuietHoldMin*MIN;
 if(/(?:以后|一直).{0,8}(?:别发|不要主动|不要发)/.test(text))c.preferences.push({kind:'global',mode:'off',quote:text,sourceId:key,at:now});
 if(/(?:以后|一直).{0,8}(?:多主动|多找我|多发|多说)/.test(text))c.preferences.push({kind:'global',mode:'on',quote:text,sourceId:key,at:now});
 if(/继续聊|可以发了|忙完了|回来了|醒了/.test(text))c.quietUntil=0;
 const active=c.threads.filter(t=>!terminal.has(t.status)&&now-t.updatedAt<2*HOUR);let items=extractLocalThreads(text,'user',active);if(!items.length&&active.length===1&&/不去了|不做了|取消|改成明天|改到明天|再晚点|好了|弄完了/.test(text)){const t=active[0];items=[{key:t.key,title:t.title,actor:t.actor,realm:t.realm,status:/不去了|不做了|取消/.test(text)?'cancelled':/好了|弄完了/.test(text)?'completed':'planned',certainty:'explicit',quote:text,notBefore:/明天/.test(text)?now+DAY:/再晚点/.test(text)?now+30*MIN:0}];}const touched=applyThreads(c,items,{role:'user',sourceId:key,text,now});
 if(/这个(?:话题)?(?:先)?不聊|先不聊这个|别问这个|以后别老问|这次先别问/.test(text)){const targets=touched.length?touched:active.length===1?active:[];for(const t of targets){t.status='paused';t.reason='explicit-topic-pause';if(/以后/.test(text))c.preferences.push({kind:'topic',threadId:t.id,key:t.key,mode:'off',quote:text,sourceId:key,at:now});}}
 }else if(media)c.exchanges.push({role:'user',text:'[收到媒体回应，内容待识别]',at:now,id:key});
 c.exchanges=c.exchanges.slice(-16);expire(c,now,opt);audit(c,'incoming',now,{sourceId:key,media:!!media});return true;
}
export function applySemanticThreads(c,items,{text,sourceId,role='user',revision,now=Date.now()}={}){if(revision!==undefined&&revision!==c.revision)return [];return applyThreads(c,Array.isArray(items)?items:[],{text:String(text||''),sourceId,role,now});}
function off(c,t){const global=c.preferences.filter(p=>p.kind==='global').at(-1);return global?.mode==='off'||c.preferences.some(p=>p.kind==='topic'&&p.key===t.key&&p.mode==='off');}
function schedule(c,t,now,cfg,forceVisit=false){if(terminal.has(t.status)||t.status==='paused'||off(c,t))return null;if(c.opportunities.some(o=>o.threadId===t.id&&['pending','generating','sending','uncertain'].includes(o.status)))return null;
 const long=t.actor==='user'&&t.realm==='real'&&['planned','active'].includes(t.status)&&!['meal'].includes(t.key);
 const kind=forceVisit||long||t.notBefore>now?'visit':'short';if(kind==='short'&&(t.shortCount>=cfg.continuityMaxShort||Number(c.silenceShortCount||0)>=cfg.continuityMaxShort))return null;if(kind==='visit'&&t.visitCount>=1)return null;
 const delay=kind==='short'?(t.shortCount?cfg.continuitySecondMin:cfg.continuityFirstMin)*MIN:(t.durationMs||(['work','study','movie'].includes(t.key)?90:20)*MIN);
 const dueAt=Math.max(now+delay,t.notBefore||0);const o={id:`op-${++c.seq}`,threadId:t.id,kind,revision:c.revision,dueAt,expiresAt:dueAt+(kind==='short'?12*MIN:6*HOUR),status:'pending',attempts:0,reason:kind==='short'?'current-topic-open-angle':'stated-activity-or-time',createdAt:now};c.opportunities.push(o);return o;
}
export function rescheduleContinuity(c,{now=Date.now(),cfg={}}={}){const opt=continuityConfig(cfg);for(const t of c.threads){const evidence=t.evidence.at(-1);if(evidence?.role!=='user'||evidence.sourceId!==c.lastInputId)continue;for(const o of c.opportunities)if(o.threadId===t.id&&o.status==='pending'){o.status='cancelled';o.reason='updated-user-evidence';}schedule(c,t,now,opt);}return c;}
export function replyContinuity(c,{text='',id='',now=Date.now(),cfg={},media=false}={}){
 const opt=continuityConfig(cfg),key='out:'+String(id||hash(text+'|'+c.lastInputId));if(c.processed.includes(key))return false;c.processed.push(key);c.processed=c.processed.slice(-500);c.awaitingReply=false;c.lastReplyAt=now;c.lastAssistantText=String(text).slice(0,3000);c.exchanges.push({role:'assistant',text:c.lastAssistantText||'[已发送媒体]',at:now,id});c.exchanges=c.exchanges.slice(-16);
 cancelOpportunities(c,'new-normal-reply',now);if(!opt.continuityEnabled)return false;
 if(/先这样|回头聊|就聊到这|晚安|不聊了/.test(c.lastUserText||'')){audit(c,'conversation-closed',now);return false;}
 let touched=applyThreads(c,extractLocalThreads(text,'assistant',[]),{role:'assistant',sourceId:id,text,now});
 const active=c.threads.filter(t=>!terminal.has(t.status)&&t.status!=='paused'&&now-t.updatedAt<opt.continuityThreadDays*DAY);
 const explicit=active.filter(t=>t.lastUserSourceId===c.lastInputId&&t.actor==='user');
 if(explicit.length){const same=new Set(explicit.map(t=>t.key));touched=[...explicit,...touched.filter(t=>!same.has(t.key))];}
 if(!touched.length){const latest=active.filter(t=>t.lastUserSourceId===c.lastInputId);touched=latest.length?latest:/^(?:嗯|好|好呀|哈哈|哈哈哈|是呀|对呀|行|哦)[。！!～~\s]*$/.test(c.lastUserText||'')?active.slice(-1):[];}
 if(!touched.length&&text&&text.length>=6&&!/^(?:好的|收到|谢谢|嗯|好呀)[。！!\s]*$/.test(text)){const title=String(c.lastUserText||text).slice(0,50);touched=applyThreads(c,[{key:'chat-'+hash(title),title,actor:'both',realm:'unknown',status:'active',certainty:'tentative',quote:text.slice(0,600)}],{role:'assistant',sourceId:id,text,now});}
 for(const t of touched){t.unansweredQuestion=isQuestion(text);t.lastAssistantText=text.slice(0,400);schedule(c,t,now,opt);}
 // Preserve other explicit future matters without creating more immediate prompts.
 for(const t of active.filter(t=>!touched.includes(t)&&t.actor==='user'&&t.notBefore>now))schedule(c,t,now,opt,true);
 audit(c,'normal-reply-scheduled',now,{threadIds:touched.map(t=>t.id)});return true;
}
export function syncLifeThread(c,life,now=Date.now(),cfg={}){
 const a=life?.current;if(!a?.id)return;
 const watermark=a.id+'|'+a.stage+'|'+a.status;if(c.lifeWatermark===watermark)return;
 c.lifeWatermark=watermark;
 for(const o of c.opportunities)if(o.kind==='life'&&['pending','generating'].includes(o.status)){o.status='cancelled';o.reason='life-stage-changed';}
 let t=c.threads.find(x=>x.lifeId===a.id);
 if(!t){t={id:'thread-'+(++c.seq),key:'life-'+a.id,title:a.title,actor:'assistant',realm:'simulated',status:'active',certainty:'explicit',createdAt:now,updatedAt:now,evidence:[],sentAngles:[],shortCount:0,visitCount:0,lifeId:a.id};c.threads.push(t);}
 t.updatedAt=now;t.lifeStage=a.stage;t.lifeStatus=a.status;t.lifeVersion=watermark;
 t.evidence.push({role:'registered-simulated-life',sourceId:a.id,quote:a.stage,at:now});
 for(const prior of c.threads.filter(x=>x.realm==='simulated'&&x.id!==t.id&&!terminal.has(x.status))){prior.status='closed';prior.reason='next-life-activity';}
 if(['paused','cancelled'].includes(a.status)){t.status=a.status;return;}
 // The chat thread stays active for a completed activity's result-sharing; activity completion is separate.
 t.status=a.status==='completed'?'completed':'active';t.shortCount=0;t.visitCount=0;t.unansweredQuestion=false;
 const foreground=c.threads.find(x=>x.realm==='roleplay'&&!terminal.has(x.status)&&x.status!=='paused'&&now-x.updatedAt<30*MIN);
 if(!foreground&&!c.awaitingReply){c.opportunities.push({id:'op-'+(++c.seq),threadId:t.id,kind:'life',lifeVersion:watermark,revision:c.revision,dueAt:now+5*MIN,expiresAt:now+2*HOUR,status:'pending',attempts:0,reason:'registered-life-stage',createdAt:now});}
}
export function nextContinuity(c,{now=Date.now(),cfg={},presence=null}={}){const opt=continuityConfig(cfg);expire(c,now,opt);if(!opt.continuityEnabled){cancelOpportunities(c,'disabled',now);return {ok:false,why:'disabled'};}if(c.quietUntil>now)return {ok:false,why:'explicit-quiet',until:c.quietUntil};if(c.preferences.filter(p=>p.kind==='global').at(-1)?.mode==='off')return {ok:false,why:'explicit-global-off'};if(c.awaitingReply)return {ok:false,why:'normal-reply-pending'};if(now-Math.max(c.lastIncomingAt||0,c.lastReplyAt||0)<15*1000)return {ok:false,why:'message-batch'};if(now-c.lastSentAt<opt.continuityGapMin*MIN)return {ok:false,why:'minimum-gap'};if(c.opportunities.some(o=>o.status==='uncertain'||o.status==='sending'))return {ok:false,why:'delivery-reconciliation'};
 const ready=c.opportunities.filter(o=>o.status==='pending'&&o.revision===c.revision&&o.dueAt<=now).sort((a,b)=>(a.kind==='short'?0:1)-(b.kind==='short'?0:1)||b.createdAt-a.createdAt);
 const o=ready.find(o=>{const t=c.threads.find(t=>t.id===o.threadId);return t&&!off(c,t)&&t.status!=='paused'&&(!terminal.has(t.status)||(o.kind==='life'&&t.status==='completed'))&&(!o.lifeVersion||o.lifeVersion===t.lifeVersion);});if(!o)return {ok:false,why:'no-due-opportunity'};if(o.kind==='short'&&Number(c.silenceShortCount||0)>=opt.continuityMaxShort){o.status='expired';o.reason='silence-short-limit';return {ok:false,why:'silence-short-limit'};}const t=c.threads.find(t=>t.id===o.threadId);const leaving=presence&&presence.kind!=='available'&&presence.until>now;const mode=leaving?'leave-note':t.unansweredQuestion?'statement':t.sentAngles.at(-1)?.mode==='question'?'statement':'question-or-statement';return {ok:true,opportunity:copy(o),thread:copy(t),mode,reason:o.reason};}
export function claimContinuity(c,id,now=Date.now()){const o=c.opportunities.find(x=>x.id===id);if(!o||o.status!=='pending'||o.revision!==c.revision)return null;o.status='generating';o.attempts++;o.updatedAt=now;return copy(o);}
export function validContinuity(c,id,revision,now=Date.now()){const o=c.opportunities.find(x=>x.id===id),t=c.threads.find(t=>t.id===o?.threadId);return !!o&&['generating','sending'].includes(o.status)&&c.revision===revision&&o.revision===revision&&!c.awaitingReply&&o.expiresAt>now&&c.quietUntil<=now&&t&&(!terminal.has(t.status)||(o.kind==='life'&&t.status==='completed'))&&t.status!=='paused'&&!off(c,t)&&(!o.lifeVersion||o.lifeVersion===t.lifeVersion);}
export function resultContinuity(c,id,{status,text='',angle='',mode='statement',reason='',now=Date.now(),cfg={}}){const opt=continuityConfig(cfg),o=c.opportunities.find(x=>x.id===id);if(!o)return;const t=c.threads.find(t=>t.id===o.threadId);o.updatedAt=now;o.reason=reason||status;
 if(status==='sent'){o.status='sent';o.text=text;o.angle=angle;c.lastSentAt=now;if(t){t.sentAngles.push({angle,text,mode,at:now});t.unansweredQuestion=mode==='question';if(o.kind==='short'){t.shortCount++;c.silenceShortCount=Number(c.silenceShortCount||0)+1;}else t.visitCount++;if(o.kind==='short'&&t.shortCount<opt.continuityMaxShort)schedule(c,t,now,opt);else if(o.kind==='short'&&t.actor==='user'&&['planned','active'].includes(t.status))schedule(c,t,now,opt,true);}c.receipts.push({id:o.id,status,at:now,text,threadId:o.threadId});}
 else if(status==='uncertain'){o.status='uncertain';o.text=text;o.angle=angle;o.mode=mode;c.receipts.push({id:o.id,status,at:now,reason,text,angle,mode});}
 else if(status==='deferred'){o.status='pending';o.dueAt=now+5*MIN;}
 else if(status==='failed'&&o.attempts<opt.continuityMaxAttempts&&o.expiresAt>now){o.status='pending';o.dueAt=now+2*MIN;}
 else o.status=status==='failed'?'failed':'cancelled';
 audit(c,'opportunity-'+status,now,{id:o.id,threadId:o.threadId,reason});
}
export const isQuestion=s=>/[?？]|(?:你|咱们|我们).{0,20}(?:哪个|哪种|什么|怎么|几[个点天]|多少|是否|能否|要不要|想不想|好不好|是不是|有没有|呢[。！!～~\s]*$)|(?:吗|么|呢)[。！!～~\s]*$|喜欢.{0,8}还是/.test(String(s||''));
const normalize=s=>String(s).replace(/[\s\p{P}\p{S}]/gu,'');
export function validateContinuation(plan,{thread,mode,exchanges=[]}={}){if(!plan||plan.send!==true)return {ok:false,why:'no-new-angle'};const text=String(plan.text||'').trim(),angle=String(plan.angle||'').trim();if(text.length<4||text.length>220||angle.length<3)return {ok:false,why:'invalid-plan'};if(['statement','leave-note'].includes(mode)&&(isQuestion(text)||/回我|回复我/.test(text)))return {ok:false,why:'question-pileup-or-pressure'};if(/你怎么不回|怎么还不回|不理我|不在乎我|快回我/.test(text))return {ok:false,why:'silence-pressure'};if(/你(?:已经|刚|都)?(?:吃完了|做完了|看完了|到家了|睡着了|坐下了)/.test(text)&&!thread.evidence.some(e=>e.role==='user'&&e.quote.includes(text.match(/(?:吃完了|做完了|看完了|到家了|睡着了|坐下了)/)?.[0])))return {ok:false,why:'unsupported-user-progress'};const n=normalize(text);for(const r of [...exchanges.filter(x=>x.role==='assistant').slice(-6),...(thread.sentAngles||[])]){const old=normalize(r.text);if(old&&(old===n||old.includes(n)||n.includes(old)))return {ok:false,why:'duplicate-text'};}if(thread.sentAngles.some(x=>x.angle===angle))return {ok:false,why:'duplicate-angle'};return {ok:true,text,angle,mode:isQuestion(text)?'question':'statement'};}
export function continuitySnapshot(c,now=Date.now()){return copy({schema:1,revision:c.revision,quietUntil:c.quietUntil,awaitingReply:!!c.awaitingReply,threads:c.threads.slice(-12).map(({evidence,...t})=>({...t,evidence:evidence.slice(-3),sentAngles:t.sentAngles.slice(-3)})),opportunities:[...c.opportunities.filter(o=>!['uncertain','sending'].includes(o.status)).slice(-12),...c.opportunities.filter(o=>['uncertain','sending'].includes(o.status))],audit:c.audit.slice(-12),at:now});}
export function reconcileContinuity(c,id,outcome,now=Date.now()){
 if(!['confirmed-sent','confirmed-not-sent','dismiss-unknown'].includes(outcome))return {ok:false,error:'invalid-outcome'};
 const o=c.opportunities.find(x=>x.id===id&&['uncertain','sending'].includes(x.status));if(!o)return {ok:false,error:'unknown-unresolved-id'};
 o.status=outcome==='confirmed-sent'?'sent':outcome==='confirmed-not-sent'?'failed':'cancelled';o.reason='operator-'+outcome;o.reconciledAt=now;
 for(const receipt of c.receipts.filter(x=>x.id===id)){receipt.status=o.status;receipt.reason=o.reason;receipt.reconciledAt=now;}
 const receipt=c.receipts.findLast(x=>x.id===id&&x.text),text=o.text||receipt?.text||'';
 if(outcome==='confirmed-sent'){c.lastSentAt=now;const t=c.threads.find(x=>x.id===o.threadId);if(t){if(o.kind==='short'){t.shortCount++;c.silenceShortCount=Number(c.silenceShortCount||0)+1;}else t.visitCount++;if(text)t.sentAngles.push({angle:o.angle||receipt?.angle||'manual-confirmation',text,mode:o.mode||receipt?.mode||'statement',at:now});t.unansweredQuestion=isQuestion(text);}}
 audit(c,'delivery-reconciled',now,{id,outcome});return {ok:true,id,status:o.status,retried:false,text};
}
export function parseStructured(text){try{const raw=String(text).trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');const x=JSON.parse(raw);return x&&typeof x==='object'&&!Array.isArray(x)?x:null;}catch{return null;}}
