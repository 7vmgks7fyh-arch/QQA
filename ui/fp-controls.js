/* 第一人称操控（2026-11-04）：街景和店内共用。
   键盘：W/S 或 ↑/↓ 前后，A/D 或 ←/→ 左右平移，Q/E 左右转身，按住 Shift 跑；拖动画面转头；Esc 退出。
   触屏：左下角摇杆走路，在画面其他地方拖动转头。
   只管输入和朝向，位置、碰撞、进出门由各自的渲染器决定。 */
(function () {
  'use strict';
  function create(el, opts) {
    opts = opts || {};
    var keys = {}, yaw = opts.yaw || 0, pitch = opts.pitch || 0, drag = null, joy = { x: 0, y: 0, id: null }, disposed = false;
    var touch = matchMedia('(pointer: coarse)').matches;
    function kd(e) {
      if (/INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '')) return;
      if (e.code === 'Escape') { if (opts.onExit) opts.onExit(); return; }
      if (/^(KeyW|KeyA|KeyS|KeyD|KeyQ|KeyE|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|ShiftLeft|ShiftRight)$/.test(e.code)) { keys[e.code] = true; e.preventDefault(); if (opts.onInput) opts.onInput(); }
    }
    function ku(e) { keys[e.code] = false; }
    function down(e) {
      if (joyEl && joyEl.contains(e.target)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch };
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      e.stopImmediatePropagation(); e.preventDefault();
    }
    function move(e) {
      if (!drag || drag.id !== e.pointerId) return;
      yaw = drag.yaw - (e.clientX - drag.x) * 0.0052;
      pitch = Math.max(-1.25, Math.min(1.25, drag.pitch - (e.clientY - drag.y) * 0.0046));
      e.stopImmediatePropagation(); e.preventDefault();
      if (opts.onInput) opts.onInput();
    }
    function up(e) { if (drag && drag.id === e.pointerId) { drag = null; e.stopImmediatePropagation(); } }
    function wheel(e) { e.stopImmediatePropagation(); e.preventDefault(); }
    window.addEventListener('keydown', kd, true); window.addEventListener('keyup', ku, true);
    el.addEventListener('pointerdown', down, true); el.addEventListener('pointermove', move, true); el.addEventListener('pointerup', up, true); el.addEventListener('pointercancel', up, true); el.addEventListener('wheel', wheel, { capture: true, passive: false });
    // 触屏摇杆
    var joyEl = null, knob = null;
    if (touch) {
      joyEl = document.createElement('div'); joyEl.className = 'fp-joy'; knob = document.createElement('div'); knob.className = 'fp-knob'; joyEl.appendChild(knob); (opts.host || document.body).appendChild(joyEl);
      var jr = function (e) { var b = joyEl.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2, dx = (e.clientX - cx) / (b.width / 2), dy = (e.clientY - cy) / (b.height / 2), l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } joy.x = dx; joy.y = dy; knob.style.transform = 'translate(' + (dx * 32) + 'px,' + (dy * 32) + 'px)'; if (opts.onInput) opts.onInput(); };
      joyEl.addEventListener('pointerdown', function (e) { joy.id = e.pointerId; try { joyEl.setPointerCapture(e.pointerId); } catch (err) {} jr(e); e.preventDefault(); e.stopPropagation(); });
      joyEl.addEventListener('pointermove', function (e) { if (joy.id === e.pointerId) { jr(e); e.preventDefault(); } });
      var jend = function (e) { if (joy.id === e.pointerId) { joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; } };
      joyEl.addEventListener('pointerup', jend); joyEl.addEventListener('pointercancel', jend);
    }
    return {
      // 这一帧想往哪走：返回世界坐标里的位移（x 向右、z 向前是 -cos(yaw)），和朝向
      read: function (dt) {
        var f = 0, s = 0, turn = 0;
        if (keys.KeyW || keys.ArrowUp) f += 1; if (keys.KeyS || keys.ArrowDown) f -= 1;
        if (keys.KeyD || keys.ArrowRight) s += 1; if (keys.KeyA || keys.ArrowLeft) s -= 1;
        if (keys.KeyQ) turn += 1; if (keys.KeyE) turn -= 1;
        f -= joy.y; s += joy.x;
        yaw += turn * dt * 1.8;
        var run = keys.ShiftLeft || keys.ShiftRight || Math.hypot(joy.x, joy.y) > 0.92, speed = (opts.speed || 1.6) * (run ? 2.1 : 1), l = Math.hypot(f, s);
        if (l > 1) { f /= l; s /= l; }
        var fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        return { dx: (fx * f + rx * s) * speed * dt, dz: (fz * f + rz * s) * speed * dt, yaw: yaw, pitch: pitch, moving: l > 0.01 || turn !== 0, run: run };
      },
      get yaw() { return yaw; }, set yaw(v) { yaw = v; },
      get pitch() { return pitch; }, set pitch(v) { pitch = v; },
      active: function () { return !!drag || Object.keys(keys).some(function (k) { return keys[k]; }) || Math.hypot(joy.x, joy.y) > 0.01; },
      dispose: function () {
        if (disposed) return; disposed = true;
        window.removeEventListener('keydown', kd, true); window.removeEventListener('keyup', ku, true);
        el.removeEventListener('pointerdown', down, true); el.removeEventListener('pointermove', move, true); el.removeEventListener('pointerup', up, true); el.removeEventListener('pointercancel', up, true); el.removeEventListener('wheel', wheel, true);
        if (joyEl) joyEl.remove();
      }
    };
  }
  window.__FPControls = { create: create };
})();
