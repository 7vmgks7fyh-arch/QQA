// plugins/group-timeline/longshot/chromium.js
// ─────────────────────────────────────────────────────────────────────────────
// 用本机 Chromium 系浏览器（Edge / Chrome / Brave / Electron）把 HTML 整页截图成 PNG。
//
// 为什么走这条路：应用本体就是 Chromium（Electron），Windows 上 Edge 必定存在。
// 让浏览器自己排版 + 截图，中文排版、CSS 渐变、SVG 曲线全都不用自己实现，
// 出图质量远高于手写光栅化，代码量也小得多。
//
// 拿不到浏览器时不抛错，返回 { ok:false, reason }，由上层退回纯 JS 渲染器。
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** 常见安装位置（按优先级）。 */
function candidates() {
  const list = [];
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  if (process.platform === 'win32') {
    list.push(
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      // Electron 本体也能当浏览器用（同一个进程正在跑，通常不会被自己锁住）
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'QQ Agent', 'QQ Agent.exe')
    );
  } else if (process.platform === 'darwin') {
    list.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    list.push(
      '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
      '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium'
    );
  }
  return list.filter(Boolean);
}

let cached = null;

/** 找一个可用的 Chromium 系浏览器；找不到返回 null。 */
export function findBrowser(override = '') {
  if (override) {
    try { if (fs.existsSync(override)) return override; } catch { /* 忽略 */ }
  }
  if (cached !== null) return cached || null;
  for (const p of candidates()) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > 1024) { cached = p; return p; }
    } catch { /* 试下一个 */ }
  }
  cached = '';
  return null;
}

/**
 * 先量一次页面实际高度：`--dump-dom` 会在 load 之后输出 DOM，
 * 我们在页面里塞一段脚本把 scrollHeight 写进 <title>，再从这里读回来。
 * 量不到就返回 0，交给调用方用默认高度。
 */
function measureHeight(browser, url, { profileDir, width, scale, viewportHeight, timeoutMs }) {
  const dom = spawnSync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    `--user-data-dir=${profileDir}-m`,
    `--force-device-scale-factor=${scale}`,
    '--virtual-time-budget=6000',
    `--window-size=${width},${viewportHeight}`,
    '--dump-dom',
    url
  ], { timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' });
  const text = String(dom?.stdout || '');
  const m = /GT_HEIGHT:(\d+)/.exec(text);
  if (!m) return 0;
  const h = Number(m[1]) || 0;
  return h > 0 && h < 40000 ? h : 0;
}

/**
 * 整页截图：把 html 写成临时文件，让浏览器截图，读回 PNG Buffer。
 *
 * 高度分两步拿：先 dump-dom 量 scrollHeight（页面脚本会把它写进 title），
 * 再按量到的高度截整页 —— 否则 Chromium 只截视口，长图会被裁掉一半。
 *
 * @param {string} html
 * @param {{width?:number, height?:number, browserPath?:string, timeoutMs?:number, scale?:number}} [opts]
 * @returns {{ok:true, buffer:Buffer, ms:number, browser:string, height:number} | {ok:false, reason:string}}
 */
export function screenshotHtml(html, opts = {}) {
  const browser = findBrowser(opts.browserPath || '');
  if (!browser) return { ok: false, reason: '本机没找到 Edge / Chrome / Chromium，无法用浏览器排版' };

  const width = Math.max(320, Math.round(opts.width || 1080));
  const scale = Number(opts.scale) || 1;
  const timeoutMs = Number(opts.timeoutMs) || 60000;
  const viewportHeight = Math.max(600, Math.round(opts.height || 1600));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-shot-'));
  const htmlFile = path.join(dir, 'page.html');
  const pngFile = path.join(dir, 'page.png');
  const profileDir = path.join(dir, 'profile');
  fs.writeFileSync(htmlFile, html, 'utf8');

  const url = `file:///${htmlFile.replace(/\\/g, '/').replace(/^\//, '')}`;
  const started = Date.now();

  // ① 量高度：先给一个明显偏大的视口，否则窗口太矮会让页面的 scrollHeight 失真
  //    （曾是 1600 的默认视口 → 内容 1500 却被按 1600 截，底部留一大片空白）
  let pageHeight = 0;
  try {
    pageHeight = measureHeight(browser, url, {
      profileDir, width, scale, viewportHeight: 5000, timeoutMs
    });
  } catch { /* 量不到就走默认 */ }
  const contentH = pageHeight || viewportHeight;
  const shotHeight = Math.min(40000, Math.max(320, Math.ceil(contentH * 1.02) + 24));

  // ② 整页截图
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-features=Translate,BackForwardCache,OptimizationHints',
    `--user-data-dir=${profileDir}`,
    `--force-device-scale-factor=${scale}`,
    '--virtual-time-budget=6000',
    `--window-size=${width},${shotHeight}`,
    `--screenshot=${pngFile}`,
    url
  ];

  let result;
  try {
    result = spawnSync(browser, args, { timeout: timeoutMs, windowsHide: true, stdio: 'ignore' });
  } catch (error) {
    cleanup(dir);
    return { ok: false, reason: `启动浏览器失败：${error?.message ?? error}` };
  }

  let buffer = null;
  try {
    if (fs.existsSync(pngFile)) buffer = fs.readFileSync(pngFile);
  } catch { /* 下面统一处理 */ }
  cleanup(dir);

  if (!buffer || buffer.length < 1024) {
    const why = result?.error ? String(result.error.message || result.error)
      : (result?.status === null ? '浏览器超时未返回' : `浏览器退出码 ${result?.status}`);
    return { ok: false, reason: `截图失败（${why}）` };
  }
  const sig = buffer.subarray(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') return { ok: false, reason: '截图产物不是合法 PNG' };

  return { ok: true, buffer, ms: Date.now() - started, browser, height: shotHeight };
}

/** 读 PNG 尺寸（IHDR 前 24 字节）。 */
export function pngSize(buffer) {
  try {
    if (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  } catch {
    return null;
  }
}

function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
}
