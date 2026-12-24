// The live world: streaming, editing, rays. The recipe for what it contains is in worldgen.js.
import * as THREE from 'three';
import { H } from './util.js';
import { C, WH, SEA, ID, THEMES, colorOf, heightAt, regionAt, lotOf, genChunk, meshChunk, tops } from './worldgen.js';
export * from './worldgen.js';

export class World {
  constructor(scene) { this.scene = scene; this.chunks = new Map(); this.edits = new Map(); this.dirty = new Set(); this.group = new THREE.Group(); scene?.add(this.group); this.lots = new Map(); this.mat = null; this.studMat = null; }
  startWorkers(seed, n = 3) {
    this.jobs = new Map(); this.done = []; const ws = [];
    const fail = () => { this.workers?.forEach(w => w.terminate()); this.workers = null; };
    try { for (let i = 0; i < n; i++) { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.load = 0; w.onerror = fail; w.onmessage = e => { w.load--; this.jobs.delete(e.data.cx * 65536 + e.data.cz); this.done.push(e.data); }; w.postMessage({ seed }); ws.push(w); } this.workers = ws; } catch { this.workers = null; }
  }
  ask(cx, cz) {
    const k = cx * 65536 + cz; if (this.jobs.has(k)) return; const w = this.workers[(((cx >> 2) * 7 + (cz >> 2) * 3) % this.workers.length + this.workers.length) % this.workers.length]; if (w.load > 3) return;
    let edits = null; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const e = this.edits.get((cx + i) + ',' + (cz + j)); if (e && e.size) { edits ||= {}; const a = new Int32Array(e.size * 2); let q = 0; for (const [x, v] of e) { a[q++] = x; a[q++] = v; } edits[i + ',' + j] = a; } }
    this.jobs.set(k, 1); w.load++; w.postMessage({ cx, cz, edits });
  }
  take(budget) {                           // put finished chunks into the scene, a few per frame
    const t0 = performance.now(); while (this.done && this.done.length && performance.now() - t0 < budget) { const o = this.done.shift(), k = o.cx * 65536 + o.cz, { g, ...data } = o, old = this.chunks.get(k), e = this.edits.get(o.cx + ',' + o.cz); if (old && old.mesh) continue; const c = this.adopt(data); if (e) { let ch = 0; for (const [i, v] of e) if (c.d[i] !== v) { c.d[i] = v; ch = 1; } if (ch) { c.top = tops(c.d); this.dirty.add(c); } } this.buildMesh(c, g); }
  }
  lot(lx, lz) { return lotOf(lx, lz); }
  adopt(o) { const k = o.cx * 65536 + o.cz, c = { mesh: null, studs: null, ...o }; this.chunks.set(k, c); this._x = NaN; return c; }
  gen(cx, cz) { const c = genChunk(cx, cz), e = this.edits.get(cx + ',' + cz); if (e) { for (const [i, v] of e) c.d[i] = v; c.top = tops(c.d); } return c; }
  chunk(cx, cz) { return this.chunks.get(cx * 65536 + cz); }
  ensure(cx, cz) { const k = cx * 65536 + cz; let c = this.chunks.get(k); if (!c) this.chunks.set(k, c = this.gen(cx, cz)); return c; }
  get(x, y, z) { if (y < 0) return ID.bedrock; if (y >= WH) return 0; const cx = x >> 4, cz = z >> 4, c = cx === this._x && cz === this._z ? this._c : (this._c = this.chunk(this._x = cx, this._z = cz)); return c ? c.d[(y * C + (z & 15)) * C + (x & 15)] : y < 34 ? ID.stone : 0; }
  solid(x, y, z) { return this.get(x, y, z) !== 0; }
  solidAt(x, y, z) { return this.get(Math.floor(x), Math.floor(y / H), Math.floor(z)) !== 0; }
  topAt(x, z) { const c = this.chunk(Math.floor(x) >> 4, Math.floor(z) >> 4); return c ? c.top[(Math.floor(z) & 15) * C + (Math.floor(x) & 15)] : heightAt(x, z); }
  themeAt(x, z) { const c = this.chunk(Math.floor(x) >> 4, Math.floor(z) >> 4); return THEMES[c ? c.th[(Math.floor(z) & 15) * C + (Math.floor(x) & 15)] : regionAt(x, z).a.t]; }
  water(x, y, z) { if (y > SEA * H - .3 + 1) return false; const c = this.chunk(Math.floor(x) >> 4, Math.floor(z) >> 4); return !!c && c.hm[(Math.floor(z) & 15) * C + (Math.floor(x) & 15)] < SEA && y > (c.hm[(Math.floor(z) & 15) * C + (Math.floor(x) & 15)] - 1) * H; }
  set(x, y, z, id) {
    if (y < 1 || y >= WH) return false; const cx = x >> 4, cz = z >> 4, c = this.chunk(cx, cz); if (!c) return false; const lx = x & 15, lz = z & 15, i = (y * C + lz) * C + lx; if (c.d[i] === id) return false; c.d[i] = id;
    const k = cx + ',' + cz; let e = this.edits.get(k); if (!e) this.edits.set(k, e = new Map()); e.set(i, id);
    const t = lz * C + lx; if (id && y > c.top[t]) c.top[t] = y; else if (!id && y === c.top[t]) { let q = y; while (q > 0 && !c.d[q * C * C + t]) q--; c.top[t] = q; }
    this.dirty.add(c); if (lx === 0) this.mark(cx - 1, cz); if (lx === 15) this.mark(cx + 1, cz); if (lz === 0) this.mark(cx, cz - 1); if (lz === 15) this.mark(cx, cz + 1); return true;
  }
  mark(cx, cz) { const c = this.chunk(cx, cz); if (c && c.mesh) this.dirty.add(c); }

  buildMesh(c, o) {
    o ||= meshChunk(c, (i, j) => this.chunk(c.cx + i, c.cz + j)); const g = new THREE.BufferGeometry(), A = (n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(a, k));
    A('position', o.P, 3); A('normal', o.N, 3); A('color', o.K, 3); A('aX', o.X, 2); g.setIndex(new THREE.BufferAttribute(o.I, 1)); g.computeBoundingSphere();
    if (c.mesh) { c.mesh.geometry.dispose(); c.mesh.geometry = g; } else { c.mesh = new THREE.Mesh(g, this.mat); c.mesh.position.set(c.cx * C, 0, c.cz * C); c.mesh.castShadow = c.mesh.receiveShadow = true; c.mesh.matrixAutoUpdate = false; c.mesh.updateMatrix(); this.group.add(c.mesh); }
    c.st = o.S; this.dropStuds(c);
  }
  dropStuds(c) { if (c.studs) { this.group.remove(c.studs); c.studs.dispose(); c.studs = null; } }
  makeStuds(c) {
    if (c.studs || !c.st) return; const n = c.st.length / 5; if (!n) return; const s = new THREE.InstancedMesh(World.studGeo ||= new THREE.CylinderGeometry(.3, .3, .2, 10).translate(0, .1, 0), this.studMat, n), a = s.instanceMatrix.array, col = new THREE.Color();
    for (let i = 0; i < n; i++) { const k = i * 5, m = i * 16; a[m] = a[m + 5] = a[m + 10] = a[m + 15] = 1; a[m + 12] = c.st[k]; a[m + 13] = c.st[k + 1]; a[m + 14] = c.st[k + 2]; const q = colorOf(c.st[k + 3]), v = c.st[k + 4]; s.setColorAt(i, col.setRGB(q.r * v, q.g * v, q.b * v)); }
    s.position.set(c.cx * C, 0, c.cz * C); s.receiveShadow = true; s.frustumCulled = true; s.computeBoundingSphere(); this.group.add(s); c.studs = s;
  }
  update(px, pz, rad, budget) {            // stream the world around the player
    this.take(budget); const t0 = performance.now(), cx = Math.floor(px / C), cz = Math.floor(pz / C); let left = 0;
    for (const c of this.dirty) { if (c.mesh) this.buildMesh(c); } this.dirty.clear();
    if (this._o === undefined || this._r !== rad) { this._r = rad; this._o = []; for (let i = -rad; i <= rad; i++) for (let j = -rad; j <= rad; j++) if (i * i + j * j <= rad * rad) this._o.push([i, j]); this._o.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2); }
    for (const [i, j] of this._o) {
      let c = this.chunk(cx + i, cz + j); const near = i * i + j * j <= 22;
      if (c && c.mesh) { if (near && !c.studs) this.makeStuds(c); else if (!near && c.studs && i * i + j * j > 30) this.dropStuds(c); continue; }
      left++; if (this.workers) { this.ask(cx + i, cz + j); continue; }
      if (performance.now() - t0 > budget) continue;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (Math.abs(a) + Math.abs(b) < 2) this.ensure(cx + i + a, cz + j + b);
      c = this.ensure(cx + i, cz + j); this.buildMesh(c); if (near) this.makeStuds(c);
    }
    if (left === 0 && this.chunks.size > this._o.length * 1.7) for (const [k, c] of this.chunks) if (Math.hypot(c.cx - cx, c.cz - cz) > rad + 3) { if (c.mesh) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); } this.dropStuds(c); this.chunks.delete(k); this._x = NaN; }
    return left;
  }
  ray(o, d, max, cb) {                     // step through cells along a ray
    let x = Math.floor(o.x), y = Math.floor(o.y / H), z = Math.floor(o.z); const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z), dx = Math.abs(1 / d.x), dy = Math.abs(H / d.y), dz = Math.abs(1 / d.z);
    let tx = sx > 0 ? (x + 1 - o.x) * dx : (o.x - x) * dx, ty = sy > 0 ? (y + 1 - o.y / H) * dy : (o.y / H - y) * dy, tz = sz > 0 ? (z + 1 - o.z) * dz : (o.z - z) * dz, t = 0, n = [0, 0, 0]; if (!sx) tx = 1e9; if (!sy) ty = 1e9; if (!sz) tz = 1e9;
    for (let i = 0; i < 600 && t < max; i++) { const id = this.get(x, y, z); if (id && i) return { x, y, z, id, t, n }; if (tx < ty && tx < tz) { x += sx; t = tx; tx += dx; n = [-sx, 0, 0]; } else if (ty < tz) { y += sy; t = ty; ty += dy; n = [0, -sy, 0]; } else { z += sz; t = tz; tz += dz; n = [0, 0, -sz]; } }
    return null;
  }
}
