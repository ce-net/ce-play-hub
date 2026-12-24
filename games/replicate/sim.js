'use strict';
// The simulation. No DOM in here, so node can run it (test/sim.test.js).
// One grid engine runs at every scale. docs/RECURSION.md explains how the scales connect.
(function (root) {
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // E S W N
  const ITEMS = ['r1', 'r2', 'p1', 'p2', 'c'];
  const PLANET = 3; // index of the planet scale

  const LEVELS = [
    { key: 'bench', name: 'Bench', self: 'Arm', you: 'one small arm on a workbench', w: 14, h: 10, core: [6, 4],
      items: { r1: 'Scrap', r2: 'Wire', p1: 'Plate', p2: 'Coil', c: 'Servo' },
      names: { arm: 'Arm', press: 'Press', winder: 'Winder', assembler: 'Assembler', replicator: 'Replicator' },
      kit: 'Cell kit', mods: ['arm', 'press', 'winder', 'assembler', 'replicator'],
      cost: 1, bom: { p1: 6, p2: 6, c: 4 } },
    { key: 'floor', name: 'Factory floor', self: 'Cell', you: 'a work cell. Each tile is one whole bench', w: 18, h: 12, core: [8, 5],
      items: { r1: 'Steel bar', r2: 'Copper reel', p1: 'Frame', p2: 'Motor', c: 'Machine' },
      names: { arm: 'Cell', belt: 'Conveyor', extractor: 'Feeder', press: 'Frame shop', winder: 'Motor line', assembler: 'Machine hall', replicator: 'Replicator' },
      kit: 'Factory kit', mods: ['arm', 'belt', 'extractor', 'press', 'winder', 'assembler', 'replicator'],
      cost: 2, bom: { p1: 14, p2: 14, c: 10, kit: 3 } },
    { key: 'region', name: 'Region', self: 'Factory', you: 'a factory. Each tile is one whole factory floor', w: 22, h: 14, core: [10, 6],
      items: { r1: 'Iron ore', r2: 'Copper ore', p1: 'Steel', p2: 'Cable', c: 'Plant' },
      names: { arm: 'Factory', belt: 'Rail', bridge: 'Rail bridge', extractor: 'Mine', press: 'Steel mill', winder: 'Cable works', assembler: 'Plant yard', replicator: 'Replicator' },
      kit: 'Region kit', mods: ['arm', 'belt', 'bridge', 'extractor', 'press', 'winder', 'assembler', 'replicator'],
      cost: 3, bom: { p1: 24, p2: 24, c: 18, kit: 3 } },
  ];

  const BASE_COST = {
    arm: { r1: 5 }, belt: { r1: 1 }, bridge: { p1: 1 }, extractor: { p1: 3 },
    press: { r1: 8 }, winder: { r1: 8, p1: 4 }, assembler: { p1: 6, p2: 6 }, replicator: { p1: 8, p2: 8, c: 3 },
  };
  const RECIPES = {
    press: { in: { r1: 1 }, out: 'p1', time: 1.0 },
    winder: { in: { r2: 1 }, out: 'p2', time: 1.0 },
    assembler: { in: { p1: 1, p2: 1 }, out: 'c', time: 2.0 },
  };
  const HAS_DIR = { arm: 1, belt: 1, bridge: 1, extractor: 1 };
  const OC_COST = [[6, 18, 50], [6, 18, 50], [3, 8, 20]]; // level 0,1 pay in the component of the level above; level 2 pays in Region kits

  function costOf(n, type) {
    if (type === 'arm' && n > 0) return { kit: 1 }; // the mover at scale n is a whole copy of scale n-1
    const out = {}, b = BASE_COST[type], k = type === 'belt' ? 1 : LEVELS[n].cost;
    for (const it in b) out[it] = b[it] * k;
    return out;
  }

  // ---------- levels
  function newLevel(n) {
    const D = LEVELS[n], N = D.w * D.h;
    const L = { n, w: D.w, h: D.h, grid: new Array(N).fill(null), dep: new Array(N).fill(null), block: new Array(N).fill(0),
      list: [], inv: { r1: 0, r2: 0, p1: 0, p2: 0, c: 0 }, kitTimes: [], kitsMade: 0, grabCd: 0, grab: null };
    const dep = (it, pts) => pts.forEach(([x, y]) => { L.dep[y * L.w + x] = it; });
    const blk = (v, pts) => pts.forEach(([x, y]) => { L.block[y * L.w + x] = v; });
    if (n === 0) {
      dep('r1', [[6, 2], [5, 2], [1, 4], [2, 4], [1, 5], [2, 5], [2, 3]]);
      dep('r2', [[7, 7], [8, 7], [11, 4], [12, 4], [11, 5], [12, 5], [11, 6]]);
    } else if (n === 1) {
      dep('r1', [[1, 4], [1, 5], [2, 4], [2, 5], [2, 6], [1, 6], [2, 7]]);
      dep('r2', [[14, 1], [15, 1], [16, 1], [14, 2], [15, 2], [16, 2]]);
      blk(1, [[5, 2], [5, 9], [12, 8], [11, 3]]);
    } else {
      const a = [], b = [];
      for (let y = 10; y < 13; y++) for (let x = 1; x < 4; x++) a.push([x, y]);
      for (let y = 1; y < 4; y++) for (let x = 18; x < 21; x++) b.push([x, y]);
      dep('r1', a); dep('r2', b);
      const river = [];
      for (let y = 0; y < L.h; y++) { const x = 15 + Math.round(Math.sin(y * 0.9) * 0.8); river.push([x, y]); if (y % 3 === 1) river.push([x + 1, y]); }
      blk(2, river);
      blk(2, [[4, 2], [5, 2], [6, 2], [5, 3], [6, 3]]);
    }
    addMod(L, mk('core', D.core[0], D.core[1], 0));
    return L;
  }

  function mk(t, x, y, d) {
    const m = { t, x, y, d: d | 0 };
    if (t === 'arm') { m.ph = 0; m.st = 0; m.hold = null; m.sd = (m.d + 2) % 4; }
    else if (t === 'belt' || t === 'bridge') { m.item = null; m.prog = 0; }
    else if (t === 'extractor') { m.out = 0; m.timer = 0; m.item = null; }
    else if (RECIPES[t]) { m.buf = {}; m.out = 0; m.prog = 0; m.busy = false; }
    else if (t === 'replicator') { m.buf = {}; m.gest = 0; m.kitCd = 0; }
    return m;
  }
  function addMod(L, m) { // the core is 2x2: eight sides to dock arms on, and a bigger window into the scale below
    const s = m.t === 'core' ? 2 : 1;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) L.grid[(m.y + j) * L.w + m.x + i] = m;
    L.list.push(m);
  }
  const inb = (L, x, y) => x >= 0 && y >= 0 && x < L.w && y < L.h;
  const at = (L, x, y) => (inb(L, x, y) ? L.grid[y * L.w + x] : null);
  const isBelt = (m) => m && (m.t === 'belt' || m.t === 'bridge');

  function newGame(ng) {
    const G = { v: 1, time: 0, cur: 0, unlocked: 1, kits: [0, 0, 0], oc: [0, 0, 0], ng: ng | 0, won: false, events: [],
      levels: [newLevel(0), newLevel(1), newLevel(2)], planet: newPlanet() };
    return G;
  }

  const speedMul = (G, n) => Math.pow(1.4, G.oc[n]) * Math.pow(1.5, G.ng);

  function kitRate(G, n) { // kits per second over the last three minutes
    const L = G.levels[n], win = 180;
    while (L.kitTimes.length && L.kitTimes[0] < G.time - win) L.kitTimes.shift();
    if (!L.kitTimes.length) return 0;
    return L.kitTimes.length / Math.min(win, Math.max(30, G.time - L.kitTimes[0] + 30));
  }

  // ---------- item hand-over
  function accept(G, L, m, it, depth) {
    if (!m) return false;
    if (m.t === 'arm') { // bucket brigade: an idle arm takes a hand-off, if the end of the chain wants the item
      if (m.st !== 0 || m.hold || (depth | 0) > 24) return false;
      const [dx, dy] = DIRS[m.d];
      return accept(G, L, at(L, m.x + dx, m.y + dy), it, (depth | 0) + 1);
    }
    if (isBelt(m)) return m.item === null;
    if (RECIPES[m.t]) return !!RECIPES[m.t].in[it] && (m.buf[it] || 0) < 4;
    if (m.t === 'replicator') { const bom = LEVELS[L.n].bom; return m.gest === 0 && it !== 'kit' && !!bom[it] && (m.buf[it] || 0) < bom[it]; }
    return m.t === 'core';
  }
  function endOf(L, m) { let k = 0; while (m && m.t === 'arm' && k++ < 24) { const [dx, dy] = DIRS[m.d]; m = at(L, m.x + dx, m.y + dy); } return m; }
  function give(G, L, m, it) {
    if (m.t === 'arm') { m.hold = it; m.st = 1; m.ph = 0; }
    else if (isBelt(m)) { m.item = it; m.prog = 0; }
    else if (m.t === 'core') L.inv[it]++;
    else m.buf[it] = (m.buf[it] || 0) + 1;
  }

  // An arm hands forward, and takes from behind first, then from either side. It only lifts what the far end wants.
  function armPick(G, L, m) {
    const [dx, dy] = DIRS[m.d], dst = at(L, m.x + dx, m.y + dy);
    if (!dst) return null;
    for (const turn of [2, 1, 3]) {
      const sd = (m.d + turn) % 4, it = pickFrom(G, L, m.x + DIRS[sd][0], m.y + DIRS[sd][1], dst);
      if (it) { m.sd = sd; return it; }
    }
    return null;
  }
  function pickFrom(G, L, sx, sy, dst) {
    if (!inb(L, sx, sy)) return null;
    const ok = (it) => accept(G, L, dst, it), src = at(L, sx, sy);
    if (!src) { const d = L.dep[sy * L.w + sx]; return d && ok(d) ? d : null; }
    if (src.t === 'extractor') { if (src.out > 0 && ok(src.item)) { src.out--; return src.item; } return null; }
    if (isBelt(src)) { if (src.item && ok(src.item)) { const it = src.item; src.item = null; return it; } return null; }
    if (RECIPES[src.t]) { const o = RECIPES[src.t].out; if (src.out > 0 && ok(o)) { src.out--; return o; } return null; }
    if (src.t === 'core') { // the stockpile feeds machines, never belts or itself
      const end = endOf(L, dst);
      if (!end || !end.buf) return null;
      let best = null, fill = 1e9;
      for (const it of ITEMS) if (L.inv[it] > 0 && ok(it)) { const f = end.buf[it] || 0; if (f < fill) { fill = f; best = it; } }
      if (best) L.inv[best]--;
      return best;
    }
    return null;
  }

  // ---------- tick
  function tickLevel(G, n, dt) {
    const L = G.levels[n], sp = speedMul(G, n), bom = LEVELS[n].bom;
    if (L.grabCd > 0) L.grabCd -= dt;
    if (L.grab) { L.grab.t += dt * 3; if (L.grab.t >= 1) L.grab = null; }
    for (const m of L.list) {
      if (m.t === 'arm') {
        const half = 0.45 / sp;
        if (m.st === 0) { const it = armPick(G, L, m); if (it) { m.hold = it; m.st = 1; } }
        else if (m.st === 1) { m.ph += dt / half; if (m.ph >= 1) { m.ph = 1; m.st = 2; } }
        if (m.st === 2) {
          const [dx, dy] = DIRS[m.d], dst = at(L, m.x + dx, m.y + dy);
          if (dst && accept(G, L, dst, m.hold)) { if (dst.t === 'arm') dst.sd = (m.d + 2) % 4; give(G, L, dst, m.hold); m.hold = null; m.st = 3; }
        } else if (m.st === 3) { m.ph -= dt / half; if (m.ph <= 0) { m.ph = 0; m.st = 0; } }
      } else if (isBelt(m)) {
        if (!m.item) continue;
        m.prog = Math.min(1, m.prog + dt * 2.5 * sp);
        if (m.prog >= 1) pushOut(G, L, m, m.item) && (m.item = null);
      } else if (m.t === 'extractor') {
        if (m.out < 3) { m.timer += dt * sp; if (m.timer >= 1) { m.timer = 0; m.out++; } }
        if (m.out > 0 && pushOut(G, L, m, m.item)) m.out--;
      } else if (RECIPES[m.t]) {
        const R = RECIPES[m.t];
        if (!m.busy && m.out < 4) {
          let ready = true;
          for (const it in R.in) if ((m.buf[it] || 0) < R.in[it]) ready = false;
          if (ready) { for (const it in R.in) m.buf[it] -= R.in[it]; m.busy = true; m.prog = 0; }
        }
        if (m.busy) { m.prog += dt * sp / R.time; if (m.prog >= 1) { m.busy = false; m.prog = 0; m.out++; } }
      } else if (m.t === 'replicator') {
        if (m.gest > 0) {
          m.gest -= dt * sp;
          if (m.gest <= 0) { m.gest = 0; m.buf = {}; kitDone(G, n); }
          continue;
        }
        let full = true, physical = true;
        for (const it in bom) if ((m.buf[it] || 0) < bom[it]) { full = false; if (it !== 'kit') physical = false; }
        if (full) m.gest = 2.5;
        else if (physical && bom.kit) { // kits from the scale below go in last, straight from the pool
          m.kitCd -= dt;
          if (m.kitCd <= 0 && G.kits[n - 1] >= 1) { G.kits[n - 1]--; m.buf.kit = (m.buf.kit || 0) + 1; m.kitCd = 0.4; }
        }
      }
    }
  }

  function pushOut(G, L, m, it) { // belts and extractors hand forward to belts and the core only. Machines are fed by arms.
    const [dx, dy] = DIRS[m.d], nx = at(L, m.x + dx, m.y + dy);
    if (!nx) return false;
    if (isBelt(nx)) { if (nx.item === null && nx.d !== (m.d + 2) % 4) { nx.item = it; nx.prog = 0; return true; } return false; }
    if (nx.t === 'core') { L.inv[it]++; return true; }
    return false;
  }

  function kitDone(G, n) {
    const L = G.levels[n];
    G.kits[n]++; L.kitsMade++; L.kitTimes.push(G.time);
    if (G.unlocked < n + 2) { G.unlocked = n + 2; G.events.push({ type: 'unlock', level: n + 1 }); }
    else G.events.push({ type: 'kit', level: n });
  }

  function tick(G, dt) {
    G.time += dt;
    for (let n = 0; n < 3; n++) if (n < G.unlocked) tickLevel(G, n, dt); // every unlocked scale keeps running
    if (G.unlocked > PLANET) tickPlanet(G, dt);
  }

  // ---------- building
  function inReach(L, x, y) {
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (at(L, x + i, y + j)) return true;
    return false;
  }
  function afford(G, n, cost) {
    for (const it in cost) if ((it === 'kit' ? G.kits[n - 1] : G.levels[n].inv[it]) < cost[it]) return it;
    return null;
  }
  function check(G, n, type, x, y) {
    const L = G.levels[n], D = LEVELS[n];
    if (!D.mods.includes(type)) return 'Not available at this scale';
    if (!inb(L, x, y)) return 'Off the map';
    const i = y * L.w + x;
    if (L.grid[i]) return 'Occupied';
    if (L.block[i] === 1) return 'Blocked';
    if (L.block[i] === 2 && type !== 'bridge') return 'Water: needs a ' + (D.names.bridge || 'bridge');
    if (type === 'bridge' && L.block[i] !== 2) return 'Bridges go on water';
    if (type === 'extractor' ? !L.dep[i] : !!L.dep[i]) return type === 'extractor' ? 'Goes on a deposit' : 'Deposit: only a ' + (D.names.extractor || 'grab') + ' fits here';
    if (!inReach(L, x, y)) return 'Out of reach: build within 2 tiles of your body';
    const miss = afford(G, n, costOf(n, type));
    if (miss) return 'Need more ' + (miss === 'kit' ? LEVELS[n - 1].kit + 's (made one scale down)' : D.items[miss]);
    return null;
  }
  function place(G, n, type, x, y, d) {
    const L = G.levels[n], ex = at(L, x, y);
    if (ex && HAS_DIR[ex.t] && (ex.t === type || (isBelt(ex) && type === 'belt'))) { ex.d = d; return { ok: true, rotated: true }; }
    const why = check(G, n, type, x, y);
    if (why) return { ok: false, why };
    const cost = costOf(n, type);
    for (const it in cost) { if (it === 'kit') G.kits[n - 1] -= cost[it]; else L.inv[it] -= cost[it]; }
    const m = mk(type, x, y, d);
    if (type === 'extractor') m.item = L.dep[y * L.w + x];
    addMod(L, m);
    return { ok: true };
  }
  function remove(G, n, x, y) {
    const L = G.levels[n], m = at(L, x, y);
    if (!m || m.t === 'core') return false;
    const cost = costOf(n, m.t);
    for (const it in cost) { if (it === 'kit') G.kits[n - 1] += cost[it]; else L.inv[it] += cost[it]; }
    if (m.hold) L.inv[m.hold]++;
    if (m.item && isBelt(m)) L.inv[m.item]++;
    if (m.t === 'extractor') L.inv[m.item] += m.out;
    if (RECIPES[m.t]) L.inv[RECIPES[m.t].out] += m.out;
    if (m.buf) for (const it in m.buf) { if (it === 'kit') G.kits[n - 1] += m.buf[it]; else L.inv[it] += m.buf[it]; }
    L.grid[y * L.w + x] = null; L.list.splice(L.list.indexOf(m), 1);
    return true;
  }
  function rotate(G, n, x, y) { const m = at(G.levels[n], x, y); if (m && HAS_DIR[m.t]) { m.d = (m.d + 1) % 4; return true; } return false; }
  function grab(G, n, x, y) { // the core reaches out by hand. This is how every scale starts.
    const L = G.levels[n];
    if (!inb(L, x, y) || L.grid[y * L.w + x] || !L.dep[y * L.w + x] || L.grabCd > 0) return false;
    L.inv[L.dep[y * L.w + x]] += LEVELS[n].cost; L.grabCd = 0.22; L.grab = { x, y, t: 0 };
    return true;
  }
  function ocCost(G, n) { return G.oc[n] < 3 ? OC_COST[n][G.oc[n]] : null; }
  function overclock(G, n) { // upgrades flow down: the bigger body retrofits the smaller one
    const c = ocCost(G, n); if (c === null) return false;
    if (n < 2) { if (G.unlocked < n + 2 || G.levels[n + 1].inv.c < c) return false; G.levels[n + 1].inv.c -= c; }
    else { if (G.kits[2] < c) return false; G.kits[2] -= c; }
    G.oc[n]++; return true;
  }

  // ---------- planet
  function newPlanet() {
    const N = 520, pts = [], ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), a = ga * i, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const f = Math.sin(3 * x + 1.3) * Math.cos(2.5 * y) + 0.7 * Math.sin(4 * z + x) + 0.4 * Math.sin(5 * y + 2 * z);
      pts.push({ v: [x, y, z], land: f > 0.25, own: false, pend: false, par: -1, cd: 0, nb: [] });
    }
    for (let i = 0; i < N; i++) {
      const d = [];
      for (let j = 0; j < N; j++) if (i !== j) { const a = pts[i].v, b = pts[j].v; d.push([a[0] * b[0] + a[1] * b[1] + a[2] * b[2], j]); }
      d.sort((p, q) => q[0] - p[0]);
      pts[i].nb = d.slice(0, 6).map((e) => e[1]);
    }
    let home = 0, best = -2;
    for (let i = 0; i < N; i++) if (pts[i].land && pts[i].v[2] * 0.9 + pts[i].v[1] * 0.3 > best) { best = pts[i].v[2] * 0.9 + pts[i].v[1] * 0.3; home = i; }
    pts[home].own = true;
    return { pts, home, focus: home, owned: 1, flights: [], acc: 0, timer: 0 };
  }
  const claimCost = (p) => (p.land ? 1 : 3);

  function tickPlanet(G, dt) {
    const P = G.planet, pts = P.pts;
    if (P.owned >= pts.length) { if (!G.won) { G.won = true; G.events.push({ type: 'won' }); } return; }
    // every node is a full copy of you, so it makes kits at the pace your own region makes them
    const rate = Math.max(kitRate(G, 2), 1 / 45);
    P.acc += (P.owned - 1) * rate * dt;
    if (P.acc >= 1) { const k = Math.floor(P.acc); P.acc -= k; G.kits[2] += k; }
    for (const p of pts) if (p.cd > 0) p.cd -= dt;
    for (let i = P.flights.length - 1; i >= 0; i--) {
      const f = P.flights[i]; f.t += dt / 1.2;
      if (f.t >= 1) { const p = pts[f.to]; p.own = true; p.pend = false; p.par = f.from; p.cd = 1; P.owned++; P.flights.splice(i, 1); }
    }
    P.timer -= dt;
    if (P.timer > 0) return;
    P.timer = 0.12;
    const fv = pts[P.focus].v; let best = -1, bestS = -9, from = -1;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]; if (p.own || p.pend) continue;
      let src = -1; for (const j of p.nb) if (pts[j].own && pts[j].cd <= 0) { src = j; break; }
      if (src < 0) continue;
      const s = p.v[0] * fv[0] + p.v[1] * fv[1] + p.v[2] * fv[2] + (p.land ? 0.15 : 0);
      if (s > bestS) { bestS = s; best = i; from = src; }
    }
    if (best >= 0 && G.kits[2] >= claimCost(pts[best])) {
      G.kits[2] -= claimCost(pts[best]); pts[best].pend = true; pts[from].cd = 2.5;
      P.flights.push({ from, to: best, t: 0 });
    }
  }

  // ---------- save
  function serialize(G) {
    return JSON.stringify({ v: 1, time: G.time, cur: G.cur, unlocked: G.unlocked, kits: G.kits, oc: G.oc, ng: G.ng, won: G.won,
      levels: G.levels.map((L) => ({ list: L.list, inv: L.inv, kitsMade: L.kitsMade })),
      planet: { focus: G.planet.focus, own: G.planet.pts.map((p, i) => (p.own ? [i, p.par] : null)).filter(Boolean) } });
  }
  function deserialize(str) {
    const o = JSON.parse(str); if (!o || o.v !== 1) return null;
    const G = newGame(o.ng);
    Object.assign(G, { time: o.time, cur: o.cur, unlocked: o.unlocked, kits: o.kits, oc: o.oc, won: o.won });
    o.levels.forEach((s, n) => {
      const L = G.levels[n]; L.list = []; L.grid.fill(null); L.inv = s.inv; L.kitsMade = s.kitsMade;
      s.list.forEach((m) => addMod(L, m));
    });
    const P = G.planet; P.focus = o.planet.focus; P.owned = 0;
    P.pts.forEach((p) => { p.own = false; });
    o.planet.own.forEach(([i, par]) => { P.pts[i].own = true; P.pts[i].par = par; P.owned++; });
    return G;
  }

  const S = { DIRS, ITEMS, LEVELS, RECIPES, HAS_DIR, PLANET, costOf, newGame, tick, place, remove, rotate, grab, check, at, isBelt,
    kitRate, speedMul, overclock, ocCost, claimCost, serialize, deserialize, afford };
  if (typeof module !== 'undefined') module.exports = S; else root.S = S;
})(typeof window !== 'undefined' ? window : globalThis);
