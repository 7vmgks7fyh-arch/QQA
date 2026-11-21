import assert from 'node:assert/strict';
import { internals } from './index.js';
assert.equal(internals.keyFrom({ chatKey: 'private:123' }), 'private:123');
assert.equal(internals.keyFrom({ kind: 'group', groupId: '456' }), 'group:456');
assert.equal(internals.mood({ 开心: 80, 幸福: 80, 难过: 10, 生气: 10 }).label, '偏积极');
assert.equal(internals.mood({ 开心: 10, 幸福: 10, 难过: 80, 生气: 80 }).label, '需要关注');
const guidance = internals.advice({ values: { 孤独: 70, 难过: 20, 焦虑: 10, 压力: 10, 睡意: 10, 开心: 40, 幸福: 40 }, daily: {}, conversation: {} }, { kind: 'private' });
assert.ok(guidance.includes('陪伴'));
console.log('emotion-life-tools selftest passed');
