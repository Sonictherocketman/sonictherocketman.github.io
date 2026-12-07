// <div id="laundry-flow" style="text-align:center; margin: 2em 0;"></div>
// laundryFlow({}, 'laundry-flow');
//
// Offset-wave model. Laundry is fed into the washer as a smooth wave u(t)
// (a raised-cosine pulse). Each machine empties with the same wave, delayed
// by `offset`. A machine's contents are what has gone in minus what has come out:
//   washer:  W(t) = ∫u(s)ds over [t - offset, t]
//   dryer:   D(t) = W(t - offset)
//   flows:   in = u(t), washer→dryer = u(t - offset), dryer→basket = u(t - 2·offset)

function laundryFlow(config, id) {
  const C = {
    W: 560, H: 340,
    stepTime: 1.0,        // time unit
    pulseWidth: null,     // duration of one fill wave; null = 2 steps
    offset: null,         // delay between a machine's fill wave and its empty wave; null = 1 step
    period: null,         // time between successive loads; null = 4 steps
    input: null,          // optional custom inflow u(t) >= 0, in units of the peak rate
    flowSpeed: 40,        // px/s the stream dashes travel
    showPlayButton: true,
    bg:    '#1a1a2e',
    light: '#e94560',
    dryerFill: '#4fc3f7', // contents of the dryer window
    line:  '#e0e0e0',
    ...(config || {}),
  };
  const { W, H } = C;
  const T      = C.stepTime;
  const PW     = C.pulseWidth ?? 2 * T;
  const OFFSET = C.offset     ?? T;
  const PERIOD = C.period     ?? 4 * T;
  const capacity = PW / 2;    // one load = area under one raised-cosine pulse of peak 1
  const NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  // ── Model ────────────────────────────────────────────────────────────────
  // Inflow rate, normalized so the peak rate is 1
  function u(t) {
    if (C.input) return C.input(t);
    if (t < 0) return 0;
    const s = t % PERIOD;
    return s < PW ? (1 - Math.cos(2 * Math.PI * s / PW)) / 2 : 0;
  }

  // Midpoint rule; the default wave is smooth, so this is very accurate
  function integrate(a, b) {
    const n = 64, h = (b - a) / n;
    let s = 0;
    for (let i = 0; i < n; i++) s += u(a + (i + 0.5) * h);
    return s * h;
  }

  // ── Scene ────────────────────────────────────────────────────────────────
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, width: W, height: H,
    role: 'img', 'aria-label': 'Laundry flowing continuously through a washer and dryer into a basket',
    style: 'max-width:100%; height:auto;',
  });
  el('rect', { width: W, height: H, fill: C.bg }, svg);

  const defs = el('defs', {}, svg);
  const gid  = `${id}-glow`;
  const grad = el('radialGradient', { id: gid }, defs);
  el('stop', { offset: '0', 'stop-color': C.light, 'stop-opacity': 1 }, grad);
  el('stop', { offset: '1', 'stop-color': C.light, 'stop-opacity': 0 }, grad);

  const dim = { stroke: C.line, 'stroke-opacity': 0.35, fill: 'none', 'stroke-width': 1.2 };

  el('line', { x1: 16, x2: W - 16, y1: 300, y2: 300, ...dim }, svg);   // floor

  const BOX_W = 150, BOX_H = 236, PANEL = 38, TOP = 300 - BOX_H, GAP = 64;
  const RING_R = 56, WIN_R = 40;
  const x0 = (W - (2 * BOX_W + GAP)) / 2;
  const x1 = x0 + BOX_W + GAP;
  const CY = TOP + PANEL + (BOX_H - PANEL) / 2;

  // Pipes: a faint tube with a dashed stream inside whose opacity is the flow rate
  function pipe(d, color = C.light) {
    el('path', {
      d, fill: 'none', stroke: C.line, 'stroke-opacity': 0.1,
      'stroke-width': 12, 'stroke-linejoin': 'round',
    }, svg);
    const stream = el('path', {
      d, fill: 'none', stroke: color, 'stroke-width': 4,
      'stroke-dasharray': '6 6', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', 'stroke-opacity': 0,
    }, svg);
    return function set(intensity, time) {
      stream.setAttribute('stroke-opacity', Math.max(0, Math.min(1, intensity)));
      stream.setAttribute('stroke-dashoffset', -time * C.flowSpeed);
    };
  }

  const BASKET_X = x1 + BOX_W + 44, BASKET_TOP = 258;
  const setIn  = pipe(`M 16 ${CY} H ${x0}`);
  const setMid = pipe(`M ${x0 + BOX_W} ${CY} H ${x1}`);
  const setOut = pipe(`M ${x1 + BOX_W} ${CY} H ${BASKET_X} V ${BASKET_TOP}`);

  // Basket
  el('path', {
    d: `M ${BASKET_X - 27} ${BASKET_TOP} H ${BASKET_X + 27}
        L ${BASKET_X + 19} 300 H ${BASKET_X - 19} Z`,
    ...dim, fill: C.bg, 'fill-opacity': 1,
  }, svg);

  function machine(x, kind) {
    const g  = el('g', {}, svg);
    const cx = x + BOX_W / 2;

    el('rect', { x, y: TOP, width: BOX_W, height: BOX_H, rx: 8, ...dim, fill: C.bg, 'fill-opacity': 1 }, g);
    el('line', { x1: x, x2: x + BOX_W, y1: TOP + PANEL, y2: TOP + PANEL, ...dim }, g);

    if (kind === 'washer') {
      el('rect', { x: x + 12, y: TOP + 10, width: 40, height: 18, rx: 3, ...dim }, g);
    } else {
      el('rect', { x: x + 12, y: TOP + 16, width: 40, height: 6, rx: 3, ...dim }, g);
    }
    el('circle', { cx: x + BOX_W - 22, cy: TOP + PANEL / 2, r: 9, ...dim }, g);

    // Window fill level = contents / capacity, clipped to the round window
    const clipId = `${id}-clip-${kind}`;
    const clip = el('clipPath', { id: clipId }, defs);
    el('circle', { cx, cy: CY, r: WIN_R }, clip);
    const fill = el('rect', {
      x: cx - WIN_R, width: 2 * WIN_R, y: CY + WIN_R, height: 0,
      fill: kind === 'dryer' ? C.dryerFill : C.light, 'fill-opacity': 0.4, 'clip-path': `url(#${clipId})`,
    }, g);

    const ring = el('circle', { cx, cy: CY, r: RING_R, ...dim, 'stroke-width': 2 }, g);
    el('circle', { cx, cy: CY, r: WIN_R, ...dim }, g);

    const lx = x + BOX_W - 50, ly = TOP + PANEL / 2;
    const halo = el('circle', { cx: lx, cy: ly, r: 14, fill: `url(#${gid})`, opacity: 0 }, g);
    const dot  = el('circle', { cx: lx, cy: ly, r: 4.5, fill: C.line, 'fill-opacity': 0.25 }, g);

    // Light and ring are binary ("running" = any contents); the fill is continuous
    return function set(contents) {
      const level = Math.max(0, Math.min(1, contents / capacity));
      const h = 2 * WIN_R * level;
      fill.setAttribute('y', CY + WIN_R - h);
      fill.setAttribute('height', h);

      const on = contents > 1e-3 * capacity;
      halo.setAttribute('opacity', on ? 0.45 : 0);
      dot.setAttribute('fill', on ? C.light : C.line);
      dot.setAttribute('fill-opacity', on ? 1 : 0.25);
      ring.setAttribute('stroke', on ? C.light : C.line);
      ring.setAttribute('stroke-opacity', on ? 0.9 : 0.35);
    };
  }

  const setWasher = machine(x0, 'washer');
  const setDryer  = machine(x1, 'dryer');

  // ── Play/pause button (fixed screen size, matches plotFn) ────────────────
  let paused = false;
  let last   = null;

  if (C.showPlayButton) {
    const BTN_X = W - 24, BTN_Y = 20, BTN_R = 13;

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
      if (!paused) last = null;
      iconPause.setAttribute('display', paused ? 'none' : 'inline');
      iconPlay.setAttribute('display',  paused ? 'inline' : 'none');
      btn.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
    }

    btn.addEventListener('click', toggle);
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
    btn.addEventListener('focus', () => border.setAttribute('stroke-opacity', 0.9));
    btn.addEventListener('blur',  () => border.setAttribute('stroke-opacity', 0.3));
  }

  document.getElementById(id).appendChild(svg);

  // ── Animation loop ───────────────────────────────────────────────────────
  let time = 0;
  function loop(ts) {
    const dt = last === null ? 0 : Math.min((ts - last) / 1000, 0.05);
    last = ts;
    if (!paused) time += dt;

    setWasher(integrate(time - OFFSET, time));
    setDryer(integrate(time - 2 * OFFSET, time - OFFSET));

    // Stream opacity is the flow rate through that pipe (peak rate = 1)
    setIn(u(time), time);
    setMid(u(time - OFFSET), time);
    setOut(u(time - 2 * OFFSET), time);

    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
