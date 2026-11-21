/* ══════════════════════════════════════════════════════════════
   QQ Agent VN Effects - Canvas粒子 + 装饰画框
   ══════════════════════════════════════════════════════════════ */

(function() {
  'use strict';

  // ══ 1. Canvas 光尘粒子动画 ══
  const canvas = document.getElementById('vn-particles');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  let particles = [];
  let animationId = null;

  // 响应式 Canvas 尺寸
  function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  // 粒子类
  class Particle {
    constructor() {
      this.reset();
      this.y = Math.random() * canvas.height; // 初始随机分布
    }

    reset() {
      this.x = Math.random() * canvas.width;
      this.y = canvas.height + 20;
      this.r = 1.5 + Math.random() * 2.5; // 半径 1.5-4px
      this.v = 20 + Math.random() * 40; // 垂直速度 20-60 px/s
      this.a = 0.3 + Math.random() * 0.5; // 不透明度 0.3-0.8
      this.ph = Math.random() * Math.PI * 2; // 水平振荡相位
    }

    update(dt) {
      // 垂直上升
      this.y -= this.v * dt;

      // 水平正弦振荡
      this.x += Math.sin(this.ph) * 0.5;
      this.ph += dt * 0.5;

      // 到达顶部时重置
      if (this.y < -20) {
        this.reset();
      }
    }

    draw() {
      const grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.r * 2);
      grad.addColorStop(0, `rgba(255, 252, 240, ${this.a})`);
      grad.addColorStop(1, 'rgba(255, 252, 240, 0)');
      
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.r * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 初始化粒子
  function initParticles() {
    particles = [];
    const count = Math.min(30, Math.floor(canvas.width * canvas.height / 30000));
    for (let i = 0; i < count; i++) {
      particles.push(new Particle());
    }
  }

  // 动画循环
  let lastTime = performance.now();
  function animate(currentTime) {
    const dt = (currentTime - lastTime) / 1000; // 转换为秒
    lastTime = currentTime;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    particles.forEach(p => {
      p.update(dt);
      p.draw();
    });

    animationId = requestAnimationFrame(animate);
  }

  // 启动
  function start() {
    resizeCanvas();
    initParticles();
    lastTime = performance.now();
    animate(lastTime);
  }

  // 响应窗口调整
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeCanvas();
      initParticles();
    }, 200);
  });

  // 页面可见性控制
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
      }
    } else {
      if (!animationId) {
        lastTime = performance.now();
        animate(lastTime);
      }
    }
  });

  // ══ 2. 四角装饰星星 ══
  function createFrameCorners() {
    const positions = [
      { top: '2.4vh', left: '2.4vh' },
      { top: '2.4vh', right: '2.4vh' },
      { bottom: '2.4vh', left: '2.4vh' },
      { bottom: '2.4vh', right: '2.4vh' }
    ];

    positions.forEach(pos => {
      const corner = document.createElement('div');
      corner.className = 'vn-frame-corner';
      Object.assign(corner.style, pos);
      document.body.appendChild(corner);
    });
  }

  // ══ 3. 角色图片加载与错误处理 ══
  function setupCharacter() {
    const img = document.getElementById('vn-character-img');
    if (!img) return;

    // 绑定加载失败处理（替代 HTML 内联 onerror）
    img.addEventListener('error', () => {
      const container = document.getElementById('vn-character');
      if (container) {
        container.style.display = 'none';
      }
    });
  }

  // ══ 初始化 ══
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      start();
      createFrameCorners();
      setupCharacter();
    });
  } else {
    start();
    createFrameCorners();
    setupCharacter();
  }
})();
