// The world: endless, seeded, made only of bricks. Regions -> terrain -> lots -> structures -> chunks of cells.
import { H, hash, setSeed, hashi, rng, noise2, noise3, fbm, ridge, smooth, clamp, lerp } from './util.js';

export const C = 16, WH = 100, SEA = 30, LOT = 32, REG = 460;
// [name, colour, flags] t terrain, s smooth top (no studs), g glow, h hardness
export const M = [null,
  ['meadow',0x5faf3f,{t:1}],['earth',0x8a5a35,{t:1}],['stone',0x8f979c,{t:1,h:2}],['deepstone',0x4b5259,{t:1,h:3}],['bedrock',0x1b1e22,{t:1,h:99}],
  ['sand',0xe6cf94,{t:1}],['snow',0xf3f6f7,{t:1}],['red rock',0xc4633a,{t:1,h:2}],['moon dust',0xb9b7b4,{t:1}],['ash',0x37343a,{t:1,h:2}],
  ['road',0x3f454b,{t:1,s:1}],['road paint',0xf2efe6,{t:1,s:1}],['pavement',0xb4babd,{t:1}],['pellet ore',0xe8488a,{t:1,h:2,g:.12}],['metal ore',0xd9a441,{t:1,h:4,g:.15}],
  ['glow crystal',0x59e6ff,{t:1,h:2,g:1.4}],['lava',0xff5a1a,{t:1,s:1,g:2.2,h:99}],['fern',0x2f7d3b,{t:1}],
  ['timber',0x7b4c2a],['leaf',0x3c9440],['window',0x7cc7dd,{s:1,g:.05,w:1}],['chalk',0xeeeae0],['tomato',0xcf3f2c],['sunflower',0xf2b72a],['cobalt',0x2b5fb5],['lagoon',0x1d9b98],['tangerine',0xec8129],
  ['slate',0x4d565d],['fog',0xa4acb1],['plum',0x7a4796],['bubblegum',0xea86b2],['coal',0x24282d],['dune',0xd6b981],['plank',0xa9713f],['pine',0x276349],['ice',0xa9dcf0,{s:1}],
  ['lamp',0xffe2a0,{s:1,g:1.8}],['neon rose',0xff4f8a,{s:1,g:1.3}],['neon mint',0x54f0b8,{s:1,g:1.3}],['roof',0xa8432f],['moss',0x6d9441],['rust',0x9c5230],['mint',0x9ad9bd],
];
export const ID = {}; M.forEach((m, i) => { if (m) ID[m[0].replace(/ (\w)/g, (_, c) => c.toUpperCase())] = i; });
const FL = M.map(m => (m && m[2]) || {}), lin = v => { v /= 255; return v < .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); },
  COL = M.map(m => m ? { r: lin(m[1] >> 16), g: lin(m[1] >> 8 & 255), b: lin(m[1] & 255) } : null);
export const flags = id => FL[id], isTerrain = id => !!FL[id].t, hardness = id => FL[id].h || 1, colorOf = id => COL[id];

export const THEMES = [
  { k: 'city', n: 'Clatterford', d: 'a city that never stops adding floors', top: ID.meadow, sky: [0x4aa7e0, 0xd5eef5] },
  { k: 'keep', n: 'Keepmoor', d: 'castles, bakers and old grudges', top: ID.meadow, sky: [0x5b9fd8, 0xe6eede] },
  { k: 'isles', n: 'the Saltbrick Isles', d: 'warm water and badly buried treasure', top: ID.sand, sky: [0x1f9fd6, 0xd8f5ee] },
  { k: 'dust', n: 'Dustwick Frontier', d: 'red mesas and one good saloon', top: ID.redRock, sky: [0x5aa6d2, 0xf8dcb0] },
  { k: 'orbit', n: 'the Quiet Crater', d: 'thin gravity and no air at all', top: ID.moonDust, sky: [0x05070f, 0x1c2136], g: .42, air: 0 },
  { k: 'grow', n: 'the Overgrow', d: 'flowers taller than towers', top: ID.moss, sky: [0x3fa7b8, 0xdff2c4] },
  { k: 'frost', n: 'Frostcog Reach', d: 'snow, pines and sleeping machines', top: ID.snow, sky: [0x7fb4da, 0xf0f5f8] },
  { k: 'ember', n: 'the Ember Steps', d: 'where the first bricks were melted', top: ID.ash, sky: [0x3b2a3a, 0xe0764a] },
];
const RING = [[4,6,7],[1,0,2],[3,5,1]];
export function region(i, j) {
  const a = Math.abs(i) <= 1 && Math.abs(j) <= 1, t = a ? RING[j + 1][i + 1] : Math.floor(hash(i, j, 91) * 8);
  const x = (i + (a && !i && !j ? 0 : (hash(i, j, 92) - .5) * .5)) * REG, z = (j + (a && !i && !j ? 0 : (hash(i, j, 93) - .5) * .5)) * REG;
  return { i, j, t, x, z, id: i + ',' + j };
}
const regCache = new Map();
const reg = (i, j) => { const k = i * 4099 + j; let r = regCache.get(k); if (!r) regCache.set(k, r = region(i, j)); return r; };
export function clearCaches() { regCache.clear(); }
export function regionAt(x, z) {
  const wx = x + noise2(x / 130, z / 130, 41) * 46, wz = z + noise2(x / 130, z / 130, 42) * 46, ci = Math.round(wx / REG), cj = Math.round(wz / REG);
  let a = null, b = null, da = 1e9, db = 1e9;
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) { const r = reg(i, j), d = Math.hypot(r.x - wx, r.z - wz); if (d < da) { b = a; db = da; a = r; da = d; } else if (d < db) { b = r; db = d; } }
  return { a, b, w: .5 + .5 * smooth(0, 90, db - da), da };
}
function themeH(t, x, z, r) {
  const n = fbm(x / 70, z / 70, 3, 3), d = Math.hypot(x - r.x, z - r.z);
  switch (t) {
    case 0: return 34;
    case 1: return 35 + n * 7 + smooth(.5, .85, ridge(x / 210, z / 210, 4, 9)) * 40 * smooth(60, 140, d);
    case 2: { const v = fbm(x / 60, z / 60, 4, 5) + .5 * smooth(60, 20, d); return v > .05 ? 29 + Math.min(1, v * 2.2) * 13 : 29 + Math.max(-13, v * 38); }
    case 3: { const v = noise2(x / 48, z / 48, 7); return 34 + n * 3 + smooth(.2, .28, v) * 13 + smooth(.5, .56, v) * 12; }
    case 4: { let h = 35 + n * 4; const cx = Math.floor(x / 56), cz = Math.floor(z / 56); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const px = (cx + i + .5 + (hash(cx + i, cz + j, 61) - .5) * .7) * 56, pz = (cz + j + .5 + (hash(cx + i, cz + j, 62) - .5) * .7) * 56, R = 7 + hash(cx + i, cz + j, 63) * 14, q = Math.hypot(x - px, z - pz) / R; if (q < 1.35) h += q < 1 ? -R * .38 * (1 - q * q) + 1.5 * q : (1.35 - q) * 5; } return h; }
    case 5: return 34 + n * 10;
    case 6: return 36 + n * 6 + smooth(.55, .9, ridge(x / 170, z / 170, 4, 13)) * 44 * smooth(50, 120, d);
    default: { const cone = Math.max(0, 50 - Math.abs(d - 16) * .62) * (d < 16 ? smooth(4, 16, d) * .6 + .4 : 1); return 35 + n * 5 + cone + smooth(.55, .9, ridge(x / 120, z / 120, 3, 17)) * 14; }
  }
}
export function heightAt(x, z, R = regionAt(x, z)) {
  let h = themeH(R.a.t, x, z, R.a); if (R.w < 1) h = lerp(themeH(R.b.t, x, z, R.b), h, R.w);
  return clamp(Math.round(h), 14, WH - 12);
}
export const vaultOf = r => { const o = r.i || r.j ? 0 : 88, x = Math.round(r.x) + o, z = Math.round(r.z) + o; return { x, z, y: 6, R: 21, sx: x + 13 }; };

// ---------- structures. S writes cells for one 32 x 32 lot ----------
const B = {
  tree(S, x, z, big) { const y = S.g(x, z); if (y < SEA) return; const h = 4 + S.r.int(0, 3) + (big ? 4 : 0), c = S.r.pick([ID.leaf, ID.leaf, ID.fern, ID.moss]), R = big ? 4 : 2; for (let i = 1; i <= h; i++) S.set(x, y + i, z, ID.timber); for (let j = -1; j <= R; j++) { const q = R - Math.max(0, j) * .8; for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) if (a * a + b * b <= q * q + .5) S.set(x + a, y + h + j, z + b, c); } },
  pine(S, x, z) { const y = S.g(x, z), h = 7 + S.r.int(0, 5); for (let i = 1; i < h; i++) S.set(x, y + i, z, ID.timber); for (let i = 2; i <= h + 1; i++) { const q = i > h ? 0 : ((h - i) % 3) + (h - i > 5 ? 1.4 : .4); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (Math.abs(a) + Math.abs(b) <= q + .5) S.set(x + a, y + i, z + b, (h - i) % 3 === 0 ? ID.snow : ID.pine); } },
  palm(S, x, z) { const y = S.g(x, z); if (y < SEA) return; const h = 6 + S.r.int(0, 3); let px = x; for (let i = 1; i <= h; i++) { if (i > 3 && i % 3 === 0) px++; S.set(px, y + i, z, ID.timber); } for (const [a, b] of [[1,0],[-1,0],[0,1],[0,-1]]) for (let k = 1; k <= 4; k++) S.set(px + a * k, y + h + (k < 3 ? 1 : k < 4 ? 0 : -1), z + b * k, ID.leaf); S.set(px, y + h + 1, z, ID.leaf); },
  cactus(S, x, z) { const y = S.g(x, z); for (let i = 1; i < 6; i++) S.set(x, y + i, z, ID.fern); S.set(x + 1, y + 3, z, ID.fern); S.set(x + 2, y + 3, z, ID.fern); S.set(x + 2, y + 4, z, ID.fern); S.set(x - 1, y + 2, z, ID.fern); S.set(x - 1, y + 3, z, ID.fern); },
  bloom(S, x, z) { const y = S.g(x, z), h = 9 + S.r.int(0, 14), c = S.r.pick([ID.bubblegum, ID.sunflower, ID.plum, ID.chalk, ID.tangerine]); for (let i = 1; i <= h; i++) { S.set(x, y + i, z, ID.fern); if (i < 4) { S.set(x + 1, y + i, z, ID.fern); S.set(x, y + i, z + 1, ID.fern); } } for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const d = Math.hypot(a, b), t = Math.atan2(b, a); if (d < 1.6) S.set(x + a, y + h + 1, z + b, ID.sunflower); else if (d < 3.4 + Math.cos(t * 5) * 1.7) S.set(x + a, y + h + (d > 3.5 ? 2 : 1), z + b, c); } },
  shroom(S, x, z) { const y = S.g(x, z), h = 4 + S.r.int(0, 6), R = 3 + S.r.int(0, 2), c = S.r.pick([ID.tomato, ID.plum, ID.tangerine]); for (let i = 1; i <= h; i++) S.set(x, y + i, z, ID.chalk); for (let j = 0; j < R; j++) for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const d = Math.hypot(a, b); if (d <= R - j + .3 && d > R - j - 2.2) S.set(x + a, y + h + j, z + b, (a * 3 + b * 5 + j) % 7 === 0 ? ID.lamp : c); } },
  ice(S, x, z) { const y = S.g(x, z), h = 6 + S.r.int(0, 10); for (let i = 0; i < h; i++) { const q = (1 - i / h) * 2.6; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.abs(a) + Math.abs(b) <= q) S.set(x + a, y + i, z + b, i % 4 === 3 ? ID.glowCrystal : ID.ice); } },
  lampPost(S, x, y, z) { for (let i = 1; i < 6; i++) S.set(x, y + i, z, ID.coal); S.set(x, y + 6, z, ID.lamp); },
  shell(S, x0, z0, w, d, y, h, wall, o = {}) {     // hollow box with floors, windows, door
    for (let j = 0; j < h; j++) for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) {
      const ex = a === 0 || a === w - 1, ez = b === 0 || b === d - 1, fl = j % 5 === 4;
      if (ex || ez) { const u = ex ? b : a, n = ex ? d : w, win = !(ex && ez) && u > 0 && u < n - 1 && u % (o.gap || 3) !== 0 && j % 5 > 0 && j % 5 < 4; S.set(x0 + a, y + j, z0 + b, win ? (o.win || ID.window) : fl && o.trim ? o.trim : ex && ez && o.trim ? o.trim : wall); }
      else if (fl && !(a < 3 && b < 3)) S.set(x0 + a, y + j, z0 + b, ID.plank); else S.set(x0 + a, y + j, z0 + b, a === 1 && b === 1 && j ? 0 : 0);
    }
    const c = Math.floor(w / 2); for (let j = 0; j < 4; j++) for (let a = -1; a <= 1; a++) S.set(x0 + c + a, y + j, z0, 0);
  },
  gable(S, x0, z0, w, d, y, c) { for (let j = 0; j <= Math.ceil(w / 2); j++) for (let b = -1; b <= d; b++) for (let a = j - 1; a <= w - j; a++) if (a === j - 1 || a === w - j || b === 0 || b === d - 1) S.set(x0 + a, y + j, z0 + b, a === j - 1 || a === w - j ? c : ID.chalk); },
  house(S, x, z, w, d, wall, roof) { const y = S.pad(x - 1, z - 1, x + w, z + d, S.stone || ID.stone); B.shell(S, x, z, w, d, y + 1, 5, wall, { trim: ID.timber }); B.gable(S, x, z, w, d, y + 6, roof); S.set(x + 2, y + 2, z + d - 2, ID.lamp); return y; },
  roads(S) { const y = 34; for (let a = 0; a < 32; a++) for (let b = 0; b < 32; b++) { S.column(a, b, y); const rx = a < 8, rz = b < 8; if (rx || rz) { const mid = (rx && !rz && (a === 3 || a === 4) && b % 6 < 3) || (rz && !rx && (b === 3 || b === 4) && a % 6 < 3), zebra = (rx && b === 9 && a % 2 === 0) || (rz && a === 9 && b % 2 === 0); S.set(a, y, b, mid || zebra ? ID.roadPaint : ID.road); } else S.set(a, y, b, a < 10 || b < 10 || a > 29 || b > 29 ? ID.pavement : ID.meadow); } B.lampPost(S, 9, y, 9); B.lampPost(S, 9, y, 24); B.lampPost(S, 24, y, 9); return y; },
  city(S) {
    const y = B.roads(S), r = S.r, t = r(), core = 1 - Math.min(1, Math.hypot(S.x - S.reg.x, S.z - S.reg.z) / 230);
    if (S.home) { B.plaza(S, y); return; }
    if (t < .16) { for (let i = 0; i < 7; i++) B.tree(S, 13 + r.int(0, 15), 13 + r.int(0, 15), r.chance(.2)); for (let a = 18; a < 24; a++) for (let b = 18; b < 24; b++) S.set(a, y, b, ID.ice); return; }
    const pal = r.pick([[ID.tomato, ID.chalk], [ID.sunflower, ID.chalk], [ID.lagoon, ID.chalk], [ID.cobalt, ID.fog], [ID.chalk, ID.slate], [ID.tangerine, ID.dune], [ID.bubblegum, ID.chalk], [ID.slate, ID.neonMint], [ID.plum, ID.sunflower], [ID.mint, ID.chalk]]);
    if (t < .5) { let x = 11; while (x < 26) { const w = r.int(7, 9), h = 5 * r.int(1, 4); if (x + w > 31) break; const c = r.pick([ID.tomato, ID.chalk, ID.sunflower, ID.mint, ID.bubblegum, ID.lagoon, ID.dune]); B.shell(S, x, 11, w, r.int(12, 18), y + 1, h, c, { trim: ID.chalk, gap: 2 }); for (let a = 0; a < w; a++) S.set(x + a, y + 5, 10, a % 2 ? c : ID.chalk); if (r.chance(.5)) for (let a = 1; a < w - 1; a++) S.set(x + a, y + 6, 10, r.chance(.5) ? ID.neonRose : ID.neonMint); for (let a = 0; a < w; a++) S.set(x + a, y + 1 + h, 11, ID.chalk); x += w; } return; }
    let w = 19, x = 11, h = 5 * Math.max(2, Math.round((2 + r() * 5) * (.35 + core))), base = y + 1; const tiers = r.int(1, 3);
    for (let i = 0; i < tiers && w > 6; i++) { if (base + h > WH - 8) h = Math.max(5, Math.floor((WH - 8 - base) / 5) * 5); B.shell(S, x, x, w, w, base, h, i % 2 ? pal[1] : pal[0], { trim: pal[1], gap: r.int(2, 5) }); base += h; for (let a = 0; a < w; a++) for (let b = 0; b < w; b++) S.set(x + a, base - 1, x + b, ID.slate); const cut = r.int(2, 3); x += cut; w -= cut * 2; h = 5 * r.int(1, 3); if (base > WH - 16) break; }
    for (let j = 0; j < 5; j++) S.set(20, base + j, 20, ID.coal); S.set(20, base + 5, 20, ID.neonRose);
  },
  plaza(S, y) { for (let a = 10; a < 31; a++) for (let b = 10; b < 31; b++) S.set(a, y, b, (a + b) % 2 ? ID.chalk : ID.mint); for (const [a, b] of [[12,12],[28,12],[12,28],[28,28]]) { B.lampPost(S, a, y, b); } B.tree(S, 27, 20); B.tree(S, 14, 20); for (let a = 0; a < 5; a++) for (let j = 1; j < 4; j++) S.set(18 + a, y + j, 29, j === 3 ? ID.tangerine : a % 4 ? 0 : ID.timber); },
  castle(S) {
    const r = S.r, y = S.pad(1, 1, 30, 30, ID.stone), w = r.pick([ID.fog, ID.dune, ID.fog]), f = r.pick([ID.tomato, ID.cobalt, ID.plum, ID.sunflower]);
    for (let a = 2; a < 30; a++) for (let j = 1; j < 9; j++) for (const e of [2, 3, 28, 29]) { if (j === 8 && a % 3 === 0) continue; if (j > 6 && (e === 3 || e === 28)) continue; S.set(a, y + j, e, w); S.set(e, y + j, a, w); }
    for (let j = 1; j < 6; j++) for (let a = 14; a < 18; a++) { S.set(a, y + j, 2, 0); S.set(a, y + j, 3, 0); }
    for (const [cx, cz] of [[4,4],[27,4],[4,27],[27,27]]) { const h = r.int(12, 17); for (let j = 1; j < h + 7; j++) for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const d = Math.hypot(a, b); if (j < h ? d < 3.4 && d > 2.2 : d < 3.9 - (j - h) * .55) S.set(cx + a, y + j, cz + b, j < h ? (j % 5 === 3 && (a === 0 || b === 0) ? ID.lamp : w) : f); } }
    const k = 5 * r.int(3, 5); B.shell(S, 10, 13, 12, 12, y + 1, k, w, { trim: ID.slate, gap: 4 }); for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) { S.set(10 + a, y + k, 13 + b, ID.plank); if ((a % 11 === 0 || b % 11 === 0) && (a + b) % 2) S.set(10 + a, y + k + 1, 13 + b, w); }
    for (let j = 0; j < 9; j++) S.set(16, y + k + j, 19, ID.timber); for (let a = 1; a < 6; a++) for (let j = 5; j < 9; j++) S.set(16 + a, y + k + j, 19, f);
  },
  village(S) { const r = S.r; const wall = r.pick([ID.chalk, ID.dune]); B.house(S, 4, 5, 9, 8, wall, ID.roof); B.house(S, 19, 6, 8, 9, wall, r.pick([ID.roof, ID.sunflower])); if (r.chance(.7)) B.house(S, 6, 19, 8, 8, wall, ID.cobalt); else { const y = S.pad(18, 18, 28, 28, ID.earth); for (let a = 19; a < 28; a++) for (let b = 19; b < 28; b += 2) S.set(a, y + 1, b, r.chance(.6) ? ID.sunflower : ID.leaf); } B.tree(S, 24, 25, 1); },
  mill(S) { const y = S.pad(10, 10, 21, 21, ID.stone); for (let j = 1; j < 16; j++) { const q = 5 - j * .14; for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const d = Math.hypot(a, b); if (d < q && d > q - 1.3 && !(b < -3 && j < 5 && Math.abs(a) < 2)) S.set(16 + a, y + j, 16 + b, ID.chalk); } } for (let j = 0; j < 4; j++) for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (Math.hypot(a, b) < 4 - j) S.set(16 + a, y + 16 + j, 16 + b, ID.roof); for (let k = -9; k <= 9; k++) for (let w = 0; w < 2; w++) { S.set(16 + k, y + 14 + w, 10, k % 3 ? ID.plank : ID.timber); S.set(16 + w, y + 14 + k, 10, k % 3 ? ID.plank : ID.timber); } },
  hut(S) { const y = S.pad(8, 8, 22, 22, ID.sand); for (const [a, b] of [[9,9],[20,9],[9,20],[20,20]]) for (let j = 1; j < 4; j++) S.set(a, y + j, b, ID.timber); for (let a = 8; a < 22; a++) for (let b = 8; b < 22; b++) S.set(a, y + 4, b, ID.plank); B.shell(S, 9, 11, 10, 9, y + 5, 5, ID.lagoon, { trim: ID.chalk }); B.gable(S, 9, 11, 10, 9, y + 10, ID.sunflower); for (let j = 1; j < 5; j++) S.set(14, y + j, 7 - (4 - j), ID.plank); B.palm(S, 26, 26); B.palm(S, 4, 25); },
  lighthouse(S) { const y = S.pad(9, 9, 22, 22, ID.stone); for (let j = 1; j < 30; j++) { const q = 5 - j * .08; for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const d = Math.hypot(a, b); if (d < q && d > q - 1.4 && !(b < -2 && j < 5 && Math.abs(a) < 2)) S.set(16 + a, y + j, 16 + b, Math.floor(j / 5) % 2 ? ID.tomato : ID.chalk); } } for (let j = 30; j < 34; j++) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) S.set(16 + a, y + j, 16 + b, j === 33 ? ID.tomato : ID.lamp); },
  wreck(S) { const y = Math.max(SEA - 2, S.g(16, 16)); for (let b = 3; b < 28; b++) { const w = 5 * Math.sin((b - 2) / 27 * Math.PI) + 1; for (let j = 0; j < 7; j++) { if (S.r.chance(.14)) continue; const q = Math.round(w * (.5 + j * .08)); S.set(16 - q, y + j, b, ID.plank); S.set(16 + q, y + j, b, ID.timber); if (j === 0) for (let a = -q; a <= q; a++) S.set(16 + a, y, b, ID.timber); } } for (let j = 1; j < 17; j++) S.set(16, y + j, 15, ID.timber); for (let a = -4; a <= 4; a++) for (let j = 9; j < 15; j++) if (S.r.chance(.75)) S.set(16 + a, y + j, 14, ID.coal); S.set(16, y + 1, 20, ID.sunflower); S.set(17, y + 1, 20, ID.lamp); },
  saloon(S) { const r = S.r, y = S.pad(2, 6, 29, 26, ID.sand); let x = 3; while (x < 24) { const w = r.int(8, 10); if (x + w > 30) break; const c = r.pick([ID.plank, ID.dune, ID.rust, ID.lagoon]), h = r.pick([5, 10]); B.shell(S, x, 12, w, 11, y + 1, h, c, { trim: ID.timber }); for (let a = 0; a < w; a++) { for (let j = 0; j < 3; j++) S.set(x + a, y + 1 + h + j, 12, j === 1 && a % 2 ? ID.chalk : c); S.set(x + a, y + 5, 10, ID.timber); S.set(x + a, y + 5, 11, ID.timber); S.set(x + a, y, 10, ID.plank); S.set(x + a, y, 11, ID.plank); } for (let j = 1; j < 5; j++) S.set(x, y + j, 10, ID.timber); x += w + 1; } },
  tower(S) { const y = S.pad(11, 11, 20, 20, ID.sand); for (const [a, b] of [[12,12],[19,12],[12,19],[19,19]]) for (let j = 1; j < 11; j++) S.set(a, y + j, b, ID.timber); for (let j = 11; j < 20; j++) for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const d = Math.hypot(a, b); if (j > 16 ? d < 5.4 - (j - 16) * 1.3 : d < 5 && (d > 3.8 || j === 11)) S.set(16 + a, y + j, 16 + b, j > 16 ? ID.slate : j % 3 ? ID.rust : ID.timber); } },
  dome(S) { const y = S.pad(3, 3, 28, 28, ID.fog); for (let j = 1; j < 12; j++) for (let a = -11; a <= 11; a++) for (let b = -11; b <= 11; b++) { const d = Math.hypot(a, b, j * 1.05); if (d < 11 && d > 9.7 && !(b < -8 && Math.abs(a) < 2 && j < 5)) S.set(16 + a, y + j, 16 + b, j < 3 ? ID.chalk : (a + b + 40) % 5 === 0 ? ID.fog : ID.window); } for (let a = 12; a < 21; a += 2) for (let b = 14; b < 22; b++) { S.set(a, y + 1, b, ID.leaf); if (b % 3 === 0) S.set(a, y + 2, b, ID.tomato); } S.set(16, y + 1, 12, ID.neonMint); },
  launch(S) { const y = S.pad(3, 3, 28, 28, ID.slate), c = S.r.pick([ID.tomato, ID.tangerine, ID.cobalt]); for (let j = 3; j < 30; j++) for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const d = Math.hypot(a, b), q = j < 23 ? 3.3 : 3.3 - (j - 23) * .5; if (d < q) S.set(16 + a, y + j, 16 + b, j > 22 ? c : j % 7 === 0 ? c : j === 18 && d > 2 ? ID.window : ID.chalk); } for (const [a, b] of [[4,0],[-4,0],[0,4],[0,-4]]) for (let j = 1; j < 8; j++) S.set(16 + a + (j < 4 ? Math.sign(a) : 0), y + j, 16 + b + (j < 4 ? Math.sign(b) : 0), c); for (let j = 1; j < 27; j++) { for (const a of [22, 24]) S.set(a, y + j, 16, ID.rust); if (j % 4 === 0) { S.set(23, y + j, 16, ID.rust); S.set(21, y + j, 16, ID.rust); S.set(20, y + j, 16, ID.rust); } } },
  mast(S) { const y = S.pad(8, 8, 23, 23, ID.fog); for (let j = 1; j < 14; j++) S.set(16, y + j, 16, ID.slate); for (let a = -7; a <= 7; a++) for (let b = -7; b <= 7; b++) { const d = Math.hypot(a, b); if (d < 7.3) S.set(16 + a, y + 13 + Math.round(d * d * .08), 16 + b, ID.chalk); } for (let j = 14; j < 20; j++) S.set(16, y + j, 16, ID.rust); S.set(16, y + 20, 16, ID.neonRose); B.shell(S, 9, 20, 8, 4, y + 1, 4, ID.chalk, {}); },
  ruin(S) { const r = S.r, y = S.pad(3, 3, 28, 28, ID.stone); for (let q = 0; q < 6; q++) for (let a = 5 + q * 2; a < 27 - q * 2; a++) for (let b = 5 + q * 2; b < 27 - q * 2; b++) for (let j = 1; j < 4; j++) if (!r.chance(.05)) S.set(a, y + q * 3 + j, b, r.chance(.3) ? ID.moss : ID.dune); for (let q = 0; q < 18; q++) for (let a = 14; a < 18; a++) S.set(a, y + q + 1, 5 + Math.floor(q * .6), ID.fog); for (let a = 14; a < 18; a++) for (let b = 14; b < 18; b++) for (let j = 19; j < 23; j++) S.set(a, y + j, b, j === 22 ? ID.sunflower : (a % 3 === 2 && b % 3 === 2) ? ID.dune : j === 19 && a === 15 && b === 15 ? ID.glowCrystal : 0); },
  cabin(S) { S.stone = ID.stone; const y = B.house(S, 9, 10, 11, 10, ID.timber, ID.snow); for (let j = 1; j < 12; j++) { S.set(19, y + j, 17, ID.stone); S.set(20, y + j, 17, ID.stone); } B.pine(S, 4, 4); B.pine(S, 26, 25); B.pine(S, 5, 26); },
  sleeper(S) { const y = S.pad(4, 4, 27, 27, ID.snow), c = S.r.pick([ID.tangerine, ID.lagoon, ID.plum]); for (const e of [-1, 1]) for (let j = 1; j < 10; j++) for (let a = 0; a < 4; a++) for (let b = 0; b < 5; b++) S.set(16 + e * 5 - 2 + a, y + j, 13 + b, j < 3 ? ID.slate : j % 4 ? c : ID.coal); for (let j = 10; j < 21; j++) for (let a = 9; a < 23; a++) for (let b = 11; b < 20; b++) if (a === 9 || a === 22 || b === 11 || b === 19 || j === 10 || j === 20) S.set(a, y + j, b, j > 14 && j < 18 && b === 11 && a > 13 && a < 18 ? ID.glowCrystal : (j + a) % 9 === 0 ? ID.slate : c); for (const e of [7, 23]) for (let j = 8; j < 20; j++) for (let a = 0; a < 2; a++) for (let b = 13; b < 17; b++) S.set(e + a, y + j, b, j < 11 ? ID.slate : c); for (let j = 21; j < 26; j++) for (let a = 13; a < 19; a++) for (let b = 12; b < 18; b++) S.set(a, y + j, b, j === 23 && b === 12 && (a === 14 || a === 17) ? ID.neonMint : ID.fog); for (let a = 9; a < 23; a++) for (let b = 11; b < 20; b++) if (S.r.chance(.6)) S.set(a, y + 21, b, ID.snow); },
  forge(S) { const y = S.pad(4, 4, 27, 27, ID.coal); B.shell(S, 7, 9, 18, 14, y + 1, 10, ID.slate, { trim: ID.rust, win: ID.lava, gap: 4 }); for (const x of [10, 20]) for (let j = 11; j < 24; j++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== 1 || b !== 1) S.set(x + a, y + j, 17 + b, j > 21 ? ID.tomato : ID.rust); for (let a = 8; a < 24; a++) for (let b = 10; b < 22; b++) S.set(a, y + 10, b, ID.coal); },
};
const STRUCT = { city: ['city'], keep: ['castle', 'village', 'village', 'village', 'mill'], isles: ['hut', 'lighthouse', 'wreck', 'hut'], dust: ['saloon', 'saloon', 'tower'], orbit: ['dome', 'launch', 'mast'], grow: ['ruin', 'ruin'], frost: ['cabin', 'cabin', 'sleeper'], ember: ['forge', 'forge', 'mast'] };
const RATE = { city: 1, keep: .42, isles: .5, dust: .34, orbit: .34, grow: .14, frost: .3, ember: .25 };
export function lotInfo(lx, lz) {
  const x = lx * LOT + 16, z = lz * LOT + 16, R = regionAt(x, z), T = THEMES[R.a.t], home = lx === 0 && lz === 0; let kind = null;
  const hs = [[2,2],[29,2],[2,29],[29,29],[16,16]].map(([a, b]) => heightAt(lx * LOT + a, lz * LOT + b)), lo = Math.min(...hs), hi = Math.max(...hs), v = vaultOf(R.a);
  const nearVault = Math.abs(v.sx - x) < 22 && Math.abs(v.z - z) < 22;
  if (T.k === 'city') { if (hi - lo <= 2 && hs.every(h => h > SEA)) kind = 'city'; } else if (!nearVault && R.w > .8 && hash(lx, lz, 71) < RATE[T.k] && hi - lo < (T.k === 'keep' ? 9 : 7)) { kind = STRUCT[T.k][hashi(lx, lz, 72) % STRUCT[T.k].length]; if (lo < SEA + 1 && kind !== 'wreck') kind = T.k === 'isles' && lo > SEA - 5 ? 'wreck' : null; if (kind === 'wreck' && lo > SEA + 2) kind = 'hut'; }
  if (nearVault && T.k === 'city') kind = 'vaultcity';
  return { lx, lz, x, z, T, reg: R.a, kind, home, h: hs[4], seed: hashi(lx, lz, 73), nearVault };
}


// ---------- chunks as plain data (runs in workers and on the page) ----------
const lots = new Map();
export function lotOf(lx, lz) { const k = lx + ',' + lz; let l = lots.get(k); if (!l) { if (lots.size > 900) lots.clear(); lots.set(k, l = lotInfo(lx, lz)); } return l; }
export function tops(d) { const top = new Uint8Array(C * C); for (let i = 0; i < C * C; i++) { let y = WH - 1; while (y > 0 && !d[y * C * C + i]) y--; top[i] = y; } return top; }
export function genChunk(cx, cz) {
    const GY = Math.ceil(WH / 4) + 1, l1 = new Float32Array(25 * GY), l2 = new Float32Array(25 * GY); let hi = 0;
    { for (const [a, b] of [[0,0],[15,0],[0,15],[15,15],[8,8]]) hi = Math.max(hi, heightAt(cx * C + a, cz * C + b)); hi = Math.min(WH, hi + 14);
      for (let y = 0; y < GY && y * 4 < hi + 4; y++) for (let z = 0; z < 5; z++) for (let x = 0; x < 5; x++) { const i = (y * 5 + z) * 5 + x, wx = cx * C + x * 4, wz = cz * C + z * 4; l1[i] = noise3(wx / 17, y * 4 / 11, wz / 17, 5); l2[i] = noise3(wx / 15, y * 4 / 13, wz / 15, 6); } }
    const tri = (l, x, y, z) => { const X = x >> 2, Y = y >> 2, Z = z >> 2, u = (x & 3) / 4, v = (y & 3) / 4, w = (z & 3) / 4, i = (Y * 5 + Z) * 5 + X, a = l[i] + (l[i + 1] - l[i]) * u, b = l[i + 5] + (l[i + 6] - l[i + 5]) * u, c = l[i + 25] + (l[i + 26] - l[i + 25]) * u, d = l[i + 30] + (l[i + 31] - l[i + 30]) * u, p = a + (b - a) * w; return p + (c + (d - c) * w - p) * v; };
    const d = new Uint8Array(C * C * WH), hm = new Uint8Array(C * C), th = new Uint8Array(C * C), ox = cx * C, oz = cz * C, I = (x, y, z) => (y * C + z) * C + x;
    for (let z = 0; z < C; z++) for (let x = 0; x < C; x++) {
      const wx = ox + x, wz = oz + z, R = regionAt(wx, wz), h = heightAt(wx, wz, R); hm[z * C + x] = h; th[z * C + x] = R.a.t;
      const T = THEMES[R.a.t]; let top = T.top, sub = ID.earth, j = noise2(wx / 9, wz / 9, 21);
      if (T.k === 'dust') { sub = Math.floor(h / 3) % 2 ? ID.redRock : ID.tangerine; if (h < 38) top = ID.sand; } else if (T.k === 'orbit') sub = ID.moonDust; else if (T.k === 'ember') { sub = ID.ash; if (ridge(wx / 60, wz / 60, 2, 33) > .93 && h < 60) top = ID.lava; if (Math.hypot(wx - R.a.x, wz - R.a.z) < 9) top = ID.lava; }
      else if (T.k === 'keep' && h > 52) { top = h > 62 + j * 4 ? ID.snow : ID.stone; sub = ID.stone; } else if (T.k === 'frost' && h > 52) sub = ID.stone;
      if (h <= SEA && T.k !== 'orbit' && T.k !== 'ember') top = ID.sand; else if (h === SEA + 1 && T.k !== 'orbit' && T.k !== 'ember' && T.k !== 'city') top = ID.sand;
      if (top === ID.meadow && j > .45) top = ID.fern;
      const v = vaultOf(R.a), vd = Math.hypot(wx - v.x, wz - v.z), sd = Math.hypot(wx - v.sx, wz - v.z);
      for (let y = 0; y <= h; y++) {
        let id = y === 0 ? ID.bedrock : y === h ? top : y > h - 4 ? sub : y < 16 ? ID.deepstone : T.k === 'dust' && y > 26 ? (Math.floor((y + j) / 3) % 2 ? ID.redRock : ID.tangerine) : ID.stone;
        if (y > 0 && y < h - 3) {
          const c = tri(l1, x, y, z), c2 = tri(l2, x, y, z);
          if (y > 3 && c * c + c2 * c2 < .016) id = 0;
          else { const o = y < 27 ? hash(wx >> 1, y >> 1, wz >> 1) * .7 + hash(wx, y, wz) * .3 : .5; if (y < 17 && o > .87) id = ID.metalOre; else if (y < 27 && o < .1) id = ID.pelletOre; else if (id && c * c + c2 * c2 < .024 && hash(wx, y, wz) < .05) id = ID.glowCrystal; }
        }
        const vy = (y - v.y) / 13; if (y >= v.y && vd * vd / (v.R * v.R) + vy * vy < 1) id = 0; else if (y === v.y - 1 && vd < v.R) id = (Math.floor(vd) % 6 === 0) ? ID.glowCrystal : ID.deepstone; else if (y >= v.y && vd * vd / ((v.R + 1.6) * (v.R + 1.6)) + vy * vy * .85 < 1 && id) id = hash(wx, y, wz) < .2 ? ID.metalOre : ID.deepstone;
        if (y >= v.y && sd < 3.3) id = 0; else if (y > v.y && sd < 4.6 && id) id = y % 7 === 0 ? ID.lamp : ID.slate;
        d[I(x, y, z)] = id;
      }
      if (sd >= 3.3 && sd < 4.6) for (let y = h + 1; y < Math.max(h + 2, SEA + 3); y++) d[I(x, y, z)] = ID.slate;
    }
    // the lot this chunk belongs to (two by two chunks per lot)
    const lx = Math.floor(ox / LOT), lz = Math.floor(oz / LOT), L = lotOf(lx, lz), bx = lx * LOT, bz = lz * LOT, r = rng(L.seed);
    const sv = vaultOf(L.reg), put = (x, y, z, id) => { if (Math.abs(bx + x - sv.sx) < 5 && Math.abs(bz + z - sv.z) < 5 && Math.hypot(bx + x - sv.sx, bz + z - sv.z) < 4.6) return; const a = bx + x - ox, b = bz + z - oz; if (a >= 0 && b >= 0 && a < C && b < C && y > 0 && y < WH) d[I(a, y, b)] = id; };
    const gh = new Map(), g = (x, z) => { const k = x * 99 + z; let h = gh.get(k); if (h === undefined) gh.set(k, h = heightAt(bx + x, bz + z)); return h; };
    const inside = (x, z) => { const a = bx + x - ox, b = bz + z - oz; return a >= 0 && b >= 0 && a < C && b < C; };
    const S = { r, set: put, g, reg: L.reg, x: L.x, z: L.z, home: L.home, column(x, z, y) { if (!inside(x, z)) return; const h = g(x, z); for (let j = h - 3; j < y; j++) put(x, j, z, ID.earth); for (let j = y + 1; j <= h; j++) put(x, j, z, 0); },
      pad(x0, z0, x1, z1, id) { const y = L.h; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { if (!inside(x, z)) continue; const h = g(x, z); for (let j = Math.min(h, y) - 2; j <= y; j++) put(x, j, z, id); for (let j = y + 1; j < Math.max(h, y) + 8; j++) put(x, j, z, 0); } return y; } };
    if (L.kind === 'vaultcity') B.roads(S); else if (L.kind) B[L.kind](S);
    else { const k = L.T.k, n = { keep: 7, isles: 5, dust: 5, orbit: 0, grow: 8, frost: 9, ember: 2, city: 4 }[k]; for (let i = 0; i < n; i++) { const x = r.int(5, 26), z = r.int(5, 26), big = r.chance(.25); const w = bx + x, q = bz + z, vv = vaultOf(L.reg); if (Math.hypot(w - vv.sx, q - vv.z) < 9 || g(x, z) <= SEA) { continue; } if (k === 'keep' || k === 'city') g(x, z) < 56 && B.tree(S, x, z, big); else if (k === 'isles') B.palm(S, x, z); else if (k === 'dust') B.cactus(S, x, z); else if (k === 'grow') (big ? B.tree(S, x, z, 1) : r.chance(.5) ? B.bloom(S, x, z) : B.shroom(S, x, z)); else if (k === 'frost') (r.chance(.12) ? B.ice(S, x, z) : B.pine(S, x, z)); else B.ice; } }
    return { cx, cz, d, hm, th, top: tops(d) };
}

// Triangles for one chunk. nb(i, j) gives the neighbouring chunk's data (or undefined).
export function meshChunk(c, nb) {
    const P = [], N = [], K = [], X = [], ix = [], st = [], ox = c.cx * C, oz = c.cz * C; let maxT = 0; for (const t of c.top) if (t > maxT) maxT = t;
    const pad = new Uint8Array(324 * (maxT + 4)), pt = new Uint8Array(324); pad.fill(5, 0, 324);
    for (let z = -1; z <= C; z++) for (let x = -1; x <= C; x++) { const i = x < 0 ? -1 : x > 15 ? 1 : 0, j = z < 0 ? -1 : z > 15 ? 1 : 0, q = i || j ? nb(i, j) : c, k = (z & 15) * C + (x & 15), o = (z + 1) * 18 + x + 1; pt[o] = q ? q.top[k] : maxT; for (let y = 0; y <= maxT + 2 && y < WH; y++) pad[(y + 1) * 324 + o] = q ? q.d[y * 256 + k] : 1; }
    const get = (x, y, z) => pad[(y + 1) * 324 + (z + 1) * 18 + x + 1], topAt = (x, z) => pt[(z + 1) * 18 + x + 1];
    const F = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]; 
    for (let y = 0; y <= maxT; y++) for (let z = 0; z < C; z++) for (let x = 0; x < C; x++) {
      const id = pad[(y + 1) * 324 + (z + 1) * 18 + x + 1]; if (!id) continue; { const q = (y + 1) * 324 + (z + 1) * 18 + x + 1; if (pad[q + 1] && pad[q - 1] && pad[q + 18] && pad[q - 18] && pad[q + 324] && pad[q - 324]) continue; } const col = COL[id], fl = FL[id], gl = fl.w ? (hash(ox + x >> 1, y, oz + z >> 1) < .45 ? -1 : -.01) : fl.g || 0;
      for (let f = 0; f < 6; f++) {
        const n = F[f], ax = x + n[0], ay = y + n[1], az = z + n[2]; if (get(ax, ay, az)) continue; if (y === 0 && f === 3) continue;
        const depth = topAt(ax, az) - ay, sky = depth < 0 ? 1 : Math.max(.1, .62 - depth * .035), b = P.length / 3;
        const u = f < 2 ? [0,1,0] : f < 4 ? [0,0,1] : [1,0,0], v = f < 2 ? [0,0,1] : f < 4 ? [1,0,0] : [0,1,0], ao = [];
        for (let q = 0; q < 4; q++) {
          const s = q === 1 || q === 2 ? 1 : 0, t = q > 1 ? 1 : 0, su = s * 2 - 1, sv = t * 2 - 1;
          const A = get(ax + u[0] * su, ay + u[1] * su, az + u[2] * su) ? 1 : 0, Bb = get(ax + v[0] * sv, ay + v[1] * sv, az + v[2] * sv) ? 1 : 0, D = get(ax + u[0] * su + v[0] * sv, ay + u[1] * su + v[1] * sv, az + u[2] * su + v[2] * sv) ? 1 : 0;
          const o = A && Bb ? 3 : A + Bb + D; ao.push(o); const base = (i) => (n[i] > 0 ? 1 : 0) + u[i] * s + v[i] * t;
          P.push(x + base(0), (y + base(1)) * H, z + base(2)); N.push(n[0], n[1], n[2]); K.push(col.r, col.g, col.b); X.push(gl, (1 - o * .2) * sky);
        }
        const flip = f % 2 === 1; if (ao[0] + ao[2] > ao[1] + ao[3]) { flip ? ix.push(b, b + 3, b + 1, b + 1, b + 3, b + 2) : ix.push(b, b + 1, b + 3, b + 1, b + 2, b + 3); } else flip ? ix.push(b, b + 2, b + 1, b, b + 3, b + 2) : ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
        if (f === 2 && !fl.s && depth < 0) st.push(x + .5, (y + 1) * H, z + .5, id, 1 - Math.max(...ao) * .12);
      }
    }
    return { P: new Float32Array(P), N: new Int8Array(N), K: new Float32Array(K), X: new Float32Array(X), I: P.length / 3 > 65535 ? new Uint32Array(ix) : new Uint16Array(ix), S: new Float32Array(st) };
}
