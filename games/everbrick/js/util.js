// Shared maths: seeded randomness and noise. Everything in the world derives from these.
export const H = 1.2;      // height of one brick (a cell is 1 x 1.2 x 1)
export const PL = 0.4;     // height of one plate (a third of a brick)
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
export const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
export let SEED = 7;
export const setSeed = s => { SEED = s | 0; };

export function hashi(x, y, z = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(SEED, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519 | 0);
  return (h ^ (h >>> 13)) >>> 0;
}
export const hash = (x, y, z) => hashi(x, y, z) / 4294967296;
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.int = (a, b) => a + Math.floor(f() * (b - a + 1));
  f.pick = l => l[Math.floor(f() * l.length)];
  f.chance = p => f() < p;
  return f;
}
const q = t => t * t * (3 - 2 * t);
export function noise2(x, z, s = 0) {
  const X = Math.floor(x), Z = Math.floor(z), u = q(x - X), v = q(z - Z);
  return lerp(lerp(hash(X, Z, s), hash(X + 1, Z, s), u), lerp(hash(X, Z + 1, s), hash(X + 1, Z + 1, s), u), v) * 2 - 1;
}
export function noise3(x, y, z, s = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = q(x - X), v = q(y - Y), w = q(z - Z);
  const c = (i, j, k) => hash(X + i, Y + j + s * 101, Z + k);
  return lerp(lerp(lerp(c(0,0,0), c(1,0,0), u), lerp(c(0,1,0), c(1,1,0), u), v), lerp(lerp(c(0,0,1), c(1,0,1), u), lerp(c(0,1,1), c(1,1,1), u), v), w) * 2 - 1;
}
export function fbm(x, z, o = 4, s = 0) { let a = .5, r = 0, n = 0; for (let i = 0; i < o; i++) { r += a * noise2(x, z, s + i); n += a; a *= .5; x *= 2.03; z *= 2.03; } return r / n; }
export function ridge(x, z, o = 4, s = 0) { let a = .5, r = 0, n = 0; for (let i = 0; i < o; i++) { const v = 1 - Math.abs(noise2(x, z, s + i)); r += a * v * v; n += a; a *= .5; x *= 2.1; z *= 2.1; } return r / n; }
