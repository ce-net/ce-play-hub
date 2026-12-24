// Module Web Worker: generates + meshes chunks and far-terrain tiles.
import { CHUNK, VOX } from './config.js';
import { createGenerator } from './worldgen.js';
import { meshChunk, meshTransferList } from './mesher.js';
import { BLOCKS } from './blocks.js';

let gen = null, genSeed = null;
const G = (seed) => { if (gen === null || genSeed !== seed) { gen = createGenerator(seed); genSeed = seed; } return gen; };
const N3 = CHUNK * CHUNK * CHUNK;
const emptyMesh = () => ({ opaque: null, water: null, transparent: null });

function padFrom(cx, cy, cz, g) {
  const S = CHUNK + 2, padded = new Uint8Array(S * S * S), tmp = new Uint8Array(N3);
  for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    g.fillChunk(cx + dx, cy + dy, cz + dz, tmp);
    for (let y = 0; y < S; y++) { const cyy = y - 1; if (Math.floor(cyy / CHUNK) !== dy) continue;
      for (let z = 0; z < S; z++) { if (Math.floor((z - 1) / CHUNK) !== dz) continue;
        for (let x = 0; x < S; x++) { if (Math.floor((x - 1) / CHUNK) !== dx) continue;
          padded[(y * S + z) * S + x] = tmp[(((cyy % CHUNK + CHUNK) % CHUNK) * CHUNK + (((z - 1) % CHUNK + CHUNK) % CHUNK)) * CHUNK + (((x - 1) % CHUNK + CHUNK) % CHUNK)];
        } } }
  }
  return padded;
}
const isEmpty = (a) => { const v = a[0]; for (let i = 1; i < a.length; i++) if (a[i] !== v) return false; return true; };

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'gen') {
    const g = G(m.seed), voxels = new Uint8Array(N3);
    g.fillChunk(m.cx, m.cy, m.cz, voxels);
    let mesh;
    if (voxels[0] === 0 && isEmpty(voxels)) mesh = emptyMesh();
    else mesh = meshChunk(padFrom(m.cx, m.cy, m.cz, g));
    self.postMessage({ type: 'chunk', cx: m.cx, cy: m.cy, cz: m.cz, voxels, mesh }, [voxels.buffer, ...(mesh.opaque ? meshTransferList(mesh) : [])]);
  } else if (m.type === 'remesh') {
    const mesh = meshChunk(m.padded);
    self.postMessage({ type: 'chunk', cx: m.cx, cy: m.cy, cz: m.cz, voxels: null, mesh }, meshTransferList(mesh));
  } else if (m.type === 'far') {
    const g = G(m.seed), r = m.res, step = m.size / r;
    const pos = new Float32Array((r + 1) * (r + 1) * 3), col = new Uint8Array((r + 1) * (r + 1) * 4);
    const idx = new Uint32Array(r * r * 6);
    for (let j = 0; j <= r; j++) for (let i = 0; i <= r; i++) {
      const wx = m.tx * m.size + i * step, wz = m.tz * m.size + j * step, h = g.heightAt(wx, wz), o = j * (r + 1) + i;
      pos[o * 3] = wx; pos[o * 3 + 1] = h; pos[o * 3 + 2] = wz;
      const c = BLOCKS[2].color; col[o * 4] = c[0] * 255; col[o * 4 + 1] = c[1] * 255; col[o * 4 + 2] = c[2] * 255; col[o * 4 + 3] = 255;
    }
    let k = 0;
    for (let j = 0; j < r; j++) for (let i = 0; i < r; i++) {
      const a = j * (r + 1) + i, b = a + 1, c = a + r + 1, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    const mesh = { position: pos, color: col, index: idx };
    self.postMessage({ type: 'far', tx: m.tx, tz: m.tz, mesh }, [pos.buffer, col.buffer, idx.buffer]);
  }
};
