// 回归测试（2026-11-10）：照搬人设台词的识别。只依赖纯模块。
// 运行：ELECTRON_RUN_AS_NODE=1 "QQ Agent.exe" resources/app/test-persona-echo.mjs
import assert from 'node:assert/strict';
import { normalizeForEcho, extractSampleLines, findPersonaEcho, splitPersonaEchoes } from './src/persona-echo.js';

assert.equal(normalizeForEcho('你今天回来晚了十七分钟，我数着呢……'), '你今天回来晚了十七分钟我数着呢');
assert.equal(normalizeForEcho('  A b，1。'), 'Ab1');
assert.equal(normalizeForEcho(null), '');

// 一张和真实人设同结构的卡：有描述、有带引号的示例台词、有很短的口头语
const card = [
  '【你自己的东西】',
  '- 吃：早餐摊的煎饼果子加两个蛋、不要香菜；奶茶三分糖去冰。',
  '被夸会嘴硬半句（哼，还行吧），下一句就藏不住高兴。',
  '台词：',
  '「你今天回来晚了十七分钟，我数着呢。跪下来，我不打你，我要你自己说你错了」',
  '「永远这个词，你不用答应我。我替你办」',
  '傲娇一半是装的：“哼，就这？”——“才不是想你呢”',
  '「你今天回来晚了十七分钟，我数着呢。跪下来，我不打你，我要你自己说你错了」'
].join('\n');

const samples = extractSampleLines(card);
assert.deepEqual(samples.map((s) => s.raw), [
  '你今天回来晚了十七分钟，我数着呢。跪下来，我不打你，我要你自己说你错了',
  '永远这个词，你不用答应我。我替你办',
  '才不是想你呢'
], '只取引号内、够长、去重后的句子；「哼，就这？」太短不参与');
assert.equal(extractSampleLines(card), samples, '同一张卡不重复解析');
assert.deepEqual(extractSampleLines(''), []);
assert.deepEqual(extractSampleLines(null), []);

// 原样照搬、截一段照搬、改了标点照搬 —— 都算
for (const msg of [
  '你今天回来晚了十七分钟，我数着呢',
  '回来晚了十七分钟 我数着呢',
  '哼 永远这个词你不用答应我',
  '跪下来，我不打你，我要你自己说',
  '才不是想你呢'
]) assert.ok(findPersonaEcho(msg, samples), `应判为照搬：${msg}`);

// 同样的意思换了自己的话、日常聊天、卡里的普通描述 —— 都不算
for (const msg of [
  '你晚了快二十分钟',
  '我可一直看着表呢',
  '永远这事我说了算',
  '哼，就这？',
  '才不是呢',
  '想你了',
  '在呢',
  '煎饼果子加两个蛋不要香菜',
  '奶茶三分糖去冰',
  '哼，还行吧',
  '今天回来晚了',
  ''
]) assert.equal(findPersonaEcho(msg, samples), null, `不应判为照搬：${msg}`);
assert.equal(findPersonaEcho('随便', []), null);
assert.equal(findPersonaEcho('随便', null), null);

// 分拣：照搬的拦下，其余照发，并带回是哪句台词
{
  const r = splitPersonaEchoes(['回来啦', '你今天回来晚了十七分钟，我数着呢', '吃饭没'], card);
  assert.deepEqual(r.kept, ['回来啦', '吃饭没']);
  assert.equal(r.echoed.length, 1);
  assert.equal(r.echoed[0].message, '你今天回来晚了十七分钟，我数着呢');
  assert.ok(r.echoed[0].sample.startsWith('你今天回来晚了十七分钟'));
}
// 人设里没有带引号的台词 / 没有人设：什么都不拦
assert.deepEqual(splitPersonaEchoes(['a', 'b'], '没有引号的人设'), { kept: ['a', 'b'], echoed: [] });
assert.deepEqual(splitPersonaEchoes(['a'], undefined), { kept: ['a'], echoed: [] });
assert.deepEqual(splitPersonaEchoes(null, card), { kept: [], echoed: [] });

console.log('ok: persona echo');
