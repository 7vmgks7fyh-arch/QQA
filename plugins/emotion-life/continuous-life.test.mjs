import test from 'node:test';
import assert from 'node:assert/strict';
import {advancePersonalLife,receiveLifeInput,personalLifeSnapshot} from './personal-life.mjs';
const MIN=60000,HOUR=60*MIN,T=Date.parse('2026-10-24T10:00:00+08:00');
const fresh=()=>({values:{精力:90,疲惫:10,饥饿:20,睡意:10}});
// 2026-11-11: personal-life.mjs gained 8 step-less chores on 10-28, so the default (activities+hour)%pool pick
// no longer lands on a project. Pin the plan these tests were written against (tidying, 35 min) via `choose`.
const pickTidying=()=>({decision:{selected:'tidying'}});
const step=(s,now,extra={})=>advancePersonalLife(s,{now,timezone:'Asia/Shanghai',choose:pickTidying,...extra});
function start(s){step(s,T);assert.ok(s.personalLife.activities.length);return s.personalLife.activities.at(-1);}

test('multi-stage project resumes its original object after JSON restart',()=>{
 let s=fresh(),a=start(s),id=a.projectId,p=s.personalLife.projects[0];assert.ok(id);assert.equal(p.step,0);
 const end=T+a.durationMs;const result=step(s,end);assert.equal(p.step,1);assert.equal(p.status,'paused');assert.equal(result.effects.length,1);
 const saved=JSON.stringify(s);s=JSON.parse(saved);step(s,end+12*HOUR); // Late evening is still eligible.
 a=s.personalLife.activities.at(-1);assert.equal(a.projectId,id);assert.equal(s.personalLife.projects[0].step,1);assert.equal(s.personalLife.projects.length,1);
});
test('registered event and its affect settle once per activity',()=>{
 const s=fresh(),a=start(s),end=T+a.durationMs,r=step(s,end);assert.equal(r.effects.length,1);const event=r.effects[0];assert.ok(event.appraisal.investmentMs>0);assert.equal(event.appraisal.attribution,'simulated-activity');assert.equal(event.eventId,s.personalLife.events.at(-1).id);
 const n=s.personalLife.events.length;assert.equal(step(s,end).effects.length,0);assert.equal(s.personalLife.events.length,n);
});
test('low-readiness setback preserves original project and suggestion assists retry',()=>{
 const s=fresh(),a=start(s),p=s.personalLife.projects[0];s.values.精力=5;s.values.疲惫=90;const end=T+a.durationMs,r=step(s,end);assert.equal(p.status,'blocked');assert.equal(p.step,0);assert.equal(r.effects[0].appraisal.predictionError<0,true);
 receiveLifeInput(s,{id:'suggestion',kind:'suggestion',text:'先把这一小步拆开',projectId:p.id,now:end});s.values.精力=95;s.values.疲惫=5;
 step(s,end+HOUR);const retry=s.personalLife.activities.at(-1);assert.equal(retry.projectId,p.id);const done=step(s,end+HOUR+retry.durationMs);assert.equal(done.effects.length,1);assert.equal(retry.outcome.kind,'improved');assert.equal(p.step,1);assert.ok(p.suggestions[0].triedAt);
});
test('explicit shared scene pauses work rather than inventing simultaneous progress',()=>{
 const s=fresh(),a=start(s);receiveLifeInput(s,{id:'scene',kind:'foreground',text:'我们一起去散步',now:T+MIN});assert.equal(a.status,'paused');const elapsed=a.elapsedMs;step(s,T+10*MIN);assert.equal(a.elapsedMs,elapsed);step(s,T+32*MIN);assert.equal(a.status,'active');assert.equal(a.elapsedMs,elapsed);
});
test('pause, rename, resume and abandon preserve project evidence',()=>{
 const s=fresh(),a=start(s),p=s.personalLife.projects[0];for(const [kind,text] of [['pause','先放一放'],['rename','我的窗边计划'],['resume','继续这个计划'],['abandon','这件事先结束']])assert.equal(receiveLifeInput(s,{id:kind,kind,text,projectId:p.id,now:T+MIN}).ok,true);
 assert.equal(p.title,'我的窗边计划');assert.equal(p.status,'abandoned');assert.equal(a.status,'cancelled');assert.equal(s.personalLife.inputs.length,4);assert.equal(receiveLifeInput(s,{id:'pause',kind:'pause',text:'重复',now:T+MIN}).reason,'duplicate');
});
test('long offline interval advances at most thirty minutes and never creates days of events',()=>{
 const s=fresh(),a=start(s);const r=step(s,T+48*HOUR);assert.ok(a.elapsedMs<=30*MIN);assert.ok(s.personalLife.activities.length===1);assert.equal(r.effects.length,0);assert.equal(s.personalLife.events.filter(e=>e.type==='completed').length,0);
});
test('promises remain pending until registered project completion',()=>{
 const s=fresh();start(s);const p=s.personalLife.projects[0];receiveLifeInput(s,{id:'promise',kind:'commitment',text:'完成以后告诉我',projectId:p.id,now:T});let at=T;
 for(let n=0;n<3;n++){const a=s.personalLife.activities.at(-1);at+=a.durationMs;step(s,at);if(n<2){assert.equal(s.personalLife.commitments[0].status,'pending');at+=12*HOUR; // Ensure a daytime resumption.
 while(new Date(at+8*HOUR).getUTCHours()<7)at+=HOUR;
 step(s,at);}}
 assert.equal(p.status,'completed');assert.equal(s.personalLife.commitments[0].status,'ready');assert.ok(s.personalLife.commitments[0].eventId);
});
test('disabled, backwards clock and detached snapshots preserve accumulated evidence',()=>{
 const s=fresh();start(s);const saved=JSON.stringify(s);assert.equal(step(s,T-1).changed,false);assert.equal(JSON.stringify(s),saved);assert.equal(step(s,T+HOUR,{enabled:false}).changed,false);assert.equal(JSON.stringify(s),saved);const snap=personalLifeSnapshot(s,T);snap.projects[0].title='changed';assert.notEqual(s.personalLife.projects[0].title,'changed');assert.equal(snap.simulated,true);
});
