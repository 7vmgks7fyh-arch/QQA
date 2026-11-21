(() => {
  'use strict';
  const $ = q => document.querySelector(q);
  const phases = [
    ['进入阴道', '阴茎进入阴道。宫颈通过狭窄的宫颈管连接阴道和子宫，阴茎不会进入宫颈管或宫腔。'],
    ['射精与沉积', '射精后，精液释放到阴道内，可能沉积在宫颈附近。淡金色区域示意它的大致位置；宫腔不会像容器一样被精液灌满。'],
    ['精子移动', '在合适的条件下，部分精子可能经过宫颈黏液进入宫腔，并继续向输卵管移动。小点表示部分精子的可能路径。']
  ];
  const stills = [4.8, 9.5, 16.6];
  const duration = 18;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const route = $('#route-line'), routeLength = route.getTotalLength();
  const dots = Array.from($('#sperm-marks').children);
  const picker = $('[data-progress]'), play = $('[data-play]');
  const shape = $('#position-shape'), highlight = $('#position-highlight');
  const marker = $('#position-marker'), markerLabel = $('#position-label');
  const deposit = $('#deposit-area'), spermRoute = $('#route');
  const tabs = Array.from(document.querySelectorAll('[data-step]'));
  const ease = t => {
    const v = Math.max(0, Math.min(1, t));
    return v * v * (3 - 2 * v);
  };
  let current = 0, selected = -1, frame = 0, start = 0, origin = 0, playing = false;

  function render(seconds) {
    current = seconds;
    const phase = seconds < 6 ? 0 : seconds < 12 ? 1 : 2;
    picker.value = seconds.toFixed(1);
    if (phase !== selected) {
      selected = phase;
      tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === phase)));
      $('[data-heading]').textContent = phases[phase][0];
      $('[data-description]').textContent = phases[phase][1];
      picker.setAttribute('aria-valuetext', phases[phase][0]);
    }

    const tip = 578 - 127 * ease((seconds - .35) / 3.9);
    shape.setAttribute('d', 'M350 591V' + (tip + 11) + 'Q350 ' + (tip + 2) + ' 360 ' + tip +
      'Q370 ' + (tip + 2) + ' 370 ' + (tip + 11) + 'V591Z');
    highlight.setAttribute('d', 'M355 ' + (tip + 16) + 'V584');
    marker.setAttribute('opacity', ease(seconds / .65) * (1 - ease((seconds - 10.8) / 1.2)));
    markerLabel.setAttribute('opacity', ease((seconds - 2.6) / .65));
    deposit.setAttribute('opacity', .8 * ease((seconds - 6.25) / 2.2) * (1 - .29 * ease((seconds - 12) / 4)));
    spermRoute.setAttribute('opacity', ease((seconds - 12) / .65));
    dots.forEach((dot, i) => {
      const pos = Math.max(0, Math.min(.97, (seconds - 12.15 - i * .55) / (4.8 + i * .23)));
      const point = route.getPointAtLength(routeLength * pos);
      dot.setAttribute('cx', point.x + (i % 2 === 0 ? -1.25 : 1.25) * Math.sin(pos * 6));
      dot.setAttribute('cy', point.y);
      dot.setAttribute('opacity', pos > 0 ? ease(pos * 7) : 0);
    });
  }

  function stop() {
    cancelAnimationFrame(frame);
    playing = false;
    play.textContent = reduced.matches ? '下一阶段' : current >= duration ? '↻ 重播' : '▶ 播放';
  }

  function animate(now) {
    const seconds = Math.min(duration, origin + (now - start) / 1000);
    render(seconds);
    if (seconds < duration) frame = requestAnimationFrame(animate);
    else stop();
  }

  play.addEventListener('click', () => {
    if (reduced.matches) {
      render(stills[current < .1 ? 0 : (selected + 1) % phases.length]);
      return;
    }
    if (playing) {
      stop();
      return;
    }
    origin = current >= duration ? 0 : current;
    start = performance.now();
    playing = true;
    play.textContent = 'Ⅱ 暂停';
    frame = requestAnimationFrame(animate);
  });
  tabs.forEach((tab, i) => tab.addEventListener('click', () => {
    render(stills[i]);
    stop();
  }));
  picker.addEventListener('input', () => {
    render(picker.valueAsNumber);
    stop();
  });
  $('[data-reset]').addEventListener('click', () => {
    render(0);
    stop();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  reduced.addEventListener('change', stop);
  render(0);
  stop();
})();
