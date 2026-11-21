import fs from 'node:fs';
const file = new URL('./index.js', import.meta.url);
let s = fs.readFileSync(file, 'utf8');
const before = s;
function replace(a,b) {
  if (!s.includes(a)) throw new Error('Patch anchor missing: ' + a.slice(0,100));
  s = s.replace(a,b);
}
for (const kind of ['Pose','Play']) {
  const low = kind.toLowerCase();
  replace(`if (!${low}Open && wants${kind})`, `if (!${low}Open && wants${kind} && !matches${kind}Query(text) && !matches${kind}End(text))`);
}
replace('if (!hiddenOpen && wantsHidden)', 'if (!hiddenOpen && wantsHidden && !matchesHiddenQuery(text))');
const start=s.indexOf("id: 'toy_use'");
const end=s.indexOf("id: 'pose_console'",start);
let toy=s.slice(start,end);
const enumStart=toy.indexOf("enum: [");
const enumEnd=toy.indexOf(']',enumStart)+1;
if(enumStart<0 || enumEnd<=enumStart) throw new Error('Toy enum missing');
toy=toy.slice(0,enumStart)+'enum: TOYS.map((item) => item.id)'+toy.slice(enumEnd);
replace(s.slice(start,end),toy);
replace("action: { type: 'string', description: 'card=发道具卡图片；list=文字清单；use=使用；random=随机用一个' }", "action: { type: 'string', enum: ['card', 'list', 'use', 'random'], description: 'card=发道具卡图片；list=文字清单；use=使用；random=随机用一个' }");
for(const [key,kind] of [['keyP','pose'],['keyPc','play']]) {
  const old=`if (!${kind}SystemOpen(${key})) return response(`;
  replace(old, `if (!['card', 'list', 'end'].includes(String(args.action || 'card')) && !${kind}SystemOpen(${key})) return response(`);
  replace(`const ${key} = chatKeyFrom(ctx);`, `const ${key} = chatKeyFrom(ctx); if (!isOwnerChat(ctx, ${key})) return response('仅限已配置的私聊身份使用。', true); if (!['card', 'list', 'end', 'select', 'random'].includes(String(args.action || 'card'))) return response('未知操作，请选择 card、list、end、select 或 random。', true);`);
}
replace("if (!hiddenSystemOpen(keyH)) return response(", "if (!['card', 'list'].includes(String(args.action || 'list').trim().toLowerCase()) && !hiddenSystemOpen(keyH)) return response(");
replace("const keyH = chatKeyFrom(ctx);", "const keyH = chatKeyFrom(ctx); if (!isOwnerChat(ctx, keyH)) return response('仅限已配置的私聊身份使用。', true); if (!['card', 'list', 'use', 'random'].includes(String(args.action || 'list').trim().toLowerCase())) return response('未知操作，请选择 card、list、use 或 random。', true);");
// Report the model-facing definition sizes separately, without logging their content.
function toolsSize(text) {const a=text.indexOf("id: 'toy_use'");const b=text.indexOf("id: 'pose_report'",a);return text.slice(a,b).length;}
fs.copyFileSync(file, new URL('./index.js.bak-query-tools-20261022', import.meta.url));
fs.writeFileSync(file,s);
console.log(JSON.stringify({beforeChars:toolsSize(before),afterChars:toolsSize(s),source:'index.js',note:'source span size; runtime tool payload measured by tests'}));
