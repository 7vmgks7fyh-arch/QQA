import fs from 'node:fs';
import { CHAINS, EDGES } from '../plugins/emotion-life/cognitive-runtime.mjs';
import {operationalSummary} from '../plugins/emotion-life/reliability-observer.mjs';

// Read-only projection; never initialize or mutate a cognitive runtime from an HTTP read.
export function readCognitionView({file, chatKey='', turnId='', enabled=true}={}) {
  let root={chats:{}}, health={state:'empty',error:null};
  try { if(fs.existsSync(file)){root=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));if(root.schema!==1||!root.chats||Array.isArray(root.chats))throw Error('unsupported cognitive state schema');health.state='loaded';} }
  catch(e){health={state:'error',error:String(e.message)};root={chats:{}};}
  const chats=Object.entries(root.chats).map(([key,c])=>({key,lastAt:c.lastAt||0,turnCount:(c.turns||[]).length})).sort((a,b)=>b.lastAt-a.lastAt);
  const key=chatKey||chats[0]?.key||'', c=root.chats[key];
  const turns=(c?.turns||[]).slice().reverse().map(t=>({id:t.id,at:t.at,status:t.status,intent:t.intent,input:t.input}));
  const turn=turnId?(c?.turns||[]).find(t=>t.id===turnId):c?.turns?.at(-1);
  const selfOutput=turn?.nodes?.self?.output||null;
  const experienceSelf=selfOutput?.experienceSelf||turn?.experienceSelf||null;
  const kernel=selfOutput?.cognitiveKernel||experienceSelf?.cognition||turn?.cognitiveKernel||null;
  const neural=selfOutput?.neural||experienceSelf?.neural||turn?.neural||null;
  // This is evidence attached to the selected turn, not an inventory of installed
  // subsystems. It lets the UI distinguish supported runtime data from stale
  // optional cards without manufacturing empty-looking evidence.
  const turnFeatures={
    selfModel:Boolean(selfOutput&&typeof selfOutput.context==='string'&&typeof selfOutput.scope==='string'&&Array.isArray(selfOutput.tools)),
    longTermSelf:Boolean(experienceSelf&&typeof experienceSelf==='object'),
    cognitiveKernel:Boolean(kernel&&typeof kernel==='object'),
    neuralCircuit:Boolean(neural&&typeof neural==='object')
  };
  return {enabled,health,revision:root.revision||0,updatedAt:root.updatedAt||null,chains:CHAINS,edges:EDGES,chats,chatKey:key,turns,turn:turn||null,turnFeatures,events:(c?.events||[]).filter(e=>!turn||e.turnId===turn.id).slice(-80).reverse(),summary:c?.summary||null,operational:c?operationalSummary(c):null,notice:'显示真实宿主事件与启发式状态摘要；不是模型隐藏推理，也不证明主观体验。'};
}
