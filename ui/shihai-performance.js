/* ========================================
   识海增强系统 - 性能优化版
   - 粒子数量: 200 → 50
   - 更新频率: 60fps → 30fps
   - 星星数量: 150 → 60
   - 光球数量: 5 → 3
   ======================================== */

(function() {
  'use strict';
  
  // 性能配置
  const PERF_CONFIG = {
    maxParticles: 50,        // 从 200 降到 50
    maxStars: 60,            // 从 150 降到 60
    maxGlowOrbs: 3,          // 从 5 降到 3
    updateInterval: 33,      // 30fps (1000/30)
    particleSpawnRate: 0.08, // 从 0.15 降到 0.08
    enableRipple: true,      // 保留涟漪效果
    enableGPU: true          // 启用 GPU 加速
  };
  
  // 等待 DOM 加载
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  
  function init() {
    initBackgroundGlow();
    initDynamicStars();
    startParticleSystem();
    if (PERF_CONFIG.enableRipple) {
      enhanceNodeGlow();
    }
    
    console.log('[识海性能版] 特效系统已加载', PERF_CONFIG);
  }
  
  /* ========================================
     背景光晕 - 减少数量
     ======================================== */
  function initBackgroundGlow() {
    const glowContainer = document.getElementById('mn-glow');
    if (!glowContainer) return;
    
    const glowOrbs = [
      { color: 'rgba(138,43,226,0.3)', size: 280, x: 20, y: 25 },
      { color: 'rgba(0,150,255,0.25)', size: 320, x: 80, y: 65 },
      { color: 'rgba(220,20,120,0.22)', size: 260, x: 50, y: 55 }
    ];
    
    glowOrbs.slice(0, PERF_CONFIG.maxGlowOrbs).forEach((orb, i) => {
      const div = document.createElement('div');
      div.className = 'glow-orb';
      div.style.cssText = `
        width: ${orb.size}px;
        height: ${orb.size}px;
        background: ${orb.color};
        left: ${orb.x}%;
        top: ${orb.y}%;
        transform: translate(-50%, -50%);
        animation-delay: ${i * 2}s;
      `;
      glowContainer.appendChild(div);
    });
  }
  
  /* ========================================
     星星系统 - 减少数量
     ======================================== */
  function initDynamicStars() {
    const starsContainer = document.getElementById('mn-stars');
    if (!starsContainer) return;
    
    for (let i = 0; i < PERF_CONFIG.maxStars; i++) {
      const star = document.createElement('div');
      star.className = 'mn-star';
      
      const size = Math.random() * 2 + 0.5;
      const x = Math.random() * 100;
      const y = Math.random() * 100;
      const delay = Math.random() * 4;
      const duration = Math.random() * 2 + 3;
      
      star.style.cssText = `
        width: ${size}px;
        height: ${size}px;
        left: ${x}%;
        top: ${y}%;
        animation-delay: ${delay}s;
        animation-duration: ${duration}s;
      `;
      
      starsContainer.appendChild(star);
    }
  }
  
  /* ========================================
     粒子系统 - 性能优化
     ======================================== */
  let particleSystem = null;
  let lastUpdate = 0;
  
  function startParticleSystem() {
    const particlesContainer = document.getElementById('mn-particles');
    if (!particlesContainer) return;
    
    particleSystem = {
      container: particlesContainer,
      particles: [],
      edges: [],
      maxParticles: PERF_CONFIG.maxParticles,
      isRunning: true,
      spawnRate: PERF_CONFIG.particleSpawnRate
    };
    
    observeNodes();
    requestAnimationFrame(updateParticles);
  }
  
  function observeNodes() {
    const nodesContainer = document.getElementById('mn-nodes');
    if (!nodesContainer) return;
    
    // 使用节流的观察器
    let updateTimeout;
    const observer = new MutationObserver(() => {
      clearTimeout(updateTimeout);
      updateTimeout = setTimeout(updateEdgesList, 200);
    });
    
    observer.observe(nodesContainer, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'transform']
    });
    
    updateEdgesList();
  }
  
  function updateEdgesList() {
    if (!particleSystem) return;
    
    const edges = document.querySelectorAll('#mn-edges line, #mn-trail line');
    particleSystem.edges = Array.from(edges).slice(0, 30).map(line => ({
      x1: parseFloat(line.getAttribute('x1') || 0),
      y1: parseFloat(line.getAttribute('y1') || 0),
      x2: parseFloat(line.getAttribute('x2') || 0),
      y2: parseFloat(line.getAttribute('y2') || 0),
      color: line.getAttribute('stroke') || '#ffffff'
    }));
  }
  
  function createParticle(edge) {
    const colors = [
      'rgba(138,43,226,',
      'rgba(0,150,255,',
      'rgba(220,20,120,'
    ];
    
    const colorBase = colors[Math.floor(Math.random() * colors.length)];
    const particle = document.createElement('div');
    particle.className = 'flow-particle';
    
    const size = Math.random() * 2 + 2;
    const duration = Math.random() * 2 + 3;
    
    particle.style.cssText = `
      width: ${size}px;
      height: ${size}px;
      left: ${edge.x1}px;
      top: ${edge.y1}px;
      background: ${colorBase}1);
      box-shadow: 0 0 ${size * 2}px ${colorBase}0.8);
      animation-duration: ${duration}s;
    `;
    
    const dx = edge.x2 - edge.x1;
    const dy = edge.y2 - edge.y1;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    particle.dataset.dx = dx;
    particle.dataset.dy = dy;
    particle.dataset.distance = distance;
    particle.dataset.progress = 0;
    particle.dataset.speed = distance / (duration * 30); // 30fps
    
    particleSystem.container.appendChild(particle);
    particleSystem.particles.push(particle);
    
    setTimeout(() => {
      if (particle.parentNode) {
        particle.parentNode.removeChild(particle);
      }
      const idx = particleSystem.particles.indexOf(particle);
      if (idx > -1) {
        particleSystem.particles.splice(idx, 1);
      }
    }, duration * 1000);
  }
  
  function updateParticles(timestamp) {
    if (!particleSystem || !particleSystem.isRunning) return;
    
    // 限制更新频率到 30fps
    if (timestamp - lastUpdate < PERF_CONFIG.updateInterval) {
      requestAnimationFrame(updateParticles);
      return;
    }
    lastUpdate = timestamp;
    
    // 随机创建新粒子（降低频率）
    if (particleSystem.particles.length < particleSystem.maxParticles && 
        particleSystem.edges.length > 0 && 
        Math.random() < particleSystem.spawnRate) {
      
      const edge = particleSystem.edges[
        Math.floor(Math.random() * particleSystem.edges.length)
      ];
      createParticle(edge);
    }
    
    // 更新粒子位置（批量处理）
    particleSystem.particles.forEach(particle => {
      const progress = parseFloat(particle.dataset.progress || 0);
      const speed = parseFloat(particle.dataset.speed || 1);
      const dx = parseFloat(particle.dataset.dx || 0);
      const dy = parseFloat(particle.dataset.dy || 0);
      
      const newProgress = Math.min(1, progress + speed / 100);
      particle.dataset.progress = newProgress;
      
      const t = newProgress;
      const curve = Math.sin(t * Math.PI) * 0.08;
      
      const x = parseFloat(particle.style.left) + dx * speed / 100;
      const y = parseFloat(particle.style.top) + dy * speed / 100 + curve * 15;
      
      particle.style.left = x + 'px';
      particle.style.top = y + 'px';
    });
    
    requestAnimationFrame(updateParticles);
  }
  
  /* ========================================
     节点发光和涟漪
     ======================================== */
  function enhanceNodeGlow() {
    const svg = document.getElementById('mn-svg');
    if (!svg) return;
    
    // 简化滤镜
    const defs = svg.querySelector('defs') || svg.insertBefore(
      document.createElementNS('http://www.w3.org/2000/svg', 'defs'),
      svg.firstChild
    );
    
    const strongGlow = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
    strongGlow.id = 'strong-glow-filter';
    strongGlow.innerHTML = `
      <feGaussianBlur stdDeviation="4" result="coloredBlur"/>
      <feMerge>
        <feMergeNode in="coloredBlur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    `;
    defs.appendChild(strongGlow);
    
    // 涟漪效果（节流）
    let lastRipple = 0;
    document.addEventListener('click', (e) => {
      const now = Date.now();
      if (now - lastRipple < 300) return; // 节流 300ms
      
      const node = e.target.closest('.mn-node');
      if (node) {
        lastRipple = now;
        createClickRipple(e.clientX, e.clientY);
      }
    });
  }
  
  function createClickRipple(x, y) {
    const ripple = document.createElement('div');
    ripple.style.cssText = `
      position: fixed;
      left: ${x}px;
      top: ${y}px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(138,43,226,0.5), transparent 70%);
      box-shadow: 0 0 15px rgba(138,43,226,0.6);
      pointer-events: none;
      z-index: 9999;
      transform: translate(-50%, -50%);
      animation: ripple-expand 0.6s ease-out forwards;
    `;
    
    document.body.appendChild(ripple);
    
    setTimeout(() => {
      ripple.remove();
    }, 600);
  }
  
  // 涟漪动画
  if (!document.getElementById('ripple-animation-style')) {
    const style = document.createElement('style');
    style.id = 'ripple-animation-style';
    style.textContent = `
      @keyframes ripple-expand {
        0% {
          width: 10px;
          height: 10px;
          opacity: 1;
        }
        100% {
          width: 80px;
          height: 80px;
          opacity: 0;
        }
      }
    `;
    document.head.appendChild(style);
  }
  
  // 导出控制接口
  window.ShihaiEnhancer = {
    stopParticles() {
      if (particleSystem) {
        particleSystem.isRunning = false;
      }
    },
    startParticles() {
      if (particleSystem) {
        particleSystem.isRunning = true;
        requestAnimationFrame(updateParticles);
      }
    },
    setParticleCount(count) {
      if (particleSystem) {
        particleSystem.maxParticles = Math.max(10, Math.min(count, 100));
      }
    },
    getConfig() {
      return { ...PERF_CONFIG };
    },
    setSpawnRate(rate) {
      if (particleSystem) {
        particleSystem.spawnRate = Math.max(0.01, Math.min(rate, 0.3));
      }
    }
  };
  
  console.log('[识海性能版] 特效系统已就绪');
})();
