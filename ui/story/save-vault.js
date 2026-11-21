/* Standalone save safety net. Does not write/delete auto, slots, meta or settings.
 * validate(raw) must return a decoded state/object or true, and reject by throwing/false.
 * Storage is synchronous and multi-key writes are NOT transactional: on quota/error a
 * rotation can be partial. No rollback, removeItem, clear, or primary save write occurs.
 */
(function (root) {
  'use strict';
  const VERSION = 1;
  const MAX_SAVE_BYTES = 2 * 1024 * 1024;
  const MAX_OBJECT_BYTES = 128 * 1024;
  const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;
  const INTERVAL_MS = 60000;
  const SNAPSHOT = 'upgrade-snapshot-v1';
  const ROTATION_META = 'auto-backup-meta-v1';
  const SAVE_KEYS = ['auto', 'slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5', 'slot-6'];
  const OBJECT_KEYS = ['meta-full', 'settings'];
  const ALL_KEYS = SAVE_KEYS.concat(OBJECT_KEYS);

  function plain(value) {
    return value !== null && typeof value === 'object' &&
      !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
  }
  // Count UTF-8 bytes without relying on Blob/TextEncoder (also works in a bare VM).
  function bytes(text) {
    let size = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 128) size++;
      else if (code < 2048) size += 2;
      else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length &&
               text.charCodeAt(i + 1) >= 0xDC00 && text.charCodeAt(i + 1) <= 0xDFFF) { size += 4; i++; }
      else size += 3;
    }
    return size;
  }
  function context(storage, prefix, validate) {
    return storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function' &&
      typeof prefix === 'string' && prefix.length > 0 && prefix.length <= 200 && typeof validate === 'function';
  }
  function save(raw, validate) {
    try {
      if (typeof raw !== 'string' || raw.length > MAX_SAVE_BYTES || bytes(raw) > MAX_SAVE_BYTES) return null;
      const decoded = validate(raw);
      if (decoded !== true && (!decoded || typeof decoded !== 'object' || Array.isArray(decoded))) return null;
      const envelope = JSON.parse(raw);
      if (!plain(envelope)) return null;
      const state = decoded === true ? envelope.state : (plain(decoded.state) ? decoded.state : decoded);
      return { raw, state, savedAt: Number.isFinite(Date.parse(envelope.savedAt)) ? Date.parse(envelope.savedAt) : 0 };
    } catch (_) { return null; }
  }
  function objectRaw(raw) {
    try {
      return typeof raw === 'string' && raw.length <= MAX_OBJECT_BYTES && bytes(raw) <= MAX_OBJECT_BYTES && plain(JSON.parse(raw));
    } catch (_) { return false; }
  }
  function samePosition(a, b) {
    return plain(a.state) && plain(b.state) &&
      a.state.nodeId !== undefined && b.state.nodeId !== undefined &&
      Array.isArray(a.state.history) && Array.isArray(b.state.history) &&
      String(a.state.nodeId) === String(b.state.nodeId) && JSON.stringify(a.state.history) === JSON.stringify(b.state.history);
  }
  function snapshotValid(raw, validate) {
    try {
      if (raw.length > MAX_SNAPSHOT_BYTES || bytes(raw) > MAX_SNAPSHOT_BYTES) return false;
      const value = JSON.parse(raw);
      if (!plain(value) || value.version !== VERSION || !Number.isFinite(value.createdAt) || !plain(value.entries)) return false;
      const keys = Object.keys(value.entries);
      return keys.length > 0 && keys.length <= ALL_KEYS.length && keys.every(key =>
        SAVE_KEYS.includes(key) ? Boolean(save(value.entries[key], validate)) :
          OBJECT_KEYS.includes(key) && objectRaw(value.entries[key]));
    } catch (_) { return false; }
  }
  function failed(reason) { return { ok: false, reason }; }

  /** protect(storage, prefix, validate) -> {ok, created?, key?, reason?}
   * Call after the chapter graph exists, BEFORE migration/initialization writes.
   * One immutable v1 snapshot per prefix; never replaces even a damaged snapshot.
   * All currently valid entries fit, or no snapshot is written (never silently truncate).
   */
  function protect(storage, prefix, validate) {
    try {
      if (!context(storage, prefix, validate)) return failed('invalid-arguments');
      const key = prefix + SNAPSHOT;
      const existing = storage.getItem(key);
      if (existing !== null) return { ok: snapshotValid(existing, validate), created: false, key, reason: 'snapshot-exists' };
      const entries = {};
      let sourceBytes = 0;
      for (const name of ALL_KEYS) {
        const raw = storage.getItem(prefix + name);
        if (SAVE_KEYS.includes(name) ? Boolean(save(raw, validate)) : objectRaw(raw)) {
          sourceBytes += bytes(raw);
          if (sourceBytes > MAX_SNAPSHOT_BYTES) return failed('snapshot-too-large');
          entries[name] = raw;
        }
      }
      if (Object.keys(entries).length === 0) return { ok: true, created: false, key, reason: 'no-valid-data' };
      const raw = JSON.stringify({ version: VERSION, createdAt: Date.now(), entries });
      if (bytes(raw) > MAX_SNAPSHOT_BYTES) return failed('snapshot-too-large');
      storage.setItem(key, raw);
      return { ok: true, created: true, key };
    } catch (_) { return failed('storage-error'); }
  }

  /** rotate(storage, prefix, incomingAutoRaw, validate) -> {ok, rotated?, reason?}
   * Call immediately BEFORE attempting the engine's auto setItem. Always attempt
   * that primary write regardless of this result. The valid OLD auto is backed up.
   * The timestamp is reserved first: failed/partial rotations can delay retry, but
   * never permit two rotations within 60s, including after a reload. Corrupt timing
   * metadata is preserved and disables rotation rather than bypassing the limit.
   */
  function rotate(storage, prefix, raw, validate) {
    try {
      if (!context(storage, prefix, validate)) return failed('invalid-arguments');
      const incoming = save(raw, validate);
      if (!incoming) return failed('invalid-new-auto');
      const old = save(storage.getItem(prefix + 'auto'), validate);
      if (!old) return { ok: true, rotated: false, reason: 'no-valid-old-auto' };
      if (samePosition(old, incoming)) return { ok: true, rotated: false, reason: 'unchanged-position' };
      const metadata = storage.getItem(prefix + ROTATION_META);
      const now = Date.now();
      if (!Number.isFinite(now)) return failed('invalid-clock');
      if (metadata !== null) {
        let timing;
        try { timing = JSON.parse(metadata); } catch (_) { return failed('invalid-rotation-meta'); }
        if (!plain(timing) || timing.version !== VERSION || !Number.isFinite(timing.rotatedAt) || timing.rotatedAt < 0) return failed('invalid-rotation-meta');
        if (now - timing.rotatedAt < INTERVAL_MS) return { ok: true, rotated: false, reason: 'throttled' };
      }
      const backups = [1, 2, 3].map(n => save(storage.getItem(prefix + 'auto-backup-' + n), validate));
      if (backups[0] && samePosition(backups[0], old)) return { ok: true, rotated: false, reason: 'already-backed-up' };
      // Read/validate all sources before any write; never shift corrupt backup data.
      storage.setItem(prefix + ROTATION_META, JSON.stringify({ version: VERSION, rotatedAt: now }));
      if (backups[1]) storage.setItem(prefix + 'auto-backup-3', backups[1].raw);
      if (backups[0]) storage.setItem(prefix + 'auto-backup-2', backups[0].raw);
      storage.setItem(prefix + 'auto-backup-1', old.raw);
      return { ok: true, rotated: true };
    } catch (_) { return failed('storage-error'); }
  }

  /** recover(storage, prefix, validate) -> string|null
   * Read-only: newest verified savedAt among auto and three backups; auto wins a
   * timestamp tie, then lower backup index. Each failed read is isolated.
   */
  function recover(storage, prefix, validate) {
    try {
      if (!context(storage, prefix, validate)) return null;
      let newest = null;
      for (const name of ['auto', 'auto-backup-1', 'auto-backup-2', 'auto-backup-3']) {
        let candidate;
        try { candidate = save(storage.getItem(prefix + name), validate); } catch (_) { continue; }
        if (candidate && (!newest || candidate.savedAt > newest.savedAt)) newest = candidate;
      }
      return newest ? newest.raw : null;
    } catch (_) { return null; }
  }

  root.StorySaveVault = Object.freeze({
    version: VERSION, protect, rotate, recover,
    limits: Object.freeze({ saveBytes: MAX_SAVE_BYTES, objectBytes: MAX_OBJECT_BYTES, snapshotBytes: MAX_SNAPSHOT_BYTES, backups: 3, intervalMs: INTERVAL_MS }),
    keys: Object.freeze({ snapshot: SNAPSHOT, rotationMeta: ROTATION_META })
  });
})(window);
