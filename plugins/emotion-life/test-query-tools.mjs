import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qq-query-tools-'));
process.env.QQ_AGENT_DATA_DIR=dir;
const mod=await import('./index.js');
const tools=new Map();
const cfg={ownerQQ:'query-owner',adultStateEnabled:true,lewdEnabled:true,playsEnabled:true,posesEnabled:true,hiddenEnabled:true,toysEnabled:true,galleryEnabled:false,voiceEnabled:false,masturbEnabled:false,nsfwImageEnabled:false};
mod.setup({config:()=>cfg,registerTool:t=>tools.set(t.id,t),warn(){},log(){}});
try {
  const key='private:query-owner';
  const s=mod.internals.ensureState(key);
  s.values['性欲值']=0;
  s.values['睡意']=99;
  s.values['社交电量']=0;
  const ctx={kind:'private',chatKey:key,userId:cfg.ownerQQ,senderId:cfg.ownerQQ,sender:{},session:{sent:[]}};
  for(const name of ['pose_console','play_console','hidden_console']) {
    const tool=tools.get(name);
    assert.ok(tool,name);
    const result=await tool.execute(ctx,{action:'list'});
    assert.ok(result.ok === true || result.isError === false,`${name} list must work at zero libido: ${result.content}`);
    const bad=await tool.execute(ctx,{action:'typo'});
    assert.equal(bad.isError,true,`${name} invalid action`);
    const outsider=await tool.execute({...ctx,userId:'other',senderId:'other',chatKey:'private:other'},{action:'list'});
    assert.equal(outsider.isError,true,`${name} owner check`);
  }
  for(const name of ['pose_console','play_console']) {
    const r=await tools.get(name).execute(ctx,{action:'end'});
    assert.ok(!r.content.includes('门槛'),`${name} end should not be gated`);
  }
  const before={pose:s.adult.currentPose,play:s.adult.currentPlay};
  await tools.get('pose_console').execute(ctx,{action:'select',pose:'doggy'});
  await tools.get('play_console').execute(ctx,{action:'select',play:'balcony'});
  assert.equal(s.adult.currentPose,before.pose);
  assert.equal(s.adult.currentPlay,before.play);
  const ids=tools.get('toy_use').parameters.properties.toy.enum;
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(ids.length>21,'expanded catalogue should be exposed');
  assert.deepEqual(tools.get('hidden_console').parameters.properties.action.enum,['card','list','use','random']);
  const source=fs.readFileSync(new URL('./index.js',import.meta.url),'utf8');
  assert.ok(source.includes('!matchesPlayQuery(text) && !matchesPlayEnd(text)'));
  assert.ok(source.includes('!matchesPoseQuery(text) && !matchesPoseEnd(text)'));
  assert.ok(source.includes('!matchesHiddenQuery(text)'));
  const schemas=[...tools.values()].filter(t=>['toy_use','pose_console','play_console','hidden_console'].includes(t.id)).map(({id,description,parameters})=>({id,description,parameters}));
  console.log(JSON.stringify({result:'query tools tests passed',toyChoices:ids.length,modelDefinitionChars:JSON.stringify(schemas).length,note:'token count depends on selected model tokenizer'}));
} finally {mod.dispose?.();fs.rmSync(dir,{recursive:true,force:true});}
