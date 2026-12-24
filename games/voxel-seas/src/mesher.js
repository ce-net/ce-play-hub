// Pure voxel mesher. STUB QUALITY: per-face culling with per-vertex AO + colour hash (no greedy merge yet).
// Positions are in voxel units. Output shape follows the shared contract.
import { BLOCKS, B } from './blocks.js';
import { CHUNK } from './config.js';

const OPAQUE = new Uint8Array(256), TRANSP = new Uint8Array(256);
BLOCKS.forEach((b, i) => { OPAQUE[i] = b.solid && !b.transparent ? 1 : 0; TRANSP[i] = b.solid && b.transparent ? 1 : 0; });
const AO_LUT = [120, 170, 215, 255];

export function hash3(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function makeBuf() { return { p: [], n: [], c: [], e: [], i: [], v: 0 }; }
function finish(b) {
  return {
    position: new Float32Array(b.p), normal: new Int8Array(b.n), color: new Uint8Array(b.c),
    emissive: new Uint8Array(b.e), index: new Uint32Array(b.i),
  };
}

/** opts: {range:[x0,y0,z0,x1,y1,z1] (exclusive max), origin:[ox,oy,oz] subtracted from positions} */
export function meshVolume(data, sx, sy, sz, getNeighbour, opts = {}) {
  const [x0, y0, z0, x1, y1, z1] = opts.range || [0, 0, 0, sx, sy, sz];
  const [ox, oy, oz] = opts.origin || [0, 0, 0];
  const get = (x, y, z) => (x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz)
    ? data[(y * sz + z) * sx + x] : (getNeighbour ? getNeighbour(x, y, z) : 0);
  const opq = makeBuf(), wat = makeBuf(), trn = makeBuf();
  const P = [0, 0, 0], U = [0, 0, 0], V = [0, 0, 0], N = [0, 0, 0];
  for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
    const id = data[(y * sz + z) * sx + x];
    if (id === 0) continue;
    const blk = BLOCKS[id];
    const buf = id === B.WATER ? wat : (OPAQUE[id] ? opq : trn);
    for (let a = 0; a < 3; a++) for (let s = -1; s <= 1; s += 2) {
      P[0] = x; P[1] = y; P[2] = z; N[0] = N[1] = N[2] = 0; N[a] = s;
      const nid = get(x + N[0], y + N[1], z + N[2]);
      if (id === B.WATER ? (nid !== 0) : (OPAQUE[id] ? OPAQUE[nid] : (nid === id || OPAQUE[nid]))) continue;
      const ua = (a + 1) % 3, va = (a + 2) % 3;
      U[0] = U[1] = U[2] = V[0] = V[1] = V[2] = 0; U[ua] = 1; V[va] = 1;
      const hsh = hash3(x, y, z), k = 1 + (hsh - 0.5) * 0.12;
      const base = buf.v, ao = [0, 0, 0, 0];
      for (let q = 0; q < 4; q++) {
        const cu = (q === 1 || q === 2) ? 1 : 0, cv = q >= 2 ? 1 : 0;
        const px = x + (s > 0 && a === 0 ? 1 : 0) + cu * U[0] + cv * V[0];
        const py = y + (s > 0 && a === 1 ? 1 : 0) + cu * U[1] + cv * V[1];
        const pz = z + (s > 0 && a === 2 ? 1 : 0) + cu * U[2] + cv * V[2];
        buf.p.push(px - ox, py - oy, pz - oz); buf.n.push(N[0], N[1], N[2]);
        let av = 3;
        if (OPAQUE[id]) {
          const du = cu * 2 - 1, dv = cv * 2 - 1;
          const bx = x + N[0], by = y + N[1], bz = z + N[2];
          const s1 = OPAQUE[get(bx + du * U[0], by + du * U[1], bz + du * U[2])];
          const s2 = OPAQUE[get(bx + dv * V[0], by + dv * V[1], bz + dv * V[2])];
          const cc = OPAQUE[get(bx + du * U[0] + dv * V[0], by + du * U[1] + dv * V[1], bz + du * U[2] + dv * V[2])];
          av = (s1 && s2) ? 0 : 3 - (s1 + s2 + cc);
        }
        ao[q] = av;
        buf.c.push(Math.min(255, blk.color[0] * k * 255) | 0, Math.min(255, blk.color[1] * k * 255) | 0,
          Math.min(255, blk.color[2] * k * 255) | 0, AO_LUT[av]);
        buf.e.push((blk.emissive * 255) | 0);
      }
      const flip = ao[0] + ao[2] > ao[1] + ao[3];
      const q = s > 0
        ? (flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3])
        : (flip ? [1, 3, 2, 1, 0, 3] : [0, 2, 1, 0, 3, 2]);
      for (const t of q) buf.i.push(base + t);
      buf.v += 4;
    }
  }
  return { opaque: finish(opq), water: finish(wat), transparent: finish(trn) };
}

/** padded: Uint8Array (CHUNK+2)^3 with 1-voxel border; returns mesh of the inner CHUNK^3 in chunk-local voxel units. */
export function meshChunk(padded) {
  const S = CHUNK + 2;
  return meshVolume(padded, S, S, S, null, { range: [1, 1, 1, S - 1, S - 1, S - 1], origin: [1, 1, 1] });
}

export function meshTransferList(m) {
  const out = [];
  for (const k of ['opaque', 'water', 'transparent']) if (m[k]) for (const a of Object.values(m[k])) out.push(a.buffer);
  return out;
}
