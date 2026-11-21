(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const svg = $('#cutaway'), stage = $('[data-stage]');
  const fill = $('#fill'), shell = $('#shell-opacity'), outer = $('#outer-shell');
  const wave = $('#fluid-main'), back = $('#fluid-back'), edge = $('#fluid-line');
  const play = $('[data-play]');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const shape = [328, 293, 274, 258, 247, 235, 224, 215, 204, 195, 181];
  let playing = false, begin = 0, frame = 0;

  function getLevel(value) {
    const scaled = value / 10, i = Math.min(9, Math.floor(scaled));
    return shape[i] + (shape[i + 1] - shape[i]) * (scaled - i);
  }

  function surface(height, time, phase) {
    const pts = [];
    for (let x = 268; x <= 452; x += 4) {
      const y = height + Math.sin(x / 12 - time + phase) * 2 + Math.sin(x / 34 + time * .55) * .9;
      pts.push(x + ' ' + y.toFixed(2));
    }
    return 'M' + pts.join('L');
  }

  function render(value, now) {
    const height = getLevel(value);
    const time = reduce.matches ? 0 : now / 360;
    const frontPath = surface(height, time, 0);
    const backPath = surface(height - 2.4, time * .86, 2.2);
    wave.setAttribute('d', frontPath + 'V340H268Z');
    back.setAttribute('d', backPath + 'V340H268Z');
    edge.setAttribute('d', frontPath);
    for (const item of [wave, back, edge]) item.style.visibility = value > 0 ? '' : 'hidden';
  }

  function draw(now) {
    frame = 0;
    let value = fill.valueAsNumber;
    if (playing && !reduce.matches) {
      const phase = (now - begin) / 9200 * 2 * Math.PI;
      value = 16 + (1 - Math.cos(phase)) * 36;
      fill.value = String(Math.round(value));
      $('#fill-value').value = fill.value + '%';
    }
    render(value, now);
    if (!document.hidden && !reduce.matches && value > 0) frame = requestAnimationFrame(draw);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    draw(performance.now());
  }
  function playback(on) {
    playing = on;
    begin = performance.now();
    play.setAttribute('aria-pressed', String(playing));
    play.textContent = playing ? 'Ⅱ 暂停液面演示' : '▶ 播放液面演示';
    refresh();
  }
  play.addEventListener('click', () => {
    if (reduce.matches) {
      fill.value = fill.valueAsNumber < 50 ? '80' : '20';
      $('#fill-value').value = fill.value + '%';
      refresh();
    } else playback(!playing);
  });
  fill.addEventListener('input', () => {
    $('#fill-value').value = fill.value + '%';
    if (playing) playback(false);
    else refresh();
  });
  function updateShell() {
    outer.setAttribute('opacity', String(shell.valueAsNumber / 100));
    $('#shell-value').value = shell.value + '%';
  }
  shell.addEventListener('input', updateShell);
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    const mode = button.dataset.view;
    stage.dataset.mode = mode;
    svg.setAttribute('viewBox', mode === 'detail' ? '223 301 274 302' : '0 0 720 640');
    for (const choice of document.querySelectorAll('[data-view]')) choice.setAttribute('aria-pressed', String(choice === button));
  }));
  document.addEventListener('visibilitychange', refresh);
  function syncReduced() {
    if (reduce.matches) playback(false);
    play.textContent = reduce.matches ? '切换液面示意' : '▶ 播放液面演示';
    refresh();
  }
  reduce.addEventListener('change', syncReduced);
  updateShell();
  syncReduced();
})();
