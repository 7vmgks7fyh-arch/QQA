import { createHash, randomUUID } from 'node:crypto';
const cut = (s,n=260) => String(s ?? '').slice(0,n);
const digest = s => createHash('sha256').update(s).digest('hex').slice(0,20);
export const memoryTerms = text => [...new Set((String(text).toLowerCase().match(/[a-z0-9_]{2,}|[\u4e00-\u9fff]+/g)||[]).flatMap(s => /[\u4e00-\u9fff]/.test(s) && s.length>2 ? Array.from({length:Math.min(s.length-1,60)},(_,i)=>s.slice(i,i+2)) : [s]))].filter(x=>!['今天','明天','以前','上次','记得','之前','这个','那个','我们'].includes(x));
export function activeMemory(x, chatKey, now=Date.now()) {
  return !!x && (!x.chatKey || x.chatKey===chatKey) && !['superseded','retracted','expired'].includes(x.status) && !(Number(x.expiresAt)>0 && Number(x.expiresAt)<=now);
}
export function normalizeMemory(mem, chatKey) {
  for(const field of ['facts','events']) {
    if(!Array.isArray(mem[field])) mem[field]=[];
    mem[field]=mem[field].filter(x=>x&&typeof x==='object'&&typeof x.content==='string');
    for(const x of mem[field]) {
      x.id ||= 'memory-'+digest(chatKey+'|'+field+'|'+x.at+'|'+x.content);
      x.chatKey ||= chatKey; x.status ||= 'active'; x.kind ||= field==='facts'?'legacy-fact':'episode';
      x.subjectId ||= ''; x.source ||= {type:'legacy-record',messageId:null,at:x.at||null,verified:false};
      x.evidenceConfidence = Number.isFinite(x.evidenceConfidence)?x.evidenceConfidence:(x.source.type==='user-message'?0.95:0.5);
    }
  }
  return mem;
}
export function memorySource(ctx,chatKey,now=Date.now()) {
  const messageId=ctx.messageId||ctx.triggerMessageId||ctx.event?.message_id||null;
  return {type:'user-message',chatKey,messageId:messageId?String(messageId):null,sessionId:String(ctx.sessionId||ctx.session?.id||''),speakerId:String(ctx.senderId||ctx.userId||ctx.memberId||''),at:now,verified:false};
}
// Deliberately narrow: questions, quotations, hypotheticals and reported speech stay episodes.
export function preferenceOf(text, subjectId) {
  if(!subjectId || /[?？]|如果|假如|比如|例如|他说|她说|朋友说|「|」|“|”|"/.test(text)) return null;
  const body=text.replace(/^(?:更正|纠正|更新|记住|现在|我现在|其实)[，,:：\s]*/,'');
  const temporary=/^(?:今天|这次|今晚|暂时|临时)[，,:：\s]*(?:我)?(?:不想|想|不喜欢|喜欢|偏好|讨厌|不再喜欢)/.test(body)||/^我(?:今天|这次|今晚|暂时|临时)/.test(body);
  const normalized=temporary?body.replace(/^(今天|这次|今晚|暂时|临时)[，,:：\s]*(?:我)?/,'我').replace(/^我(?:今天|这次|今晚|暂时|临时)/,'我').replace(/^我不想/,'我不喜欢').replace(/^我想/,'我喜欢'):text;
  const m=/^(?:(?:更正|纠正|更新|记住|现在|我现在|其实)[，,:：\s]*)?我(不再喜欢|不喜欢|讨厌|喜欢|偏好)([^，。！？；\n]{1,45})[。！!]?$/u.exec(normalized);
  if(!m) return null;
  const object=m[2].replace(/^(吃|喝|玩)/,'').trim(); if(!object)return null;
  return {subjectId,predicate:'preference',changeType:temporary?'temporary-exception':/更正|纠正|记错/.test(text)?'correction':/不再|现在|更新/.test(text)?'preference-change':'assertion',temporary,object,polarity:['不再喜欢','不喜欢','讨厌'].includes(m[1])?'negative':'positive',key:subjectId+'|preference|'+object};
}
// Calendar-scoped exceptions expire at the next local midnight (exclusive).
// Other temporary exceptions keep an explicit duration, not an inferred calendar scope.
function preferenceExpiry(text,now,{timezone='Asia/Shanghai',temporaryTtlMs=86400000}={}) {
  if(!/^(?:(?:更正|纠正|更新|记住|现在|我现在|其实)[，,:：\s]*)?(?:我)?(?:今天|今晚)/.test(text)) return now+(Number.isFinite(temporaryTtlMs)&&temporaryTtlMs>0?temporaryTtlMs:86400000);
  let formatter;
  try {formatter=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});}
  catch {formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});}
  const day=formatter.format(new Date(now));let low=now,high=now+48*3600000;
  // Searching actual instants also handles 23/25-hour days across DST changes.
  while(high-low>1){const mid=Math.floor((low+high)/2);if(formatter.format(new Date(mid))===day)low=mid;else high=mid;}
  return high;
}
export function addMemoryEvidence(mem,text,ctx,chatKey,participants,tags,now=Date.now(),options={}) {
  normalizeMemory(mem,chatKey);
  const source=memorySource(ctx,chatKey,now), subjectId=source.speakerId, content=cut(text);
  const event={id:'memory-'+randomUUID(),chatKey,at:now,content,speaker:participants[0],participants,tags,confidence:'explicit',evidenceConfidence:0.95,source,subjectId,status:'active',kind:'episode'};
  const duplicate=mem.events.some(x=>x.content===content && x.subjectId===subjectId && now-Number(x.at||0)<86400000);
  if(!duplicate) mem.events.push(event);
  const preference=preferenceOf(text,subjectId);
  if(preference) {
    event.changeType=preference.changeType;
    if(preference.temporary){event.expiresAt=preferenceExpiry(text,now,options);event.temporary=true;}
    const same=mem.facts.find(x=>x.key===preference.key&&!!x.temporary===!!preference.temporary&&activeMemory(x,chatKey,now)&&x.polarity===preference.polarity);
    if(!same) {
      const fact={...event,id:'memory-'+randomUUID(),kind:preference.temporary?'temporary-preference':'preference',...preference,content:cut(text,220)};
      const conflict={at:now,type:preference.changeType,newId:fact.id,previousIds:mem.facts.filter(x=>x.key===fact.key&&activeMemory(x,chatKey,now)&&x.polarity!==fact.polarity).map(x=>x.id),source};mem.conflicts ||= [];if(conflict.previousIds.length)mem.conflicts.push(conflict);
      for(const old of mem.facts) if(!preference.temporary&&!old.temporary&&old.key===fact.key&&activeMemory(old,chatKey,now)) {old.status='superseded';old.supersededBy=fact.id;old.updatedAt=now;}
      // Keep the historical evidence, but stop feeding contradicted episodes back as current facts.
      for(const old of mem.events) {const p=preferenceOf(old.content,old.subjectId);if(!preference.temporary&&!p?.temporary&&old.id!==event.id&&p?.key===fact.key&&p.polarity!==fact.polarity){old.status='superseded';old.supersededBy=fact.id;}}
      mem.facts.push(fact);
    }
  } else if(tags.includes('承诺')||tags.includes('人物关系')) {
    const key=subjectId+'|'+tags.join('|')+'|'+text.slice(0,80);
    if(!mem.facts.some(x=>x.key===key&&activeMemory(x,chatKey,now))) mem.facts.push({...event,id:'memory-'+randomUUID(),key,content:cut(text,220),kind:tags.includes('承诺')?'commitment':'relationship-claim'});
  }
  return event;
}
export function selectMemory(mem,query,chatKey,{now=Date.now(),limit=8,maxChars=1800,subjectIds=[]}={}) {
  normalizeMemory(mem,chatKey);const q=memoryTerms(query);if(!q.length)return [];
  const ids=new Set(subjectIds.filter(Boolean).map(String));
  const hidden=[...mem.facts,...mem.events].filter(x=>!activeMemory(x,chatKey,now));
  const topics=(mem.topics||[]).filter(x=>x?.text&&now-Number(x.at||0)<=14*86400000&&!hidden.some(y=>y.content===x.text||x.text.includes(y.content))).map(x=>({id:'topic-'+digest(chatKey+'|'+x.at+'|'+x.text),content:x.text,at:x.at,chatKey,subjectId:'',kind:'legacy-topic',source:{type:'legacy-topic',role:x.role,verified:false},evidenceConfidence:0.4}));
  const groupChat=String(chatKey).startsWith('group:');
  const ranked=[...mem.facts,...mem.events,...topics].filter(x=>activeMemory(x,chatKey,now)&&(!ids.size||(x.subjectId?ids.has(String(x.subjectId)):!groupChat))).map(x=>{
    const hay=String(x.content).toLowerCase(),hits=q.reduce((n,t)=>n+Number(hay.includes(t)),0);
    const age=Math.max(0,now-Number(x.at||0))/86400000;
    return {...x,...(!x.subjectId?{subjectUnknown:true,attribution:'归属未知'}:{}),_score:hits?hits*2+Number(x.evidenceConfidence||0)+1/(1+age/30):0};
  }).filter(x=>x._score>0).sort((a,b)=>b._score-a._score||Number(b.at||0)-Number(a.at||0));
  const out=[],seen=new Set();let chars=0;
  for(const x of ranked){const key=x.subjectId+'|'+x.content;if(seen.has(key))continue;seen.add(key);if(chars+x.content.length>maxChars)continue;out.push(x);chars+=x.content.length;if(out.length>=limit)break;}return out;
}
export function correctMemory(mem,args,ctx,chatKey,now=Date.now(),options={}) {
  normalizeMemory(mem,chatKey);
  const target=[...mem.facts,...mem.events].find(x=>x.id===args.id&&activeMemory(x,chatKey,now));
  if(!target)return {ok:false,error:'active memory id not found'};
  const entries=(ctx.triggerEntries||[]).filter(e=>!e?.self), quote=String(args.quote||'').trim();
  const entry=entries.find(e=>quote.length>=2&&String(e.text||e.rawText||'').includes(quote));
  if(!entry || !/更正|纠正|记错|不是|不再|别记|忘掉|删除|实际|现在/.test(quote))return {ok:false,error:'quote must cite an explicit correction in current user input'};
  const speaker=String(entry.senderId||ctx.userId||'');
  if(target.subjectId&&target.subjectId!==speaker)return {ok:false,error:'correction subject does not match current speaker'};
  if(!['retract','correct'].includes(args.action))return {ok:false,error:'unknown correction action'};
  const content=String(args.content||'').trim();
  if(args.action==='correct'&&(!content||content.length>260||!quote.includes(content)))return {ok:false,error:'replacement must be a literal fragment of the cited correction'};
  const replacement=args.action==='correct'?{...target,id:'memory-'+randomUUID(),content,status:'active',at:now,source:memorySource({...ctx,senderId:speaker,messageId:entry.messageId||entry.id},chatKey,now),supersedes:target.id,evidenceConfidence:0.95}:null;
  for(const x of [...mem.facts,...mem.events]) if(x.id===target.id||(target.subjectId===x.subjectId&&target.content===x.content)) {x.status=replacement?'superseded':'retracted';x.supersededBy=replacement?.id||null;x.correctedAt=now;x.correctionSource={quote:cut(quote),speakerId:speaker,messageId:entry.messageId||entry.id||null};}
  if(replacement){
    // A correction is new evidence: no semantic or lifetime fields survive from its target.
    for(const field of ['key','predicate','object','polarity','temporary','expiresAt','changeType','kind','supersededBy','correctedAt','correctionSource','updatedAt','subjectUnknown','attribution']) delete replacement[field];
    replacement.subjectId=speaker;replacement.kind='corrected-claim';
    const pref=preferenceOf(content,speaker);
    if(pref){Object.assign(replacement,pref,{kind:pref.temporary?'temporary-preference':'preference'});if(pref.temporary)replacement.expiresAt=preferenceExpiry(content,now,options);}
    mem.facts.push(replacement);
  }
  mem.updatedAt=now;return {ok:true,id:target.id,status:target.status,replacementId:replacement?.id||null};
}
