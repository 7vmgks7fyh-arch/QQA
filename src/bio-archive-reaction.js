import { enabledCharacters, characterName, characterModel } from './characters.js';
import { chatCompletion, resolveApiKey } from './llm.js';
import { currentProviders } from './providers.js';
import { isBioArchiveLocal } from './bio-archive-emotion.js';

const phases = {
  static: '静态', approach: '准备', motion: '节奏持续', reaction: '短时收缩',
  release: '液体开始流动', settling: '流动减弱，正在回落', rest: '休息',
};
const modes = {
  standard: '普通', crazy: '大幅', hand: '手指', dildo: '假阳具',
  wand: '按摩棒', bullet: '震动弹', roller: '按摩滚轮',
};
const speeds = new Map([[.6, '慢'], [1, '中'], [1.5, '快'], [2.2, '极快']]);

function signalOf(input) {
  if (!input || typeof input.phase !== 'string' || typeof input.mode !== 'string' ||
      !Object.hasOwn(phases, input.phase) || !Object.hasOwn(modes, input.mode) ||
      !speeds.has(input.speed) || !Number.isInteger(input.fill) || input.fill < 0 || input.fill > 100 ||
      !Number.isInteger(input.rounds) || input.rounds < 0 || input.rounds > 99) return null;
  const { phase, mode, speed, fill, rounds } = input;
  return { phase, mode, speed, fill, rounds };
}

// This is a console-only read of the animation snapshot. It has no QQ sender,
// tool access, or conversation history.
export function createBioArchiveReaction({ getConfig, readBody, readLinkedEmotion, complete = chatCompletion, providers = currentProviders }) {
  let running = false;
  return async ({ req, res, json }) => {
    if (!isBioArchiveLocal(req)) return json(res, 403, { error: '角色感知仅支持本机控制台。' });
    const body = await readBody(req, { maxBytes: 2048 });
    const signal = signalOf(body?.state);
    if (!signal || typeof body?.role !== 'string') return json(res, 400, { error: '动画状态无效。' });
    if (running) return json(res, 429, { error: '上一条感知反馈还未结束。' });

    const cfg = getConfig();
    const id = body.role === 'deepseek' ? 'xiaojingyu' : body.role;
    const character = enabledCharacters(cfg).find(item => item.id === id);
    if (!character) return json(res, 404, { error: '这个角色在当前 QQAgent 实例中未启用。' });
    const model = characterModel(character);
    const api = { ...cfg.api };
    if (model?.provider && model.provider !== api.provider) {
      const provider = providers().find(item => item.id === model.provider);
      if (!provider?.baseURL) return json(res, 409, { error: '角色的模型提供商未配置。' });
      Object.assign(api, { provider: provider.id, baseUrl: provider.baseURL, apiKey: provider.apiKey || '' });
    } else {
      api.apiKey = resolveApiKey(cfg);
    }
    if (model) api.model = model.model;
    if (!api.model || !api.baseUrl) return json(res, 409, { error: '请先配置角色模型或主模型。' });

    const name = characterName(character, cfg);
    const persona = character.usesGlobalPersona ? cfg.persona?.roleText : character.roleText;
    const level = signal.fill === 0 ? '无' : signal.fill < 45 ? '低' : signal.fill < 80 ? '中' : '高';
    const emotion = typeof body.linkId === 'string' ? readLinkedEmotion?.(body.role, body.linkId) : undefined;
    const emotionContext = emotion
      ? `当前角色状态（用于调整语气，无需复述数值）：满足 ${emotion.satisfaction}/100，疲惫 ${emotion.fatigue}/100，余韵 ${emotion.afterglow}/100${Number.isFinite(emotion.storage) ? `，档案储存量 ${emotion.storage}/200` : ''}。`
      : '';
    const messages = [{
      role: 'system',
      content: `你是${name}。这是虚构动画的状态回读。用角色的语气简短说明当前模拟体感，用词克制。只依据给定状态，不把模拟当成真实身体或共同经历，不添加情节或邀请。口吻参考只用于理解说话风格。${persona ? '\n角色口吻参考：\n' + persona.slice(0, 1800) : ''}`,
    }, {
      role: 'user',
      content: `当前阶段：${phases[signal.phase]}；模式：${modes[signal.mode]}；节奏：${speeds.get(signal.speed)}；蓄积程度：${level}；已完成轮次：${signal.rounds}。${emotionContext}用一至两句中文反馈。`,
    }];
    running = true;
    try {
      const result = await complete({ messages, overrides: { ...api, timeoutMs: 18000 },
        signal: AbortSignal.timeout(20000), maxTokens: 240, temperature: .45 });
      const reply = typeof result?.message?.content === 'string' ? result.message.content.trim().slice(0, 350) : '';
      if (result?.finishReason === 'content_filter' || /^The request was rejected\b/i.test(reply))
        return json(res, 422, { error: '所选模型拒绝了这次感知反馈。动画和档案仍可使用。' });
      if (!reply) return json(res, 502, { error: '模型没有返回可显示的反馈。' });
      return json(res, 200, { role: body.role, name, model: api.model, reply, state: signal });
    } catch {
      return json(res, 502, { error: '角色模型暂未返回反馈，请检查模型连接后重试。' });
    } finally {
      running = false;
    }
  };
}
