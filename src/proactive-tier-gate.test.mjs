// 群里自己开口（冷场开话题/回头接话）按响应档位走；活跃期时长；出戏拒答不被抢救发出。
// 只用内存桩，不连网络、不调模型、不碰真实数据。node src/proactive-tier-gate.test.mjs
import assert from 'node:assert/strict'; import { registerHooks } from 'node:module';
import { proactiveAllowedByTier, activeTtlMs } from './tier-slider.js';
import { rescueUnsentReply, isOutOfCharacterText } from './reply-rescue.js';

// ── 纯函数 ──
assert.equal(proactiveAllowedByTier({ contextTier: 1 }, 0).ok, false, '1 档不自己开口');
assert.equal(proactiveAllowedByTier({ contextTier: 2, randomPercent: 100 }, 0).ok, false, '2 档不自己开口');
assert.equal(proactiveAllowedByTier({ contextTier: 3, randomPercent: 50 }, 49.9).ok, true, '3 档 50%：骰子 49.9 命中');
assert.equal(proactiveAllowedByTier({ contextTier: 3, randomPercent: 50 }, 50).ok, false, '3 档 50%：骰子 50 未中');
assert.equal(proactiveAllowedByTier({ contextTier: 3, randomPercent: 0 }, 0).ok, false, '3 档 0% 永远不开口');
assert.equal(proactiveAllowedByTier({ contextTier: 4 }, 99).ok, true, '4 档照旧');
assert.equal(proactiveAllowedByTier({}, 99).ok, true, '没设置档位按 4 档（与 resolveContextTier 一致）');
assert.equal(activeTtlMs(30), 30 * 60000, '30 分钟就是 30 分钟（原来算成约 41 天）');
assert.equal(activeTtlMs(undefined), 30 * 60000);
assert.equal(activeTtlMs(0.2), 60000, '最短 1 分钟');
console.log('PASS 档位闸门与活跃期时长');

// ── 出戏拒答不抢救 ──
const refusal = '当前上下文里没有需要回应的新群消息（未读信息为空），而且我不想以这个角色身份在群里发言：设定里包含对伴侣的控制和监视内容。\n如果你想做一个普通、温和的群聊角色，我可以帮你重写人设。';
assert.equal(isOutOfCharacterText(refusal), true);
for (const ok of ['夜市小饰品摊老板太能砍了', '老公在干嘛呀', '哼，还行吧', '画了一中午的云'])
  assert.equal(isOutOfCharacterText(ok), false, ok);
const loose = (name) => name === 'reply.loose-send' ? ({ text }) => ({ messages: text.split('\n') }) : null;
assert.deepEqual(await rescueUnsentReply({ text: refusal, cap: loose }), [], '拒答原文不会被当成她的话发出去');
const normal = await rescueUnsentReply({ text: '刚吃完饭\n好撑', cap: loose });
assert.equal(normal.length, 1, '正常正文照常抢救');
assert.deepEqual(JSON.parse(normal[0].function.arguments).messages, ['刚吃完饭', '好撑']);
console.log('PASS 出戏拒答不抢救，正常正文照常');

// ── Orchestrator.wake：群里的主动唤醒先过档位 ──
let tierCfg = { contextTier: 3, randomPercent: 50 }, apiReads = 0;
globalThis.__tierGate = { getConfig: () => ({ get api() { apiReads++; return { model: '' }; } }), store: (k) => tierCfg };
const specs = {
  'companion-chat.js': 'export const companionSender=x=>x;',
  'proactive-coordinator.mjs': 'export const bindProactiveRuntime=()=>{},noteIncoming=()=>{};',
  'config.js': 'export const getConfig=()=>globalThis.__tierGate.getConfig(),storeConfigForChat=k=>globalThis.__tierGate.store(k),personaForChat=()=>({});',
  'model-prices.js': 'export const vendorOfConfig=()=>"mock";',
  'util.js': 'export const randInt=()=>0;',
  'prompt.js': 'export const buildSystemPrompt=()=>"",buildUserPrompt=()=>"",resolveContextTier=()=>({shouldRespond:true});',
  'llm.js': 'export const chatCompletion=()=>{throw Error("unexpected LLM")},chatCompletionWithRetry=chatCompletion,addUsage=()=>{},isRetryableError=()=>false;',
  'tools.js': 'export const buildToolDefs=()=>[],toOpenAiTools=x=>x,executeTool=()=>{};',
  'vision-scan.js': 'export const modelImageVerdict=()=>{};',
  'providers.js': 'export const currentProviders=()=>[];',
  'manager.js': 'export const skillManager={getCapabilityProviders:()=>[],recordError:()=>{},runHook:async()=>{}};',
  'tool-registry.js': 'export const getToolAvailability=()=>({});',
};
const loader = registerHooks({ load(url, context, next) { if (!url.endsWith('/orchestrator.js')) { const source = specs[url.split('/').at(-1)]; if (source) return { format: 'module', shortCircuit: true, source }; } return next(url, context); } });
const realRandom = Math.random;
try {
  const { Orchestrator } = await import('./orchestrator.js?tier-gate');
  const host = new Orchestrator({ store: {}, sessions: { current: new Map() }, onebot: {} });
  const passedGate = async (chatKey, opts) => { const before = apiReads; await host.wake(chatKey, opts); return apiReads > before; };
  tierCfg = { contextTier: 1 };
  assert.equal(await passedGate('group:1', { proactive: true }), false, '1 档：群里冷场不开口');
  assert.equal(await passedGate('group:1', {}), true, '有人说话的正常唤醒不受这道闸影响');
  assert.equal(await passedGate('private:1', { proactive: true }), true, '私聊主动不受影响');
  tierCfg = { contextTier: 3, randomPercent: 50 };
  Math.random = () => 0.9; assert.equal(await passedGate('group:1', { proactive: true }), false, '3 档 50%：抽到 90 不开口');
  Math.random = () => 0.1; assert.equal(await passedGate('group:1', { proactive: true }), true, '3 档 50%：抽到 10 开口');
  tierCfg = { contextTier: 4 };
  Math.random = () => 0.99; assert.equal(await passedGate('group:1', { proactive: true }), true, '4 档照旧');
  console.log('PASS Orchestrator.wake 群里主动唤醒按档位放行');
} finally { Math.random = realRandom; loader.deregister(); delete globalThis.__tierGate; }
