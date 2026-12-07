/*!
 * pixel-rain.js: reveals a pixelated map as "pixel drops" erase an opaque white cover.
 *
 * Usage:
 *   <div id="my-map"></div>
 *   <script src="pixel-rain.js"></script>
 *   <script>pixelRain('my-map', { src: 'photo.jpg' });</script>   // first arg: id or element
 *
 * Size it with your own CSS on the element (default: width min(100%, 990px)); the aspect ratio
 * follows the grid. Optional page-background hint: --pr-bg on the element.
 * Click / Space / Enter pauses, resumes, and replays when finished.
 * Returns { toggle(), restart() }.
 *
 * Options (all optional; defaults in DEFAULTS below):
 *   src          (required) image URL to pixelate. Cross-origin images need CORS headers.
 *   crossOrigin  'anonymous' (default) | 'use-credentials' | '' to disable
 *   cols         grid width in cells (rows follow the image's aspect ratio). Fewer = chunkier. Default 165
 *   cell         backing-store px per cell (default 6)
 *   mode         'color' (default; true RGB per cell) | 'ramp' (luminance mapped onto from -> to)
 *   posterize    colors per channel in 'color' mode, e.g. 4 for a flat retro look (0 = off)
 *   from, to     RGB endpoints [r,g,b] of the 'ramp' mode; lo, hi: luminance range mapped across it
 *   cover        color of the cover layer (default '#fff'); use off-white if your image has white regions
 *   dropSize     multiplier on splat radius (default 1)
 *   first        [x, y] fractions where the intro drop lands (default: image center)
 *   tilt (deg), slow, tiltBack (s)   intro: starting tilt, slow-motion fall time, tilt-back time
 *   rate0, doubling, rateMax          drops/s at start, seconds to double, cap
 *   onDone       callback when the reveal completes
 *   label        aria-label
 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    cols: 165, rows: 93, cell: 6,
    from: [220, 233, 240], to: [52, 66, 74],
    tilt: 45, slow: 2.0, tiltBack: 1.4, first: null,   // first: [x, y] fractions; default = map spot / image center
    src: null, crossOrigin: 'anonymous', mode: 'color', posterize: 0, lo: 140, hi: 250,
    cover: '#fff', dropSize: 1, onDone: null,
    rate0: 1.1, doubling: 3.2, rateMax: 360,
    label: 'An image being revealed by falling pixels. Click to pause or resume.'
  };

  const CSS = `.pixel-rain { position:relative; width:min(100%,990px); overflow:hidden; background:var(--pr-bg,transparent);
  cursor:pointer; outline-offset:3px; -webkit-tap-highlight-color:transparent; }
.pixel-rain canvas { position:absolute; inset:0; width:100%; height:100%; display:block; }
.pixel-rain .plane { position:absolute; inset:0; background:#fff; box-shadow:0 10px 28px rgba(0,0,0,.28); will-change:transform; }
.pixel-rain .plane canvas { image-rendering:pixelated; }
.pixel-rain .fx { pointer-events:none; }
.pixel-rain .hint { position:absolute; right:10px; bottom:10px; padding:5px 10px; font:13px/1.2 system-ui,sans-serif;
  color:#fff; background:rgba(20,24,28,.78); border-radius:3px; pointer-events:none; transition:opacity .2s; }
.pixel-rain .hint:empty { opacity:0; }`;
  function injectStyle() {
    if (document.getElementById('pixel-rain-style')) return;
    const s = document.createElement('style'); s.id = 'pixel-rain-style'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  function pixelRain(target, opts) {
    opts = opts || {};
  // ---------- config (from options) ----------
  const o = Object.assign({}, DEFAULTS, opts);
  const { cell: CELL, tilt: TILT, slow: SLOW, tiltBack: TILT_BACK, dropSize: DROP, cover: COVER,
          rate0: RATE0, doubling: DOUBLING, rateMax: RATE_MAX } = o;
  let COLS, ROWS, N, RS, FIRST, colors;   // set by begin() once the grid is known
  const PAL = Array.from({ length: 16 }, (_, q) =>
    'rgb(' + o.from.map((v, k) => Math.round(v + (o.to[k] - v) * q / 15)).join(',') + ')');

  // ---------- setup ----------
  const stage = typeof target === 'string' ? document.getElementById(target) : target;
  if (!stage) throw new Error('pixelRain: target element not found');
  injectStyle();
  stage.classList.add('pixel-rain'); stage.tabIndex = 0; stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', o.label); stage.style.aspectRatio = '16/9';              // placeholder until the image is sized
  stage.innerHTML = '<div class="plane"><canvas class="base"></canvas><canvas class="cover"></canvas></div><canvas class="fx"></canvas><div class="hint" aria-live="polite"></div>';
  const plane = stage.querySelector('.plane'); plane.style.background = COVER;
  function run() {
  const base = stage.querySelector('.base'), cover = stage.querySelector('.cover'), fx = stage.querySelector('.fx'), hint = stage.querySelector('.hint');
  base.width = cover.width = COLS * CELL; base.height = cover.height = ROWS * CELL;
  const bctx = base.getContext('2d'), cctx = cover.getContext('2d'), f = fx.getContext('2d');
  let W, H, DPR, D, cw, ch;

  function resize() {
    const r = stage.getBoundingClientRect();
    W = r.width; H = r.height; DPR = Math.min(window.devicePixelRatio || 1, 2);
    fx.width = W * DPR; fx.height = H * DPR;
    D = W * 2; stage.style.perspective = D + 'px';
    cw = W / COLS; ch = H / ROWS;
  }
  new ResizeObserver(resize).observe(stage); resize();

  // Project a canvas-local point through rotateX(deg) scale(s) under CSS perspective D.
  function proj(px, py, deg) {
    const th = deg * Math.PI / 180, s = 1 - 0.22 * (deg / TILT);
    const x = (px - W / 2) * s, y = (py - H / 2) * s, k = D / (D - y * Math.sin(th));
    return [W / 2 + x * k, H / 2 + y * Math.cos(th) * k];
  }

  // ---------- state ----------
  const revealed = new Uint8Array(N), order = Array.from({ length: N }, (_, i) => i);
  let left, ptr, t, acc, drops, parts, intro, done, userPaused = false, inView = true, raf = 0, last = 0;

  const rand = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, u) => a + (b - a) * u;
  const smooth = u => u * u * (3 - 2 * u);

  function paint(i, j) {
    if (i < 0 || j < 0 || i >= COLS || j >= ROWS) return;
    const id = j * COLS + i;
    if (revealed[id]) return;
    revealed[id] = 1; left--;
    cctx.clearRect(i * CELL, j * CELL, CELL, CELL);   // erase the white cover over this cell
  }
  function blob(ci, cj, r) {                       // rough disc: jittered radius gives ragged edges
    const R = Math.ceil(r) + 1;                     // integer bounds: r is fractional, cell indices must not be
    for (let dj = -R; dj <= R; dj++)
      for (let di = -R; di <= R; di++)
        if (Math.hypot(di, dj) + rand(-.8, .8) <= r) paint(ci + di, cj + dj);
  }
  function burst(x, y, n, speed, col) {
    for (let k = 0; k < n; k++) {
      const a = rand(0, 6.283), v = rand(.25, 1) * speed;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rand(.2, .4), sz: rand(.4, .8) * cw * 1.2, col });
    }
  }

  function reset() {
    for (let id = 0; id < N; id++) { bctx.fillStyle = colors[id]; bctx.fillRect((id % COLS) * CELL, ((id / COLS) | 0) * CELL, CELL, CELL); }  // full pixelated map underneath
    cctx.globalCompositeOperation = 'source-over'; cctx.fillStyle = COVER; cctx.fillRect(0, 0, cover.width, cover.height);  // opaque white cover
    revealed.fill(0); left = N; ptr = 0; t = 0; acc = .5; done = false;
    drops = []; parts = [];
    for (let i = N - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [order[i], order[j]] = [order[j], order[i]]; }
    const ci = Math.round(FIRST[0] * COLS), cj = Math.round(FIRST[1] * ROWS);
    intro = { ci, cj, u: 0, landed: false, col: colors[cj * COLS + ci] };
    hint.textContent = '';
  }

  // ---------- simulation ----------
  const T0 = SLOW + TILT_BACK;
  const rate = rt => Math.min(RATE_MAX, RATE0 * Math.pow(2, rt / DOUBLING));

  function tiltDeg() { return t < SLOW ? TILT : TILT * (1 - smooth(Math.min(1, (t - SLOW) / TILT_BACK))); }

  function step(dt) {
    t += dt;
    const deg = tiltDeg();
    plane.style.transform = `rotateX(${deg}deg) scale(${1 - 0.22 * (deg / TILT)})`;

    if (!intro.landed) {
      // slow, steady fall for SLOW s, then accelerate while the canvas tilts back
      intro.u = t < SLOW ? .5 * t / SLOW : .5 + .5 * Math.pow(Math.min(1, (t - SLOW) / TILT_BACK), 1.7);
      const [tx, ty] = proj((intro.ci + .5) * cw, (intro.cj + .5) * ch, deg);
      intro.x = lerp(tx + W * .08, tx, intro.u); intro.y = lerp(-H * .06, ty, intro.u);
      intro.tx = tx; intro.ty = ty;
      intro.sz = lerp(W * .03, cw * 2.4, Math.pow(intro.u, 2));
      // wind spatter: small pixels shed from the drop, plus ambient streaks
      if (Math.random() < dt * 40) parts.push({ x: intro.x + rand(-6, 6), y: intro.y + rand(-6, 6), vx: -W * rand(.04, .12), vy: H * rand(.02, .1),
        age: 0, life: rand(.5, 1.1), sz: rand(1.5, 3.2), col: '#6c767b' });
      if (Math.random() < dt * 22) parts.push({ x: rand(0, W * 1.1), y: -4, vx: -W * .06, vy: H * rand(.12, .3),
        age: 0, life: 2.5, sz: rand(1.5, 2.6), col: '#9aa4a8' });
      if (t >= T0) {
        intro.landed = true;
        blob(intro.ci, intro.cj, 5 * RS);
        burst((intro.ci + .5) * cw, (intro.cj + .5) * ch, 70, W * .22, intro.col);
        parts = parts.filter(p => p.life < 2);       // clear ambient rain once the plane is flat
      }
      return stepParts(dt);
    }

    // rain phase: rate ramps up exponentially
    const rt = t - T0, rr = rate(rt);
    acc += rr * dt;
    while (acc >= 1 && ptr < N) {
      acc -= 1;
      while (ptr < N && revealed[order[ptr]]) ptr++;
      if (ptr >= N) break;
      const id = order[ptr++], ci = id % COLS, cj = (id / COLS) | 0;
      drops.push({ ci, cj, age: 0, dur: Math.max(.06, .75 / (1 + rr / 6)), r: (rr < 5 ? rand(3, 4.6) : rand(.8, 2.6)) * RS, col: colors[id] });
    }
    for (let k = drops.length - 1; k >= 0; k--) {
      const d = drops[k]; d.age += dt;
      if (d.age >= d.dur) {
        blob(d.ci, d.cj, d.r); paint(d.ci, d.cj);
        const n = rr < 8 ? (3 + d.r * 2.5) | 0 : rr < 60 ? 2 : 0;   // splash fades out as the rain intensifies
        if (n) burst((d.ci + .5) * cw, (d.cj + .5) * ch, n, W * .05 * (1 + d.r / 3), d.col);
        drops.splice(k, 1);
      }
    }
    stepParts(dt);
    if (left <= 0 && !drops.length && !parts.length) finish();
  }

  function stepParts(dt) {
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k]; p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.age >= p.life || p.y > H + 10 || p.x < -20) parts.splice(k, 1);
    }
  }

  // ---------- render ----------
  function draw() {
    f.setTransform(DPR, 0, 0, DPR, 0, 0); f.clearRect(0, 0, W, H);
    for (const p of parts) {
      f.globalAlpha = Math.max(0, 1 - p.age / p.life) * .7; f.fillStyle = p.col;
      f.fillRect(p.x - p.sz / 2, p.y - p.sz / 2, p.sz, p.sz);
    }
    f.globalAlpha = 1;
    if (!intro.landed) {                                 // the hero drop: pixel with a stepped motion trail
      const dx = intro.x - intro.tx, dy = intro.y - intro.ty, len = Math.hypot(dx, dy) || 1;
      for (let k = 7; k >= 1; k--) {
        f.globalAlpha = .5 * (1 - k / 8); f.fillStyle = '#6c767b';
        const s = intro.sz * (1 - k * .08), o = k * intro.sz * .9;
        f.fillRect(intro.x - s / 2 + dx / len * o, intro.y - s / 2 + dy / len * o, s, s);
      }
      f.globalAlpha = 1; f.fillStyle = intro.col; f.strokeStyle = '#2d363b'; f.lineWidth = 1.5;
      f.fillRect(intro.x - intro.sz / 2, intro.y - intro.sz / 2, intro.sz, intro.sz);
      f.strokeRect(intro.x - intro.sz / 2, intro.y - intro.sz / 2, intro.sz, intro.sz);
    }
    const dense = drops.length > 10;
    for (const d of drops) {                             // top-down view: sprite shrinks onto its shadow
      if (dense) { const u = d.age / d.dur; f.globalAlpha = .6 * u; f.fillStyle = d.col; f.fillRect((d.ci + .5) * cw - cw * .7, (d.cj + .5) * ch - ch * .7, cw * 1.4, ch * 1.4); continue; }
      const u = d.age / d.dur, x = (d.ci + .5) * cw, y = (d.cj + .5) * ch, s = cw * (1 + 1.6 * (1 - u) * (1 - u)) * 1.4;
      f.globalAlpha = .22 * u; f.fillStyle = '#000'; f.fillRect(x - cw * .7, y - ch * .7, cw * 1.4, ch * 1.4);
      f.globalAlpha = Math.min(1, u * 4); f.fillStyle = d.col; f.strokeStyle = '#2d363b'; f.lineWidth = 1;
      f.fillRect(x - s / 2, y - s / 2 - (1 - u) * ch * 3, s, s); f.strokeRect(x - s / 2, y - s / 2 - (1 - u) * ch * 3, s, s);
    }
    f.globalAlpha = 1;
  }

  // ---------- loop / controls ----------
  const running = () => !userPaused && inView && !done;
  function loop(now) {
    raf = 0; if (!running()) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    step(dt); draw();
    if (running()) raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf && running()) { last = performance.now(); raf = requestAnimationFrame(loop); } }
  function finish() { done = true; draw(); hint.textContent = '↻ Click to replay'; if (o.onDone) o.onDone(); }

  function toggle() {
    if (done) { reset(); kick(); return; }
    userPaused = !userPaused;
    hint.textContent = userPaused ? '❚❚ Paused. Click to resume' : '';
    kick();
  }
  stage.addEventListener('click', toggle);
  stage.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; kick(); }, { threshold: .25 }).observe(stage);

  reset();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {   // no animation: show the finished map
    for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) paint(i, j);
    plane.style.transform = 'none'; done = true;
  } else { step(0); draw(); kick(); }

  return { toggle, restart: () => { reset(); kick(); } };
  }

  // ---------- grid source: the image ----------
  const api = { toggle() {}, restart() {} };
  const begin = (cols, rows, cs, first) => {
    COLS = cols; ROWS = rows; N = cols * rows; colors = cs; FIRST = o.first || first;
    RS = DROP * cols / 165;                         // drop radius scales with grid width
    stage.style.aspectRatio = cols + '/' + rows;
    Object.assign(api, run());
  };
  const fail = e => {
    console.error('pixelRain:', e);
    stage.querySelector('.hint').textContent = e.name === 'SecurityError' ? 'pixelRain: image blocked by CORS (see crossOrigin)' : 'pixelRain: ' + e.message;
  };
  const mk = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  function fromImage(img) {
    const cols = o.cols, rows = Math.max(1, Math.round(cols * img.naturalHeight / img.naturalWidth));
    let s = img, w = img.naturalWidth, h = img.naturalHeight;
    while (w / 2 > cols) {                          // halve repeatedly: avoids aliasing on big downscales
      w = Math.ceil(w / 2); h = Math.ceil(h / 2);
      const c = mk(w, h); c.getContext('2d').drawImage(s, 0, 0, w, h); s = c;
    }
    const c = mk(cols, rows), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, cols, rows);
    const px = g.getImageData(0, 0, cols, rows).data, P = o.posterize, cs = new Array(cols * rows);
    const q = v => P > 1 ? Math.round(Math.round(v / 255 * (P - 1)) / (P - 1) * 255) : v;
    for (let i = 0; i < cs.length; i++) {
      const a = px[i * 4 + 3] / 255, r = px[i * 4] * a + 255 * (1 - a), gg = px[i * 4 + 1] * a + 255 * (1 - a), b = px[i * 4 + 2] * a + 255 * (1 - a);
      if (o.mode === 'ramp') {
        const l = .299 * r + .587 * gg + .114 * b, k = Math.round(Math.min(1, Math.max(0, (o.hi - l) / (o.hi - o.lo))) * 15);
        cs[i] = PAL[k];
      } else cs[i] = 'rgb(' + q(r) + ',' + q(gg) + ',' + q(b) + ')';
    }
    begin(cols, rows, cs, [.5, .5]);
  }

  if (o.src) {
    const img = new Image();
    if (o.crossOrigin) img.crossOrigin = o.crossOrigin;
    img.onload = () => { try { fromImage(img); } catch (e) { fail(e); } };
    img.onerror = () => fail(new Error('could not load ' + o.src));
    img.src = o.src;
  } else throw new Error('pixelRain: the src option (image URL) is required');

  return { toggle: () => api.toggle(), restart: () => api.restart() };
  }

  global.pixelRain = pixelRain;
  if (typeof module !== 'undefined') module.exports = pixelRain;
})(typeof window !== 'undefined' ? window : globalThis);
