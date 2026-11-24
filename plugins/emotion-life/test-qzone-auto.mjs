// QQ 空间自动发布：关掉时不发；默认开启，内容按字符串处理，不再报 content.trim（node test-qzone-auto.mjs，临时数据目录）
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-qzone-')); process.env.QQ_AGENT_DATA_DIR = dir;
const mod = await import('./index.js'); const i = mod.internals;
const cfg = { enabled: true, ownerQQ: 'test', cognitionEnabled: false, proactiveGreetings: false, thresholdAlerts: false, masturbEnabled: false, nsfwImageEnabled: false, galleryEnabled: false };
const errors = []; const published = []; let failNext = false; let failCalls = 0;
mod.setup({ config: () => cfg, registerTool: () => {}, log: () => {}, warn: () => {}, error: m => errors.push(String(m)), capability: (name, args) => {
  if (name === 'qzone.publish') { if (failNext) { failCalls++; throw new Error('OneBot 客户端未连接，无法发布空间'); } published.push(args); return { success: true, id: 'p' + published.length }; } return undefined; },
  hasCapability: name => name === 'qzone.publish' });
try {
  const key = 'private:test'; const s = i.ensureState(key);
  for (const k of Object.keys(s.values)) if (typeof s.values[k] === 'number') s.values[k] = 10;
  s.values['开心'] = 80; s.values['幸福'] = 80;
  cfg.qzoneAutoPost = false;
  for (let n = 0; n < 20; n++) await i.maybeAutoPostQzone(key);
  assert.equal(published.length, 0, '关掉时不发');
  delete cfg.qzoneAutoPost; // 默认开启
  for (let n = 0; n < 40 && !published.length; n++) await i.maybeAutoPostQzone(key);
  assert.deepEqual(errors, [], '不再报错');
  assert.equal(published.length, 1, '默认开启时能发出一条');
  assert.equal(typeof published[0].content, 'string');
  // 失败后冷却：发布接口出错时，下一分钟不会再试；6 小时后才再试
  const key2 = 'private:fail'; const s2 = i.ensureState(key2);
  for (const k of Object.keys(s2.values)) if (typeof s2.values[k] === 'number') s2.values[k] = 10;
  s2.values['开心'] = 80; s2.values['幸福'] = 80;
  let calls = 0;
  failNext = true;
  const t0 = Date.now();
  for (let n = 0; n < 40 && !calls; n++) { await i.maybeAutoPostQzone(key2, t0); calls = failCalls; }
  assert.equal(failCalls, 1, '失败了一次');
  for (let n = 0; n < 30; n++) await i.maybeAutoPostQzone(key2, t0 + 60000 * (n + 1));
  assert.equal(failCalls, 1, '冷却期内不再自动重试');
  failNext = false;
  for (let n = 0; n < 40 && published.length < 2; n++) await i.maybeAutoPostQzone(key2, t0 + 6 * 3600000 + 1000 + n);
  assert.equal(published.length, 2, '冷却结束后能正常再发');
  console.log('test-qzone-auto: all passed');
} finally { await i.flushState?.(); fs.rmSync(dir, { recursive: true, force: true }); }
