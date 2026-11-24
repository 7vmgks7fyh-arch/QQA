// Console companion is a trusted local entry into the configured owner's real private chat.
// It never accepts a recipient, persona override, assistant history, or arbitrary chatKey.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';
import { getCharacter, characterName } from './characters.js';

// Hit regions the workspace can report. Kept in sync with ui/workspace-interactions.js labels.
const TOUCH_PARTS = {
  forehead: '额头', 'eye-left': '左眼', 'eye-right': '右眼',
  'cheek-left': '左脸颊', 'cheek-right': '右脸颊', cheek: '脸颊',
  neck: '颈部', waist: '腰部', 'knee-left': '左膝', 'knee-right': '右膝',
  mouth: '嘴唇', chest: '胸口', groin: '腿间',
  'foot-left': '左脚', 'foot-right': '右脚', foot: '鞋子',
  'shoulder-left': '左肩', 'shoulder-right': '右肩', shoulder: '肩膀',
  'hand-left': '左手', 'hand-right': '右手', hand: '手',
  head: '头顶或头发', hair: '发梢', outfit: '衣装', character: '角色可见区域'
};
// Per-part tone nudge so the model reacts specifically instead of generically.
const TOUCH_HINT = {
  mouth: '嘴唇是很近的距离，反应可以更亲密、更害羞一点。',
  chest: '胸口是敏感部位，反应带一点慌。',
  groin: '腿间是最私密的地方，反应要明显偏害羞或警告，但仍然接受。',
  'foot-left': '脚比较怕痒。', 'foot-right': '脚比较怕痒。', foot: '鞋子附近，注意别踩到。',
  'hand-left': '手可以牵一会儿。', 'hand-right': '手可以牵一会儿。', hand: '手可以牵一会儿。',
  forehead: '额头靠近头发，反应偏安心。', neck: '颈侧很敏感。', waist: '腰被碰会站不稳。',
  'knee-left': '膝盖注意别撞。', 'knee-right': '膝盖注意别撞。',
  'eye-left': '眼睛被盯着看。', 'eye-right': '眼睛被盯着看。', cheek: '脸颊会发烫。',
  'shoulder-left': '肩膀可以借出去。', 'shoulder-right': '肩膀可以借出去。',
  head: '摸头是奖励。', hair: '发梢很轻。', outfit: '在打量衣装。', character: '点在身体轮廓上。'
};

export function createCompanionHandler({ readBody, getConfig, store, orchestrator, sessions, onebot, emit = () => {}, dataDir = DATA_DIR }) {
  const ledgerFile = path.join(dataDir, 'companion-owner-requests.json');
  let ledger = {};
  try { const data=JSON.parse(fs.readFileSync(ledgerFile,'utf8')); if(data?.version===1&&data.requests&&typeof data.requests==='object') ledger=data.requests; } catch { /* First use. */ }
  function persist() {
    const records=Object.entries(ledger).sort((a,b)=>b[1].at-a[1].at).slice(0,500);
    const next=Object.fromEntries(records); fs.mkdirSync(path.dirname(ledgerFile),{recursive:true});
    const temp=ledgerFile+'.'+process.pid+'.tmp'; fs.writeFileSync(temp,JSON.stringify({version:1,requests:next}),'utf8');fs.renameSync(temp,ledgerFile);ledger=next;
  }
  function owner() {
    const cfg=getConfig(); const id=String(cfg.skills?.['emotion-life']?.ownerQQ||cfg.ownerQQ||'').trim();
    if(!/^\d{5,20}$/.test(id)) throw Object.assign(Error('请先在情绪插件中配置正确的主人 QQ 号'),{status:400});
    if(String(onebot?.selfId||'')===id)throw Object.assign(Error('主人 QQ 不能填写机器人自己的 QQ'),{status:400});
    return {cfg,id,chatKey:'private:'+id};
  }
  const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(id);
  function sessionOf(record) {
    let session=record.sessionId?sessions.get(record.sessionId):null;
    if(session&&session.chatKey===record.chatKey&&Array.isArray(session.trigger)&&session.trigger.some(t=>String(t.mid)===record.mid))return session;
    const activeId=orchestrator.activeRuns?.get(record.chatKey)||orchestrator.pendingSessions?.get(record.chatKey);
    const candidates=[activeId,...(sessions.listSummaries?.(200)||[]).filter(s=>s.chatKey===record.chatKey&&s.startedAt>=record.at-60000).map(s=>s.id)].filter(Boolean);
    for(const id of new Set(candidates)) { const s=sessions.get(id); if(s?.chatKey===record.chatKey&&Array.isArray(s.trigger)&&s.trigger.some(t=>String(t.mid)===record.mid))return s; }
    return null;
  }
  function view(record) {
    const s=sessionOf(record);
    const sent=(s?.sent||[]).filter(x=>x?.type==='text'&&typeof x.text==='string'&&(!x.to||x.to===record.chatKey)).map(x=>x.text);
    let status=s?.status||record.status||'queued';
    if(!s&&['queued','preparing'].includes(status)&&!orchestrator.pendingWake?.has(record.chatKey)&&!orchestrator.runningChats?.has(record.chatKey))status='interrupted';
    return {requestId:record.id,chatKey:record.chatKey,sessionId:s?.id||record.sessionId||null,status,reply:sent.join('\n'),model:s?.model||'',error:s?.error||record.error||null,sentToQQ:sent.length>(s?.companionLocalReplies?.length||0),localOnly:(s?.companionLocalReplies?.length||0)>0,finished:!['waiting','running','queued','preparing'].includes(status)};
  }
  function history(chatKey) {return store.recent(chatKey,{limit:100,includeSelf:true}).filter(m=>!m.recalled).map(m=>({id:m.id,role:m.self?'assistant':'user',content:String(m.text||''),at:m.ts,media:Array.isArray(m.media)?m.media:[]}));}
  return async ({req,res,json,url}) => {
    try {
      const target=owner();
      const requestUrl=url instanceof URL?url:new URL(req.url||'/api/companion/chat','http://localhost');
      if(req.method==='GET') {
        const id=requestUrl.searchParams.get('requestId');
        if(id){const record=validId(id)?ledger[id]:null;if(!record||record.chatKey!==target.chatKey)return json(res,404,{error:'未找到当前主人会话的请求'});return json(res,200,view(record));}
        const active=Object.values(ledger).filter(r=>r.chatKey===target.chatKey).sort((a,b)=>b.at-a.at).find(r=>!view(r).finished);
        // 多角色：首页对话由首页当前选中的角色出场（characters.home）
        const homeCh=getCharacter(target.cfg.characters?.home,target.cfg);
        return json(res,200,{mode:'owner',chatKey:target.chatKey,ownerQQ:target.id,personaName:characterName(homeCh,target.cfg)||onebot?.selfNickname||'机器人',character:homeCh?.id||'',rig:homeCh?.rig||'',messages:history(target.chatKey),pending:active?view(active):null,qqConnected:onebot?.connected===true});
      }
      const body=await readBody(req);
      if(body?.action==='stop') {
        const record=validId(body.requestId)?ledger[body.requestId]:null;
        if(!record||record.chatKey!==target.chatKey)return json(res,404,{error:'未找到当前主人会话的请求'});
        const s=sessionOf(record);
        if(!s)return json(res,409,{error:'该请求尚未关联到运行会话，请刷新状态后重试'});
        if(['waiting','running'].includes(s.status)){const stopped=orchestrator.abortSession(s.id);if(stopped?.ok===false)return json(res,409,{error:stopped.reason||'会话状态已变化，请刷新后重试'});if(s.status==='waiting'&&record.entryId!=null)store.markEntryRead(target.chatKey,record.entryId);record.status='aborted';persist();}
        return json(res,200,{...view(record),note:'已请求停止；已经发到 QQ 的消息不会撤回'});
      }
      if(!validId(body?.requestId))return json(res,400,{error:'缺少有效请求编号，请刷新页面后重试'});
      const text=typeof body.text==='string'?body.text.trim():'';
      if(!text||text.length>4000)return json(res,400,{error:'消息需要 1–4000 字'});
      if(body.chatKey!==undefined||body.ownerQQ!==undefined||body.recipient!==undefined||body.messages!==undefined)return json(res,400,{error:'首页对话只接受当前消息，收件人与历史由服务端确定'});
      let clean=text;
      if(body.interaction!==undefined){const i=body.interaction;if(!i||i.type!=='touch'||!Object.hasOwn(TOUCH_PARTS,i.part)||!Number.isInteger(i.poseIndex)||i.poseIndex< -1||i.poseIndex>49)return json(res,400,{error:'互动参数无效 (part='+String(i?.part)+',poseIndex='+String(i?.poseIndex)+')'});clean='（首页点击互动）我轻轻点击了你的'+TOUCH_PARTS[i.part]+'。'+(TOUCH_HINT[i.part]||'')+'请以当前人设自然回应，一到两句，不要解释这是测试或互动协议。';}
      const hash=crypto.createHash('sha256').update(clean).digest('hex');
      const existing=Object.hasOwn(ledger,body.requestId)?ledger[body.requestId]:null;
      if(existing){if(existing.chatKey!==target.chatKey||existing.hash!==hash)return json(res,409,{error:'请求编号已使用，请勿修改已提交的消息'});return json(res,202,view(existing));}
      if(!target.cfg.api?.model)return json(res,400,{error:'请先配置主模型'});
      if(orchestrator.paused||orchestrator.aborted)return json(res,409,{error:'机器人已暂停，请先继续运行'});
      // QQ 未连接时不再硬拦截：companionSender 会把发送失败降级成本地可读回复，
      // 首页交互仍需要模型真的回应，是否送达 QQ 由 sender 决定。
      const offline=onebot?.connected!==true;
      if(orchestrator.runningChats?.has(target.chatKey)||orchestrator.pendingWake?.has(target.chatKey))return json(res,409,{error:'主人私聊正在处理消息，请稍后发送；消息尚未提交'});
      const record={id:body.requestId,chatKey:target.chatKey,hash,mid:'companion:'+body.requestId,at:Date.now(),status:'preparing',sessionId:null,offline};
      ledger[record.id]=record;persist();
      try {
        const entry=store.appendIncoming(target.chatKey,{mid:record.mid,ts:record.at,senderId:target.id,senderName:'主人（首页）',text:clean});
        record.entryId=entry.id;record.status='queued';
        orchestrator.onIncoming(target.chatKey,entry);
        record.sessionId=orchestrator.pendingSessions?.get(target.chatKey)||orchestrator.activeRuns?.get(target.chatKey)||null;
        persist();emit('chat-update',target.chatKey);
      }catch(e){record.status='error';record.error='请求接入失败，请检查会话记录；已保存的消息不要重复发送';try{persist();}catch{}throw e;}
      return json(res,202,view(record));
    } catch(error){return json(res,error.status||500,{error:error.status?error.message:'主人对话接入异常，请检查后台日志后重试'});}
  };
}

// A console-triggered text reply remains readable locally when QQ delivery fails.
// Other chats, media operations and successful deliveries keep their original sender.
export function companionSender(sender, { chatKey, triggerEntries, store, session }) {
  if (!String(chatKey).startsWith('private:') || !triggerEntries?.some(e => String(e.mid || '').startsWith('companion:') && String(e.senderId) === chatKey.slice(8))) return sender;
  const transportFailure = error => /Ban state forbid write|ECONN|ETIMEDOUT|socket|network|fetch failed|QQ.*(?:断开|未连接)|OneBot.*(?:断开|未连接)/i.test(String(error?.message || error));
  return new Proxy(sender, { get(target, prop) {
    if (prop !== 'sendTextBatch') { const value = Reflect.get(target, prop, target); return typeof value === 'function' ? value.bind(target) : value; }
    return async (key, messages, options) => {
      if (key !== chatKey || options?.allowLocalFallback === false) return target.sendTextBatch(key, messages, options);
      let result;
      try { result = await target.sendTextBatch(key, messages, options); }
      catch (error) {
        if (!transportFailure(error)) throw error;
        result = { sent: [], failed: (Array.isArray(messages) ? messages : [messages]).map(text => ({ text, error: String(error.message || error) })) };
      }
      const sent = [...result.sent], failed = [];
      for (const failure of result.failed || []) {
        if (!transportFailure(failure.error)) { failed.push(failure); continue; }
        const text = String(failure.text || '').trim();
        if (!text) { failed.push(failure); continue; }
        const ts = Date.now(), at = new Date(ts).toLocaleTimeString('zh-CN', { hour12: false });
        store.appendSelf(key, { text, ts, mid: 'companion-local:' + session.id + ':' + (session.companionLocalReplies?.length || 0) });
        (session.companionLocalReplies ||= []).push({ text, at, error: String(failure.error) });
        sent.push({ text, at, messageId: null, localOnly: true });
      }
      return { sent, failed };
    };
  } });
}
