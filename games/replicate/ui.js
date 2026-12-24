'use strict';
// Rendering and input. The renderer is recursive on purpose: the core tile of scale n draws scale n-1 live,
// so zooming between scales is one continuous camera move and never a cut.
(function () {
  const S = window.S, { DIRS, LEVELS, RECIPES, PLANET } = S;
  const cv = document.getElementById('cv'), ctx0 = cv.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const SAVE = 'replicate.v1';
  const COL = { r1: '#9aa3ad', r2: '#d4894a', p1: '#dfe6ee', p2: '#e6bd5c', c: '#ff7a1a', kit: '#f3ead7' };
  const YOU = '#ff7a1a';
  const THEME = [{ floor: '#1e2925', line: '#28362f' }, { floor: '#24262b', line: '#2f3238' }, { floor: '#283222', line: '#323e2b' }];
  const BODY = { press: '#46515f', winder: '#5b4a3a', assembler: '#3c5160', replicator: '#1a1410', extractor: '#3a3f47', belt: '#2d3138', bridge: '#4a4236' };

  // Touch devices get a different shell: no hover, no keyboard, fat buttons, pan and pinch on the board.
  const qs = new URLSearchParams(location.search);
  const TOUCH = qs.get('touch') === '1' ? true : qs.get('touch') === '0' ? false
    : (matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints | 0) > 0);
  if (TOUCH) document.body.classList.add('touch');
  const ARROW = ['→', '↓', '←', '↑'];
  const LAND = () => innerHeight <= 540; // must match the @media (max-height:540px) block in index.html

  let g = ctx0, W = 0, H = 0, DPR = 1, now = 0;
  let G = load() || S.newGame();
  let tool = null, dir = 0, hover = null, paused = false, speed = 1, trans = null;
  let painting = false, removing = false, lastTile = null, infoMsg = '', infoBad = false;
  const cam = { z: 1, x: 0, y: 0 };            // the player's own pan/pinch on top of the fitted board
  const ptrs = new Map();                       // live pointers, so two fingers never fight over one gesture
  let pinch = null, undoPlace = null, railEls = null;
  const thumbs = [0, 1, 2].map(() => document.createElement('canvas'));
  let thumbT = 0;
  const pv = { yaw: 0, pitch: 0, drag: null, moved: false, faced: false };
  const stars = Array.from({ length: 160 }, (_, i) => [(Math.sin(i * 91.7) * 0.5 + 0.5), (Math.sin(i * 47.3 + 2) * 0.5 + 0.5), (i % 3) * 0.4 + 0.4]);

  // ---------- layout
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR;
    vrect = null;
  }
  let vrect = null;
  function viewRect() {
    if (!TOUCH) {
      const wide = W > 820;
      const x = wide ? 150 : 8, r = wide ? 268 : 8, y = wide ? 62 : 100, b = wide ? 104 : 232;
      return { x, y, w: Math.max(50, W - x - r), h: Math.max(50, H - y - b) };
    }
    if (vrect) return vrect;
    // On a phone the panels move with the orientation and the safe area, so ask the layout where they are.
    const pad = 6, box = (id) => { const e = $(id); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
    const top = box('top'), tools = box('tools'), rail = box('rail'), goal = box('goal');
    let x = pad, r = pad, b = pad;
    const y = top ? top.bottom + pad : pad;
    if (LAND()) { // landscape: parts run down the left, the rail sits on the right, the goal sheet floats over
      if (tools) x = tools.right + pad;
      if (rail) r = W - rail.left + pad;
    } else {
      for (const e of [tools, rail, goal]) if (e) b = Math.max(b, H - e.top + pad);
    }
    vrect = { x, y, w: Math.max(50, W - x - r), h: Math.max(50, H - y - b) };
    return vrect;
  }
  function userCam(n) { // the fitted board, plus whatever the player has panned and pinched to
    const f = fitCam(n);
    if (cam.z === 1 && !cam.x && !cam.y) return f;
    const v = viewRect(), cx = v.x + v.w / 2, cy = v.y + v.h / 2;
    return { ts: f.ts * cam.z, ox: cx + (f.ox - cx) * cam.z + cam.x, oy: cy + (f.oy - cy) * cam.z + cam.y };
  }
  function clampCam(n) {
    cam.z = Math.max(1, Math.min(6, cam.z));
    if (cam.z === 1) { cam.x = cam.y = 0; return; }
    const v = viewRect(), D = LEVELS[n], f = fitCam(n), bw = D.w * f.ts * cam.z, bh = D.h * f.ts * cam.z;
    const mx = Math.max(0, (bw - v.w) / 2), my = Math.max(0, (bh - v.h) / 2);
    cam.x = Math.max(-mx, Math.min(mx, cam.x)); cam.y = Math.max(-my, Math.min(my, cam.y));
  }
  const resetCam = () => { cam.z = 1; cam.x = cam.y = 0; };
  function fitCam(n) {
    const v = viewRect(), D = LEVELS[n], ts = Math.min(v.w / D.w, v.h / D.h);
    return { ts, ox: v.x + (v.w - D.w * ts) / 2, oy: v.y + (v.h - D.h * ts) / 2 };
  }
  function innerCam(n, px, py, s2) { // where scale n sits inside a core tile of size s2
    const D = LEVELS[n], ts = Math.min(s2 * 0.9 / D.w, s2 * 0.9 / D.h);
    return { ts, ox: px + (s2 - D.w * ts) / 2, oy: py + (s2 - D.h * ts) / 2 };
  }
  function zoomCam(hi, e) { // e=0: scale hi-1 fills the view through hi's core. e=1: hi fits the view.
    const lo = hi - 1, F = fitCam(lo), C1 = fitCam(hi), Dl = LEVELS[lo], core = LEVELS[hi].core;
    const k = Math.min(0.9 / Dl.w, 0.9 / Dl.h), s0 = F.ts / k, T0 = s0 / 2, T1 = C1.ts;
    const ox0 = F.ox - (s0 - Dl.w * F.ts) / 2 - core[0] * T0, oy0 = F.oy - (s0 - Dl.h * F.ts) / 2 - core[1] * T0;
    const T = Math.exp(Math.log(T0) * (1 - e) + Math.log(T1) * e), f = (T - T1) / (T0 - T1);
    return { ts: T, ox: C1.ox + (ox0 - C1.ox) * f, oy: C1.oy + (oy0 - C1.oy) * f };
  }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // ---------- primitives
  function rr(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); }
  function drawItem(it, x, y, r) {
    g.fillStyle = g.strokeStyle = COL[it];
    if (it === 'r1') { g.beginPath(); g.moveTo(x - r, y - r * 0.3); g.lineTo(x - r * 0.2, y - r); g.lineTo(x + r, y - r * 0.4); g.lineTo(x + r * 0.7, y + r * 0.8); g.lineTo(x - r * 0.6, y + r); g.closePath(); g.fill(); }
    else if (it === 'r2') { g.lineWidth = r * 0.55; g.beginPath(); g.arc(x, y, r * 0.7, 0, 7); g.stroke(); }
    else if (it === 'p1') { g.fillRect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7); }
    else if (it === 'p2') { g.lineWidth = r * 0.3; g.beginPath(); g.arc(x, y, r * 0.85, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, r * 0.35, 0, 7); g.stroke(); }
    else if (it === 'c') { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos(i * 1.0472) * r, y + Math.sin(i * 1.0472) * r); g.closePath(); g.fill(); g.fillStyle = '#fff4e6'; g.beginPath(); g.arc(x, y, r * 0.3, 0, 7); g.fill(); }
    else { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fill(); }
  }
  function limb(x0, y0, x1, y1, bend, w, c0, c1) {
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
    const ex = mx - dy / l * bend, ey = my + dx / l * bend;
    g.lineCap = 'round'; g.lineWidth = w; g.strokeStyle = c0; g.beginPath(); g.moveTo(x0, y0); g.lineTo(ex, ey); g.stroke();
    g.lineWidth = w * 0.72; g.strokeStyle = c1; g.beginPath(); g.moveTo(ex, ey); g.lineTo(x1, y1); g.stroke();
    g.fillStyle = '#14161a'; g.beginPath(); g.arc(ex, ey, w * 0.3, 0, 7); g.fill();
    const a = Math.atan2(y1 - ey, x1 - ex); g.lineWidth = w * 0.3; g.strokeStyle = '#f3ead7';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 + Math.cos(a + s * 0.7) * w * 0.8, y1 + Math.sin(a + s * 0.7) * w * 0.8); g.stroke(); }
  }

  // ---------- one scale
  function drawLevel(n, cam, top) {
    const L = G.levels[n], D = LEVELS[n], ts = cam.ts, th = THEME[n], fine = ts >= 9;
    const X = (x) => cam.ox + x * ts, Y = (y) => cam.oy + y * ts;
    const x0 = Math.max(0, Math.floor(-cam.ox / ts)), y0 = Math.max(0, Math.floor(-cam.oy / ts));
    const lim = g === ctx0 ? [W, H] : [g.canvas.width, g.canvas.height];
    const x1 = Math.min(L.w, Math.ceil((lim[0] - cam.ox) / ts)), y1 = Math.min(L.h, Math.ceil((lim[1] - cam.oy) / ts));
    g.fillStyle = th.floor; rr(X(0) - ts * 0.15, Y(0) - ts * 0.15, L.w * ts + ts * 0.3, L.h * ts + ts * 0.3, ts * 0.3); g.fill();
    if (fine) {
      g.strokeStyle = th.line; g.lineWidth = 1; g.beginPath();
      for (let x = x0; x <= x1; x++) { g.moveTo(X(x), Y(y0)); g.lineTo(X(x), Y(y1)); }
      for (let y = y0; y <= y1; y++) { g.moveTo(X(x0), Y(y)); g.lineTo(X(x1), Y(y)); }
      g.stroke();
    }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * L.w + x, b = L.block[i], d = L.dep[i];
      if (b === 1) { g.fillStyle = '#15171b'; rr(X(x) + ts * 0.12, Y(y) + ts * 0.12, ts * 0.76, ts * 0.76, ts * 0.12); g.fill(); }
      else if (b === 2) {
        g.fillStyle = '#1b3b55'; g.fillRect(X(x), Y(y), ts + 0.5, ts + 0.5);
        if (fine) { g.strokeStyle = 'rgba(140,190,230,.25)'; g.lineWidth = 1; g.beginPath(); const o = Math.sin(now * 1.5 + x + y) * ts * 0.06; g.moveTo(X(x) + ts * 0.2, Y(y) + ts * 0.4 + o); g.lineTo(X(x) + ts * 0.8, Y(y) + ts * 0.4 + o); g.moveTo(X(x) + ts * 0.3, Y(y) + ts * 0.7 - o); g.lineTo(X(x) + ts * 0.7, Y(y) + ts * 0.7 - o); g.stroke(); }
      }
      if (d) {
        g.fillStyle = 'rgba(0,0,0,.28)'; rr(X(x) + 1, Y(y) + 1, ts - 2, ts - 2, ts * 0.2); g.fill();
        if (fine) for (let k = 0; k < 4; k++) drawItem(d, X(x) + ts * (0.3 + 0.4 * (k % 2)) + Math.sin(i * 7 + k) * ts * 0.05, Y(y) + ts * (0.3 + 0.4 * (k >> 1)) + Math.cos(i * 3 + k) * ts * 0.05, ts * 0.13);
        else { g.fillStyle = COL[d]; g.fillRect(X(x) + ts * 0.25, Y(y) + ts * 0.25, ts * 0.5, ts * 0.5); }
      }
    }
    if (top && tool && tool !== 'remove') { // where the body can grow
      g.fillStyle = 'rgba(255,122,26,.05)';
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (!L.grid[y * L.w + x] && near(L, x, y)) g.fillRect(X(x) + 1, Y(y) + 1, ts - 2, ts - 2);
    }
    g.fillStyle = 'rgba(255,122,26,.10)'; // tissue: adjacent modules read as one body
    for (const m of L.list) { const s = m.t === 'core' ? 2 : 1; rr(X(m.x) - ts * 0.1, Y(m.y) - ts * 0.1, ts * s + ts * 0.2, ts * s + ts * 0.2, ts * 0.28); g.fill(); }
    for (const m of L.list) if (m.t !== 'arm' && vis(m)) drawMod(n, L, m, X(m.x), Y(m.y), ts);
    for (const m of L.list) if (m.t === 'arm' && vis(m)) drawArm(n, m, X(m.x), Y(m.y), ts);
    if (L.grab && n > 0) { const cx = X(D.core[0] + 1), cy = Y(D.core[1] + 1); g.strokeStyle = 'rgba(255,122,26,' + (1 - L.grab.t) + ')'; g.lineWidth = Math.max(1, ts * 0.06); g.beginPath(); g.moveTo(cx, cy); g.lineTo(X(L.grab.x + 0.5), Y(L.grab.y + 0.5)); g.stroke(); }
    if (top && hover && !trans) drawHover(n, L, X(hover.x), Y(hover.y), ts);
    function vis(m) { return m.x + 2 >= x0 && m.x - 1 <= x1 && m.y + 2 >= y0 && m.y - 1 <= y1; }
  }
  function near(L, x, y) { for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (S.at(L, x + i, y + j)) return true; return false; }

  function drawMod(n, L, m, px, py, ts) {
    const fine = ts >= 9, t = m.t;
    if (t === 'core') return drawCore(n, L, m, px, py, ts * 2);
    if (!fine) { g.fillStyle = t === 'replicator' ? YOU : BODY[t]; g.fillRect(px + ts * 0.1, py + ts * 0.1, ts * 0.8, ts * 0.8); if (m.item && S.isBelt(m)) { g.fillStyle = COL[m.item]; g.fillRect(px + ts * 0.3, py + ts * 0.3, ts * 0.4, ts * 0.4); } return; }
    const cx = px + ts / 2, cy = py + ts / 2, [dx, dy] = DIRS[m.d];
    if (S.isBelt(m)) {
      g.fillStyle = BODY[t]; rr(px + ts * 0.08, py + ts * 0.08, ts * 0.84, ts * 0.84, ts * 0.1); g.fill();
      if (t === 'bridge') { g.strokeStyle = '#8a7a5c'; g.lineWidth = ts * 0.06; g.strokeRect(px + ts * 0.1, py + ts * 0.1, ts * 0.8, ts * 0.8); }
      g.strokeStyle = 'rgba(243,234,215,.28)'; g.lineWidth = ts * 0.06; g.lineCap = 'round';
      const ph = (now * 1.2 * S.speedMul(G, n)) % 1;
      for (let k = -1; k < 2; k++) { const o = (k + ph) * ts * 0.34, bx = cx + dx * o, by = cy + dy * o, w = ts * 0.13; if (Math.abs(o) > ts * 0.36) continue; g.beginPath(); g.moveTo(bx - dx * w - dy * w, by - dy * w + dx * w); g.lineTo(bx, by); g.lineTo(bx - dx * w + dy * w, by - dy * w - dx * w); g.stroke(); }
      if (m.item) drawItem(m.item, cx + dx * (m.prog - 0.5) * ts, cy + dy * (m.prog - 0.5) * ts, ts * 0.17);
      return;
    }
    if (t === 'extractor') {
      g.fillStyle = BODY[t]; g.beginPath(); g.arc(cx, cy, ts * 0.4, 0, 7); g.fill();
      g.strokeStyle = COL[m.item] || '#888'; g.lineWidth = ts * 0.08; g.lineCap = 'round';
      const a = now * 3 * S.speedMul(G, n) * (m.out < 3 ? 1 : 0);
      for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a + k * 2.094) * ts * 0.27, cy + Math.sin(a + k * 2.094) * ts * 0.27); g.stroke(); }
      g.fillStyle = YOU; g.beginPath(); g.moveTo(cx + dx * ts * 0.5, cy + dy * ts * 0.5); g.lineTo(cx + dx * ts * 0.3 - dy * ts * 0.14, cy + dy * ts * 0.3 + dx * ts * 0.14); g.lineTo(cx + dx * ts * 0.3 + dy * ts * 0.14, cy + dy * ts * 0.3 - dx * ts * 0.14); g.fill();
      return;
    }
    if (t === 'replicator') return drawReplicator(n, L, m, px, py, ts);
    const R = RECIPES[t];
    g.fillStyle = BODY[t]; rr(px + ts * 0.07, py + ts * 0.07, ts * 0.86, ts * 0.86, ts * 0.16); g.fill();
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(cx, cy, ts * 0.27, 0, 7); g.fill();
    drawItem(R.out, cx, cy, ts * 0.15);
    if (m.busy) { g.strokeStyle = YOU; g.lineWidth = ts * 0.06; g.lineCap = 'butt'; g.beginPath(); g.arc(cx, cy, ts * 0.31, -1.57, -1.57 + m.prog * 6.283); g.stroke(); }
    let k = 0; for (const it in R.in) { g.fillStyle = COL[it]; for (let j = 0; j < (m.buf[it] || 0); j++) g.fillRect(px + ts * (0.13 + j * 0.08), py + ts * (0.8 - k * 0.09), ts * 0.06, ts * 0.06); k++; }
    g.fillStyle = COL[R.out]; for (let j = 0; j < m.out; j++) g.fillRect(px + ts * (0.81 - j * 0.08), py + ts * 0.13, ts * 0.06, ts * 0.06);
  }

  function repProgress(n, m) { const bom = LEVELS[n].bom; let a = 0, b = 0; for (const it in bom) { a += Math.min(bom[it], m.buf[it] || 0); b += bom[it]; } return m.gest > 0 ? 1 : a / b; }
  function drawReplicator(n, L, m, px, py, ts) {
    const p = repProgress(n, m), D = LEVELS[n], th = thumbs[n], pad = ts * 0.1, w = ts - pad * 2;
    g.fillStyle = BODY.replicator; rr(px + ts * 0.05, py + ts * 0.05, ts * 0.9, ts * 0.9, ts * 0.16); g.fill();
    if (th.width > 1) { // the thing being built is a copy of this whole scale, so draw this scale into it
      const hh = w * D.h / D.w; g.save(); g.beginPath(); g.rect(px + pad, py + pad + w * (1 - p), w, w * p); g.clip();
      g.globalAlpha = 0.9; g.drawImage(th, px + pad, py + pad + (w - hh) / 2, w, hh); g.restore();
    }
    g.strokeStyle = YOU; g.lineWidth = Math.max(1, ts * 0.05); g.setLineDash([ts * 0.12, ts * 0.08]); g.lineDashOffset = -now * ts * 0.2;
    rr(px + ts * 0.05, py + ts * 0.05, ts * 0.9, ts * 0.9, ts * 0.16); g.stroke(); g.setLineDash([]);
    if (m.gest > 0) { g.fillStyle = 'rgba(255,190,120,' + (0.25 + 0.25 * Math.sin(now * 12)) + ')'; rr(px + ts * 0.05, py + ts * 0.05, ts * 0.9, ts * 0.9, ts * 0.16); g.fill(); }
  }

  function drawCore(n, L, m, px, py, s2) {
    if (n === 0) {
      g.fillStyle = '#15171b'; rr(px + s2 * 0.04, py + s2 * 0.04, s2 * 0.92, s2 * 0.92, s2 * 0.12); g.fill();
      g.strokeStyle = YOU; g.lineWidth = Math.max(1, s2 * 0.025); g.stroke();
      if (s2 < 18) { g.fillStyle = YOU; g.beginPath(); g.arc(px + s2 / 2, py + s2 / 2, s2 * 0.22, 0, 7); g.fill(); return; }
      const cx = px + s2 / 2, cy = py + s2 / 2, ts = s2 / 2; let hx, hy;
      if (L.grab) { const e = Math.sin(L.grab.t * Math.PI), tx = px + (L.grab.x - m.x + 0.5) * ts, ty = py + (L.grab.y - m.y + 0.5) * ts; hx = cx + (tx - cx) * e; hy = cy + (ty - cy) * e - (1 - e) * s2 * 0.3; }
      else { hx = cx + Math.cos(now * 0.7) * s2 * 0.26; hy = cy - s2 * 0.3 + Math.sin(now * 1.1) * s2 * 0.04; }
      g.fillStyle = '#2a2e35'; g.beginPath(); g.arc(cx, cy, s2 * 0.2, 0, 7); g.fill();
      g.fillStyle = YOU; g.beginPath(); g.arc(cx, cy, s2 * 0.12, 0, 7); g.fill();
      limb(cx, cy, hx, hy, s2 * 0.16, s2 * 0.085, YOU, '#ffb070');
      if (s2 > 70) { g.fillStyle = 'rgba(243,234,215,.75)'; g.font = `600 ${Math.round(s2 * 0.09)}px system-ui`; g.textAlign = 'center'; g.fillText('YOU', cx, py + s2 * 0.9); }
      return;
    }
    g.fillStyle = '#0c0e11'; rr(px + s2 * 0.02, py + s2 * 0.02, s2 * 0.96, s2 * 0.96, s2 * 0.06); g.fill();
    if (s2 >= 26) drawLevel(n - 1, innerCam(n - 1, px, py, s2), false); // the scale below, alive inside this tile
    else { g.fillStyle = YOU; g.fillRect(px + s2 * 0.3, py + s2 * 0.3, s2 * 0.4, s2 * 0.4); }
    g.strokeStyle = YOU; g.lineWidth = Math.max(1, Math.min(3, s2 * 0.02)); rr(px + s2 * 0.02, py + s2 * 0.02, s2 * 0.96, s2 * 0.96, s2 * 0.06); g.stroke();
  }

  function armPose(m, px, py, ts) {
    const a0 = (m.sd === undefined ? (m.d + 2) % 4 : m.sd) * Math.PI / 2, a1 = m.d * Math.PI / 2;
    let df = ((a1 - a0) % 6.2832 + 9.4248) % 6.2832 - 3.1416; if (Math.abs(df + 3.1416) < 1e-3) df = 3.1416;
    const e = ease(Math.max(0, Math.min(1, m.ph))), a = a0 + df * e, r = ts * (1 - 0.3 * Math.sin(Math.PI * e));
    return [px + ts / 2 + Math.cos(a) * r, py + ts / 2 + Math.sin(a) * r];
  }
  function drawArm(n, m, px, py, ts) {
    const cx = px + ts / 2, cy = py + ts / 2, [hx, hy] = armPose(m, px, py, ts);
    if (ts < 9) { g.fillStyle = YOU; g.fillRect(px + ts * 0.25, py + ts * 0.25, ts * 0.5, ts * 0.5); if (ts >= 4) { g.strokeStyle = '#ffb070'; g.lineWidth = Math.max(1, ts * 0.15); g.beginPath(); g.moveTo(cx, cy); g.lineTo(hx, hy); g.stroke(); } return; }
    if (n > 0 && thumbs[n - 1].width > 1) { // at every scale above the bench, the mover is a whole copy of the scale below
      const D = LEVELS[n - 1], w = ts * 0.8, hh = w * D.h / D.w;
      g.fillStyle = '#0c0e11'; rr(px + ts * 0.08, py + ts * 0.08, ts * 0.84, ts * 0.84, ts * 0.12); g.fill();
      g.globalAlpha = 0.8; g.drawImage(thumbs[n - 1], px + ts * 0.1, cy - hh / 2, w, hh); g.globalAlpha = 1;
      g.strokeStyle = 'rgba(255,122,26,.7)'; g.lineWidth = Math.max(1, ts * 0.03); rr(px + ts * 0.08, py + ts * 0.08, ts * 0.84, ts * 0.84, ts * 0.12); g.stroke();
    } else { g.fillStyle = '#2a2e35'; g.beginPath(); g.arc(cx, cy, ts * 0.3, 0, 7); g.fill(); }
    g.fillStyle = YOU; g.beginPath(); g.arc(cx, cy, ts * 0.15, 0, 7); g.fill();
    limb(cx, cy, hx, hy, ts * 0.2, ts * 0.12, YOU, '#ffb070');
    if (m.hold) drawItem(m.hold, hx, hy, ts * 0.16);
  }

  function drawHover(n, L, px, py, ts) {
    const m = S.at(L, hover.x, hover.y);
    if (tool === 'remove') { if (m && m.t !== 'core') { g.strokeStyle = '#ff6b5e'; g.lineWidth = 2; g.strokeRect(px + 2, py + 2, ts - 4, ts - 4); } return; }
    if (!tool) { if (m || L.dep[hover.y * L.w + hover.x]) { g.strokeStyle = 'rgba(243,234,215,.5)'; g.lineWidth = 1.5; const s = m && m.t === 'core' ? 2 : 1, ox = m && m.t === 'core' ? (m.x - hover.x) * ts : 0, oy = m && m.t === 'core' ? (m.y - hover.y) * ts : 0; g.strokeRect(px + ox + 1, py + oy + 1, ts * s - 2, ts * s - 2); } return; }
    const why = m && S.HAS_DIR[m.t] && (m.t === tool || (S.isBelt(m) && tool === 'belt')) ? null : S.check(G, n, tool, hover.x, hover.y);
    g.globalAlpha = 0.55;
    const ghost = { t: tool, x: hover.x, y: hover.y, d: dir, ph: 0, st: 0, sd: (dir + 2) % 4, hold: null, item: L.dep[hover.y * L.w + hover.x], prog: 0, buf: {}, out: 0, gest: 0 };
    if (tool === 'arm') drawArm(n, ghost, px, py, ts); else drawMod(n, L, ghost, px, py, ts);
    g.globalAlpha = 1;
    if (tool === 'arm') { // show the hand-over: from the tile behind to the tile in front
      const [dx, dy] = DIRS[dir], cx = px + ts / 2, cy = py + ts / 2;
      g.strokeStyle = why ? '#ff6b5e' : '#7fd18b'; g.lineWidth = Math.max(2, ts * 0.05); g.setLineDash([ts * 0.12, ts * 0.1]); g.beginPath(); g.moveTo(cx - dx * ts, cy - dy * ts); g.lineTo(cx + dx * ts, cy + dy * ts); g.stroke(); g.setLineDash([]);
      g.fillStyle = g.strokeStyle; g.beginPath(); g.moveTo(cx + dx * ts * 1.15, cy + dy * ts * 1.15); g.lineTo(cx + dx * ts * 0.85 - dy * ts * 0.15, cy + dy * ts * 0.85 + dx * ts * 0.15); g.lineTo(cx + dx * ts * 0.85 + dy * ts * 0.15, cy + dy * ts * 0.85 - dx * ts * 0.15); g.fill();
    }
    g.strokeStyle = why ? '#ff6b5e' : '#7fd18b'; g.lineWidth = 2; g.strokeRect(px + 1, py + 1, ts - 2, ts - 2);
  }

  function refreshThumbs() {
    for (let n = 0; n < 3 && n < G.unlocked; n++) {
      const D = LEVELS[n], th = thumbs[n], w = 160, h = Math.round(w * D.h / D.w);
      if (th.width !== w) { th.width = w; th.height = h; }
      const save = g; g = th.getContext('2d'); g.clearRect(0, 0, w, h);
      drawLevel(n, { ts: w / D.w, ox: 0, oy: 0 }, false); g = save;
    }
  }

  // ---------- planet
  function rot(v) {
    const ca = Math.cos(pv.yaw), sa = Math.sin(pv.yaw), cb = Math.cos(pv.pitch), sb = Math.sin(pv.pitch);
    const x = v[0] * ca + v[2] * sa, z = -v[0] * sa + v[2] * ca, y = v[1];
    return [x, y * cb - z * sb, y * sb + z * cb];
  }
  function facePlanet() { const v = G.planet.pts[G.planet.home].v; pv.yaw = Math.atan2(-v[0], v[2]); pv.pitch = Math.atan2(v[1], Math.hypot(v[0], v[2])); pv.faced = true; }
  function planetGeom() { const v = viewRect(); return { cx: v.x + v.w / 2, cy: v.y + v.h / 2, R: Math.min(v.w, v.h) * 0.44 }; }
  function drawPlanet(alpha) {
    const P = G.planet, { cx, cy, R } = planetGeom();
    g.globalAlpha = alpha;
    for (const s of stars) { g.fillStyle = 'rgba(243,234,215,' + s[2] * 0.5 + ')'; g.fillRect(s[0] * W, s[1] * H, 1.5, 1.5); }
    let gr = g.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.25); gr.addColorStop(0, 'rgba(255,122,26,' + (0.08 + 0.3 * P.owned / P.pts.length) + ')'); gr.addColorStop(1, 'rgba(255,122,26,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 1.25, 0, 7); g.fill();
    gr = g.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.1, cx, cy, R); gr.addColorStop(0, '#16324a'); gr.addColorStop(1, '#070d14');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    const pr = P.pts.map((p) => rot(p.v));
    g.lineWidth = Math.max(1, R * 0.006);
    P.pts.forEach((p, i) => { // the supply network: every node stays linked to the node that made it
      if (!p.own || p.par < 0) return; const a = pr[i], b = pr[p.par]; if (a[2] < 0 || b[2] < 0) return;
      g.strokeStyle = 'rgba(255,150,70,' + (0.25 + 0.5 * Math.min(a[2], b[2])) + ')'; g.beginPath(); g.moveTo(cx + a[0] * R, cy - a[1] * R); g.lineTo(cx + b[0] * R, cy - b[1] * R); g.stroke();
    });
    P.pts.forEach((p, i) => {
      const a = pr[i]; if (a[2] < 0) return; const s = R * 0.03 * (0.35 + 0.65 * a[2]), x = cx + a[0] * R, y = cy - a[1] * R;
      if (p.own) { g.fillStyle = 'rgba(255,122,26,.25)'; g.beginPath(); g.arc(x, y, s * 2, 0, 7); g.fill(); g.fillStyle = i === P.home ? '#fff4e6' : YOU; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
      else { g.fillStyle = p.land ? 'rgba(122,156,110,' + (0.35 + 0.6 * a[2]) + ')' : 'rgba(60,105,150,' + (0.25 + 0.4 * a[2]) + ')'; g.beginPath(); g.arc(x, y, s * (p.land ? 0.85 : 0.5), 0, 7); g.fill(); }
    });
    for (const f of P.flights) { // a kit in flight
      const a = P.pts[f.from].v, b = P.pts[f.to].v, t = f.t, v = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const l = Math.hypot(...v) / (1 + 0.12 * Math.sin(Math.PI * t)), q = rot([v[0] / l, v[1] / l, v[2] / l]); if (q[2] < 0) continue;
      drawItem('kit', cx + q[0] * R, cy - q[1] * R, R * 0.016);
    }
    const f = pr[P.focus]; if (f[2] > 0) { g.strokeStyle = '#f3ead7'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx + f[0] * R, cy - f[1] * R, R * 0.05 + Math.sin(now * 4) * 2, 0, 7); g.stroke(); }
    const h = pr[P.home]; if (h[2] > 0) { g.fillStyle = '#f3ead7'; g.font = '12px system-ui'; g.textAlign = 'left'; g.fillText('you', cx + h[0] * R + 12, cy - h[1] * R - 8); }
    g.globalAlpha = 1;
  }

  // ---------- frame
  function draw() {
    g = ctx0; g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.fillStyle = '#121417'; g.fillRect(0, 0, W, H);
    if (trans) {
      const hi = Math.max(trans.a, trans.b), up = trans.b > trans.a, e = ease(up ? trans.t : 1 - trans.t);
      if (hi === PLANET) {
        const F = fitCam(2), D = LEVELS[2], { cx, cy, R } = planetGeom(), hp = rot(G.planet.pts[G.planet.home].v);
        drawPlanet(e);
        const ts = Math.exp(Math.log(F.ts) * (1 - e) + Math.log(0.4) * e), mx = W / 2 + (cx + hp[0] * R - W / 2) * e, my = (F.oy + D.h * F.ts / 2) * (1 - e) + (cy - hp[1] * R) * e;
        g.globalAlpha = 1 - e * e; drawLevel(2, { ts, ox: mx - D.w * ts / 2, oy: my - D.h * ts / 2 }, false); g.globalAlpha = 1;
      } else drawLevel(hi, zoomCam(hi, e), false);
    } else if (G.cur === PLANET) drawPlanet(1);
    else drawLevel(G.cur, userCam(G.cur), true);
  }

  let last = performance.now(), acc = 0, hudT = 0, saveT = 0;
  function frame(t) {
    const dt = Math.min(0.1, (t - last) / 1000); last = t; now += dt;
    if (!paused && !$('over').classList.contains('show')) { acc += dt * speed; let k = 0; while (acc >= 1 / 30 && k++ < 12) { S.tick(G, 1 / 30); acc -= 1 / 30; } }
    if (trans) { trans.t += dt / trans.dur; if (trans.t >= 1) { G.cur = trans.b; trans = null; buildTools(); } }
    if (G.cur === PLANET && !pv.drag) pv.yaw += dt * 0.04;
    thumbT -= dt; if (thumbT <= 0) { thumbT = 0.6; refreshThumbs(); }
    while (G.events.length) onEvent(G.events.shift());
    draw();
    hudT -= dt; if (hudT <= 0) { hudT = 0.2; hud(); }
    saveT += dt; if (saveT > 8) { saveT = 0; save(); }
    requestAnimationFrame(frame);
  }

  function onEvent(e) {
    if (e.type === 'unlock') {
      const lo = LEVELS[e.level - 1];
      toast(e.level === PLANET ? `First ${lo.kit} finished. Your whole region is now one dot on a planet.` : `First ${lo.kit} finished. It is a full copy of you, so you are now one tile of something bigger. Zooming out.`, 6);
      setTimeout(() => go(e.level), 900);
    } else if (e.type === 'won') showWin();
  }
  function go(n) {
    if (trans || n === G.cur || n < 0 || n >= G.unlocked || n > PLANET) return;
    if (Math.abs(n - G.cur) > 1) n = G.cur + Math.sign(n - G.cur); // one scale at a time keeps the zoom continuous
    if (n === PLANET && !pv.faced) facePlanet();
    tool = null; hover = null; resetCam(); trans = { a: G.cur, b: n, t: 0, dur: 1.5 }; buildLadder(); railState();
  }

  // ---------- HUD
  const chip = (it, txt, sub) => `<span class="chip"><i class="${it}"></i>${txt}${sub ? `<small>${sub}</small>` : ''}</span>`;
  const fmt = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.floor(v)));
  function hud() {
    const n = trans ? trans.b : G.cur;
    vrect = null; // panels grow and shrink with their own text, so re-measure on every HUD tick
    if (n === PLANET) {
      const P = G.planet;
      $('where').innerHTML = TOUCH ? '<b>Planet</b>' : `<b>Planet</b> · every dot is a copy of your whole region`;
      $('inv').innerHTML = chip('kit', fmt(G.kits[2]), ' Region kits') + `<span class="chip">${P.owned}/${P.pts.length} nodes</span><span class="chip"><b>${(100 * P.owned / P.pts.length).toFixed(1)}%</b></span>`;
    } else {
      const L = G.levels[n], D = LEVELS[n];
      $('where').innerHTML = TOUCH ? `<b>${D.name}</b>` : `<b>${D.name}</b> · you are ${D.you}`;
      let h = ''; for (const it of S.ITEMS) h += chip(it, fmt(L.inv[it]), ' ' + D.items[it]);
      if (n > 0) h += chip('kit', fmt(G.kits[n - 1]), ' ' + LEVELS[n - 1].kit + 's');
      if (!TOUCH) h += `<span class="chip" style="color:${YOU}">${L.kitsMade} made · ${(S.kitRate(G, n) * 60).toFixed(1)}/min</span>`;
      $('inv').innerHTML = h;
    }
    goalPanel(n);
    document.querySelectorAll('#tools button[data-t]').forEach((b) => {
      const t = b.dataset.t; if (t === 'remove' || n === PLANET) return;
      b.classList.toggle('poor', !!S.afford(G, n, S.costOf(n, t))); b.classList.toggle('on', tool === t);
    });
    const i = $('info'); i.textContent = infoMsg || hoverText(n); i.className = infoBad ? 'bad' : '';
    railState();
  }
  function hoverText(n) {
    if (n === PLANET) return TOUCH ? 'Drag to turn the planet. Tap a spot to steer growth toward it.' : 'Drag to turn the planet. Click a spot to steer growth toward it.';
    if (TOUCH && !hover) return tool && tool !== 'remove' ? `${LEVELS[n].names[tool]} picked — tap the board to place it. Drag to place a row.`
      : tool === 'remove' ? 'Remove picked — tap a part to take it back.' : '';
    if (!hover) return '';
    const L = G.levels[n], D = LEVELS[n], m = S.at(L, hover.x, hover.y), d = L.dep[hover.y * L.w + hover.x];
    if (tool && tool !== 'remove') { const w = S.check(G, n, tool, hover.x, hover.y); return w && !(m && m.t === tool) ? w : `${D.names[tool]}: ${TOUCH ? 'tap to place, Rotate to turn it' : 'click to place, R to rotate'}`; }
    if (!m) return d ? `${D.items[d]} deposit. ${TOUCH ? 'Tap' : 'Click'} to grab by hand.` : '';
    if (m.t === 'core') return n > 0 ? `You. Inside: your ${LEVELS[n - 1].name.toLowerCase()}, still running. ${TOUCH ? 'Tap' : 'Click'} to dive in.` : 'You. Everything delivered here goes into your stock.';
    if (m.t === 'arm') return `${D.names.arm}: takes from behind or beside, hands forward${m.hold ? '. Holding ' + D.items[m.hold] : ''}. ${TOUCH ? 'Tap' : 'Click'} to rotate.`;
    if (RECIPES[m.t]) { const R = RECIPES[m.t]; return `${D.names[m.t]}: ${Object.keys(R.in).map((k) => D.items[k]).join(' + ')} → ${D.items[R.out]}. Out: ${m.out}/4`; }
    if (m.t === 'replicator') { const bom = D.bom; return 'Replicator: ' + Object.keys(bom).map((k) => `${m.buf[k] || 0}/${bom[k]} ${k === 'kit' ? LEVELS[n - 1].kit : D.items[k]}`).join(', '); }
    return D.names[m.t] || '';
  }
  function goalPanel(n) {
    let h = '';
    if (n === PLANET) {
      const P = G.planet, r = Math.max(S.kitRate(G, 2), 1 / 45) * 60;
      h = `<h3>Cover the planet</h3><p>Each node is a full copy of you. It makes Region kits at <b>your</b> pace (${r.toFixed(1)}/min each) and fires them at its neighbours.</p>
      <p>Land costs 1 kit, ocean 3. ${TOUCH ? 'Drag the globe to turn it, tap' : 'Click'} to steer.</p><p>Want it faster? Dive down and improve any scale. Every copy inherits it.</p>
      <p><b>${P.owned}</b> nodes · <b>${fmt((P.owned - 1) * r + S.kitRate(G, 2) * 60)}</b> kits/min in total</p>`;
    } else {
      const L = G.levels[n], D = LEVELS[n], has = (t) => L.list.some((m) => m.t === t), N = D.names, I = D.items;
      const steps = [
        [`${TOUCH ? 'Tap' : 'Click'} a ${I.r1} pile to grab some by hand`, L.inv.r1 >= 5 || L.list.length > 1],
        [n === 0 ? `Place an Arm between the ${I.r1} pile and yourself, pointing at you` : `Place a ${N.arm}. It costs one ${LEVELS[n - 1].kit}, because it is a copy of your ${LEVELS[n - 1].name.toLowerCase()}`, has('arm')],
        [`${N.press}: ${I.r1} → ${I.p1}. Feed it with an arm, empty it with an arm`, has('press')],
        [`${N.winder}: ${I.r2} → ${I.p2}`, has('winder')],
        [`${N.assembler}: ${I.p1} + ${I.p2} → ${I.c}`, has('assembler')],
        [`Replicator: feed it ${Object.keys(D.bom).map((k) => D.bom[k] + ' ' + (k === 'kit' ? LEVELS[n - 1].kit + 's' : I[k])).join(', ')}`, has('replicator')],
        [`Finish one ${D.kit}: a copy of all this`, L.kitsMade > 0],
      ];
      let next = true;
      h = `<h3>${D.name}</h3><ol>` + steps.map(([s, ok]) => { const c = ok ? 'done' : next ? 'next' : ''; if (!ok) next = false; return `<li class="${c}">${s}</li>`; }).join('') + '</ol>';
      if (n > 0) h += `<p>Out of ${LEVELS[n - 1].kit}s? ${TOUCH ? 'Tap' : 'Click'} your core to dive in and speed up the scale below. It keeps running while you are up here.</p>`;
      if (L.kitsMade > 0 && G.unlocked > n + 1) h += `<p>${D.kit}s feed the scale above. More per minute here means faster growth there.</p>`;
      const c = S.ocCost(G, n);
      if (G.unlocked > n + 1 || G.oc[n] > 0) {
        const pay = n < 2 ? LEVELS[n + 1].items.c + 's from the scale above' : 'Region kits', can = c !== null && (n < 2 ? G.levels[n + 1].inv.c >= c : G.kits[2] >= c);
        h += c === null ? `<p>Overclock: maxed (×${S.speedMul(G, n).toFixed(2)})</p>` : `<button id="oc" ${can ? '' : 'disabled'}>Overclock this scale ×1.4<br><small>${c} ${pay}</small></button>`;
      }
    }
    h += TOUCH ? `<p style="margin-top:10px">The buttons next to the board do Rotate, Remove, Zoom and Help.</p><a class="x" id="goalx" href="#">✕</a>`
      : `<p style="margin-top:10px"><kbd>H</kbd> help · <kbd>Tab</kbd> zoom out · <kbd>Shift</kbd>+<kbd>Tab</kbd> zoom in</p>`;
    const el = $('goal'); if (el._h !== h) {
      el._h = h; el.innerHTML = h;
      const b = $('oc'); if (b) b.onclick = () => { if (S.overclock(G, n)) toast('Overclocked. The bigger body retrofits the smaller one.', 3); el._h = ''; };
      const x = $('goalx'); if (x) x.onclick = (e) => { e.preventDefault(); document.body.classList.remove('goals'); vrect = null; railState(); };
    }
  }
  function buildLadder() {
    const names = ['Bench', 'Factory floor', 'Region', 'Planet'], subs = ['you are an arm', 'a tile is a bench', 'a tile is a factory', 'a dot is a region'];
    const cur = trans ? trans.b : G.cur; let h = '';
    for (let n = 3; n >= 0; n--) h += `<button data-n="${n}" class="${n === cur ? 'on' : ''} ${n >= G.unlocked ? 'locked' : ''}"><b>${n >= G.unlocked ? '🔒 ' : ''}${names[n]}</b><span>${n >= G.unlocked ? 'finish one ' + LEVELS[n - 1].kit : subs[n]}</span></button>`;
    $('ladder').innerHTML = h + '<div class="hint">scroll or Tab to change scale</div>';
    $('ladder').querySelectorAll('button').forEach((b) => { b.onclick = () => go(+b.dataset.n); });
  }
  function buildTools() {
    const n = G.cur, el = $('tools'); el.innerHTML = '';
    if (n !== PLANET) {
      const D = LEVELS[n];
      D.mods.forEach((t, i) => {
        const b = document.createElement('button'); b.dataset.t = t;
        const cost = S.costOf(n, t);
        b.innerHTML = `<span class="k">${i + 1}</span><canvas width="60" height="60"></canvas><span class="lab"><span>${D.names[t]}</span><span class="cost">${Object.keys(cost).map((k) => chip(k, cost[k])).join('')}</span></span>`;
        b.onclick = () => pick(t); el.appendChild(b);
        const save = g; g = b.querySelector('canvas').getContext('2d');
        const ghost = { t, x: 0, y: 0, d: 0, ph: 0.5, st: 0, sd: 2, hold: null, item: 'r1', prog: 0.5, buf: {}, out: 0, gest: 0 };
        if (t === 'arm') { g.translate(6, 6); drawArm(0, ghost, 0, 0, 48); } else drawMod(n, G.levels[n], ghost, 0, 0, 60);
        g = save;
      });
      if (!TOUCH) { // on a phone these live in the rail, where they are big enough to hit
        const util = (label, fn, t) => { const b = document.createElement('button'); b.className = 'util'; if (t) b.dataset.t = t; b.innerHTML = label; b.onclick = fn; el.appendChild(b); return b; };
        util('Rotate<br><kbd>R</kbd>', () => { dir = (dir + 1) % 4; });
        util('Remove<br><kbd>X</kbd>', () => pick('remove'), 'remove');
      }
    }
    const gap = document.createElement('div'); gap.className = 'gap'; el.appendChild(gap);
    const mk = (label, fn) => { const b = document.createElement('button'); b.className = 'util'; b.innerHTML = label; b.onclick = () => { fn(b); }; el.appendChild(b); return b; };
    const pz = () => (paused ? 'Resume' : 'Pause' + (TOUCH ? '' : '<br><kbd>Space</kbd>'));
    mk(pz(), (b) => { paused = !paused; b.innerHTML = pz(); });
    const sp = () => `Speed ×${speed}` + (TOUCH ? '' : '<br><kbd>F</kbd>');
    mk(sp(), (b) => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; b.innerHTML = sp(); });
    if (!TOUCH) mk('Help<br><kbd>H</kbd>', showHelp);
    buildLadder(); buildRail();
  }
  // The phone control rail: every action the keyboard and the mouse wheel give you on a desktop.
  const RAIL = [
    ['out', '−', 'Zoom out', () => go(G.cur + 1)],
    ['in', '+', 'Zoom in', () => go(G.cur - 1)],
    ['rot', '→', 'Rotate', () => { dir = (dir + 1) % 4; railState(); hud(); }],
    ['rm', '✕', 'Remove', () => pick('remove')],
    ['hand', '✋', 'Hand', () => { tool = null; infoMsg = ''; railState(); hud(); }],
    ['goals', '☰', 'Goals', () => { document.body.classList.toggle('goals'); vrect = null; railState(); }],
    ['help', '?', 'Help', showHelp],
  ];
  function buildRail() {
    if (!TOUCH) return;
    const el = $('rail'); el.innerHTML = ''; railEls = {};
    for (const [id, glyph, label, fn] of RAIL) {
      const b = document.createElement('button');
      b.innerHTML = `<span class="g">${glyph}</span><small>${label}</small>`;
      b.onclick = fn; el.appendChild(b); railEls[id] = b;
    }
    vrect = null; railState();
  }
  function railState() {
    if (!railEls) return;
    const n = trans ? trans.b : G.cur;
    railEls.rot.querySelector('.g').textContent = ARROW[dir];
    railEls.rm.classList.toggle('on', tool === 'remove');
    railEls.hand.classList.toggle('on', !tool);
    railEls.goals.classList.toggle('on', document.body.classList.contains('goals'));
    railEls.out.classList.toggle('dis', n + 1 >= G.unlocked || n >= PLANET);
    railEls.in.classList.toggle('dis', n <= 0);
    for (const k of ['rot', 'rm']) railEls[k].classList.toggle('dis', n === PLANET);
  }
  function pick(t) { tool = tool === t ? null : t; infoMsg = ''; railState(); hud(); }
  let toastTimer = 0;
  function toast(msg, secs) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), (secs || 3) * 1000); }
  function say(msg, bad) { infoMsg = msg; infoBad = !!bad; hud(); clearTimeout(say.t); say.t = setTimeout(() => { infoMsg = ''; infoBad = false; }, 2200); }

  function card(html, btn, fn) { $('card').innerHTML = html + `<a class="bigbtn" id="cardbtn">${btn}</a>`; $('over').classList.add('show'); $('cardbtn').onclick = () => { $('over').classList.remove('show'); if (fn) fn(); }; }
  function showHelp() {
    // The rules are the same everywhere; on a phone they fold away so Play stays on the first screen.
    const rules = `<ul><li><b>Arms</b> take from the tile behind them (or beside them) and hand forward. Arms can hand to arms, so a chain of them carries goods around corners.</li>
    <li><b>Machines</b> never move goods. An arm feeds them, an arm empties them.</li>
    <li>Everything handed to <b>you</b> (the orange core) becomes stock you build with. An arm facing away from you feeds a machine from that stock.</li>
    <li>The <b>Replicator</b> builds a kit: one full copy of the scale you are on. The first kit unlocks the next scale.</li>
    <li>One scale up, your whole bench is a single tile, and <b>every mover you place costs one kit</b>, because it is a copy of that bench. All scales keep running. ${TOUCH ? 'Tap' : 'Click'} your core to dive back in.</li>
    <li>Upgrades flow down: the scale above pays to overclock the scale below.</li></ul>`;
    card(`<h1>REPLICATE</h1><p>You are one small arm on a bench. Build a body around yourself until the body can build a copy of itself. Then zoom out.</p>
    ${TOUCH
      ? `<p><b>Tap a part</b> in the bar, then <b>tap the board</b> to put it down. Drag across the board to lay a whole row.</p>
         <p><b>Rotate</b> turns the part before you place it; its arrow shows the way it will face. <b>Remove</b> takes a part back. <b>Hand</b> puts the tool down — then a tap on a pile grabs material, and a tap on a part turns it.</p>
         <p><b>Zoom out</b> and <b>Zoom in</b> move between scales. Pinch to magnify the board, drag with an empty hand to move around.</p>
         <details><summary>How the machines work</summary>${rules}</details>`
      : `${rules}<p><kbd>1</kbd>-<kbd>8</kbd> pick · <kbd>R</kbd> rotate · <kbd>X</kbd> remove · right-click removes · <kbd>Esc</kbd> drop tool · drag to paint conveyors</p>`}
    <p style="font-size:12px"><a href="#" id="wipe" style="color:#98a0ab">Wipe save and restart</a>${window.ceReport ? ' &nbsp; <a href="#" id="report" style="color:#98a0ab">Report a problem</a>' : ''}</p>`, 'Play');
    if ($('report')) $('report').onclick = (e) => { e.preventDefault(); window.ceReport('replicate', 'Replicate'); };
    $('wipe').onclick = (e) => { e.preventDefault(); if (confirm('Wipe the save and start over?')) { try { localStorage.removeItem(SAVE); } catch (_) {} G = S.newGame(); pv.faced = false; $('over').classList.remove('show'); buildTools(); } };
  }
  function showWin() {
    const m = Math.round(G.time / 60);
    card(`<h1>THE PLANET IS YOU</h1><p>${G.planet.pts.length} regions, each one a copy of a factory that is a copy of a work cell that is a copy of one small arm.</p>
    <p>One Region kit holds 3 Factory kits. Each of those holds 3 Cell kits. It took ${m} minutes of game time.</p><p>There are other planets.</p>`, 'Launch a seed to the next world', () => { G = S.newGame(G.ng + 1); pv.faced = false; buildTools(); toast('New world. Everything runs ×1.5 faster: the seed remembers.', 5); save(); });
  }

  // ---------- input
  function tileAt(ex, ey) { const c = userCam(G.cur), x = Math.floor((ex - c.ox) / c.ts), y = Math.floor((ey - c.oy) / c.ts), L = G.levels[G.cur]; return x >= 0 && y >= 0 && x < L.w && y < L.h ? { x, y } : null; }
  function act(tl, first) {
    const n = G.cur, L = G.levels[n];
    if (removing) { S.remove(G, n, tl.x, tl.y); return; }
    if (tool && tool !== 'remove') {
      if (!first && lastTile && S.isBelt({ t: tool })) { // painting a conveyor: it points the way you drag
        const dx = tl.x - lastTile.x, dy = tl.y - lastTile.y, d = DIRS.findIndex((v) => v[0] === Math.sign(dx) && v[1] === Math.sign(dy));
        if (d >= 0) { dir = d; const pm = S.at(L, lastTile.x, lastTile.y); if (S.isBelt(pm)) pm.d = d; }
      }
      const r = S.place(G, n, tool, tl.x, tl.y, dir);
      if (!r.ok && first) say(r.why, true);
      // a pinch starts as one finger: remember the last placement so the second finger can take it back
      if (r.ok && !r.rotated && first) undoPlace = { n, x: tl.x, y: tl.y, t: now };
      return;
    }
    if (!first) return;
    const m = S.at(L, tl.x, tl.y);
    if (!m) { if (L.dep[tl.y * L.w + tl.x]) S.grab(G, n, tl.x, tl.y); return; }
    if (m.t === 'core') { if (n > 0) go(n - 1); return; }
    S.rotate(G, n, tl.x, tl.y);
  }
  function endGesture() { painting = false; removing = false; lastTile = null; pinch = null; pv.drag = null; hover = null; }
  function planetTap(ex, ey) {
    const { cx, cy, R } = planetGeom(); let best = -1, bd = 30 * 30;
    G.planet.pts.forEach((p, i) => { const a = rot(p.v); if (a[2] < 0) return; const d = (cx + a[0] * R - ex) ** 2 + (cy - a[1] * R - ey) ** 2; if (d < bd) { bd = d; best = i; } });
    if (best >= 0) { G.planet.focus = best; toast('Growing toward that spot.', 2); }
  }
  const twoFingers = () => { const a = [...ptrs.values()]; return a.length >= 2 ? [a[0], a[1]] : null; };

  cv.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false });
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    if (trans) return;
    if (ptrs.size >= 2) { // second finger: this is a pinch, so take back whatever the first finger just did
      if (undoPlace && now - undoPlace.t < 0.6) { S.remove(G, undoPlace.n, undoPlace.x, undoPlace.y); undoPlace = null; }
      painting = false; removing = false; lastTile = null; hover = null;
      const f = twoFingers();
      if (f && G.cur !== PLANET) pinch = { d: Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y) || 1, mx: (f[0].x + f[1].x) / 2, my: (f[0].y + f[1].y) / 2, z: cam.z };
      pv.drag = null;
      return;
    }
    if (G.cur === PLANET) { pv.drag = { x: e.clientX, y: e.clientY }; pv.moved = false; return; }
    if (TOUCH && !tool) { pv.drag = { x: e.clientX, y: e.clientY }; pv.moved = false; return; } // bare finger pans; a tap still acts
    const tl = tileAt(e.clientX, e.clientY); hover = tl; if (!tl) return;
    removing = e.button === 2 || tool === 'remove'; painting = true; act(tl, true); lastTile = tl; hud();
  });
  cv.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (p) { if (Math.abs(e.clientX - p.x0) + Math.abs(e.clientY - p.y0) > 8) p.moved = true; p.x = e.clientX; p.y = e.clientY; }
    if (pinch) {
      const f = twoFingers(); if (!f) return;
      const d = Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y) || 1, mx = (f[0].x + f[1].x) / 2, my = (f[0].y + f[1].y) / 2;
      const v = viewRect(), cx = v.x + v.w / 2, cy = v.y + v.h / 2, z0 = cam.z;
      cam.z = Math.max(1, Math.min(6, pinch.z * (d / pinch.d)));
      const k = cam.z / z0; // the tile between the fingers stays between the fingers
      cam.x = (pinch.mx - cx) * (1 - k) + k * cam.x + (mx - pinch.mx);
      cam.y = (pinch.my - cy) * (1 - k) + k * cam.y + (my - pinch.my);
      pinch.mx = mx; pinch.my = my; pinch.d = d; pinch.z = cam.z;
      clampCam(G.cur); return;
    }
    if (G.cur === PLANET) { if (pv.drag) { const dx = e.clientX - pv.drag.x, dy = e.clientY - pv.drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) pv.moved = true; pv.yaw += dx * 0.006; pv.pitch = Math.max(-1.4, Math.min(1.4, pv.pitch + dy * 0.006)); pv.drag = { x: e.clientX, y: e.clientY }; } return; }
    if (trans) return;
    if (pv.drag) { // panning the board with an empty hand
      const dx = e.clientX - pv.drag.x, dy = e.clientY - pv.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) pv.moved = true;
      if (cam.z > 1) { cam.x += dx; cam.y += dy; clampCam(G.cur); }
      pv.drag = { x: e.clientX, y: e.clientY }; return;
    }
    const tl = tileAt(e.clientX, e.clientY); if (!TOUCH || painting) hover = tl;
    if (painting && tl && (!lastTile || tl.x !== lastTile.x || tl.y !== lastTile.y)) { act(tl, false); lastTile = tl; }
  });
  function pointerDone(e) {
    const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
    if (pinch && ptrs.size < 2) pinch = null;
    if (pv.drag) {
      const moved = p ? p.moved : pv.moved;
      if (G.cur === PLANET) { if (!pv.moved && !moved) planetTap(e.clientX, e.clientY); }
      else if (!moved && !pinch && !trans) { const tl = tileAt(e.clientX, e.clientY); if (tl) { hover = tl; act(tl, true); hud(); } }
      pv.drag = null;
    }
    painting = false; removing = false; lastTile = null;
    if (TOUCH) hover = null;
    if (!ptrs.size) pinch = null;
  }
  addEventListener('pointerup', pointerDone);
  addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); endGesture(); });
  addEventListener('blur', endGesture);
  addEventListener('visibilitychange', () => { if (document.hidden) { ptrs.clear(); endGesture(); } });
  cv.addEventListener('pointerleave', () => { if (!TOUCH) hover = null; });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) addEventListener(t, (e) => e.preventDefault(), { passive: false }); // Safari's own page pinch
  document.addEventListener('dblclick', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  let wheelT = 0;
  cv.addEventListener('wheel', (e) => {
    e.preventDefault(); if (trans || now - wheelT < 0.4 || Math.abs(e.deltaY) < 4) return; wheelT = now;
    if (e.deltaY > 0) go(G.cur + 1); else go(G.cur - 1);
  }, { passive: false });
  addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); go(G.cur + (e.shiftKey ? -1 : 1)); return; }
    if ($('over').classList.contains('show')) { if (e.key === 'Enter' || e.key === 'Escape') $('cardbtn').click(); return; }
    const k = e.key.toLowerCase();
    if (k === 'r') dir = (dir + 1) % 4;
    else if (k === 'x' || k === 'delete' || k === 'backspace') pick('remove');
    else if (k === 'escape') { tool = null; hud(); }
    else if (k === ' ') { e.preventDefault(); paused = !paused; buildTools(); }
    else if (k === 'f') { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; buildTools(); }
    else if (k === 'h' || k === '?') showHelp();
    else if (k >= '1' && k <= '9' && G.cur !== PLANET) { const t = LEVELS[G.cur].mods[+k - 1]; if (t) pick(t); }
  });

  // ---------- save
  function save() { try { localStorage.setItem(SAVE, S.serialize(G)); } catch (_) {} }
  function load() { try { const s = localStorage.getItem(SAVE); return s ? S.deserialize(s) : null; } catch (_) { return null; } }
  addEventListener('visibilitychange', save);
  addEventListener('resize', resize);
  addEventListener('orientationchange', () => { resize(); setTimeout(resize, 220); }); // iOS reports the new size late

  // test hook: ?demo=bench|floor|planet builds a state to look at. Never saved over a real game unless you play on.
  const demo = new URLSearchParams(location.search).get('demo');
  if (demo && window.DEMO) { G = S.newGame(); window.DEMO(G, demo, { facePlanet, trans: (t) => { trans = t; }, tick: (s) => { for (let i = 0; i < s * 30; i++) S.tick(G, 1 / 30); } }); G.events.length = 0; }
  window.__game = { get G() { return G; }, go, S, TOUCH, cam, get tool() { return tool; }, get dir() { return dir; },
    xy: (x, y) => { const c = userCam(G.cur); return [c.ox + (x + 0.5) * c.ts, c.oy + (y + 0.5) * c.ts]; }, view: viewRect };

  if (TOUCH && !LAND()) document.body.classList.add('goals'); // the step list is the tutorial; it has its own close button
  resize(); buildTools(); refreshThumbs();
  if (!demo && G.time === 0) showHelp();
  requestAnimationFrame(frame);
})();
