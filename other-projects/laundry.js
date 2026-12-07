// <div id="laundry" style="text-align:center; margin: 2em 0;"></div>
// laundryAnim({}, 'laundry');

function laundryAnim(config, id) {
  const C = {
    W: 560, H: 340,
    stepTime: 1.0,        // seconds per step (wash on, off, dry on, off)
    showPlayButton: true,
    bg:    '#1a1a2e',
    light: '#e94560',     // same accent as plotFn's curve/dot
    line:  '#e0e0e0',     // same as plotFn's axis/grid
    ...(config || {}),
  };
  const { W, H } = C;
  const NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, width: W, height: H,
    role: 'img', 'aria-label': 'Washer and dryer, taking turns running',
    style: 'max-width:100%; height:auto;',
  });
  el('rect', { width: W, height: H, fill: C.bg }, svg);

  // Halo gradient, the SVG equivalent of plotFn's createRadialGradient glow
  const defs = el('defs', {}, svg);
  const gid  = `${id}-glow`;
  const grad = el('radialGradient', { id: gid }, defs);
  el('stop', { offset: '0',   'stop-color': C.light, 'stop-opacity': 1 }, grad);
  el('stop', { offset: '1',   'stop-color': C.light, 'stop-opacity': 0 }, grad);

  // Floor
  el('line', {
    x1: 40, x2: W - 40, y1: 300, y2: 300,
    stroke: C.line, 'stroke-opacity': 0.35, 'stroke-width': 1,
  }, svg);

  const BOX_W = 180, BOX_H = 236, PANEL = 38, TOP = 300 - BOX_H;

  function machine(x, kind) {
    const g  = el('g', {}, svg);
    const cx = x + BOX_W / 2;
    const cy = TOP + PANEL + (BOX_H - PANEL) / 2;
    const dim = { stroke: C.line, 'stroke-opacity': 0.35, fill: 'none', 'stroke-width': 1.2 };

    // Body + control panel divider
    el('rect', { x, y: TOP, width: BOX_W, height: BOX_H, rx: 8, ...dim }, g);
    el('line', { x1: x, x2: x + BOX_W, y1: TOP + PANEL, y2: TOP + PANEL, ...dim }, g);

    // Panel details: washer gets a detergent drawer, dryer gets a lint-trap slot
    if (kind === 'washer') {
      el('rect', { x: x + 12, y: TOP + 10, width: 46, height: 18, rx: 3, ...dim }, g);
    } else {
      el('rect', { x: x + 12, y: TOP + 16, width: 46, height: 6, rx: 3, ...dim }, g);
    }
    el('circle', { cx: x + BOX_W - 22, cy: TOP + PANEL / 2, r: 9, ...dim }, g);   // dial

    // Door: outer ring + window
    const ring = el('circle', { cx, cy, r: 64, ...dim, 'stroke-width': 2 }, g);
    const win  = el('circle', {
      cx, cy, r: 46, ...dim,
      fill: C.light, 'fill-opacity': 0,
    }, g);

    // Indicator light with halo
    const lx = x + BOX_W - 50, ly = TOP + PANEL / 2;
    const halo = el('circle', { cx: lx, cy: ly, r: 14, fill: `url(#${gid})`, opacity: 0 }, g);
    const dot  = el('circle', { cx: lx, cy: ly, r: 4.5, fill: C.line, 'fill-opacity': 0.25 }, g);

    return function set(on) {
      halo.setAttribute('opacity', on ? 0.45 : 0);
      dot.setAttribute('fill', on ? C.light : C.line);
      dot.setAttribute('fill-opacity', on ? 1 : 0.25);
      ring.setAttribute('stroke', on ? C.light : C.line);
      ring.setAttribute('stroke-opacity', on ? 0.9 : 0.35);
      win.setAttribute('fill-opacity', on ? 0.12 : 0);
    };
  }

  const gap = 20;
  const x0  = (W - (2 * BOX_W + gap)) / 2;
  const setWasher = machine(x0, 'washer');
  const setDryer  = machine(x0 + BOX_W + gap, 'dryer');

  // ── Play/pause button (same geometry and styling as plotFn's) ────────────
  let paused = false;
  let last   = null;

  if (C.showPlayButton) {
    const BTN_X = W - 24, BTN_Y = 20, BTN_R = 13;

    // The SVG scales with its container, which would scale the button too.
    // This layer applies the inverse scale about the top-right corner (W, 0),
    // so the button's size and its 24px/20px corner offsets stay in screen px.
    const btnLayer = el('g', {}, svg);
    new ResizeObserver(function () {
      const rendered = svg.getBoundingClientRect().width;
      if (!rendered) return;
      const k = W / rendered;
      btnLayer.setAttribute('transform', `translate(${W} 0) scale(${k}) translate(${-W} 0)`);
    }).observe(svg);

    const btn = el('g', {
      role: 'button', tabindex: 0, 'aria-label': 'Pause animation',
      style: 'cursor:pointer; outline:none;',
    }, btnLayer);
    el('circle', { cx: BTN_X, cy: BTN_Y, r: BTN_R, fill: C.bg, 'fill-opacity': 0.55 }, btn);
    const border = el('circle', {
      cx: BTN_X, cy: BTN_Y, r: BTN_R, fill: 'none',
      stroke: C.line, 'stroke-opacity': 0.3, 'stroke-width': 1,
    }, btn);
    const iconPause = el('path', {
      d: `M${BTN_X - 5} ${BTN_Y - 5}h3v10h-3z M${BTN_X + 2} ${BTN_Y - 5}h3v10h-3z`,
      fill: C.line, 'fill-opacity': 0.75,
    }, btn);
    const iconPlay = el('path', {
      d: `M${BTN_X - 3.5} ${BTN_Y - 5}L${BTN_X + 6} ${BTN_Y}L${BTN_X - 3.5} ${BTN_Y + 5}z`,
      fill: C.line, 'fill-opacity': 0.75, display: 'none',
    }, btn);

    function toggle() {
      paused = !paused;
      if (!paused) last = null;   // prevent time jump on resume
      iconPause.setAttribute('display', paused ? 'none' : 'inline');
      iconPlay.setAttribute('display',  paused ? 'inline' : 'none');
      btn.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
    }

    btn.addEventListener('click', toggle);
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
    // Visible keyboard focus: brighten the ring
    btn.addEventListener('focus', () => border.setAttribute('stroke-opacity', 0.9));
    btn.addEventListener('blur',  () => border.setAttribute('stroke-opacity', 0.3));
  }

  document.getElementById(id).appendChild(svg);

  // 4-step cycle: 0 washer on, 1 off, 2 dryer on, 3 off.
  // Time is accumulated (not read from ts) so pausing freezes the phase.
  // Only touch the DOM on transitions.
  let time = 0;
  let lastPhase = -1;
  function loop(ts) {
    const dt = last === null ? 0 : Math.min((ts - last) / 1000, 0.05);
    last = ts;
    if (!paused) time += dt;

    const phase = Math.floor(time / C.stepTime) % 4;
    if (phase !== lastPhase) {
      setWasher(phase === 0);
      setDryer(phase === 2);
      lastPhase = phase;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
