// 快车道自检：直接驱动 index.js 里**真实的**判定逻辑（collect），
// 验证"什么该走快车道、什么必须放行给完整流程"。
//
// 为什么能这样测：判据是纯函数（不联网、不碰宿主），把假 ctx 喂给 collect
// 就能得到与线上完全一致的结论。绝不在这里抄一份正则 —— 抄了就会漂移，
// 那种自检通过也说明不了线上行为。
//
// 运行：node selftest.mjs

import { collect, normalize } from './index.js';

const config = normalize({
  enabled: true,
  mode: 'atMe',
  maxChars: 30,
  excludePattern: '撤回|秒发|开启JM|关闭JM|开通JM|停用JM|禁漫|JM群|JM所有群|暂停下载|继续下载|删除JM|下载|帮我|画图|画一|画个|生成图|来张图|来一张|搜图|搜一下|搜索|查一下|查查|天气|翻译|总结|点歌|听歌|放歌|steam|热梗|榜单|接龙|订阅|提醒|闹钟|目录|视频|语音',
});

/** 造一个群聊 ctx；extra 用来覆盖单条触发消息的字段。
 *
 * ⚠️ 默认值必须与 ChatStore.appendIncoming 保持一致：media 默认是 **空数组**、
 * reply 默认是 **null**。这里如果偷懒写成 `media: undefined`，就测不出
 * "空数组是真值" 那个 bug（曾经导致每条消息都被判成带图、快车道永远不命中）。
 */
function ctxOf(text, extra = {}) {
  return {
    chatKey: 'group:999',
    kind: 'group',
    chatId: '999',
    selfId: '3679137353',
    chatName: '测试群',
    triggerEntries: [
      {
        senderId: '3353364419',
        senderName: '冬',
        text,
        atMe: true,
        self: false,
        reply: null,
        media: [],
        ...extra,
      },
    ],
  };
}

const cases = [
  // ── 应该走快车道：纯闲聊、短句 ──
  ['普通闲聊', '在吗', true],
  ['被骂', '傻逼', true],
  ['短问候', '早上好', true],
  ['情绪发泄', '今天好累啊', true],
  ['对喷', '你话真多', true],
  ['两个字', '牛逼', true],

  // ── 必须放行：确定性指令 ──
  ['撤回指令', '撤回', false],
  ['秒发指令', '秒发 大家好', false],
  ['下载漫画', '下载 123456', false],
  ['开启JM', '开启JM', false],

  // ── 必须放行：需要工具 ──
  ['画图', '画个猫', false],
  ['搜图', '搜一下这个是谁', false],
  ['天气', '今天天气怎么样', false],
  ['点歌', '点歌 起风了', false],
  ['翻译', '翻译一下这句', false],
  ['求教程', '教我写个脚本', false],

  // ── 必须放行：形态不对 ──
  ['太长', '这是一条很长很长的消息'.repeat(4), false],
  ['带链接', '看这个 https://example.com', false],
  ['带图', '看这个', false, { media: [{ type: 'image' }] }],
  ['引用回复', '对', false, { reply: { message_id: '123' } }],
  ['引用回复(旧字段)', '对', false, { replyId: '123' }],
  ['没 @ 机器人', '在吗', false, { atMe: false }],
];

let pass = 0;
const failures = [];

for (const [label, text, expectFast, extra] of cases) {
  const got = collect(config, ctxOf(text, extra));
  const wentFast = got !== null;
  const ok = wentFast === expectFast;
  if (ok) pass += 1;
  else failures.push(label);
  console.log(
    `${ok ? '✅' : '❌'} ${label.padEnd(10)} ${JSON.stringify(String(text).slice(0, 18))}`
    + ` → ${wentFast ? '快车道' : '完整流程'}（期望 ${expectFast ? '快车道' : '完整流程'}）`,
  );
}

// 补充：多人群聊这一批时不应走快车道（谁在跟谁说话说不清）
const multi = collect(config, {
  ...ctxOf('在吗'),
  triggerEntries: [
    { senderId: '111', senderName: 'A', text: '在吗', atMe: true, self: false },
    { senderId: '222', senderName: 'B', text: '哈哈', atMe: true, self: false },
  ],
});
const multiOk = multi === null;
if (multiOk) pass += 1; else failures.push('多人群聊');
console.log(`${multiOk ? '✅' : '❌'} ${'多人群聊'.padEnd(9)} → ${multi ? '快车道' : '完整流程'}（期望 完整流程）`);

// 补充：机器人自己发的消息不应触发
const selfMsg = collect(config, {
  ...ctxOf('在吗'),
  triggerEntries: [{ senderId: '3679137353', senderName: '我', text: '在吗', atMe: true, self: true }],
});
const selfOk = selfMsg === null;
if (selfOk) pass += 1; else failures.push('自己发的');
console.log(`${selfOk ? '✅' : '❌'} ${'自己发的'.padEnd(9)} → ${selfMsg ? '快车道' : '完整流程'}（期望 完整流程）`);

const total = cases.length + 2;
console.log(`\n===== 通过 ${pass}，失败 ${total - pass} =====`);
if (failures.length) console.log('失败用例：', failures.join('、'));
process.exit(pass === total ? 0 : 1);
