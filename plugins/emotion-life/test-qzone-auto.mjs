// QQ 空间自动发布：关掉时不发；默认开启，内容按字符串处理，不再报 content.trim（node test-qzone-auto.mjs，临时数据目录）
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-qzone-')); process.env.QQ_AGENT_DATA_DIR = dir;
const mod = await import('./index.js'); const i = mod.internals;
const cfg = { enabled: true, ownerQQ: 'test', cognitionEnabled: false, proactiveGreetings: false, thresholdAlerts: false, masturbEnabled: false, nsfwImageEnabled: false, galleryEnabled: false };
const errors = []; const published = [];
mod.setup({ config: () => cfg, registerTool: () => {}, log: () => {}, warn: () => {}, error: m => errors.push(String(m)), capability: (name, args) => {
  if (name === 'qzone.publish') { published.push(args); return { success: true, id: 'p' + published.length }; } return undefined; },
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
  console.log('test-qzone-auto: all passed');
} finally { await i.flushState?.(); fs.rmSync(dir, { recursive: true, force: true }); }
