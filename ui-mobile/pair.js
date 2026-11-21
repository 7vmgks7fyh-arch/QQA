// 配对页逻辑：向本机申请一个 6 位码，并把"手机该填什么地址"列出来。
// 这个页面只在本机（回环地址）能用 —— 服务端对 /api/m/paircode 做了来源限制。
(function () {
  const codeEl = document.getElementById('code');
  const hintEl = document.getElementById('code-hint');
  const addrsEl = document.getElementById('addrs');
  const refreshBtn = document.getElementById('refresh');
  const copyBtn = document.getElementById('copy');
  const dotEl = document.getElementById('dot');
  const stateEl = document.getElementById('state');

  let lastAddrs = [];
  let expireAt = 0;
  let timer = null;

  function fmtLeft(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function tick() {
    if (!expireAt) return;
    const left = expireAt - Date.now();
    if (left <= 0) {
      codeEl.classList.add('expired');
      hintEl.textContent = '已过期，点「换一个」重新生成';
      clearInterval(timer);
      return;
    }
    hintEl.textContent = `还剩 ${fmtLeft(left)} · 用过一次就作废`;
  }

  function renderAddrs(info) {
    const list = [];
    if (info.lan) list.push({ url: info.lan, tag: '局域网' });
    if (info.bonjour) list.push({ url: info.bonjour, tag: '免 IP' });
    for (const u of info.lanAll || []) {
      if (!list.some((x) => x.url === u)) list.push({ url: u, tag: '网卡' });
    }
    if (info.publicBase) list.push({ url: info.publicBase.replace(/\/+$/, '') + '/m/', tag: '公网' });

    lastAddrs = list;
    if (!list.length) {
      addrsEl.innerHTML = '<div class="hint">没检测到局域网地址，检查一下网络连接。</div>';
      return;
    }

    addrsEl.innerHTML = list.slice(0, 4).map((a, i) => `
      <button class="addr" data-url="${a.url}" data-i="${i}">
        <span>${a.url.replace(/^https?:\/\//, '')}</span>
        <span class="tag">${a.tag}</span>
      </button>`).join('');

    addrsEl.querySelectorAll('.addr').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.url);
          const tag = btn.querySelector('.tag');
          const old = tag.textContent;
          tag.textContent = '已复制';
          setTimeout(() => { tag.textContent = old; }, 1200);
        } catch { /* 剪贴板不可用时静默 */ }
      };
    });
  }

  async function load() {
    refreshBtn.disabled = true;
    try {
      const res = await fetch('/api/m/paircode', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '生成失败');

      codeEl.textContent = String(data.code).split('').join(' ');
      codeEl.classList.remove('expired');
      expireAt = Number(data.expiresAt) || (Date.now() + 300000);
      clearInterval(timer);
      timer = setInterval(tick, 1000);
      tick();

      renderAddrs(data);
      dotEl.classList.remove('off');
      stateEl.textContent = '服务运行中，等待手机连接';
    } catch (error) {
      dotEl.classList.add('off');
      stateEl.textContent = error?.message || '读取失败';
      codeEl.textContent = '------';
      hintEl.textContent = '生成失败，点「换一个」重试';
    } finally {
      refreshBtn.disabled = false;
    }
  }

  refreshBtn.onclick = load;

  copyBtn.onclick = async () => {
    const first = lastAddrs[0]?.url || '';
    if (!first) return;
    try {
      await navigator.clipboard.writeText(first);
      copyBtn.textContent = '已复制';
      setTimeout(() => { copyBtn.textContent = '复制地址'; }, 1400);
    } catch { /* ignore */ }
  };

  load();
  // 页面开着的时候每分钟自动换一个（避免用户盯着过期的码）
  setInterval(() => { if (expireAt && Date.now() > expireAt) load(); }, 15000);
})();
