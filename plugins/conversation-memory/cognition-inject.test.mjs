// 识海 → 聊天注入（2026-11-24）：重排用对的 Key、看法取最新、旧承诺不再注入、话题词去噪
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-cognition-'));
process.env.QQ_AGENT_DATA_DIR = dir;
const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
const day = (d) => new Date(Date.now() - d * 86400000);
const stamp = (d) => day(d).toISOString().slice(0, 19).replace('T', ' ');

let seenAuth = '';
const server = http.createServer((req, res) => {
  seenAuth = req.headers.authorization || '';
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    if (seenAuth !== 'Bearer good-key') { res.writeHead(401); return res.end('{}'); }
    const user = JSON.parse(body).messages.at(-1).content;
    const pick = (user.match(/\[(\d+)\] 海面水彩/) || [])[1] || 'NONE';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: pick } }] }));
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

try {
  const key = 'private:18001';
  write('config.json', {
    api: { provider: 'p1', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'stale-key', model: 'm' },
    dshProviderKeys: { p1: 'good-key' }
  });
  write('points-index.json', { points: [
    { t: '海边散步', d: '2026-11-01', s: '一起在海边散步聊水彩', sig: 0.6, ctx: '私', chatKey: key },
    { t: '海面水彩', d: '2026-11-02', s: '画了一幅海面水彩送给他', sig: 0.6, ctx: '私', chatKey: key },
  ] });
  write('cognition.json', {
    trust: { score: 61 },
    views: [
      { text: '最早的看法', basis: ['a'], day_ts: day(40).getTime() / 1000 },
      { text: '被悬置的看法', basis: ['b'], day_ts: day(1).getTime() / 1000, suspended: true },
      { text: '中间的看法', basis: ['c'], day_ts: day(20).getTime() / 1000 },
      { text: '最新的看法', basis: ['d'], day_ts: day(2).getTime() / 1000 },
      { text: '次新的看法', basis: ['e'], day_ts: day(5).getTime() / 1000 },
    ],
    goals: [
      { text: '没有日期的老承诺', status: 'open' },
      { text: '一个月前的承诺', status: 'open', at: stamp(30) },
      { text: '已完成的承诺', status: 'done', at: stamp(1) },
      { text: '昨天答应的事', status: 'open', at: stamp(1) },
    ],
    interests: { topics: { reply: 1, markdown: 1, 给你: 1, 水彩: 0.9, 海边: 0.8, 散步: 0.7 } },
  });

  const { buildCognitionInject, semanticRecall } = await import('./lib/cognition.js');

  const hits = await semanticRecall('还记得那幅海面水彩吗', key);
  assert.equal(seenAuth, 'Bearer good-key', '重排要用 dshProviderKeys 里的 Key，不是失效的 api.apiKey');
  assert.deepEqual(hits.map(h => h.t), ['海面水彩']);

  const text = buildCognitionInject({ chatKey: key, triggerText: '在吗' });
  assert.match(text, /信任：61/);
  assert.match(text, /最新的看法[\s\S]*次新的看法[\s\S]*中间的看法/);
  assert.doesNotMatch(text, /最早的看法|被悬置的看法/);
  assert.match(text, /昨天答应的事/);
  assert.doesNotMatch(text, /没有日期的老承诺|一个月前的承诺|已完成的承诺/);
  assert.match(text, /最近在意的话题：水彩、海边、散步/);
  console.log('PASS: rerank uses the live key, newest views and fresh goals are injected, topic noise is dropped');
} finally {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
