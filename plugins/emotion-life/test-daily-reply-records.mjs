import assert from 'node:assert/strict';
import { collectDailyReply, applyDailyReply } from './daily-reply-records.mjs';
const now = Date.now();
const r = collectDailyReply('我今天穿着白色卫衣。我中午吃了牛肉面。我其实有点担心你。（低头捏着衣角）', now);
assert.equal(r.outfit, '白色卫衣');
assert.equal(r.meals[0]?.name, '牛肉面');
assert.equal(r.meals[0]?.slot, 'lunch');
assert.equal(r.heart.length, 1);
assert.equal(r.micro.length, 1);
for (const t of ['你今天穿着白色卫衣。', '我准备吃牛肉面。', '我没吃牛肉面。', '你吃了牛肉面吗？', '比如我穿着白色卫衣。', '你说我吃了牛肉面。']) {
  const x = collectDailyReply(t, now);
  assert.equal(x.outfit, '', t);
  assert.equal(x.meals.length, 0, t);
}
const state = { heart: { items: [{ text: '旧心事', at: now }] }, wardrobe: { date: '2026-10-22', outfitName: '旧衣服' } };
applyDailyReply(state, r, '2026-10-22', now);
assert.equal(state.wardrobe.outfit, '白色卫衣');
assert.equal(state.wardrobe.outfitName, '白色卫衣');
assert.equal(state.mealPlan.decided.lunch.status, 'eat');
assert.equal(state.heart.length, 2);
assert.equal(state.micro.items.length, 1);
applyDailyReply(state, r, '2026-10-22', now);
assert.equal(state.heart.length, 2);
assert.equal(state.daily.meals.length, 1);
assert.equal(collectDailyReply('我正在吃牛肉面。', now).meals[0]?.status, 'eating');
console.log('daily reply records: all assertions passed');
