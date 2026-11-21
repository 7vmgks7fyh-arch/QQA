// plugins/group-timeline/site-client.js
// ─────────────────────────────────────────────────────────────────────────────
// 站点脚本「覆盖层」（可选）。
//
// index.js 生成页面时会优先看这个文件：
//   · 它很短、或写着 `export default SITE_CLIENT` → 视为转发，用 template.js 内嵌的脚本
//   · 它是一整段自定义脚本（长长的 IIFE）      → 原样注入页面
// 读不到这个文件也没关系，内嵌脚本照样出站。
//
// ⚠️ 本文件不再真的去 import template.js。
//    原因是 Node 的 ESM 实例无法在进程内清除：应用热重载时，这里可能还留着旧实例，
//    它 import template.js 用的又是裸路径，于是会拿到旧模板、交出旧脚本 ——
//    表现是「页面壳是新的、脚本是旧的，回到顶部按钮点了没反应」，而且极难排查（踩过两次）。
//    现在转发形态由 index.js 直接取内嵌常量，绕开模块缓存这一层。
//
// 想改页面行为：改 template.js 里的 SITE_CLIENT（唯一事实来源）。
// 想临时试个花样：把这个文件替换成你要的整段脚本即可（index.js 会照样注入）。
//
// 下面这一行只是给「这是转发层」留个记号，不被运行时使用。
export const FORWARDED_FROM = 'template.js#SITE_CLIENT';
