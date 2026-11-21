import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('./15-emotion-page.js', import.meta.url), 'utf8');
const fixtures = ['emotion-life', 'inner-world'].map(id => {
  const file = id === 'emotion-life' ? 'skill.json' : 'plugin.json';
  const m = JSON.parse(fs.readFileSync(new URL(`../../plugins/${id}/${file}`, import.meta.url), 'utf8'));
  return { ...m, enabled: true, settings: { ...m.settings } };
});
const requests = [], events = {}, controls = new Map();
let failId = '', getFailure = false;
function node() {
  const classes = new Set();
  return { textContent: '', disabled: false, classList: { toggle(k,v) { v ? classes.add(k) : classes.delete(k); }, contains(k) { return classes.has(k); } }, addEventListener(type, handler) { this[type] = handler; } };
}
const box = {
  innerHTML: '',
  querySelector(selector) { if (!controls.has(selector)) controls.set(selector, node()); return controls.get(selector); },
  querySelectorAll() { return []; },
  addEventListener(name, fn) { events[name] = fn; },
  removeEventListener(name) { delete events[name]; }
};
const window = { confirm: () => true, addEventListener(name, fn) { events[name] = fn; } };
const context = vm.createContext({ window, document: { getElementById: () => box }, state: { skills: [] }, console,
  api: async (url, options) => {
    if (!options) { if (getFailure) throw new Error('offline'); return { skills: structuredClone(fixtures) }; }
    const body = JSON.parse(options.body); requests.push({ url, body });
    const id = decodeURIComponent(url.split('/').pop());
    if (id === failId) throw new Error('simulated failure');
    const m = fixtures.find(m => m.id === id);
    Object.assign(m.settings, body.settings || {});
    if ('enabled' in body) m.enabled = body.enabled;
    return { ok: true, settings: { ...m.settings }, skill: { enabled: m.enabled } };
  }
});
vm.runInContext(source, context);
const page = window.EmotionPage;
const edit = (id, key, value, type = 'text') => events.input({ target: { dataset: { module: id, key }, type, value, checked: value, matches: () => true } });
const click = selector => controls.get(selector).click();
await page.load();
assert.match(box.innerHTML, /情绪与内心世界/);
let count = 0;
for (const m of fixtures) {
  const sourceKeys = Object.keys(m.configSchema);
  for (const key of sourceKeys) {
    assert.ok(box.innerHTML.includes(`emotion-${m.id}-${key}`), `missing ${m.id}.${key}`);
    assert.ok(page.group(m.id, key)); count++;
  }
  const missing = Object.keys(m.settings).filter(key => !Object.hasOwn(m.configSchema, key));
  console.log(`${m.id}: ${sourceKeys.length} schema fields; defaults without schema: ${missing.join(', ') || 'none'}`);
}
assert.equal(page.dirty(), false);
edit('inner-world', 'enabled', false, 'checkbox');
await click('[data-save]');
assert.deepEqual(requests.pop().body, { enabled: false });
assert.equal(page.dirty(), false);
edit('inner-world', 'ownerTitle', '测试称呼');
assert.equal(page.dirty(), true);
await click('[data-save]');
assert.equal(requests.length, 1);
assert.deepEqual(requests[0].body, { settings: { ownerTitle: '测试称呼' } });
assert.equal(page.dirty(), false);
edit('inner-world', 'selfieApiKey', ''); assert.equal(page.dirty(), false);
edit('inner-world', 'dailyCap', '-1', 'number');
await click('[data-save]');
assert.equal(requests.length, 1); assert.match(controls.get('[data-feedback]').textContent, /范围/);
click('[data-discard]');
edit('emotion-life', 'age', '25', 'number'); edit('inner-world', 'ownerTitle', '保留草稿');
failId = 'inner-world'; await click('[data-save]');
assert.equal(page.dirty(), true); assert.match(controls.get('[data-feedback]').textContent, /已保存 1/);
failId = ''; const previous = requests.length; await click('[data-save]');
assert.equal(requests.length, previous + 1); assert.equal(page.dirty(), false);
edit('inner-world', 'ownerTitle', '<script>');
await page.load(); assert.equal(page.dirty(), true);
let prevented = false; events.beforeunload({ preventDefault() { prevented = true; } }); assert.ok(prevented);
window.confirm = () => false; await page.load(true); assert.equal(page.dirty(), true);
window.confirm = () => true; click('[data-discard]'); assert.equal(page.dirty(), false);
getFailure = true; await page.load(true); assert.match(controls.get('[data-feedback]').textContent, /刷新失败/); getFailure = false;
assert.ok(!page.field('x', 'apiKey', {type:'string'}, 'TOP_SECRET').includes('TOP_SECRET'));
assert.ok(page.field('x', 'title', {type:'string'}, '<img>').includes('&lt;img&gt;'));
const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.match(index, /data-tab="settings">设置<\/button>\s*<button class="tab" data-tab="emotion">情绪/);
assert.match(index, /id="view-emotion"/);
assert.ok(index.indexOf('15-emotion-page.js') < index.indexOf('11-init.js'));
console.log(`PASS: ${count} fields covered; delta save, validation, blank secrets, partial failure/retry, drafts, unload, refresh errors, escaping and tab wiring.`);
