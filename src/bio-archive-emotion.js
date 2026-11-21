import { randomUUID } from 'node:crypto';
import { characterName, resolveCharacter } from './characters.js';

export const isBioArchiveLocal = req =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

const maxRounds = 3;
const linkLifetime = 2 * 60 * 60 * 1000;
const reject = (status, error) => ({ status, error });
const expired = () => reject(409, '情绪联动已失效，请重新开启。');

// Bind the link to the actual owner conversation and its duty character on the
// server. The browser supplies neither a chat key nor an emotion delta.
export function createBioArchiveEmotion({ getConfig, readBody, skillManager, emit }) {
  const links = new Map();

  function targetFor(role) {
    const provider = skillManager.getCapabilityProviders('emotion.bio-archive')
      .find(p => p.skillId === 'emotion-life')?.fn;
    if (!provider) return reject(409, '请先启用「情绪与生活状态」插件。');
    const { chatKey, error } = provider();
    if (error) return reject(409, error);
    const cfg = getConfig();
    const { character } = resolveCharacter({ chatKey, cfg });
    const id = role === 'deepseek' ? 'xiaojingyu' : role;
    if (!character || character.id !== id) {
      const name = character ? characterName(character, cfg) : '未配置';
      return reject(409, `本实例主人私聊的值班角色是「${name}」。请切换到该角色，或使用所选角色对应的实例。`);
    }
    return { provider, chatKey, id };
  }

  const linked = (target, linkId) => {
    const link = links.get(linkId);
    return link && link.expires > Date.now() && link.chatKey === target.chatKey &&
      link.id === target.id ? link : null;
  };

  function readLinkedEmotion(role, linkId) {
    const target = targetFor(role);
    if (target.error || !linked(target, linkId)) return undefined;
    return target.provider({ chatKey: target.chatKey }).values;
  }

  async function handler({ req, res, json }) {
    if (!isBioArchiveLocal(req)) return json(res, 403, { error: '情绪联动仅支持本机控制台。' });
    const body = await readBody(req, { maxBytes: 1024 });
    if (typeof body?.role !== 'string' || !['start', 'complete'].includes(body.action))
      return json(res, 400, { error: '情绪联动请求无效。' });
    const target = targetFor(body.role);
    if (target.error) return json(res, target.status, { error: target.error });

    const reply = result => result.error
      ? json(res, result.status || 409, { error: result.error })
      : json(res, 200, result);
    const { provider, chatKey, id } = target;

    if (body.action === 'start') {
      const snapshot = provider({ chatKey });
      if (snapshot.error) return reply(snapshot);
      const now = Date.now();
      for (const [key, link] of links) if (link.expires <= now) links.delete(key);
      if (links.size >= 100) links.delete(links.keys().next().value);
      const linkId = randomUUID();
      links.set(linkId, { id, chatKey, rounds: 0, expires: now + linkLifetime });
      return reply({ linkId, maxRounds, values: snapshot.values, rounds: 0 });
    }

    const { linkId, round } = body;
    if (typeof linkId !== 'string' || !Number.isInteger(round) || round < 1 || round > maxRounds)
      return json(res, 400, { error: '动画轮次无效。' });
    const link = linked(target, linkId);
    if (!link) return reply(expired());
    if (round > link.rounds + 1)
      return json(res, 409, { error: '动画轮次没有按顺序到达。' });
    if (round <= link.rounds) {
      const snapshot = provider({ chatKey });
      if (snapshot.error) return reply(snapshot);
      return reply({ values: snapshot.values, rounds: link.rounds, duplicate: true });
    }
    const result = provider({ chatKey, eventId: `bio-archive:${linkId}:${round}` });
    if (result.error) return reply(result);
    link.rounds = round;
    emit('emotion-statechange', {});
    return reply({ values: result.values, rounds: round, duplicate: result.duplicate });
  }

  // 子宫档案记录：GET 读取，POST {role, op:'set'|'import', patch?, legacy?} 写入。
  // 只对「本实例主人私聊的值班角色」生效；其它角色返回 409，页面退回本地档案。
  function wombTarget(role) {
    const target = targetFor(role);
    if (target.error) return target;
    const womb = skillManager.getCapabilityProviders('emotion.womb')
      .find(p => p.skillId === 'emotion-life')?.fn;
    if (!womb) return reject(409, '情绪插件版本过旧，暂不支持子宫档案联动。');
    return { ...target, womb };
  }

  async function recordHandler({ req, res, json, url }) {
    if (!isBioArchiveLocal(req)) return json(res, 403, { error: '子宫档案仅支持本机控制台。' });
    const send = result => result.error
      ? json(res, result.status || 409, { error: result.error })
      : json(res, 200, result);
    if (req.method === 'GET') {
      const role = String(url?.searchParams?.get('role') || new URL(req.url, 'http://x').searchParams.get('role') || '');
      const target = wombTarget(role);
      if (target.error) return send(target);
      return send(target.womb({ chatKey: target.chatKey, op: 'get' }));
    }
    const body = await readBody(req, { maxBytes: 64 * 1024 });
    if (typeof body?.role !== 'string' || !['set', 'import'].includes(body.op))
      return json(res, 400, { error: '档案请求无效。' });
    const target = wombTarget(body.role);
    if (target.error) return send(target);
    const p = body.patch && typeof body.patch === 'object' ? body.patch : {};
    const patch = {
      storage: Number.isFinite(p.storage) ? p.storage : undefined,
      desire: Number.isFinite(p.desire) ? p.desire : undefined,
      rate: Number.isFinite(p.rate) ? p.rate : undefined,
      absorb: typeof p.absorb === 'boolean' ? p.absorb : undefined,
      event: typeof p.event === 'string' ? p.event : undefined,
    };
    const result = target.womb({ chatKey: target.chatKey, op: body.op, patch, legacy: body.legacy });
    if (!result.error && body.op === 'set') emit('emotion-statechange', {});
    return send(result);
  }

  // 动画口令：GET ?role=&after=N 取新口令；POST {role, command:{action,speed?,mode?}} 控制台按钮发口令
  async function liveHandler({ req, res, json, url }) {
    if (!isBioArchiveLocal(req)) return json(res, 403, { error: '动画控制仅支持本机控制台。' });
    const send = result => result.error
      ? json(res, result.status || 409, { error: result.error })
      : json(res, 200, result);
    if (req.method === 'GET') {
      const q = url?.searchParams || new URL(req.url, 'http://x').searchParams;
      const target = wombTarget(String(q.get('role') || ''));
      if (target.error) return send(target);
      return send(target.womb({ chatKey: target.chatKey, op: 'live', after: Number(q.get('after')) || 0 }));
    }
    const body = await readBody(req, { maxBytes: 1024 });
    const c = body?.command;
    if (typeof body?.role !== 'string' || !c || !['insert', 'speed', 'mode', 'cum', 'stop'].includes(c.action))
      return json(res, 400, { error: '动画口令无效。' });
    const target = wombTarget(body.role);
    if (target.error) return send(target);
    const result = target.womb({ chatKey: target.chatKey, op: 'command',
      command: { action: c.action, speed: Number(c.speed) || undefined, mode: typeof c.mode === 'string' ? c.mode.slice(0, 12) : undefined } });
    if (!result.error) emit('emotion-statechange', {});
    return send(result);
  }

  return { handler, readLinkedEmotion, recordHandler, liveHandler };
}
