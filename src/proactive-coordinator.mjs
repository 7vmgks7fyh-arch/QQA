// Shared, process-local coordination. Raw receipts cancel candidates before model debounce.
const chats=new Map();let runtime=null;
// 一条主动消息"发没发出去不确定"时，先挡住后续主动消息，避免重复发；但不能永远挡着。
// 超过这个时长仍没人确认，就按"未知"放行（不重发原消息）。
export const PROACTIVE_UNCERTAIN_TTL_MS=6*3600000;
const slot=key=>{if(!chats.has(key))chats.set(key,{revision:0,at:0,lock:false,lastSentAt:0,uncertain:false,uncertainAt:0});return chats.get(key);};
export function bindProactiveRuntime(inspect){runtime=inspect;}
export function noteIncoming(key,at=Date.now()){const s=slot(key);s.revision++;s.at=at;return s.revision;}
export function proactiveStamp(key){return slot(key).revision;}
export function proactiveAvailable(key,{revision,now=Date.now(),settleMs=15000,minGapMs=60000}={}){
 const s=slot(key);if(s.lock)return {ok:false,why:'another-proactive-send'};if(s.uncertain&&now-s.uncertainAt>=PROACTIVE_UNCERTAIN_TTL_MS)s.uncertain=false;if(s.uncertain)return {ok:false,why:'delivery-reconciliation'};
 if(revision!==undefined&&revision!==s.revision)return {ok:false,why:'new-message'};if(s.at&&now-s.at<settleMs)return {ok:false,why:'message-batch'};if(s.lastSentAt&&now-s.lastSentAt<minGapMs)return {ok:false,why:'shared-min-gap'};
 let r;try{r=runtime?.(key);}catch{return {ok:false,why:'runtime-unavailable'};}if(r&&(r.paused||r.aborted||r.running||r.pending||r.unread))return {ok:false,why:'normal-reply-pending'};return {ok:true};
}
// 连接都没建立起来（OneBot 没启动、地址解析失败、连接超时）时请求根本没到 QQ，一定没发出去；
// 这种算明确失败，不记成"送达不确定"去挡后面的主动消息。连上之后才断的仍按不确定处理。
const NOT_CONNECTED=new Set(['ECONNREFUSED','ENOTFOUND','EAI_AGAIN','EHOSTUNREACH','ENETUNREACH','UND_ERR_CONNECT_TIMEOUT']);
export function isDefiniteSendFailure(error){for(let e=error,i=0;e&&i<5;e=e.cause,i++){if(e.definiteFailure===true||NOT_CONNECTED.has(e.code))return true;if(Array.isArray(e.errors)&&e.errors.some(x=>NOT_CONNECTED.has(x?.code)))return true;}return false;}
export function resolveProactiveDelivery(key){slot(key).uncertain=false;}
export async function coordinatedSend(key,options,send){const gate=proactiveAvailable(key,options);if(!gate.ok)return {...gate,sent:false};const s=slot(key);s.lock=true;try{const result=await send();s.lastSentAt=Date.now();return {ok:true,sent:true,result};}catch(error){const uncertain=!isDefiniteSendFailure(error);if(uncertain){s.uncertain=true;s.uncertainAt=Date.now();}return {ok:false,sent:false,uncertain,error:String(error?.message||error)};}finally{s.lock=false;}}
