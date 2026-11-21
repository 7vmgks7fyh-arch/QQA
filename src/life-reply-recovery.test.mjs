// Host methods run against in-memory stores and stubbed dependencies, without network/LLM.
import assert from 'node:assert/strict';import {registerHooks} from 'node:module';
import {attentionDecision,attentionSnapshot} from '../plugins/emotion-life/life-attention.mjs';
let now=Date.parse('2026-10-24T10:00:00+08:00'),state={},unread=[{id:'m1',text:'窗边的光很好看',ts:now,self:false}],drained=0;const key='private:900001',originalNow=Date.now;Date.now=()=>now;
const config={api:{model:'mock'},ownerQQ:'900001',skills:{'emotion-life':{ownerQQ:'900001'}},maxConcurrentRuns:2};
globalThis.__lifeHost={getConfig:()=>config,providers:name=>name==='life.reply-gate'?[{fn:args=>attentionDecision(state,{now,text:args.entries.map(e=>e.text).join('\n'),messageIds:args.entries.map(e=>e.id),activity:{id:'focus',status:'active',startedAt:now-60000,updatedAt:now,durationMs:3600000,elapsedMs:60000}})}]:name==='life.reply-recovery'?[{fn:()=>attentionSnapshot(state)}]:[]};
const specs={
 'companion-chat.js':'export const companionSender=x=>x;',
 'proactive-coordinator.mjs':'export const bindProactiveRuntime=()=>{},noteIncoming=()=>{};',
 'config.js':'export const getConfig=()=>globalThis.__lifeHost.getConfig(),storeConfigForChat=()=>({}),personaForChat=()=>({});',
 'model-prices.js':'export const vendorOfConfig=()=>"mock";',
 'util.js':'export const randInt=()=>0;',
 'prompt.js':'export const buildSystemPrompt=()=>"",buildUserPrompt=()=>"",resolveContextTier=()=>({shouldRespond:true});',
 'llm.js':'export const chatCompletion=()=>{throw Error("unexpected LLM")},chatCompletionWithRetry=chatCompletion,addUsage=()=>{},isRetryableError=()=>false;',
 'tools.js':'export const buildToolDefs=()=>[],toOpenAiTools=x=>x,executeTool=()=>{};',
 'vision-scan.js':'export const modelImageVerdict=()=>{};',
 'providers.js':'export const currentProviders=()=>[];',
 'manager.js':'export const skillManager={getCapabilityProviders:n=>globalThis.__lifeHost.providers(n),recordError:()=>{},runHook:async()=>{}};',
 'tool-registry.js':'export const getToolAvailability=()=>({});',
 'reply-rescue.js':'export const rescueUnsentReply=()=>{};'
};
const loader=registerHooks({load(url,context,next){if(!url.endsWith('/orchestrator.js')){const source=specs[url.split('/').at(-1)];if(source)return{format:'module',shortCircuit:true,source};}return next(url,context);}});
const {Orchestrator}=await import('./orchestrator.js');
const sessions={current:new Map([['waiting',{id:'waiting',status:'waiting',startedAt:now}]]),update:()=>{},finish(id,status){this.current.get(id).status=status;}};
const store={unreadCount:()=>unread.length,peekUnread:()=>unread,drainUnread(){drained++;throw Error('unexpected unread drain');},markAllRead(){throw Error('unexpected mark read');}};
const host=new Orchestrator({store,sessions,onebot:{}});const schedules=[];host.scheduleWake=(...args)=>schedules.push(args);let passed=0;const pass=x=>{passed++;console.log('PASS '+x);};
try{
 await host.wake(key,{waitingSessionId:'waiting'});assert.equal(drained,0);assert.equal(unread.length,1);assert.equal(host.lifeDeferred.get(key),now+600000);assert.equal(sessions.current.get('waiting').waitReason,'life-attention');assert.equal(schedules.at(-1)[1],600000);pass('host defers before draining unread and exposes the waiting reason');
 const deadline=attentionSnapshot(state).receipts[0].deadline;state=JSON.parse(JSON.stringify(state));now+=240000;host.pendingWake.clear();schedules.length=0;assert.equal(host.recoverLifeReplies(),1);assert.equal(schedules[0][2].verified,true);assert.equal(sessions.current.get('waiting').waitReason,'life-attention');assert.equal(sessions.current.get('waiting').lifeAttentionReason,'restart-recovery');await host.wake(key,{waitingSessionId:'waiting'});assert.equal(host.lifeDeferred.get(key),deadline);assert.equal(schedules.at(-1)[1],360000);assert.equal(drained,0);pass('serialized attention receipts recover without extending the original deadline');
 host.pendingWake.add(key);host.lifeDeferred.set(key,deadline);schedules.length=0;host.onIncoming(key,{id:'urgent',text:'马上回复',self:false});assert.equal(schedules[0][1],0);assert.equal(schedules[0][2].verified,true);pass('new input interrupts attention wait for immediate policy re-evaluation');
 schedules.length=0;host.paused=true;assert.equal(host.recoverLifeReplies(),0);host.paused=false;host.runningChats.add(key);assert.equal(host.recoverLifeReplies(),0);host.runningChats.clear();unread=[];assert.equal(host.recoverLifeReplies(),0);assert.equal(schedules.length,0);pass('recovery never invents unread work or bypasses pause and running-chat guards');
 console.log('PASS '+passed+' isolated host recovery scenarios; no network, model, production data or real timers');
}finally{loader.deregister();Date.now=originalNow;delete globalThis.__lifeHost;}
