// 完整 sober-alone 服务。这里只做进程管理、静态托管和透明代理，不改写原版游戏逻辑。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const THIS_FILE = fileURLToPath(import.meta.url);
const SOURCE = path.resolve(path.dirname(THIS_FILE), '../../../integrations/sober-alone');
const FRONTEND_PORT = 3218;
const BACKEND_PORT = 3219;
const NAME = 'qqagent-sober-full';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.avif':'image/avif', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.woff2':'font/woff2', '.woff':'font/woff', '.mp3':'audio/mpeg', '.wav':'audio/wav', '.ogg':'audio/ogg', '.mp4':'video/mp4' };
const allowedParents = ["'self'", ...Array.from({length:10}, (_, i) => [`http://127.0.0.1:${3210+i}`, `http://localhost:${3210+i}`]).flat()].join(' ');
function json(res, code, body) { res.writeHead(code, {'content-type':'application/json; charset=utf-8', 'cache-control':'no-store'}); res.end(JSON.stringify(body)); }
async function probe(url) { try { const r = await fetch(url, {signal:AbortSignal.timeout(1300)}); return r.ok ? await r.json() : null; } catch { return null; } }
function runNode(script, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {cwd, windowsHide:true, env:{...process.env, ELECTRON_RUN_AS_NODE:'1'}, stdio:['ignore','ignore','pipe']});
    // Configuration errors are deliberately generic; never send private env contents to a client.
    child.stderr.resume();
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`独醒配置同步失败（${code}），请检查本机配置。`)));
  });
}

export async function startSoberFull({log = console.log, signal} = {}) {
  if (signal?.aborted) return {available:false, stop:async()=>{}};
  if (!fs.existsSync(path.join(SOURCE, 'backend/app/main.py'))) return {available:false, stop:async()=>{}};
  const existing = await probe(`http://127.0.0.1:${FRONTEND_PORT}/__qqagent/status`);
  if (existing?.service === NAME) {
    log(`[独醒完整版] 复用本机服务 http://127.0.0.1:${FRONTEND_PORT}`);
    return {available:true, reused:true, stop:async()=>{}};
  }
  const backendDir = path.join(SOURCE, 'backend');
  const dist = path.join(SOURCE, 'frontend/dist');
  const privateDir = path.join(backendDir, '.local-data');
  fs.mkdirSync(privateDir, {recursive:true});
  const logPath = path.join(privateDir, 'qqagent-service.log');
  try { if (fs.statSync(logPath).size > 5_000_000) fs.renameSync(logPath, `${logPath}.previous`); } catch {}
  const logStream = fs.createWriteStream(logPath, {flags:'a'});
  logStream.on('error', () => {});
  let backend = null, ready = false, stopping = false, lastError = '';
  const sockets = new Set();
  const status = () => ({service:NAME, ready, edition:'full-upstream', frontendBuilt:fs.existsSync(path.join(dist,'index.html')), backendPort:BACKEND_PORT, error:lastError});
  function unavailable(res) {
    res.writeHead(503, {'content-type':'text/html; charset=utf-8', 'cache-control':'no-store', 'content-security-policy':`frame-ancestors ${allowedParents}`});
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>独醒完整版启动中</title><body style="background:#0d1d22;color:#e7e6ce;font:16px/1.8 system-ui;padding:8vw"><h1>独醒 · 完整版</h1><p>'+ (lastError ? '完整服务尚未就绪。请检查 integrations/sober-alone/backend/.local-data/qqagent-service.log，然后重新加载。' : '正在启动完整游戏与创作工坊，页面会自动重试。') + '</p><p>首次启动包含数据库和工作流初始化，请稍候。</p></body></html>');
  }
  const server = http.createServer((req, res) => {
    try {
      const host = String(req.headers.host || '');
      if (![ `127.0.0.1:${FRONTEND_PORT}`, `localhost:${FRONTEND_PORT}` ].includes(host)) return json(res,403,{error:'仅允许本机访问'});
      const url = new URL(req.url || '/', `http://${host}`);
      const pathname = url.pathname;
      if (pathname === '/__qqagent/status') return req.method === 'GET' ? json(res,200,status()) : json(res,405,{error:'Method not allowed'});
      if (['/api/', '/images/', '/audio/'].some(prefix => pathname.startsWith(prefix)) || pathname === '/healthz') {
        if (!ready) return json(res,503,{detail:'完整后端正在启动，请稍后重试。'});
        const origin = req.headers.origin;
        if (!['GET','HEAD','OPTIONS'].includes(req.method) && origin && ![`http://127.0.0.1:${FRONTEND_PORT}`,`http://localhost:${FRONTEND_PORT}`].includes(origin)) return json(res,403,{detail:'请求来源不被信任'});
        const headers = {...req.headers, host:`127.0.0.1:${BACKEND_PORT}`};
        delete headers.connection;
        const upstream = http.request({hostname:'127.0.0.1', port:BACKEND_PORT, path:url.pathname+url.search, method:req.method, headers}, incoming => {
          const outgoingHeaders = {...incoming.headers, 'cache-control':'no-store', 'x-accel-buffering':'no'};
          delete outgoingHeaders.connection;
          res.writeHead(incoming.statusCode || 502, outgoingHeaders);
          res.flushHeaders();
          incoming.pipe(res);
          incoming.on('error', () => res.destroy());
        });
        upstream.on('error', () => { if (!res.headersSent) json(res,502,{detail:'独醒后端连接中断，请检查本机服务后重试。'}); else res.destroy(); });
        req.on('aborted', () => upstream.destroy());
        res.on('close', () => upstream.destroy());
        req.pipe(upstream);
        return;
      }
      if (!['GET','HEAD'].includes(req.method)) return json(res,405,{error:'Method not allowed'});
      let decoded;
      try { decoded = decodeURIComponent(pathname).replaceAll(String.fromCharCode(92), '/'); } catch { return json(res,400,{error:'Bad path'}); }
      const segments = decoded.split(/[\/]/);
      if (segments.some(part => part === '..' || part.startsWith('.') || /[\x00-\x1f]/.test(part))) return json(res,403,{error:'Forbidden'});
      if (!ready || !fs.existsSync(path.join(dist,'index.html'))) return unavailable(res);
      const candidate = path.resolve(dist, '.'+decoded);
      const relative = path.relative(dist,candidate);
      if (relative.startsWith('..') || path.isAbsolute(relative)) return json(res,403,{error:'Forbidden'});
      let file = candidate;
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        if (path.extname(decoded)) return json(res,404,{error:'Not found'});
        file = path.join(dist,'index.html');
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {'content-type':mime[ext] || 'application/octet-stream', 'content-length':fs.statSync(file).size, 'cache-control':ext === '.html' ? 'no-store' : 'public, max-age=3600', 'x-content-type-options':'nosniff', 'referrer-policy':'no-referrer', ...(ext === '.html' ? {'content-security-policy':`frame-ancestors ${allowedParents}`} : {})});
      if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    } catch { if (!res.headersSent) json(res,500,{error:'本机完整服务发生错误，请查看私有运行日志。'}); else res.destroy(); }
  });
  server.requestTimeout = 0;
  server.headersTimeout = 60000;
  server.on('connection', socket => {sockets.add(socket); socket.on('close',()=>sockets.delete(socket));});
  await new Promise((resolve,reject) => {server.once('error',reject);server.listen(FRONTEND_PORT,'127.0.0.1',resolve);});
  const stop = async () => {
    if (stopping) return;
    stopping = true; ready = false;
    for (const socket of sockets) socket.destroy();
    if (backend && backend.exitCode === null) backend.kill();
    await new Promise(resolve => server.close(resolve));
    logStream.end();
  };
  signal?.addEventListener('abort', () => { stop().catch(()=>{}); }, {once:true});
  try {
    const configure = path.join(backendDir,'scripts/configure_qqagent.mjs');
    if (fs.existsSync(configure)) await runNode(configure, backendDir);
    if (signal?.aborted) return {available:false, stop};
    const python = path.join(backendDir, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
    if (!fs.existsSync(python)) throw new Error('独醒 Python 依赖尚未安装。');
    backend = spawn(python, ['-m','uvicorn','app.main:app','--host','127.0.0.1','--port',String(BACKEND_PORT)], {cwd:backendDir, windowsHide:true, env:{...process.env, PYTHONUNBUFFERED:'1'}, stdio:['ignore','pipe','pipe']});
    backend.stdout.pipe(logStream,{end:false}); backend.stderr.pipe(logStream,{end:false});
    backend.once('error', error => {lastError=error.code || 'backend-start-failed';ready=false;});
    backend.once('exit', code => {ready=false; if (!stopping) {lastError=`后端已退出（${code}）`;log(`[独醒完整版] ${lastError}；日志 ${logPath}`);}});
    for (let i=0;i<120 && !stopping && !signal?.aborted;i++) {
      if (lastError) break;
      const health = await probe(`http://127.0.0.1:${BACKEND_PORT}/healthz`);
      if (health?.status === 'ok' && health?.database === 'ok') { ready=true; break; }
      await delay(500);
    }
    if (signal?.aborted) return {available:false, stop};
    if (!ready) throw new Error(lastError || '完整后端启动超时，请查看本机服务日志。');
    log(`[独醒完整版] 游戏与创作工坊已就绪 http://127.0.0.1:${FRONTEND_PORT}`);
    return {available:true, url:`http://127.0.0.1:${FRONTEND_PORT}`, status, stop};
  } catch (error) { lastError=String(error.message || '启动失败'); log(`[独醒完整版] ${lastError}`); await stop(); throw error; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(THIS_FILE)) {
  const runtime = await startSoberFull();
  const stop = async () => { await runtime.stop(); process.exit(0); };
  process.once('SIGINT',stop); process.once('SIGTERM',stop);
}
