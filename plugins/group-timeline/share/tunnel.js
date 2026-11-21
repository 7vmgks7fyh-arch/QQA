// plugins/group-timeline/share/tunnel.js
// ─────────────────────────────────────────────────────────────────────────────
// 把本机回环上的分享服务映射到公网。按可用性依次尝试：
//
//   ① cloudflared（Cloudflare 官方隧道，用户点名要的那条）
//      · 机器上没装 → 自动从 GitHub Releases 下到数据目录（约 53MB，一次即可）
//      · 免账号：`cloudflared tunnel --url http://127.0.0.1:PORT` 会给一个
//        `https://xxx.trycloudflare.com` 的临时域名（每次重启会变）
//      · 想固定域名：先在控制台登录并建命名隧道，把令牌填进设置即可（可选）
//   ② SSH 隧道（零安装兜底）：localhost.run / serveo.net
//      · 只用系统自带的 ssh.exe，不给机器塞二进制
//      · 域名同样是临时的
//
// 共同点：只把**回环端口**交出去，本机服务不直接监听公网。
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const DOWNLOAD_URL = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
const DOWNLOAD_TIMEOUT_MS = 300000;

function candidates(binDir) {
  const list = [];
  if (binDir) list.push(path.join(binDir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'));
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  if (process.platform === 'win32') {
    list.push(
      path.join(pf, 'cloudflared', 'cloudflared.exe'),
      path.join(pf86, 'cloudflared', 'cloudflared.exe'),
      local ? path.join(local, 'cloudflared', 'cloudflared.exe') : ''
    );
  } else {
    list.push('/usr/local/bin/cloudflared', '/usr/bin/cloudflared', '/opt/homebrew/bin/cloudflared');
  }
  return list.filter(Boolean);
}

/** 找 cloudflared；返回路径或 null。 */
export function findCloudflared({ binDir = '' } = {}) {
  for (const p of candidates(binDir)) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > 1024 * 1024) return p;
    } catch { /* 试下一个 */ }
  }
  return null;
}

/** 下载 cloudflared 到 binDir（只在找不到时用）。 */
export async function downloadCloudflared(binDir, { log = () => {}, url = DOWNLOAD_URL } = {}) {
  await fsp.mkdir(binDir, { recursive: true });
  const target = path.join(binDir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  const tmp = `${target}.part`;
  log(`正在下载 cloudflared（约 53MB，仅首次）…`);
  const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`下载失败：HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  await fsp.rename(tmp, target);
  if (process.platform !== 'win32') { try { await fsp.chmod(target, 0o755); } catch { /* 忽略 */ } }
  const size = fs.statSync(target).size;
  if (size < 1024 * 1024) throw new Error(`下载的文件太小（${size} 字节），可能不是有效程序`);
  log(`cloudflared 已就绪：${target}（${(size / 1048576).toFixed(0)}MB）`);
  return target;
}

/**
 * 从进程输出里抠出**本次隧道**的公网地址。
 *
 * ⚠️ 不能随便匹配「任意子域」：localhost.run 在连接横幅里会广告自己的
 *    `admin.localhost.run`，之前就是被它抢先匹配、把隧道地址认成了它。
 *    这里只认各家真正分配给你的主机名形态：
 *      · Cloudflare 临时隧道：xxxx.trycloudflare.com
 *      · localhost.run 分配：  <十六进制>.lhr.life
 *      · serveo 分配：         <名字>.serveo.net（排除 serveo.net 本身与 www）
 */
export function parsePublicUrl(text) {
  const s = String(text || '');
  let m = /(https:\/\/[a-z0-9][a-z0-9-]*\.trycloudflare\.com)/i.exec(s);
  if (m) return m[1];
  m = /(https:\/\/[a-z0-9]{6,}\.lhr\.life)/i.exec(s);
  if (m) return m[1];
  m = /(https:\/\/[a-z0-9][a-z0-9-]*\.localhost\.run)/i.exec(s);
  if (m && !/^https:\/\/(www|admin)\./i.test(m[1])) return m[1];
  // serveo 要**更严**：它连上时会把 console.serveo.net 这类自家地址也打出来，
  // 宽泛匹配会把它当成隧道地址（实测踩过：公网地址被认成 console.serveo.net）。
  // 这里只认带子域的分配地址，且排除它的 console/admin/www。
  m = /(https:\/\/[a-z0-9][a-z0-9-]{2,}\.serveo\.net)/i.exec(s);
  if (m && !/^https:\/\/(www|admin|console)\./i.test(m[1])) return m[1];
  return '';
}

/**
 * 免密钥 SSH 隧道服务（按"实测能连上"的顺序排）。
 *
 * 这些免费服务会各自变卦：localhost.run 曾有一段时间只收 publickey，直接
 * `Permission denied`；serveo 有时只回控制台地址而不是隧道地址；pinggy 实测
 * 超时（就先不放了，免得白等 45 秒）。所以按顺序试，谁通用谁。
 *
 * 想固定用某一家，把设置里的 `shareSshHost` 写成它的域名即可。
 * 实测（2026-09-28）：localhost.run ✅、serveo ⚠️（常只给控制台地址）。
 */
export const SSH_HOSTS = [
  'localhost.run',
  'serveo.net'
];

/** 按主机名拼出 ssh 参数（各家用户名/端口写法不同）。 */
export function sshHostSpec(host, port) {
  const h = String(host || '').trim();
  if (!h) return null;
  const base = ['-o', 'StrictHostKeyChecking=no', '-o', 'ServerAliveInterval=30', '-o', 'ExitOnForwardFailure=yes'];
  if (h.includes('serveo')) {
    return { args: [...base, '-R', `80:127.0.0.1:${port}`, 'serveo.net'] };
  }
  // localhost.run 这类：nokey@ 用户名
  return { args: [...base, '-R', `80:127.0.0.1:${port}`, `nokey@${h}`] };
}

/**
 * 把 cloudflared 的输出翻译成人话（尤其是免账号隧道的限流）。
 *
 * Cloudflare 对「匿名快速隧道」有速率限制，短时间内反复建会直接返回
 * `quick tunnel provisioning failed with status 429` 然后退出。用户看到的
 * 只是一行"进程退出（code=1）"，完全不知道怎么修 —— 这里点明并给出建议。
 */
export function explainTunnelError(text) {
  const s = String(text || '');
  if (/status 429|429 Too Many Requests|rate limit/i.test(s)) {
    return 'Cloudflare 限流了（429）：短时间建了太多次临时隧道。'
      + '等十几分钟再试，或把设置里的「隧道方式」改成 ssh（零安装、立刻可用，域名是 *.lhr.life）';
  }
  if (/no such host|dial tcp.*lookup|Temporary failure in name resolution/i.test(s)) {
    return '解析不了 Cloudflare 的地址：本机 DNS 或网络受限';
  }
  if (/context deadline exceeded|timeout/i.test(s)) {
    return '连接 Cloudflare 超时：网络慢或被防火墙拦了';
  }
  return '';
}

/**
 * 启动一条隧道。
 *
 * @param {object} o
 * @param {number} o.port            本机回环端口
 * @param {string} [o.provider]      'cloudflared' | 'ssh' | 'auto'
 * @param {string} [o.binDir]        cloudflared 存放目录（找不到时下到这里）
 * @param {string} [o.binary]        指定 cloudflared 路径
 * @param {boolean} [o.allowDownload] 允许自动下载（默认 true）
 * @param {string} [o.sshHost]       SSH 隧道服务，默认 localhost.run
 * @param {number} [o.timeoutMs]     单条隧道等待公网地址的上限
 * @param {boolean} [o.fallback]     首选方式失败后是否自动换另一种（默认 true）
 * @param {(m:string)=>void} [o.log]
 * @returns {Promise<{ok:true, url:string, provider:string, child:import('node:child_process').ChildProcess} | {ok:false, error:string, tries:string[], hint:string}>}
 */
export async function startTunnel({
  port, provider = 'auto', binDir = '', binary = '', allowDownload = true,
  sshHost = 'localhost.run', timeoutMs = 90000, fallback = true, log = () => {}
}) {
  const tries = [];
  const wantCfd = provider === 'auto' || provider === 'cloudflared';
  const wantSsh = provider === 'auto' || provider === 'ssh';

  // ① cloudflared（用户点名的 Cloudflare 路线）
  if (wantCfd) {
    let exe = binary && fs.existsSync(binary) ? binary : findCloudflared({ binDir });
    if (!exe && allowDownload) {
      try {
        exe = await downloadCloudflared(binDir, { log });
      } catch (error) {
        tries.push(`cloudflared 下载失败：${error?.message ?? error}`);
      }
    } else if (!exe) {
      tries.push('cloudflared 不存在（且未允许自动下载）');
    }
    if (exe) {
      const started = await runAndWait({
        cmd: exe,
        args: ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`],
        timeoutMs,
        log,
        label: 'cloudflared'
      });
      if (started.ok) return { ...started, provider: 'cloudflared' };
      const hint = explainTunnelError(started.detail || started.error);
      tries.push(`cloudflared：${hint || started.error}`);
      // auto 模式下：Cloudflare 被限流就别干等，直接换 SSH 隧道
      if (!(fallback && provider === 'auto' && wantSsh)) {
        return { ok: false, error: tries.join('；'), tries, hint };
      }
      log('Cloudflare 这条路暂时走不通，改用 SSH 隧道试试…');
    }
  }

  // ② SSH 隧道（零安装兜底）
  //    多个服务轮着试：这些免费服务会各自限流/停用免密钥登录
  //    （localhost.run 就曾在某天开始只收 publickey，直接 Permission denied），
  //    只挂一家迟早会遇到"全都不可用"。
  if (wantSsh) {
    const hosts = sshHost ? [sshHost] : SSH_HOSTS;
    for (const host of hosts) {
      const spec = sshHostSpec(host, port);
      if (!spec) continue;
      const r = await runAndWait({ cmd: 'ssh', args: spec.args, timeoutMs, log, label: `ssh(${host})` });
      if (r.ok) return { ...r, provider: `ssh:${host}` };
      tries.push(`ssh(${host})：${r.error}`);
      if (r.detail && /Permission denied/i.test(r.detail)) {
        // 这家不接受免密钥了，明确记一笔，别让用户以为是网络问题
        log(`ssh(${host}) 不接受免密钥登录（Permission denied），换下一家…`);
      }
    }
  }

  const hint = explainTunnelError(tries.join(' '));
  return { ok: false, error: tries.join('；') || '没有可用的隧道方式', tries, hint };
}

/** 起一个进程并从输出里等公网地址；等到就返回（进程保持运行）。 */
function runAndWait({ cmd, args, timeoutMs, log, label }) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      resolve({ ok: false, error: `启动失败：${error?.message ?? error}` });
      return;
    }

    let buf = '';
    let settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!r.ok) { try { child.kill(); } catch { /* 忽略 */ } }
      resolve(r);
    };
    const onData = (chunk) => {
      if (settled) return;                 // 已经拿到地址就别再重复解析（否则日志会刷屏）
      buf += chunk.toString();
      if (buf.length > 65536) buf = buf.slice(-32768);
      const url = parsePublicUrl(buf);
      if (url) {
        log(`${label} 已连上：${url}`);
        finish({ ok: true, url, child });
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', (error) => {
      if (error?.code === 'ENOENT') finish({ ok: false, error: `找不到 ${cmd}` });
      else finish({ ok: false, error: String(error?.message ?? error) });
    });
    child.on('exit', (code) => {
      const tail = buf.trim().split('\n').slice(-4).join(' | ').slice(0, 400);
      // detail 给上层做人话翻译（例如 429 限流）
      finish({ ok: false, error: `进程退出（code=${code}）${code === 0 ? '' : `：${tail}`}`, detail: buf });
    });

    const timer = setTimeout(() => {
      const tail = buf.trim().split('\n').slice(-3).join(' | ').slice(0, 300);
      finish({ ok: false, error: `等待公网地址超时（${Math.round(timeoutMs / 1000)}s）${tail ? `：${tail}` : ''}`, detail: buf });
    }, timeoutMs);
    timer.unref?.();
  });
}

/** 本机有没有可用的 SSH（SSH 隧道兜底要用）。 */
export function hasSsh() {
  if (process.platform !== 'win32') return fs.existsSync('/usr/bin/ssh') || fs.existsSync('/usr/local/bin/ssh');
  const p = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
  return fs.existsSync(p);
}

export const CLOUDFLARED_DOWNLOAD_URL = DOWNLOAD_URL;
export const TUNNEL_TMP = path.join(os.tmpdir(), 'gt-tunnel');
