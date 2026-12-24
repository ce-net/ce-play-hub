// Builds chunks off the main thread so the game never waits for the world.
import { genChunk, meshChunk, tops } from './worldgen.js';
import { setSeed } from './util.js';
const base = new Map();
const raw = (x, z) => { const k = x + ',' + z; let c = base.get(k); if (!c) { if (base.size > 260) base.delete(base.keys().next().value); base.set(k, c = genChunk(x, z)); } return c; };
onmessage = e => {
  const m = e.data; if (m.seed !== undefined) { setSeed(m.seed); return; }
  const get = (i, j) => { const c = raw(m.cx + i, m.cz + j), ed = m.edits && m.edits[i + ',' + j]; if (!ed) return c; const d = c.d.slice(); for (let q = 0; q < ed.length; q += 2) d[ed[q]] = ed[q + 1]; return { ...c, d, top: tops(d) }; };
  const near = {}; const nb = (i, j) => near[i + ',' + j] ||= get(i, j), c = nb(0, 0), g = meshChunk(c, nb);
  const out = { cx: m.cx, cz: m.cz, d: c.d.slice(), hm: c.hm.slice(), th: c.th.slice(), top: c.top.slice(), g };
  postMessage(out, [out.d.buffer, out.hm.buffer, out.th.buffer, out.top.buffer, g.P.buffer, g.N.buffer, g.K.buffer, g.X.buffer, g.I.buffer, g.S.buffer]);
};
