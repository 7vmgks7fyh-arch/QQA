// Read-only checks: exact user-specified paths, bounded reads, explicit predicates only.
import fs from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
const cut=s=>String(s||'').slice(0,240);
// Deliberately a bounded subset, not a complete JSON Schema implementation.
export const SCHEMA_LIMITS=Object.freeze({schemaBytes:16384,schemaDepth:12,schemaNodes:256,dataDepth:32,dataNodes:20000,stringLength:262144,arrayLength:10000,properties:100});
const keywords=new Set(['type','required','properties','items','additionalProperties','enum','minimum','maximum','minLength','maxLength']);
const types=new Set(['object','array','string','number','integer','boolean','null']);
const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
function boundedJSON(value,maxDepth,maxNodes){
 let nodes=0;const seen=new Set();
 function walk(v,depth){if(depth>maxDepth||++nodes>maxNodes)throw Error('JSON depth or node limit exceeded');
  if(typeof v==='string'){if(v.length>SCHEMA_LIMITS.stringLength)throw Error('JSON string length limit exceeded');return;}
  if(v===null||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return;
  if(typeof v!=='object'||seen.has(v))throw Error('finite acyclic JSON values required');seen.add(v);
  if(Array.isArray(v)){if(v.length>SCHEMA_LIMITS.arrayLength)throw Error('JSON array length limit exceeded');for(const item of v)walk(item,depth+1);}
  else{const entries=Object.entries(v);if(entries.length>SCHEMA_LIMITS.dataNodes)throw Error('JSON property limit exceeded');for(const [key,item] of entries){if(key.length>SCHEMA_LIMITS.stringLength)throw Error('JSON key length limit exceeded');walk(item,depth+1);}}
  seen.delete(v);
 }walk(value,0);
}
function prepareSchema(schema){
 boundedJSON(schema,SCHEMA_LIMITS.schemaDepth*3,SCHEMA_LIMITS.schemaNodes*10);
 if(Buffer.byteLength(JSON.stringify(schema),'utf8')>SCHEMA_LIMITS.schemaBytes)throw Error('expectedSchema exceeds 16 KiB');
 let nodes=0;
 function visit(s,depth){
  if(!record(s)||depth>SCHEMA_LIMITS.schemaDepth||++nodes>SCHEMA_LIMITS.schemaNodes)throw Error('bounded schema object required (depth <= 12, nodes <= 256)');
  for(const key of Object.keys(s))if(!keywords.has(key))throw Error('unsupported schema keyword: '+key);
  if(!types.has(s.type))throw Error('each schema requires one supported type');
  if(s.required!==undefined&&(!Array.isArray(s.required)||s.required.length>100||s.required.some(k=>typeof k!=='string'||!k||k.length>100)))throw Error('required must contain bounded property names');
  if(s.properties!==undefined){if(!record(s.properties)||Object.keys(s.properties).length>100)throw Error('properties must be a bounded object');for(const [k,v] of Object.entries(s.properties)){if(!k||k.length>100)throw Error('bounded property names required');visit(v,depth+1);}}
  if(s.items!==undefined)visit(s.items,depth+1);
  if(s.additionalProperties!==undefined&&typeof s.additionalProperties!=='boolean')visit(s.additionalProperties,depth+1);
  if(['required','properties','additionalProperties'].some(k=>Object.hasOwn(s,k))&&s.type!=='object')throw Error('object keywords require object type');
  if(Object.hasOwn(s,'items')&&s.type!=='array')throw Error('items requires array type');
  if(s.enum!==undefined&&(!Array.isArray(s.enum)||!s.enum.length||s.enum.length>100))throw Error('enum must contain 1-100 bounded JSON values');
  for(const k of ['minimum','maximum'])if(Object.hasOwn(s,k)&&(!['number','integer'].includes(s.type)||!Number.isFinite(s[k])))throw Error(k+' requires a finite numeric bound and numeric type');
  for(const k of ['minLength','maxLength'])if(Object.hasOwn(s,k)&&(s.type!=='string'||!Number.isSafeInteger(s[k])||s[k]<0||s[k]>SCHEMA_LIMITS.stringLength))throw Error(k+' requires a bounded non-negative integer and string type');
  if(s.minimum>s.maximum||s.minLength>s.maxLength)throw Error('schema lower bound exceeds upper bound');
 }visit(schema,0);return schema;
}
function validateSchema(data,schema){
 boundedJSON(data,SCHEMA_LIMITS.dataDepth,SCHEMA_LIMITS.dataNodes);
 function check(v,s,at){
  const match=s.type==='null'?v===null:s.type==='array'?Array.isArray(v):s.type==='object'?record(v):s.type==='integer'?Number.isInteger(v):s.type==='number'?typeof v==='number'&&Number.isFinite(v):typeof v===s.type;
  if(!match)return at+': expected '+s.type;
  if(s.enum&&!s.enum.some(x=>isDeepStrictEqual(x,v)))return at+': not in enum';
  if(typeof v==='number'&&((s.minimum!==undefined&&v<s.minimum)||(s.maximum!==undefined&&v>s.maximum)))return at+': numeric bound failed';
  if(typeof v==='string'){const length=Array.from(v).length;if((s.minLength!==undefined&&length<s.minLength)||(s.maxLength!==undefined&&length>s.maxLength))return at+': string length bound failed';}
  if(s.type==='object'){
   for(const k of s.required||[])if(!Object.hasOwn(v,k))return at+': required property missing: '+k;
   for(const [k,item] of Object.entries(v)){
    const child=s.properties&&Object.hasOwn(s.properties,k)?s.properties[k]:undefined;
    if(!child&&s.additionalProperties===false)return at+': additional property: '+k;
    const rule=child||(record(s.additionalProperties)?s.additionalProperties:null);if(rule){const error=check(item,rule,at+'.'+k);if(error)return error;}
   }
  }
  if(s.type==='array'&&s.items)for(let i=0;i<v.length;i++){const error=check(v[i],s.items,at+'['+i+']');if(error)return error;}
  return '';
 }return check(data,schema,'$');
}
export function verifyArtifact({kind,file,requiredKeys=[],expectedSchema,expectedText='',expectedValues,minBytes,maxBytes,goalId,stepId},allowedPaths=[]){
 if(!['file-exists','schema-validation','artifact-check','json-values','file-size'].includes(kind))return {ok:false,error:'supported artifact kind required'};
 if(typeof file!=='string'||!path.isAbsolute(file))return {ok:false,error:'absolute artifact file path required'};
 const target=path.resolve(file),canon=x=>{try{return fs.realpathSync(x);}catch{return path.resolve(x);}};
 const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
 if(!allowedPaths.some(x=>typeof x==='string'&&same(path.resolve(x),target)&&same(canon(x),canon(target))))return {ok:false,error:'artifact path must be explicitly present in the goal input or current user message'};
 let passed=false,detail='',strength='weak',coverage='only-the-specified-predicate';
 let schema;
 if(kind==='schema-validation'){
  if(!Array.isArray(requiredKeys)||requiredKeys.length>30||requiredKeys.some(k=>typeof k!=='string'||!k||k.length>100)||(!requiredKeys.length&&expectedSchema===undefined))return {ok:false,error:'expectedSchema or 1-30 bounded requiredKeys required'};
  if(expectedSchema!==undefined){try{schema=prepareSchema(expectedSchema);}catch(e){return {ok:false,error:cut(e.message)};}strength='strong';coverage='bounded-json-schema-subset-and-specified-required-keys; not-full-JSON-Schema';}
  else coverage='top-level-required-key-presence-only; no-value-or-type-validation';
 }else if(kind==='artifact-check'||kind==='json-values')strength='strong';
 else coverage=kind==='file-exists'?'regular-file-existence-only; not-goal-fulfillment':'specified-byte-bounds-only; not-goal-fulfillment';
 try{
  const stat=fs.statSync(target);if(!stat.isFile())return {ok:false,error:'artifact must be a regular file'};
  if(kind==='file-exists'){passed=true;detail='regular file exists; existence only, not fulfillment';}
  else if(kind==='file-size'){
   if(![minBytes,maxBytes].some(Number.isFinite)||[minBytes,maxBytes].some(x=>x!==undefined&&(!Number.isFinite(x)||x<0))||(Number.isFinite(minBytes)&&Number.isFinite(maxBytes)&&minBytes>maxBytes))return {ok:false,error:'valid non-negative minBytes or maxBytes required'};
   passed=(!Number.isFinite(minBytes)||stat.size>=minBytes)&&(!Number.isFinite(maxBytes)||stat.size<=maxBytes);detail='actual bytes '+stat.size+'; size only, not fulfillment';
  }else{
   if(stat.size>2*1024*1024)return {ok:false,error:'artifact checker maximum is 2 MiB'};
   const content=fs.readFileSync(target,'utf8').replace(/^\uFEFF/,'');
   if(kind==='artifact-check'){if(typeof expectedText!=='string'||!expectedText||expectedText.length>1000)return {ok:false,error:'bounded expectedText required'};passed=content.includes(expectedText);detail=passed?'expected literal content found':'expected literal content missing';}
   else if(kind==='schema-validation'){
    const data=JSON.parse(content),keysPass=!requiredKeys.length||record(data)&&requiredKeys.every(k=>Object.hasOwn(data,k));
    const error=schema?validateSchema(data,schema):'';passed=keysPass&&!error;detail=error||(!keysPass?'valid JSON but required top-level keys missing':schema?'valid JSON matches bounded schema subset':'valid JSON with required top-level keys; presence only');
   }else{
    if(!expectedValues||typeof expectedValues!=='object'||Array.isArray(expectedValues)||!Object.keys(expectedValues).length||Object.keys(expectedValues).length>30||JSON.stringify(expectedValues).length>8000)return {ok:false,error:'1-30 bounded expectedValues required'};
    const data=JSON.parse(content);passed=!!data&&typeof data==='object'&&Object.entries(expectedValues).every(([k,v])=>Object.hasOwn(data,k)&&isDeepStrictEqual(data[k],v));detail=passed?'all specified JSON values match':'specified JSON values differ';
   }
  }
 }catch(e){detail=cut(e.message);}
 return {ok:true,verification:{source:'local-read-only-checker',checks:[{scope:'step',goalId,stepId,kind,passed,detail:cut(detail),strength,coverage}]},file:target,coverage,strength};
}
export function explicitArtifactPaths(text){
 const result=[];
 // Consume quoted spans first: never turn part of an unclosed or quoted path into permission.
 const pattern=/"([^"\r\n]*)"|'([^'\r\n]*)'|“([^”\r\n]*)”|["'“][^"'”\r\n]*(?=\r?\n|$)|(?:[A-Za-z]:[\\/][^\s"'“”<>|，。；！？]+|\/(?:tmp|home|var|Users)\/[^\s"'“”<>|，。；！？]+)/g;
 for(const m of String(text||'').matchAll(pattern)){
  const quoted=m[1]??m[2]??m[3],candidate=quoted??m[0].replace(/[）)]+$/,'');
  if(/^[A-Za-z]:[\\/][^<>|"\r\n]*$/.test(candidate)||/^\/(?:tmp|home|var|Users)\/[^<>|"\r\n]*$/.test(candidate))result.push(candidate);
 }
 return [...new Set(result)];
}
