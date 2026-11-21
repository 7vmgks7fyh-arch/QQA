// Bound automatic navigation recovery to real main-frame failures only.
// A failed iframe must never navigate/restart the main application.
export function createLoadRecovery({ retry, report = () => {}, setTimer = setTimeout, clearTimer = clearTimeout, maxRetries = 2, delayMs = 2000 }) {
  let timer = null, attempts = 0, disposed = false;
  function clear() { if (timer !== null) clearTimer(timer); timer = null; }
  return {
    failed({ code, isMainFrame }) {
      if (disposed || isMainFrame !== true || code === -3 || timer !== null) return false;
      if (attempts >= maxRetries) { report('exhausted', attempts); return false; }
      attempts++;
      report('scheduled', attempts);
      timer = setTimer(() => { timer = null; if (!disposed) retry(); }, delayMs);
      return true;
    },
    succeeded() { clear(); attempts = 0; },
    dispose() { disposed = true; clear(); },
    inspect() { return { attempts, pending: timer !== null, disposed }; }
  };
}
