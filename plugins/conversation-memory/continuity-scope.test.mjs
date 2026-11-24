import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-memory-scope-'));
process.env.QQ_AGENT_DATA_DIR = dir;
const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
try {
  const key = 'private:18001', query = '那幅海面水彩';
  const point = { t: query, d: '2026-11-20', sig: 1, ctx: '私' };
  write('points-index.json', { points: [
    { ...point, s: '同一私聊的内容', chatKey: key },
    { ...point, s: '另一个私聊', chatKey: 'private:18002' },
    { ...point, s: '归属未知的内容' },
    { ...point, s: '此前的群聊内容', chatKey: 'group:18003', ctx: '群' },
  ] });
  write('shihai-fed.json', { points: [{ ...point, t: query + '笔记', s: '手工记录', fed: true }] });
  const { matchScene, semanticRecall } = await import('./lib/cognition.js');
  assert.deepEqual(matchScene(query, key).map(x => x.s), ['同一私聊的内容']);
  assert.deepEqual((await semanticRecall(query, key)).map(x => x.s), ['同一私聊的内容']);
  assert.deepEqual(matchScene(query, key, { allowOwnerNotes: true }).map(x => x.s).sort(), ['同一私聊的内容', '手工记录'].sort());
  assert.deepEqual(matchScene(query, 'group:18004', { allowOwnerNotes: true }), []);
  assert.deepEqual(await semanticRecall('跑步机', key), []);

  fs.mkdirSync(path.join(dir, 'messages'));
  for (const [file, text] of [['private_18002.json', '其它私聊不可以出现'], ['group_18004.json', '可作为跨群背景的讨论']]) {
    write(path.join('messages', file), { messages: Array.from({ length: 5 }, () => ({ ts: Date.now(), text, senderName: 'host' })) });
  }
  const { buildArchitectureInject, getArchMemory, saveCrossTurn } = await import('./lib/arch.js');
  const cfg = { api: { conversationMemory: { enabled: true }, architecture: { crossChatAwareness: true }, costGuard: { enabled: false } } };
  getArchMemory().cards.upsert({ type: 'habit', chatKey: 'private:18002', title: '海面水彩外部卡片', tags: ['水彩'] });
  saveCrossTurn(cfg, key, { draft: '她从来没有发过的草稿', sent: [{ type: 'text', text: '之前已发过的消息' }] });
  assert.doesNotMatch(buildArchitectureInject(cfg, { chatKey: key, kind: 'private', triggerText: query }),
    /其它私聊|跨群背景|外部卡片|从来没有发过|之前已发过/);
  const group = buildArchitectureInject(cfg, { chatKey: 'group:18003', kind: 'group', triggerText: query });
  assert.match(group, /可作为跨群背景的讨论/);
  assert.doesNotMatch(group, /其它私聊不可以出现|外部卡片/);
  console.log('PASS: automatic recall stays scoped, owner notes are explicit, and private chat never enters other conversations');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
