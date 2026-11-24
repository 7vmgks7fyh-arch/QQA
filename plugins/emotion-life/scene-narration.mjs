export const NARRATION_ACTIONS = ['start', 'continue', 'pause', 'stop', 'finish'];

export const NARRATION_STYLE = '接着写角色当下这一小段：先挑一个有依据的动作、节奏或姿势变化，再写它怎样牵动呼吸、视线或用力，最后落到她具体在意什么、犹豫什么或想说却没说什么。已有身体反应按记录写；没有变化时，从相同情境换一个观察角度。不重复上一段，不替对方做事，不补地点、速度、活动部位、完成或收尾。';

export function renderNarration(raw, mouthLimited, checkText) {
  if (typeof raw !== 'string') return '';
  let text;
  try { text = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')).text; } catch { return ''; }
  if (typeof text !== 'string') return '';
  text = text.trim();
  if (!text || text.length > 400 || !checkText(text)) return '';
  return mouthLimited ? `（心想：${text}）` : text;
}

// Process-local by design: neither a reload nor a restart can replay queued prose.
export function createSceneNarration({ now = Date.now, clock = setTimeout, cancel = clearTimeout,
  intervalMs = 30_000, idleMs = 10 * 60_000, revision, available, inspect, compose, deliver, onSent } = {}) {
  let current = null;
  let scheduled = null;
  let inFlight = null;
  const seen = new Map();

  function cancelWork() {
    if (scheduled !== null) cancel(scheduled);
    scheduled = null;
    inFlight?.abort();
    inFlight = null;
  }

  function reset() {
    cancelWork();
    current = null;
    seen.clear();
  }

  function get(key) {
    if (current?.key !== key) return null;
    if (current.status === 'running' && now() >= current.until) pause(current);
    return current;
  }

  function pause(scene) {
    if (current !== scene) return;
    cancelWork();
    current = { ...scene, status: 'paused' };
  }

  function interrupt(key, stamp) {
    if (current?.key === key && current.status === 'running' && current.stamp !== stamp) {
      cancelWork();
      current = { ...current, status: 'pending' };
    }
  }

  function choose(turn, action, focus = '') {
    if (!turn?.key || !turn.id || !NARRATION_ACTIONS.includes(action) || revision(turn.key) !== turn.stamp) return false;
    const receipt = `${turn.key}:${turn.id}`;
    const previous = seen.get(receipt);
    if (previous === 'finish' || previous === 'stop') return previous === action;
    if (previous && !['finish', 'stop', 'pause'].includes(action)) return previous === action;
    const existing = get(turn.key);
    if (action === 'continue' && !existing) return false;
    seen.set(receipt, action);
    if (seen.size > 96) seen.delete(seen.keys().next().value);
    turn.action = action;
    turn.focus = focus;
    if (action === 'stop' || action === 'finish') {
      if (existing) resetScene();
    } else if (action === 'pause') {
      if (existing) pause(existing);
    }
    return true;
  }

  function resetScene() {
    cancelWork();
    current = null;
  }

  function settle(turn, reply, sceneEnabled) {
    if (!turn || revision(turn.key) !== turn.stamp || turn.settled) return;
    turn.settled = true;
    const existing = get(turn.key);
    if (!turn.action && existing?.status === 'running' && existing.stamp === turn.stamp) return;
    // 新消息只是把续写挂起（pending）。本轮没有人选 pause/stop/finish、而回复后的
    // 状态补记已经看过这一轮（syncChecked）时，按原场景继续，不再整段清零。
    if (!turn.action && turn.syncChecked && existing?.status === 'pending') turn.action = 'continue';
    if (!sceneEnabled || !reply || !['start', 'continue'].includes(turn.action)) {
      if (existing && existing.status !== 'paused') resetScene();
      return;
    }
    cancelWork();
    current = {
      key: turn.key, stamp: turn.stamp, transport: turn.transport,
      userText: turn.text, focus: turn.focus || (turn.action === 'continue' ? existing?.focus : '') || '',
      history: [...(turn.action === 'continue' ? existing?.history ?? [] : []), reply].slice(-4),
      status: 'running', until: now() + idleMs,
    };
    schedule(current);
  }

  function schedule(scene) {
    if (current !== scene || scene.status !== 'running') return;
    scheduled = clock(() => {
      scheduled = null;
      void advance(scene).catch(() => pause(scene));
    }, Math.max(0, Math.min(intervalMs, scene.until - now())));
    scheduled?.unref?.();
  }

  async function advance(scene) {
    const valid = () => current === scene && scene.status === 'running' &&
      revision(scene.key) === scene.stamp && now() < scene.until;
    if (!valid()) {
      if (current === scene) pause(scene);
      return;
    }
    const snapshot = inspect(scene);
    if (!snapshot) { pause(scene); return; }
    if (!available(scene)) { schedule(scene); return; }
    const controller = new AbortController();
    inFlight = controller;
    const deadline = clock(() => controller.abort(), Math.max(0, Math.min(45_000, scene.until - now())));
    deadline?.unref?.();
    const canSend = () => valid() && !controller.signal.aborted && snapshot.isCurrent();
    try {
      const draft = await compose(scene, snapshot, controller.signal);
      if (!canSend() || !available(scene)) {
        if (valid() && !controller.signal.aborted && inspect(scene)) schedule(scene);
        else if (current === scene) pause(scene);
        return;
      }
      const normalize = t => String(t).replace(/[\p{P}\p{Z}\s]/gu, '');
      const candidate = normalize(draft || '');
      if (!candidate || scene.history.some(t => normalize(t) === candidate)) {
        pause(scene);
        return;
      }
      // The transport rechecks validity after queueing and after the typing delay.
      const sent = await deliver(scene, draft, canSend);
      if (!valid()) return;
      if (!sent) {
        pause(scene);
        return;
      }
      scene.history = [...scene.history, draft].slice(-4);
      onSent?.(scene, draft);
      schedule(scene);
    } catch {
      if (current === scene) pause(scene);
    } finally {
      cancel(deadline);
      if (inFlight === controller) inFlight = null;
    }
  }

  return { get, choose, interrupt, settle, reset };
}
