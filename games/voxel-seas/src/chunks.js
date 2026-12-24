// ChunkManager: streams chunks via workers, holds voxel data, edits, raycasts.
import { CHUNK, CY, VOX, VIEW_DIST, FAR_DIST } from './config.js';

const key = (x, y, z) => x + ',' + y + ',' + z;
const fdiv = (a) => Math.floor(a / CHUNK);

export class ChunkManager {
  constructor(renderer, seed, workerCount = 2) {
    this.renderer = renderer; this.seed = seed;
    this.viewDist = VIEW_DIST; this.farDist = FAR_DIST;
    this.chunks = new Map();   // key -> Uint8Array voxels
    this.pending = new Set(); this.farTiles = new Set(); this.farPending = new Set();
    this.workers = []; this.next = 0; this.inflight = 0; this.maxInflight = workerCount * 3;
    for (let i = 0; i < workerCount; i++) {
      const w = new Worker(new URL('./mesh.worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => this._onMsg(e.data);
      w.onerror = (e) => { (window.__voxelseas && window.__voxelseas.errors.push('worker: ' + e.message)); };
      this.workers.push(w);
    }
    this.farSize = 4096; // voxels per far tile (512 m)
  }
  _post(m) { this.workers[this.next++ % this.workers.length].postMessage(m); }
  _onMsg(m) {
    if (m.type === 'chunk') {
      const k = key(m.cx, m.cy, m.cz);
      this.inflight = Math.max(0, this.inflight - 1);
      if (m.voxels) { if (!this.pending.has(k)) return; this.pending.delete(k); this.chunks.set(k, m.voxels); }
      this.renderer.addChunk(k, { cx: m.cx, cy: m.cy, cz: m.cz, ...m.mesh });
    } else if (m.type === 'far') {
      const k = m.tx + ',' + m.tz; this.farPending.delete(k);
      if (this.farTiles.has(k)) this.renderer.addFar(k, m.mesh);
    }
  }
  update(p) {
    const pcx = fdiv(p[0] / VOX), pcz = fdiv(p[2] / VOX), R = this.viewDist;
    const want = [];
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const d2 = dx * dx + dz * dz; if (d2 > R * R) continue;
      for (let cy = 0; cy < CY; cy++) want.push([d2, pcx + dx, cy, pcz + dz]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cy, cz] of want) {
      if (this.inflight >= this.maxInflight) break;
      const k = key(cx, cy, cz);
      if (this.chunks.has(k) || this.pending.has(k)) continue;
      this.pending.add(k); this.inflight++;
      this._post({ type: 'gen', cx, cy, cz, seed: this.seed });
    }
    for (const k of [...this.chunks.keys()]) {
      const [cx, cy, cz] = k.split(',').map(Number);
      if ((cx - pcx) ** 2 + (cz - pcz) ** 2 > (R + 2) ** 2) { this.chunks.delete(k); this.renderer.removeChunk(k); }
    }
    // far tiles
    const S = this.farSize, tcx = Math.floor(p[0] / VOX / S), tcz = Math.floor(p[2] / VOX / S);
    const T = Math.ceil(this.farDist / (S * VOX));
    for (let dz = -T; dz <= T; dz++) for (let dx = -T; dx <= T; dx++) {
      const k = (tcx + dx) + ',' + (tcz + dz);
      if (this.farTiles.has(k)) continue;
      this.farTiles.add(k); this.farPending.add(k);
      this._post({ type: 'far', tx: tcx + dx, tz: tcz + dz, size: S, res: 16, seed: this.seed });
    }
  }
  get(wx, wy, wz) {
    if (wy < 0 || wy >= CY * CHUNK) return 0;
    const v = this.chunks.get(key(fdiv(wx), fdiv(wy), fdiv(wz)));
    if (!v) return 0;
    const lx = ((wx % CHUNK) + CHUNK) % CHUNK, ly = ((wy % CHUNK) + CHUNK) % CHUNK, lz = ((wz % CHUNK) + CHUNK) % CHUNK;
    return v[(ly * CHUNK + lz) * CHUNK + lx];
  }
  set(wx, wy, wz, id) {
    const k = key(fdiv(wx), fdiv(wy), fdiv(wz)), v = this.chunks.get(k);
    if (!v) return;
    const lx = ((wx % CHUNK) + CHUNK) % CHUNK, ly = ((wy % CHUNK) + CHUNK) % CHUNK, lz = ((wz % CHUNK) + CHUNK) % CHUNK;
    v[(ly * CHUNK + lz) * CHUNK + lx] = id;
    this.renderer.setOccupancy && this.renderer.setOccupancy({ x: wx, y: wy, z: wz, id });
    const cx = fdiv(wx), cy = fdiv(wy), cz = fdiv(wz), S = CHUNK + 2;
    const touch = new Set([[cx, cy, cz].join()]);
    if (lx === 0) touch.add([cx - 1, cy, cz].join()); if (lx === CHUNK - 1) touch.add([cx + 1, cy, cz].join());
    if (ly === 0) touch.add([cx, cy - 1, cz].join()); if (ly === CHUNK - 1) touch.add([cx, cy + 1, cz].join());
    if (lz === 0) touch.add([cx, cy, cz - 1].join()); if (lz === CHUNK - 1) touch.add([cx, cy, cz + 1].join());
    for (const t of touch) {
      const [ax, ay, az] = t.split(',').map(Number);
      if (!this.chunks.has(key(ax, ay, az))) continue;
      const padded = new Uint8Array(S * S * S);
      for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++)
        padded[(y * S + z) * S + x] = this.get(ax * CHUNK + x - 1, ay * CHUNK + y - 1, az * CHUNK + z - 1);
      this._post({ type: 'remesh', cx: ax, cy: ay, cz: az, padded });
    }
  }
  /** origin/dir in metres. Amanatides-Woo DDA over voxels. */
  raycast(o, d, maxDist = 8) {
    let x = Math.floor(o[0] / VOX), y = Math.floor(o[1] / VOX), z = Math.floor(o[2] / VOX);
    const step = d.map((v) => (v > 0 ? 1 : -1));
    const tD = d.map((v) => (v === 0 ? Infinity : Math.abs(VOX / v)));
    const nb = (i, c) => (step[i] > 0 ? (c + 1) * VOX - o[i] : o[i] - c * VOX);
    let tM = [d[0] === 0 ? Infinity : nb(0, x) * tD[0] / VOX, d[1] === 0 ? Infinity : nb(1, y) * tD[1] / VOX, d[2] === 0 ? Infinity : nb(2, z) * tD[2] / VOX];
    let normal = [0, 0, 0], t = 0;
    while (t <= maxDist) {
      const id = this.get(x, y, z);
      if (id !== 0 && id !== 1) return { hit: true, voxel: [x, y, z], normal, id };
      const a = tM[0] < tM[1] ? (tM[0] < tM[2] ? 0 : 2) : (tM[1] < tM[2] ? 1 : 2);
      t = tM[a]; tM[a] += tD[a];
      if (a === 0) x += step[0]; else if (a === 1) y += step[1]; else z += step[2];
      normal = [0, 0, 0]; normal[a] = -step[a];
    }
    return { hit: false, voxel: [0, 0, 0], normal: [0, 0, 0], id: 0 };
  }
  stats() { return { chunks: this.chunks.size, queued: this.pending.size, workers: this.workers.length }; }
}
