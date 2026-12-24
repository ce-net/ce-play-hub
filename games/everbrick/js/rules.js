// The rule engine. It looks at hundreds of kits, notes where each piece sits and what it seems to be for,
// and turns that into rules. The same rules then decide what every piece of YOUR build does.
import { PARTS, COLKIND, dims, volume, centre, FDIR } from './parts.js';
import { makeKit, KITS } from './kits.js';
import { PL } from './util.js';

export const FN = {
  hull:   ['Body', '#9aa3a9', 'Holds the build together and floats on water'],
  armor:  ['Armour', '#4d565d', 'Takes hits so other parts do not'],
  seat:   ['Seat', '#ec7fae', 'Somebody has to drive'],
  canopy: ['Canopy', '#7fd4e6', 'Protects the driver'],
  gun:    ['Cannon', '#d8402b', 'Bigger cannon, bigger boom'],
  blade:  ['Ram', '#c9cfd3', 'Hurts what you drive into'],
  drill:  ['Drill', '#b98a3a', 'Chews through rock and metal'],
  engine: ['Engine', '#f0801f', 'Pushes away from where it points'],
  hover:  ['Lifter', '#14b4b6', 'Pushes the build off the ground'],
  wing:   ['Wing', '#2f6fd8', 'Lifts more the faster you go'],
  wheel:  ['Wheel', '#1f2327', 'Rolls, grips and springs'],
  sail:   ['Sail', '#d9bd87', 'Free push from the wind on water'],
  fuel:   ['Fuel tank', '#f6b91c', 'Feeds boost. Explodes when hit'],
  oxygen: ['Oxygen tank', '#5cb8ff', 'Lets the crew breathe'],
  power:  ['Power core', '#7bc52e', 'Faster cannons, stronger shield and engines'],
  shield: ['Shield', '#7a5fd0', 'Soaks up damage, then recharges'],
  light:  ['Light', '#e8d9a0', 'Shows the way at night and underground'],
  sensor: ['Sensor', '#3f9d46', 'Marks ore, enemies and treasure nearby'],
  cargo:  ['Cargo', '#8a5631', 'Carries more and pulls in loose bricks'],
};
const LIST = Object.keys(FN);
const gap = (a, b) => { const d = dims(a), e = dims(b), g = (p, s, q, t) => Math.max(0, q - (p + s), p - (q + t)); return Math.max(g(a.x, d[0], b.x, e[0]), g(a.y, d[1], b.y, e[1]) / 3, g(a.z, d[2], b.z, e[2])); };

// What a child can see about a piece: its shape, where it is, which way it points, its colour, its neighbours.
export function look(p, parts, bb) {
  const c = centre(p), t = (v, a, b) => b - a < .01 ? .5 : (v - a) / (b - a), P = PARTS[p.id];
  const z = t(c[2], bb[4], bb[5]), y = t(c[1], bb[2], bb[3]), side = Math.abs(c[0] - (bb[0] + bb[1]) / 2) > Math.max(1, (bb[1] - bb[0]) * .22);
  const k = p.id, seat = parts.some(q => q.id === 'seat' && q !== p && gap(p, q) < 1.1), bell = parts.some(q => q.id === 'nozzle' && q !== p && gap(p, q) < 1.1);
  const v = volume(p);
  return { shape: k, aim: k + '|' + (P.dir ? ['forward','sideways','backward','sideways','up','down'][p.f] : 'any'), along: k + '|' + (z > .66 ? 'front' : z < .33 ? 'back' : 'middle'), height: k + '|' + (y > .6 ? 'top' : y < .3 ? 'bottom' : 'middle'),
    side: k + '|' + (side ? 'side' : 'centre'), colour: k + '|' + COLKIND[p.c], beside: k + '|' + (seat ? 'seat' : bell ? 'nozzle' : 'none'), size: k + '|' + (v < 2 ? 'small' : v < 9 ? 'medium' : 'big') };
}
const FE = ['shape','aim','along','height','side','colour','beside','size'], WT = { shape: 1.6, aim: 1.5, along: .5, height: .5, side: .3, colour: .9, beside: .6, size: .3 };
export const bounds = parts => { const b = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9]; for (const p of parts) { const d = dims(p); b[0] = Math.min(b[0], p.x); b[1] = Math.max(b[1], p.x + d[0]); b[2] = Math.min(b[2], p.y * PL); b[3] = Math.max(b[3], (p.y + d[1]) * PL); b[4] = Math.min(b[4], p.z); b[5] = Math.max(b[5], p.z + d[2]); } return b; };

export const model = { n: {}, c: {}, total: 0, kits: 0, hit: 0, tested: 0 };
export function learn(kit) {
  const bb = bounds(kit.parts); model.kits++;
  for (const p of kit.parts) { const f = look(p, kit.parts, bb); model.n[p.fn] = (model.n[p.fn] || 0) + 1; model.total++; for (const e of FE) { const key = e + ':' + f[e]; (model.c[key] ||= {})[p.fn] = (model.c[key][p.fn] || 0) + 1; } }
}
export function guess(p, parts, bb) {
  const f = look(p, parts, bb), s = {}; let best = -1e9, sum = 0;
  for (const fn of LIST) {
    const n = model.n[fn] || 0; if (!n) { s[fn] = -1e9; continue; }
    let v = Math.log(Math.sqrt(n)); for (const e of FE) v += WT[e] * Math.log((((model.c[e + ':' + f[e]] || {})[fn] || 0) + .04) / (n + 1)); s[fn] = v; if (v > best) best = v;
  }
  const out = LIST.map(fn => { const v = Math.exp(Math.max(-60, s[fn] - best)); sum += v; return [fn, v]; }).sort((a, b) => b[1] - a[1]);
  const fn = out[0][0], alt = out[1][0];
  const why = FE.filter(e => e !== 'shape').map(e => { const c = model.c[e + ':' + f[e]] || {}; return [e, f[e].split('|')[1], WT[e] * (Math.log(((c[fn] || 0) + .04) / (model.n[fn] + 1)) - Math.log(((c[alt] || 0) + .04) / ((model.n[alt] || 0) + 1)))]; }).sort((a, b) => b[2] - a[2]).filter(w => w[1] !== 'any' && w[1] !== 'none');
  return { fn, sure: out[0][1] / sum, alt, why: why.slice(0, 2) };
}
const SAY = { aim: v => 'it points ' + v, along: v => 'it sits at the ' + v, height: v => v === 'middle' ? 'it is halfway up' : 'it is near the ' + v, side: v => v === 'side' ? 'it is out on the side' : 'it is on the centre line', colour: v => ({ warm: 'it is a warm colour', cool: 'it is a cool colour', white: 'it is white', metal: 'it looks like metal', dark: 'it is dark', glowhot: 'it glows hot', glowcool: 'it glows blue', glowlime: 'it glows green', glowwhite: 'it glows white' }[v] || 'it is a muted colour'), beside: v => 'it is next to a ' + v, size: v => 'it is ' + v };
export const because = g => g.why.map(w => SAY[w[0]](w[1])).join(' and ');

export function judge(parts) {           // name the job of every piece in a build
  const bb = bounds(parts);
  for (const p of parts) { const g = guess(p, parts, bb); p.fn = g.fn; p.g = g; }
  return parts;
}
export function train() {                // learn from most kits, then check the guesses on kits it has not seen
  if (model.kits) return model; const test = []; let s = 1;
  for (const id of Object.keys(KITS)) for (let i = 0; i < 14; i++) { const k = makeKit(id, 100 + s++ * 37); if (i < 11) learn(k); else test.push(k); }
  for (const k of test) { const bb = bounds(k.parts); for (const p of k.parts) { model.tested++; if (guess(p, k.parts, bb).fn === p.fn) model.hit++; } }
  return model;
}
export function topRules(n = 30) {       // the learned rules, readable
  const out = [], jobs = {}; for (const key of Object.keys(model.c)) if (key.startsWith('shape:')) jobs[key.slice(6)] = Object.values(model.c[key]).filter(v => v > 8).length;
  for (const id of Object.keys(PARTS)) for (const e of ['aim','colour','along','beside']) for (const key of Object.keys(model.c)) {
    if (!key.startsWith(e + ':' + id + '|')) continue; const c = model.c[key], sum = Object.values(c).reduce((a, b) => a + b, 0), [fn, v] = Object.entries(c).sort((a, b) => b[1] - a[1])[0], val = key.split('|')[1];
    if (val === 'any' || val === 'none' || jobs[id] < 2 || v / sum < .6 || sum < 8) continue; out.push({ part: id, when: SAY[e](val), fn, p: v / sum, seen: sum });
  }
  return out.sort((a, b) => a.part < b.part ? -1 : a.part > b.part ? 1 : b.p - a.p).slice(0, n);
}

// Which parts still hang together after damage: anything not joined to the core falls off.
export function touching(a, b) {
  const d = dims(a), e = dims(b), o = (p, s, q, t) => Math.min(p + s, q + t) - Math.max(p, q); const x = o(a.x, d[0], b.x, e[0]), y = o(a.y, d[1], b.y, e[1]), z = o(a.z, d[2], b.z, e[2]);
  return x >= 0 && y >= 0 && z >= 0 && (x > 0) + (y > 0) + (z > 0) >= 2;
}
export function overlap(a, b) { const d = dims(a), e = dims(b); return a.x < b.x + e[0] && b.x < a.x + d[0] && a.y < b.y + e[1] && b.y < a.y + d[1] && a.z < b.z + e[2] && b.z < a.z + d[2]; }
export function connected(parts) {
  if (!parts.length) return new Set(); const core = parts.find(p => p.fn === 'seat') || parts.find(p => p.fn === 'hull') || parts[0], seen = new Set([core]), st = [core];
  while (st.length) { const a = st.pop(); for (const b of parts) if (!seen.has(b) && touching(a, b)) { seen.add(b); st.push(b); } } return seen;
}

export const G = 24;
export function stats(parts) {           // what the whole build can do
  const s = { mass: 0, com: [0, 0, 0], n: {}, thrust: 0, rev: 0, lift: 0, wing: 0, wheels: [], guns: [], drill: 0, o2: 0, fuel: 0, power: 0, shield: 0, light: 0, sensor: 0, cargo: 0, seats: 0, sail: 0, blade: 0, armor: 0, vol: 0, engines: [] };
  for (const p of parts) { const v = volume(p), m = Math.max(.15, v * PARTS[p.id].den), c = centre(p); s.mass += m; s.vol += v; for (let i = 0; i < 3; i++) s.com[i] += c[i] * m; s.n[p.fn] = (s.n[p.fn] || 0) + 1; }
  s.mass = Math.max(1, s.mass); for (let i = 0; i < 3; i++) s.com[i] /= s.mass;
  const guns = [];
  for (const p of parts) {
    const v = volume(p), c = centre(p), rel = [c[0] - s.com[0], c[1] - s.com[1], c[2] - s.com[2]];
    switch (p.fn) {
      case 'engine': { const d = FDIR[p.f], F = 330 * v + 160; if (d[1] < 0) s.lift += F; else s.thrust += PARTS[p.id].dir && d[1] === 0 ? F : F * .5; s.engines.push({ rel, d, F, p }); break; }
      case 'hover': s.lift += p.id === 'rotor' ? p.s[0] * p.s[2] * 62 : v * 300 + 60; s.engines.push({ rel, d: [0, -1, 0], F: v * 200, p }); break;
      case 'wing': s.wing += p.s[0] * p.s[2] * 55; break;
      case 'wheel': s.wheels.push({ rel, r: p.s[1] * PL / 2, p }); s.thrust += 70 * v; break;
      case 'gun': guns.push(p); break;
      case 'drill': s.drill += v; break; case 'oxygen': s.o2 += v * 30; break; case 'fuel': s.fuel += v * 14; break;
      case 'power': s.power += v; break; case 'shield': s.shield += 18 + v * 16; break; case 'light': s.light++; break; case 'sensor': s.sensor += v; break;
      case 'cargo': s.cargo += v * 12; break; case 'seat': s.seats++; break; case 'sail': s.sail += p.s[0] * p.s[1]; break; case 'blade': s.blade += v * 9; break; case 'armor': s.armor += v; break;
    }
  }
  // cannon pieces that touch in a line act as one longer, stronger cannon
  const used = new Set();
  for (const g of guns) { if (used.has(g)) continue; const cl = [g]; used.add(g); for (let i = 0; i < cl.length; i++) for (const h of guns) if (!used.has(h) && h.f === cl[i].f && touching(cl[i], h)) { used.add(h); cl.push(h); }
    let v = 0, tip = null, bt = -1e9, d = FDIR[g.f]; for (const h of cl) { v += volume(h); const c = centre(h), e = dims(h), t = c[0] * d[0] + c[1] * d[1] + c[2] * d[2] + (d[0] ? e[0] : d[1] ? e[1] * PL : e[2]) / 2; if (t > bt) { bt = t; tip = [c[0] + d[0] * (d[0] ? e[0] / 2 : 0), c[1] + d[1] * (d[1] ? e[1] * PL / 2 : 0), c[2] + d[2] * (d[2] ? e[2] / 2 : 0)]; } }
    s.guns.push({ d, rel: tip.map((q, i) => q - s.com[i]), v, dmg: 5 + 3.4 * Math.pow(v, .85), speed: 95 + v, every: (.16 + .075 * Math.sqrt(v)) / (1 + Math.min(1.2, s.power * .07)), cd: 0 }); }
  const pw = 1 + Math.min(.6, s.power * .04); s.thrust *= pw; s.shield *= pw;
  const W = s.mass * G; s.liftR = s.lift / W; s.wingR = s.wing / W; s.acc = s.thrust / s.mass; s.rolls = s.wheels.length >= 3;
  s.flies = s.liftR >= 1; s.glides = !s.flies && s.liftR + s.wingR >= 1 && s.acc > 5; s.boat = s.vol * 16 > W * .55; return s;
}
