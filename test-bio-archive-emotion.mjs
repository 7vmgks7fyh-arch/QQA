// Integration test against QQAgent's real routes, plugin loader and state file.
// Pass --serve to keep the isolated fixture available for a browser check.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'qqa-archive-emotion-'));
process.env.QQ_AGENT_DATA_DIR = data;
const calls = [];
const model = http.createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/calls') return res.end(JSON.stringify(calls));
  let raw = '';
  for await (const chunk of req) raw += chunk;
  calls.push(JSON.parse(raw));
  res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '我读到了当前的模拟状态。' }, finish_reason: 'stop' }] }));
});
model.listen(0, '127.0.0.1');
await once(model, 'listening');
const ownerQQ = '10000001';
const role = 'deepseek';
const stateFile = path.join(data, 'emotion-life', 'state.json');
const { port: modelPort } = model.address();
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
  api: { baseUrl: 'http://127.0.0.1:' + modelPort + '/v1', apiKey: 'test-key', model: 'archive-fixture' },
  server: { bindHost: '127.0.0.1' }, persona: { botName: 'Test Whale' },
  extensions: { hotReload: false }, snowluma: { autoLaunch: false }, proactive: { enabled: false },
  skills: { 'emotion-life': { enabled: true, ownerQQ, adultStateEnabled: true,
    proactiveGreetings: false, proactiveReportDoing: false, nsfwImageEnabled: false } }
}));

let app;
try {
  const { createApp } = await import('./src/app.js');
  app = createApp({ log() {} });
  const { loadPlugins } = await import('./src/plugin-loader.js');
  // Use the real loader and provider, without activating unrelated plugins and their timers.
  const plugins = path.join(data, 'plugins');
  const plugin = path.join(plugins, 'emotion-life');
  fs.mkdirSync(plugin, { recursive: true });
  const source = new URL('./plugins/emotion-life/', import.meta.url);
  const manifest = JSON.parse(fs.readFileSync(new URL('plugin.json', source), 'utf8'));
  fs.writeFileSync(path.join(plugin, 'plugin.json'), JSON.stringify({ ...manifest, entry: 'index.mjs' }));
  fs.writeFileSync(path.join(plugin, 'index.mjs'), 'export * from ' + JSON.stringify(new URL('index.js', source).href) + ';\n');
  const skills = await loadPlugins({ roots: { plugins, skills: path.join(data, 'skills') }, log() {} });
  assert(skills.loaded.some(skill => skill.id === 'emotion-life'), JSON.stringify(skills.failed));
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const port = app.server.address().port;
  if (process.argv.includes('--serve')) {
    console.log('APP_PORT=' + port + ' MOCK_PORT=' + modelPort);
    await once(process.stdin.resume(), 'data');
  } else {
    const url = 'http://127.0.0.1:' + port;
    const signal = { phase: 'rest', mode: 'standard', speed: 1, fill: 40, rounds: 1 };
    const stateOf = key => JSON.parse(fs.readFileSync(stateFile, 'utf8')).chats[key];
    const ownerState = () => stateOf('private:' + ownerQQ);
    const post = async (endpoint, body, status = 200, headers = {}) => {
      const res = await fetch(url + '/api/bio-archive/' + endpoint, {
        method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body)
      });
      const value = await res.json();
      assert.equal(res.status, status, JSON.stringify(value));
      return value;
    };
    const start = { action: 'start', role };
    await post('emotion', start, 403, { Origin: 'https://example.invalid' });
    await post('emotion', { ...start, role: 'gpt' }, 409);
    const initialArchive = fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8') : undefined;
    await post('reaction', { role, state: signal });
    assert(!calls[0].messages[1].content.includes('当前角色状态'));
    const base = await post('emotion', start);
    assert.equal(fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8') : undefined, initialArchive);
    assert.equal(base.rounds, 0);

    const round = { action: 'complete', role, linkId: base.linkId, round: 1 };
    await post('emotion', { ...round, round: 2 }, 409);
    await post('emotion', { ...round, role: 'gpt' }, 409);
    const first = await post('emotion', { ...round, chatKey: 'private:10000002', delta: { 满足: 100 } });
    assert.equal(first.values.satisfaction, base.values.satisfaction + 2.5);
    assert.equal(first.values.fatigue, base.values.fatigue + 1);
    assert.equal(first.values.afterglow, base.values.afterglow + 5);
    let saved = ownerState();
    assert.equal(saved.history.filter(item => item.src === 'bio-archive').length, 1);
    assert.equal(saved.adult.orgasms, 0);
    assert.equal(saved.intimacy.count, 0);
    assert.equal(stateOf('private:10000002'), undefined);
    const repeated = await post('emotion', round);
    assert.equal(repeated.duplicate, true);
    assert.deepEqual(repeated.values, first.values);
    assert.deepEqual(ownerState(), saved);

    const dashboard = await (await fetch(url + '/api/remote/state')).json();
    assert.equal(dashboard.emotion.find(x => x.key === '满足').value, first.values.satisfaction);
    assert.equal(dashboard.emotion.find(x => x.key === '疲惫').value, first.values.fatigue);
    assert.equal(dashboard.intimateStats.afterglow, first.values.afterglow);
    await post('reaction', { role, state: signal, linkId: base.linkId });
    assert.match(calls[1].messages[1].content, new RegExp('余韵 ' + first.values.afterglow + '/100'));
    assert.equal(calls[1].messages.length, 2);
    assert(!calls[1].tools);

    // The same link may not follow a config change to a different owner.
    const updateSettings = patch => app.updateConfig({ skills: { 'emotion-life': patch } });
    updateSettings({ ownerQQ: '10000002' });
    await post('emotion', { ...round, round: 2 }, 409);
    assert.equal(stateOf('private:10000002'), undefined);
    updateSettings({ ownerQQ, adultStateEnabled: false });
    await post('emotion', start, 409);
    updateSettings({ adultStateEnabled: true, age: 17 });
    await post('emotion', start, 409);
    updateSettings({ age: 24, enabled: false });
    await post('emotion', start, 409);
    await post('reaction', { role, state: signal, linkId: base.linkId });
    assert(!calls[2].messages[1].content.includes('当前角色状态'));
    updateSettings({ enabled: true });
    await post('emotion', { ...round, round: 2 });
    await post('emotion', { ...round, round: 3 });
    await post('emotion', { ...round, round: 4 }, 400);
    saved = ownerState();
    assert.deepEqual(saved.history.filter(x => x.src === 'bio-archive').map(x => x.eventId), [1, 2, 3].map(n => 'bio-archive:' + base.linkId + ':' + n));
    console.log('QQAgent emotion integration: dashboard, persisted events, model context, role/owner isolation, and round cap passed.');
  }
} finally {
  await app?.stop();
  await new Promise(resolve => model.close(resolve));
  fs.rmSync(data, { recursive: true, force: true });
}
process.exit(0);
