// 看板「她的身体」分页的浏览器测试：器官图、点选详情、按系统筛选、实时更新不重建、空状态、手机宽度不横向溢出。
// 需要 playwright（没有就跳过，不算失败）。浏览器路径可用 QQA_BROWSER_PATH 指定。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as B from '../../plugins/emotion-life/body-systems.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.log('跳过：没装 playwright'); process.exit(0); }
const base = fileURLToPath(new URL('../../', import.meta.url));
const now = Date.now();
const body = B.createBody({ now: now - 5 * 3600000 });
B.startAilment(body, 'cold', { now: now - 30 * 3600000 });
B.startAilment(body, 'sprain', { now: now - 10 * 3600000 });
for (let h = 5; h >= 0; h--) B.tickBody(body, { now: now - h * 3600000, hour: 15, month: 11, asleep: false, values: { '疲惫': 60 }, rng: () => 0.99 });
const view = B.bodyView(body, { now });
let payload = { enabled: true, connected: true, view, notice: '' };
const modules = ['emotion-life', 'inner-world'].map(id => ({ ...JSON.parse(fs.readFileSync(path.join(base, 'plugins', id, id === 'inner-world' ? 'plugin.json' : 'skill.json'), 'utf8')), enabled: true }));
const harness = `window.state={skills:[]};window.api=async()=>({skills:${JSON.stringify(modules)}});window.addEventListener('DOMContentLoaded',async()=>{await EmotionPage.load();EmotionDashboard.select('body');});`;
const files = { '/emotion-page.css': 'ui/emotion-page.css', '/body-dashboard.css': 'ui/body-dashboard.css', '/app/15-emotion-page.js': 'ui/app/15-emotion-page.js', '/app/16-emotion-dashboard.js': 'ui/app/16-emotion-dashboard.js', '/app/17-body-art.js': 'ui/app/17-body-art.js', '/app/17-body-dashboard.js': 'ui/app/17-body-dashboard.js' };
const server = http.createServer((req, res) => {
  if (req.url === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/emotion-page.css"><link rel="stylesheet" href="/body-dashboard.css"><script defer src="/harness.js"></script><script defer src="/app/16-emotion-dashboard.js"></script><script defer src="/app/17-body-art.js"></script><script defer src="/app/17-body-dashboard.js"></script><script defer src="/app/15-emotion-page.js"></script></head><body style="margin:0"><div class="view active"><div id="emotion-page"></div></div></body></html>'); return; }
  if (req.url === '/harness.js') { res.setHeader('content-type', 'application/javascript'); res.end(harness); return; }
  if (req.url.startsWith('/api/remote/body')) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(payload)); return; }
  if (req.url.startsWith('/api/')) { res.setHeader('content-type', 'application/json'); res.end('{}'); return; }
  const f = files[req.url.split('?')[0]]; if (!f) { res.writeHead(404); res.end(); return; }
  res.setHeader('content-type', f.endsWith('.css') ? 'text/css' : 'application/javascript'); res.end(fs.readFileSync(path.join(base, f)));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch(process.env.QQA_BROWSER_PATH ? { executablePath: process.env.QQA_BROWSER_PATH } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForSelector('.bd-organ', { timeout: 8000 });
  const total = view.organCount + view.partCount - 3; // 乳腺、尿道、肛门只在列表里，不画在人物身上
  assert.equal(await page.locator('.bd-organ').count(), total, '每个器官和部位都画出来了');
  for (const id of ['mammary', 'urethra', 'anus']) assert.equal(await page.locator(`.bd-organ[data-organ="${id}"]`).count(), 0, id);
  assert.ok(await page.locator('.bd-eye').count() === 2 && await page.locator('.bd-hair-back').count() === 1, '画出了二次元人物');
  assert.match(await page.textContent('.bd-head'), new RegExp(`${view.organCount} 个器官`));
  // 点脚踝 → 详情显示崴脚
  await page.$eval('[data-organ="ankle"]', e => e.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  assert.match(await page.textContent('[data-body-detail]'), /脚踝[\s\S]*崴脚/);
  // 按系统筛选
  await page.$eval('.bd-system[data-body-system="respiratory"]', e => e.click());
  assert.equal(await page.$eval('.bd-stage', e => e.dataset.system), 'respiratory');
  assert.match(await page.textContent('[data-body-table] h3'), /呼吸系统/);
  // 实时更新：心率变了，SVG 不重建（动画不重新开始），器官颜色跟着变
  await page.$eval('.bd-figure-svg', e => { e.dataset.mark = 'kept'; });
  const heart = view.systems.find(s => s.id === 'circulatory').organs.find(o => o.id === 'heart');
  Object.assign(heart, { d: 70, level: 1, status: '明显不适', word: '心慌' });
  payload = { ...payload, view: { ...view, at: Date.now(), vitals: { ...view.vitals, heartRate: 120 } } };
  await page.evaluate(() => EmotionDashboard.refresh(true)); await page.waitForTimeout(300);
  assert.equal(await page.$eval('.bd-figure-svg', e => e.dataset.mark), 'kept');
  assert.match(await page.$eval('[data-organ="heart"]', e => e.getAttribute('class')), /\bl1\b/);
  assert.equal(await page.$eval('.bd-stage', e => e.style.getPropertyValue('--beat')), '0.500s');
  // 手机宽度不横向溢出
  await page.setViewportSize({ width: 390, height: 900 }); await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 392), '手机宽度没有横向滚动');
  // 没有快照时显示说明
  payload = { enabled: true, view: null, notice: '身体还没有快照' };
  await page.evaluate(() => EmotionDashboard.refresh(true)); await page.waitForTimeout(200);
  assert.match(await page.textContent('[data-live-content]'), /还没有身体快照/);
  assert.deepEqual(errors, []);
  console.log('PASS body dashboard');
} finally { await browser.close(); server.close(); }
