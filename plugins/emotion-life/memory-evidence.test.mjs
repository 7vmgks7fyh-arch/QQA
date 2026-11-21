import test from 'node:test';
import assert from 'node:assert/strict';
import {addMemoryEvidence,selectMemory,correctMemory,normalizeMemory,preferenceOf} from './memory-evidence.mjs';
const key='private:test',ctx={senderId:'test',userId:'test',sessionId:'one',messageId:'m1'};
const fresh=()=>({facts:[],events:[]});
function put(mem,text,id='m1',actor='test',at=1000){return addMemoryEvidence(mem,text,{...ctx,messageId:id,senderId:actor},key,[actor],['偏好'],at);}
test('new explicit opposite preference supersedes both fact and episode without deleting history',()=>{
 const mem=fresh();put(mem,'我喜欢咖啡');put(mem,'我不再喜欢咖啡','m2','test',2000);
 assert.equal(mem.facts.length,2);assert.equal(mem.facts[0].status,'superseded');assert.equal(mem.events[0].status,'superseded');
 const hits=selectMemory(mem,'咖啡',key,{now:3000});assert.equal(hits.length,1);assert.equal(hits[0].content,'我不再喜欢咖啡');assert.equal(hits[0].source.messageId,'m2');
 assert.equal(selectMemory(mem,'火箭',key,{now:3000}).length,0);
});
test('reported speech, questions and hypotheses are not converted to preference facts',()=>{
 for(const t of ['你喜欢咖啡吗？','他说我喜欢咖啡','如果我喜欢咖啡','比如我喜欢咖啡'])assert.equal(preferenceOf(t,'test'),null);
 const mem=fresh();put(mem,'如果我喜欢咖啡');assert.equal(mem.facts.length,0);assert.equal(mem.events[0].kind,'episode');
});
test('same text from different speakers stays distinct; retrieval filters participant and chat',()=>{
 const mem=fresh();put(mem,'我喜欢咖啡','a','A');put(mem,'我喜欢咖啡','b','B');assert.equal(mem.events.length,2);
 assert.equal(selectMemory(mem,'咖啡',key,{now:3000,subjectIds:['A']}).length,1);
 assert.equal(selectMemory(mem,'咖啡','group:other',{now:3000}).length,0);
});
test('correction requires current literal evidence and same subject; superseded content stops retrieval',()=>{
 const mem=fresh();put(mem,'我喜欢咖啡');const id=mem.facts[0].id;
 const current={...ctx,triggerEntries:[{text:'更正，我喜欢茶',senderId:'test',messageId:'correction'}]};
 assert.equal(correctMemory(mem,{action:'correct',id,quote:'更正，我喜欢茶',content:'我喜欢酒'},current,key).ok,false);
 assert.equal(correctMemory(mem,{action:'correct',id,quote:'更正，我喜欢茶',content:'我喜欢茶'},{...current,triggerEntries:[{text:'更正，我喜欢茶',senderId:'other'}]},key).ok,false);
 assert.equal(correctMemory(mem,{action:'correct',id,quote:'更正，我喜欢茶',content:'我喜欢茶'},current,key,3000).ok,true);
 assert.equal(selectMemory(mem,'咖啡',key,{now:4000}).length,0);assert.equal(selectMemory(mem,'喜欢茶',key,{now:4000})[0].content,'我喜欢茶');
});
test('legacy provenance remains unknown, expired/retracted evidence excluded, character budget enforced',()=>{
 const mem={facts:[{content:'咖啡旧记录',at:1}],events:[]};normalizeMemory(mem,key);assert.equal(mem.facts[0].source.type,'legacy-record');assert.equal(mem.facts[0].source.verified,false);
 mem.facts[0].expiresAt=10;assert.equal(selectMemory(mem,'咖啡',key,{now:20}).length,0);
 put(mem,'我喜欢很长很长的咖啡');assert.equal(selectMemory(mem,'咖啡',key,{now:3000,maxChars:3}).length,0);
});
