import test from 'node:test';
import assert from 'node:assert/strict';
import {addMemoryEvidence,correctMemory,selectMemory,preferenceOf,activeMemory} from './memory-evidence.mjs';

// Pure in-memory fixtures only: this suite never opens chat data or starts QQ.
const key='private:fixture',actor='fixture';
const fresh=()=>({facts:[],events:[]});
const add=(mem,text,now,options={},chatKey=key)=>addMemoryEvidence(mem,text,{senderId:actor,messageId:String(now)},chatKey,[actor],[],now,options);
function correct(mem,target,content,now,options={}) {
  const quote='更正，'+content;
  return correctMemory(mem,{id:target.id,action:'correct',quote,content},{senderId:actor,triggerEntries:[{senderId:actor,messageId:'correction',text:quote}]},key,now,options);
}

test('correction rebuilds the exact new preference key and keeps historical records',()=>{
  const mem=fresh();add(mem,'我喜欢咖啡',1000);const target=mem.facts[0];
  assert.equal(correct(mem,target,'我喜欢茶',2000).ok,true);
  const replacement=mem.facts.at(-1);
  assert.equal(replacement.key,actor+'|preference|茶');assert.equal(replacement.object,'茶');
  assert.equal(replacement.subjectId,actor);assert.equal(replacement.polarity,'positive');
  assert.equal(target.status,'superseded');assert.equal(mem.facts.length,2);assert.equal(mem.events.length,1);
  assert.equal(mem.events[0].status,'superseded');assert.equal(replacement.supersedes,target.id);
  assert.equal(selectMemory(mem,'咖啡',key,{now:2001}).length,0);
  add(mem,'我不喜欢茶',3000);assert.equal(replacement.status,'superseded');
  assert.equal(mem.facts.length,3);assert.equal(mem.events.length,2);
});

test('correction to a non-preference drops every inherited semantic and lifetime field',()=>{
  const mem=fresh();add(mem,'今天我不想喝咖啡',1000);const target=mem.facts[0];
  assert.equal(correct(mem,target,'我今天在家',2000).ok,true);
  const replacement=mem.facts.at(-1);assert.equal(replacement.kind,'corrected-claim');
  for(const field of ['key','predicate','object','polarity','temporary','expiresAt','changeType'])assert.equal(Object.hasOwn(replacement,field),false,field);
  assert.equal(target.temporary,true);assert.ok(target.expiresAt>2000);
});

test('temporary to durable correction removes expiry and uses durable kind',()=>{
  const now=Date.parse('2026-10-24T15:50:00Z'),mem=fresh();add(mem,'今晚我不想喝咖啡',now);
  const oldExpiry=mem.facts[0].expiresAt;assert.equal(correct(mem,mem.facts[0],'我喜欢茶',now+1).ok,true);
  const replacement=mem.facts.at(-1);assert.equal(replacement.kind,'preference');assert.equal(replacement.temporary,false);
  assert.equal(Object.hasOwn(replacement,'expiresAt'),false);assert.equal(activeMemory(replacement,key,oldExpiry+1),true);
});

test('durable to temporary correction rebuilds kind, change type, and local expiry',()=>{
  const now=Date.parse('2026-10-24T15:50:00Z'),mem=fresh();add(mem,'我喜欢咖啡',now);
  assert.equal(correct(mem,mem.facts[0],'今天我不想喝咖啡',now+1).ok,true);
  const replacement=mem.facts.at(-1);assert.equal(replacement.kind,'temporary-preference');assert.equal(replacement.temporary,true);
  assert.equal(replacement.changeType,'temporary-exception');assert.equal(replacement.expiresAt,Date.parse('2026-10-24T16:00:00Z'));
  assert.equal(activeMemory(replacement,key,replacement.expiresAt-1),true);assert.equal(activeMemory(replacement,key,replacement.expiresAt),false);
});

test('today and tonight use requested calendar timezone, including DST boundaries',()=>{
  const cases=[
    ['今天我喜欢咖啡','2026-10-24T15:59:00Z',{},'2026-10-24T16:00:00Z'],
    ['我今晚不喜欢咖啡','2026-10-24T00:00:00Z',{timezone:'America/New_York'},'2026-10-24T04:00:00Z'],
    ['今天我喜欢咖啡','2026-03-08T05:30:00Z',{timezone:'America/New_York'},'2026-03-09T04:00:00Z'],
    ['今天我喜欢咖啡','2026-11-01T04:30:00Z',{timezone:'America/New_York'},'2026-11-02T05:00:00Z'],
    ['今天我喜欢咖啡','2026-10-24T15:59:00Z',{timezone:'bad/timezone'},'2026-10-24T16:00:00Z'],
    ['更正，今天我喜欢咖啡','2026-10-24T15:59:00Z',{},'2026-10-24T16:00:00Z']
  ];
  for(const [text,instant,options,expiry] of cases){const mem=fresh();add(mem,text,Date.parse(instant),options);assert.equal(mem.facts[0].expiresAt,Date.parse(expiry),text+' '+instant);assert.equal(mem.events[0].expiresAt,Date.parse(expiry));}
});

test('repeated temporary evidence also expires when an active same-polarity fact exists',()=>{
  const now=Date.parse('2026-10-24T15:50:00Z'),mem=fresh();
  add(mem,'今天我喜欢咖啡',now);add(mem,'今晚我喜欢咖啡',now+1000);
  assert.equal(mem.facts.length,1);assert.equal(mem.events.length,2);
  for(const event of mem.events){assert.equal(event.temporary,true);assert.equal(event.expiresAt,Date.parse('2026-10-24T16:00:00Z'));}
  assert.equal(selectMemory(mem,'咖啡',key,{now:Date.parse('2026-10-24T16:00:00Z')}).length,0);
});

test('temporary/this-time keep explicit TTL instead of midnight',()=>{
  const now=Date.parse('2026-10-24T15:59:00Z');
  for(const text of ['暂时我不喜欢咖啡','这次我不想喝咖啡','我临时喜欢茶']){
    const mem=fresh();add(mem,text,now,{temporaryTtlMs:7200000});assert.equal(mem.facts[0].expiresAt,now+7200000);
    const other=fresh();add(other,text,now);assert.equal(other.facts[0].expiresAt,now+86400000);
  }
  const mem=fresh();add(mem,'我喜欢咖啡',now);correct(mem,mem.facts[0],'暂时我喜欢茶',now+1,{temporaryTtlMs:3600000});assert.equal(mem.facts.at(-1).expiresAt,now+1+3600000);
});

test('subject-filtered group retrieval excludes unknown legacy facts, events and topics',()=>{
  const group='group:fixture',now=10000;
  const mem={facts:[{content:'咖啡旧事实',at:100}],events:[{content:'咖啡旧事件',at:200}],topics:[{text:'咖啡旧话题',at:300}]};
  add(mem,'我喜欢咖啡',1000,{},group);addMemoryEvidence(mem,'我喜欢咖啡',{senderId:'other'},group,['other'],[],2000);
  const hits=selectMemory(mem,'咖啡',group,{now,subjectIds:[actor]});assert.equal(hits.length,1);assert.equal(hits[0].subjectId,actor);
  assert.ok(selectMemory(mem,'咖啡',group,{now}).some(x=>!x.subjectId));
  assert.equal(mem.facts.length,3);assert.equal(mem.events.length,3);assert.equal(mem.topics.length,1);
});

test('private unknown records remain explicitly unattributed and never gain participant identity',()=>{
  const mem={facts:[{content:'咖啡旧事实',at:100}],events:[],topics:[{text:'咖啡旧话题',at:200}]};
  const hits=selectMemory(mem,'咖啡',key,{now:300,subjectIds:[actor]});assert.equal(hits.length,2);
  for(const hit of hits){assert.equal(hit.subjectId,'');assert.equal(hit.subjectUnknown,true);assert.equal(hit.attribution,'归属未知');assert.equal(hit.source.verified,false);}
  assert.equal(Object.hasOwn(mem.facts[0],'subjectUnknown'),false);
});

test('specific objects stay distinct: no coffee subtype, synonym or semantic inference',()=>{
  const mem=fresh();add(mem,'我喜欢美式咖啡',1000);add(mem,'我不喜欢咖啡',2000);
  assert.equal(mem.facts.length,2);assert.equal(mem.facts[0].status,'active');assert.equal(mem.events[0].status,'active');
  assert.notEqual(mem.facts[0].key,mem.facts[1].key);assert.equal(mem.conflicts?.length||0,0);
  assert.equal(preferenceOf('我喜欢美式咖啡',actor).object,'美式咖啡');assert.equal(preferenceOf('我喜欢咖啡',actor).object,'咖啡');
  assert.equal(preferenceOf('朋友说我喜欢咖啡',actor),null);assert.equal(preferenceOf('如果我喜欢咖啡',actor),null);
  // Only the existing literal 吃/喝/玩 surface prefix normalization is recognized.
  assert.equal(preferenceOf('我喜欢喝咖啡',actor).key,preferenceOf('我喜欢咖啡',actor).key);
});
