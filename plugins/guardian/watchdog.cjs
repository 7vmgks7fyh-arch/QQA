// 独立看门狗（由 guardian 插件以 detached 方式拉起）
//
// 为什么必须独立：插件跑在 QQ Agent 进程里，进程崩了插件也一起没了 —— 它救不了自己。
// 这个脚本是单独的 Node 进程，主程序挂掉它照样活着，负责把主程序拉起来。
//
// 判据（不猜，靠核心自己的锁文件）：
//   主程序活着                          → 继续盯着
//   主程序没了 + qq-agent.lock 也没了    → **正常关闭**（用户自己关的）→ 退出，绝不动手
//   主程序没了 + 锁文件还在（陈旧 PID）  → **异常退出**（崩溃/被强杀）→ 自动拉起 + QQ 通知
//
// 退出条件（避免留下野进程）：
//   · 插件心跳过期（插件被关掉/删掉）  → 退出
//   · 主程序正常关闭                   → 退出
//   · 时间窗内自动重启次数用尽          → 退出（且通知一次，避免重启循环）
//
// 只用 node 内置模块，不依赖任何第三方包。

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const CFG_PATH = process.argv[2];
const MY_PID = process.pid;

function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } }
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); } }
function readLockPid(p) { try { return Number(String(fs.readFileSync(p, 'utf8')).trim()) || 0; } catch { return 0; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cfg = readJson(CFG_PATH);
if (!cfg || cfg.enabled === false) process.exit(0);

const baseDir = path.dirname(cfg.stateFile || __filename);
const PID_FILE = path.join(baseDir, 'guardian-watchdog.pid');
const LOG_FILE = path.join(baseDir, 'guardian-watchdog.log');

function say(msg) {
  const line = `[${new Date().toLocaleString('zh-CN')}] ${msg}\n`;
  try { fs.appendFileSync(LOG_FILE, line, 'utf8'); } catch { /* 忽略 */ }
  try { process.stdout.write(line); } catch { /* 忽略 */ }
}

// ── 单实例：已经有一个看门狗就不重复开 ───────────────────────────────────
try {
  const old = Number(String(fs.readFileSync(PID_FILE, 'utf8')).trim()) || 0;
  if (old && old !== MY_PID && alive(old)) process.exit(0);
} catch { /* 没有就继续 */ }
try { fs.writeFileSync(PID_FILE, String(MY_PID), 'utf8'); } catch { /* 忽略 */ }

// ── 通知：用 OneBot 的 HTTP 接口私聊机主（OneBot 是独立进程，主程序挂了它也能发）──
function resolveNotifyTarget() {
  const conf = readJson(cfg.configFile);
  if (!conf) return null;
  const token = (conf.snowluma && conf.snowluma.httpAccessToken) || '';
  if (!token) return null;
  let admins = [];
  // 【机器人的插件设置】各插件的配置在 config.json 的 skills["<插件id>"] 这一层
  const roster = (conf.skills && conf.skills['admin-roster']) || {};
  const owners = (roster.settings && roster.settings.owners) || roster.owners || conf.owners || conf.owner || '';
  admins = String(owners).split(/[^\d]+/).filter((s) => s.length >= 5);
  if (!admins.length) {
    const me = (conf.persona && conf.persona.ownerQq) || '';
    admins = String(me).split(/[^\d]+/).filter((s) => s.length >= 5);
  }
  if (!admins.length) return null;
  const http = (conf.snowluma && conf.snowluma.httpUrl) || 'http://127.0.0.1:3000';
  return { token, admins, http };
}

async function notify(text) {
  if (cfg.notifyOnRestart === false) return;
  try {
    const t = resolveNotifyTarget();
    if (!t) { say('没找到通知目标（token/机主 QQ），跳过通知'); return; }
    for (const qq of t.admins) {
      try {
        const r = await fetch(`${t.http}/send_private_msg`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ user_id: Number(qq), message: text })
        });
        say(`已通知 ${qq}（HTTP ${r.status}）`);
      } catch (e) { say(`通知 ${qq} 失败：${e && e.message}`); }
    }
  } catch (e) { say('通知流程出错：' + (e && e.message)); }
}

/**
 * 带重试的通知。
 *
 * 为什么必须重试：SnowLuma（OneBot）是主程序**拉起的子进程** —— 主程序崩溃时它一起没了，
 * 所以崩溃当下那个 HTTP 请求必然失败（实测：fetch failed）。等主程序把 SnowLuma 重新带起来
 * 之后再发，才发得出去。
 */
async function notifyWithRetry(text, tries = 12, gapMs = 10000) {
  if (cfg.notifyOnRestart === false) return;
  for (let i = 0; i < tries; i++) {
    const t = resolveNotifyTarget();
    if (t) {
      try {
        const r = await fetch(`${t.http}/get_login_info`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' },
          body: '{}'
        });
        if (r.ok) { await notify(text); return; }
      } catch { /* OneBot 还没起来，等下一轮 */ }
    }
    await sleep(gapMs);
  }
  say('通知重试次数用尽（OneBot 一直没回来）');
}

// ── 重启预算（防崩溃循环）──────────────────────────────────────────────
function loadState() {
  const j = readJson(cfg.stateFile);
  if (!j) return { updatedAt: 0, gaps: {}, restarts: [] };
  return { updatedAt: j.updatedAt || 0, gaps: j.gaps || {}, restarts: Array.isArray(j.restarts) ? j.restarts : [] };
}

function recentRestarts(state) {
  const win = (Number(cfg.restartWindowHours) || 6) * 3600000;
  return state.restarts.filter((t) => Date.now() - Number(t) < win);
}

// ── 主循环 ───────────────────────────────────────────────────────────────
(async () => {
  say(`看门狗启动（PID ${MY_PID}）→ 盯着主程序 PID ${cfg.appPid}，每 ${Math.round((cfg.intervalMs || 15000) / 1000)} 秒看一次`);
  const interval = Number(cfg.intervalMs) || 15000;

  for (;;) {
    await sleep(interval);

    // 1) 插件还在吗？（心跳是插件每分钟写的；过期 = 被关掉/删掉了）
    try {
      const mt = fs.statSync(cfg.heartbeatFile).mtimeMs;
      if (Date.now() - mt > (Number(cfg.heartbeatTimeoutMs) || 900000)) {
        say('插件心跳过期（插件已关闭或移除）→ 看门狗退出');
        process.exit(0);
      }
    } catch {
      say('心跳文件不存在 → 看门狗退出');
      process.exit(0);
    }

    // 2) 主程序还在吗？用**锁文件里的 PID** 判定（比记 pid 更准：主程序重启后 PID 会变）
    const lockPid = readLockPid(cfg.lockFile);
    if (lockPid && alive(lockPid)) continue;

    // 3) 主程序没了：区分正常关闭 / 异常退出
    if (!fs.existsSync(cfg.lockFile)) {
      say('主程序已正常关闭（锁已释放）→ 看门狗退出，不重启');
      process.exit(0);
    }

    // 异常退出（锁里留着已死进程的 PID）
    const state = loadState();
    const used = recentRestarts(state);
    const max = Math.max(1, Number(cfg.maxRestarts) || 2);
    if (used.length >= max) {
      say(`时间窗内已自动重启 ${used.length} 次（上限 ${max}）→ 不再重启，避免崩溃循环`);
      await notify(`QQ Agent 反复异常退出（${cfg.restartWindowHours} 小时内已重启 ${used.length} 次），看门狗已停止自动重启。\n需要看一下日志：${path.join(path.dirname(cfg.stateFile), 'logs')}`);
      process.exit(0);
    }

    // 清掉陈旧锁：不清的话，若那个 PID 恰好被别的进程复用，主程序会误判"已有实例"而拒绝启动
    try { fs.unlinkSync(cfg.lockFile); } catch { /* 忽略 */ }

    say('检测到异常退出 → 正在拉起主程序');
    try {
      const env = Object.assign({}, process.env);
      delete env.ELECTRON_RUN_AS_NODE;   // 不清掉它，Electron 会以"node 模式"跑、秒退无窗口
      const child = spawn(cfg.exePath, [], { detached: true, stdio: 'ignore', cwd: cfg.workDir, env });
      child.on('error', (e) => say('拉起出错：' + (e && e.message)));
      child.unref();
      say(`已拉起（PID ${child.pid}）`);
    } catch (e) {
      say('拉起失败：' + (e && e.message));
      await notify('QQ Agent 崩溃了，但自动重启失败：' + (e && e.message));
      process.exit(0);
    }

    state.restarts = used.concat([Date.now()]);
    try { fs.writeFileSync(cfg.stateFile, JSON.stringify(Object.assign({}, state, { updatedAt: Date.now() })), 'utf8'); } catch { /* 忽略 */ }
    await notifyWithRetry('QQ Agent 疑似异常退出（崩溃或被强杀），看门狗已自动帮你重新启动 —— 请留意它有没有恢复正常。');

    // 等它起来，再继续盯
    await sleep(25000);
    const newPid = readLockPid(cfg.lockFile);
    say(newPid && alive(newPid) ? `主程序已恢复（PID ${newPid}）` : '主程序似乎没起来（下一轮继续观察）');
  }
})();
