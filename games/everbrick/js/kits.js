// Original model kits. Each is a small generator, so one design gives endless variants.
// The last argument of every part is what a child would say that piece is for. rules.js learns from those guesses.
import { rng } from './util.js';
import { dims } from './parts.js';

class K {
  constructor(r) { this.r = r; this.parts = []; }
  p(id, x, y, z, s, c, fn, f = 0) { this.parts.push({ id, x, y, z, s, c, f, fn }); return this; }
  m(id, x, y, z, s, c, fn, f = 0) {      // the same piece on both sides
    this.p(id, x, y, z, s, c, fn, f); const d = dims({ s, f }), q = { id, x: -x - d[0], y, z, s, c, f: f === 1 ? 3 : f === 3 ? 1 : f, fn };
    if (id === 'wing') q.flip = 1; this.parts.push(q); return this;
  }
}
const pal = (r, w) => w || r.pick([[0,8,10],[5,8,2],[4,8,1],[2,11,10],[6,8,9],[8,5,10],[3,8,13],[7,8,4]]);
const hot = r => r.pick([15, 15, 1]), O2 = r => r.pick([8, 14, 4, 5]), FUEL = r => r.pick([0, 1, 2]);

export const KITS = {
  runabout: { n: 'Kerbside Runabout', kind: 'land', make(k, r, [a, b, c]) {
    const L = 8 + r.int(0, 1) * 2;
    k.p('plate', -2, 3, 0, [4,1,L], c, 'hull').m('wheel', 2, 0, 1, [1,5,2], 9, 'wheel').m('wheel', 2, 0, L - 3, [1,5,2], 9, 'wheel');
    k.p('brick', -2, 4, 0, [4,3,2], a, 'hull').p('slope', -2, 4, L - 2, [4,3,2], a, 'hull').p('seat', -1, 4, 3, [2,4,2], c, 'seat').m('brick', 1, 4, 2, [1,3,L - 4], b, 'hull');
    k.m('lamp', 1, 2, L - 1, [1,1,1], 17, 'light').m('lamp', 1, 7, 0, [1,1,1], 15, 'light').p('grille', -1, 7, 0, [2,3,1], 10, 'power', 2);
    k.m('nozzle', 0, 4, -1, [1,3,1], 10, 'engine', 2); } },
  hauler: { n: 'Longbed Hauler', kind: 'land', make(k, r, [a, b, c]) {
    k.p('plate', -2, 5, 0, [4,1,12], c, 'hull'); for (const z of [0, 4, 8]) k.m('wheel', 2, 0, z, [2,8,3], 9, 'wheel');
    k.p('seat', -1, 6, 8, [2,4,2], 11, 'seat').m('brick', 1, 6, 8, [1,3,2], a, 'hull').p('slope', -2, 6, 10, [4,6,2], a, 'hull').p('grille', -1, 2, 11, [2,3,1], 10, 'power');
    const n = r.int(1, 2); k.p('crate', -2, 6, 0, [4,6,4], b, 'cargo'); if (n > 1) k.m('crate', 0, 6, 4, [2,3,2], 12, 'cargo'); else k.p('tank', -1, 6, 4, [2,5,3], FUEL(r), 'fuel');
    k.m('lamp', 1, 4, 11, [1,1,1], 17, 'light'); k.m('nozzle', 0, 3, -1, [1,3,1], 10, 'engine', 2); } },
  dunebug: { n: 'Dust Hopper', kind: 'land', make(k, r, [a, b, c]) {
    k.p('plate', -2, 4, 0, [4,1,8], a, 'hull').m('wheel', 2, 0, -1, [2,8,3], 9, 'wheel').m('wheel', 2, 0, 6, [2,8,3], 9, 'wheel').p('seat', -1, 5, 3, [2,4,2], 11, 'seat');
    k.p('brick', -2, 5, 5, [4,3,2], b, 'hull').p('tube', -1, 9, 4, r.chance(.4) ? [2,5,5] : [1,3,5], 10, 'gun').p('tank', -1, 5, 0, [2,5,3], FUEL(r), 'fuel', 0).m('nozzle', 1, 5, -1, [1,3,1], 10, 'engine', 2).m('rod', 1, 5, 2, [1,3,4], 2, 'sensor', 4); } },
  brute: { n: 'Stonebreaker Tank', kind: 'land', make(k, r, [a, b, c]) {
    k.p('plate', -3, 5, 0, [6,1,10], c, 'hull'); for (const z of [0, 3, 6]) k.m('wheel', 3, 0, z, [2,8,3], 9, 'wheel');
    k.m('armor', 0, 6, 9, [3,3,1], a, 'armor').m('armor', 2, 6, 1, [1,3,8], a, 'armor').p('seat', -1, 6, 5, [2,4,2], 11, 'seat').p('brick', -2, 6, 1, [4,3,2], b, 'hull');
    k.p('tube', -1, 9, 2, [2,5,3], 10, 'gun').p('tube', -1, 10, 7, r.chance(.5) ? [2,5,5] : [2,5,8], 10, 'gun').p('brick', -1, 9, 8, [2,1,2], b, 'hull'); k.p('orb', -1, 6, 3, [2,3,2], 16, 'power'); k.m('nozzle', 1, 4, -1, [1,3,1], 10, 'engine', 2).m('grille', 0, 2, 9, [2,3,1], 10, 'power'); } },
  mole: { n: 'Mole No. 4', kind: 'dig', make(k, r, [a, b, c]) {
    const big = r.chance(.5); k.p('plate', -2, 5, 0, [4,1,9], c, 'hull').m('wheel', 2, 0, 0, [2,8,3], 9, 'wheel').m('wheel', 2, 0, 5, [2,8,3], 9, 'wheel');
    k.p('brick', -2, 6, 7, [4,3,2], a, 'hull'); if (big) k.p('screw', -2, 0, 9, [4,10,5], 9, 'drill'); else k.p('screw', -1, 4, 9, [3,8,4], 9, 'drill');
    k.p('seat', -1, 6, 4, [2,4,2], 11, 'seat').m('brick', 1, 6, 2, [1,3,5], b, 'hull').p('tank', -1, 6, 1, [2,5,3], O2(r), 'oxygen').m('lamp', 1, 9, 8, [1,3,1], 17, 'light').m('nozzle', 0, 3, -1, [1,3,1], 10, 'engine', 2).p('crate', -1, 6, -1, [2,3,2], 12, 'cargo'); } },
  dart: { n: 'Comet Dart', kind: 'air', make(k, r, [a, b, c]) {
    const L = r.int(0, 1);
    k.p('plate', -1, 3, 0, [2,1,10], c, 'hull').p('cone', -1, 3, 10, [2,5,2], a, 'hull').p('seat', -1, 4, 5, [2,4,2], 11, 'seat').p('glass', -1, 8, 5, [2,4,3], 14, 'canopy').p('slope', -1, 4, 7, [2,3,3], a, 'hull');
    k.p('brick', -1, 4, 2, [2,3,3], a, 'hull').m('wing', 1, 3, 2, L ? [6,1,4] : [4,1,3], b, 'wing').m('tube', 2, 4, 2, [1,3,L ? 5 : 3], 10, 'gun').m('nozzle', 1, 2, -1, [2,5,2], 10, 'engine', 2).p('plate', -3, 2, 1, [6,1,2], c, 'hull');
    k.p('tank', -1, 7, 2, [2,5,3], O2(r), 'oxygen').m('dish', 1, 0, 3, [2,5,1], 14, 'hover', 5).p('tank', -1, 4, 0, [2,3,2], FUEL(r), 'fuel').p('blade', 0, 7, 0, [1,3,2], b, 'hull', 4); } },
  shuttle: { n: 'Lunchbox Shuttle', kind: 'air', make(k, r, [a, b, c]) {
    k.p('plate', -2, 3, 0, [4,1,12], c, 'hull').p('slope', -2, 4, 10, [4,6,2], a, 'hull').p('seat', -1, 4, 8, [2,4,2], 11, 'seat').p('glass', -2, 8, 7, [4,5,3], 14, 'canopy').m('brick', 1, 4, 4, [1,3,6], a, 'hull');
    k.p('crate', -2, 7, 3, [4,6,4], b, 'cargo').p('tank', -1, 4, 4, [2,3,3], O2(r), 'oxygen').p('brick', -2, 4, 0, [4,3,3], a, 'hull').m('nozzle', 0, 4, -2, [2,5,2], 10, 'engine', 2).m('tank', 2, 4, 3, [2,5,3], FUEL(r), 'fuel');
    k.m('dish', 0, 0, 1, [2,5,1], 14, 'hover', 5).m('dish', 0, 0, 9, [2,5,1], 14, 'hover', 5).m('wing', 2, 3, 0, [4,1,3], b, 'wing').p('rod', 0, 13, 4, [1,3,2], 9, 'sensor', 4).m('lamp', 1, 2, 11, [1,1,1], 17, 'light'); } },
  bastion: { n: 'Bastion Gunship', kind: 'air', make(k, r, [a, b, c]) {
    k.p('plate', -3, 4, 0, [6,1,12], c, 'hull').p('seat', -1, 5, 8, [2,4,2], 11, 'seat').p('glass', -1, 9, 7, [2,4,3], 14, 'canopy').m('armor', 0, 5, 12, [3,3,1], a, 'armor').p('plate', -3, 4, 12, [6,1,1], c, 'hull').m('armor', 2, 5, 3, [1,6,7], a, 'armor');
    k.m('tube', 3, 4, 4, [2,5,r.chance(.5) ? 8 : 5], 10, 'gun').p('tube', -1, 1, 9, [2,3,5], 10, 'gun').p('brick', -2, 5, 1, [4,3,4], b, 'hull').p('orb', -1, 8, 2, [2,5,2], 16, 'power').m('nozzle', 0, 5, -3, [3,8,3], 10, 'engine', 2).p('brick', -3, 5, 0, [6,3,1], b, 'hull');
    k.m('dish', 0, 1, 1, [3,8,1], 14, 'hover', 5).m('dish', 1, 1, 7, [2,5,1], 14, 'hover', 5).p('tank', -1, 5, 5, [2,3,3], O2(r), 'oxygen').m('tank', 3, 4, 0, [2,5,3], FUEL(r), 'fuel').m('orb', 0, 8, 11, [1,3,1], 14, 'shield').m('brick', 0, 5, 10, [1,3,2], b, 'hull'); } },
  saucer: { n: 'Puddle Saucer', kind: 'air', make(k, r, [a, b, c]) {
    k.p('plate', -4, 3, 0, [8,1,8], c, 'hull').m('slope', 0, 4, 6, [4,3,2], a, 'hull').m('slope', 0, 4, 0, [4,3,2], a, 'hull', 2).p('seat', -1, 4, 3, [2,4,2], 11, 'seat').p('glass', -2, 8, 2, [4,5,4], 14, 'canopy').m('slope', 2, 4, 2, [4,3,2], b, 'hull', 1);
    k.p('dish', -2, 0, 2, [4,10,1], 14, 'hover', 5).m('orb', 1, 4, 3, [1,3,1], 14, 'shield').m('lamp', 3, 7, 6, [1,1,1], 16, 'light').m('lamp', 3, 7, 1, [1,1,1], 16, 'light').m('nozzle', 0, 2, -1, [1,3,1], 10, 'engine', 2).p('tube', 0, 0, 5, [1,3,3], 10, 'gun').p('tank', -1, 4, 2, [2,3,1], O2(r), 'oxygen'); } },
  puffin: { n: 'Mailbag Puffin', kind: 'air', make(k, r, [a, b, c]) {
    k.p('plate', -1, 5, 0, [2,1,11], c, 'hull').p('brick', -1, 6, 8, [2,3,3], a, 'hull').p('seat', -1, 6, 4, [2,4,2], 11, 'seat').p('brick', -1, 6, 1, [2,3,3], a, 'hull').m('wing', 1, 5, 5, [8,1,5], b, 'wing').m('wing', 1, 5, 0, [4,1,3], b, 'wing').p('blade', 0, 9, 0, [1,3,2], b, 'hull', 4);
    k.m('wheel', 1, 0, 6, [1,5,2], 9, 'wheel').p('wheel', 0, 0, 0, [1,5,2], 9, 'wheel').m('nozzle', 2, 2, 5, [2,3,2], 10, 'engine', 2).p('crate', -1, 9, 1, [2,3,2], 12, 'cargo').p('grille', -1, 6, 11, [2,3,1], 10, 'power').p('plate', -1, 5, 11, [2,1,1], c, 'hull'); } },
  whirl: { n: 'Dragonfly Lifter', kind: 'air', make(k, r, [a, b, c]) {
    k.p('plate', -2, 3, 2, [4,1,6], c, 'hull').p('seat', -1, 4, 5, [2,4,2], 11, 'seat').p('glass', -1, 8, 5, [2,4,3], 14, 'canopy').p('brick', -2, 4, 2, [4,6,2], a, 'hull').p('brick', -1, 10, 2, [2,3,2], b, 'hull').p('rotor', -4, 13, -1, [7,1,7], 10, 'hover');
    k.p('brick', -1, 6, -4, [2,3,6], a, 'hull').p('blade', 0, 9, -4, [1,3,2], b, 'hull', 4).m('nozzle', 1, 5, 0, [1,3,2], 10, 'engine', 2).m('tube', 2, 3, 4, [1,3,3], 10, 'gun').m('rod', 1, 0, 3, [1,3,4], 9, 'hull').p('crate', -1, 0, 4, [2,3,2], 12, 'cargo').m('lamp', 1, 4, 7, [1,1,1], 17, 'light'); } },
  dinghy: { n: 'Gullwing Skiff', kind: 'sea', make(k, r, [a, b, c]) {
    k.p('plate', -2, 0, 0, [4,1,10], 12, 'hull').m('brick', 1, 1, 0, [1,3,9], a, 'hull').p('slope', -1, 1, 8, [2,3,2], a, 'hull').p('seat', -1, 1, 1, [2,4,2], 12, 'seat').p('brick', -1, 1, 5, [2,3,1], 12, 'hull').p('sail', -3, 4, 5, [6,15,1], r.pick([8,2,0]), 'sail').p('lamp', 0, 4, 8, [1,3,1], 17, 'light').m('crate', 0, 1, 3, [1,3,2], 12, 'cargo').p('nozzle', -1, 0, -1, [2,3,1], 10, 'engine', 2); } },
  galleon: { n: 'Sixpenny Galleon', kind: 'sea', make(k, r, [a, b, c]) {
    k.p('plate', -3, 0, 0, [6,1,18], 12, 'hull').m('brick', 2, 1, 0, [1,6,16], 12, 'hull').p('slope', -2, 1, 16, [4,6,2], 12, 'hull').p('brick', -2, 1, 0, [4,6,3], 12, 'hull').p('seat', -1, 7, 0, [2,4,2], a, 'seat');
    for (const z of [5, 11]) k.p('brick', -1, 1, z, [2,6,1], 12, 'hull').p('sail', -4, 7, z, [8,21,1], r.pick([8, a, 13]), 'sail');
    for (const z of [4, 8, 12]) k.m('tube', 3, 3, z, [1,3,3], 11, 'gun', 1); k.p('tube', -1, 7, 13, [2,5,5], 11, 'gun').m('crate', 0, 1, 7, [2,3,2], 12, 'cargo').m('lamp', 2, 7, 0, [1,3,1], 17, 'light').m('lamp', 2, 7, 15, [1,3,1], 17, 'light'); } },
  bathy: { n: 'Kettle Bathysphere', kind: 'sea', make(k, r, [a, b, c]) {
    k.p('plate', -2, 2, 0, [4,1,8], c, 'hull').p('seat', -1, 3, 4, [2,4,2], 11, 'seat').p('glass', -2, 7, 3, [4,5,4], 14, 'canopy').p('brick', -2, 3, 0, [4,6,3], a, 'hull').p('slope', -2, 3, 6, [4,3,2], a, 'hull').m('tank', 2, 2, 1, [2,5,5], O2(r), 'oxygen').m('nozzle', 0, 3, -2, [2,5,2], 10, 'engine', 2).m('dish', 0, -1, 3, [2,3,1], 14, 'hover', 5).m('lamp', 1, 6, 6, [1,1,1], 17, 'light').p('tube', -1, 9, 0, [1,3,3], 9, 'sensor', 4); } },
  rover: { n: 'Quiet Crater Rover', kind: 'land', make(k, r, [a, b, c]) {
    k.p('plate', -2, 5, 0, [4,1,10], 8, 'hull'); for (const z of [0, 7]) k.m('wheel', 2, 0, z, [2,8,3], 9, 'wheel');
    k.p('seat', -1, 6, 6, [2,4,2], 11, 'seat').p('glass', -2, 10, 5, [4,5,4], 14, 'canopy').m('brick', 1, 6, 5, [1,4,4], a, 'hull').p('tank', -2, 6, 1, [2,5,3], O2(r), 'oxygen').p('tank', 0, 6, 1, [2,5,3], O2(r), 'oxygen').p('brick', -2, 6, 0, [4,3,1], b, 'hull').p('dish', -1, 11, 2, [2,5,1], 8, 'sensor', 4).p('orb', -1, 11, 1, [1,3,1], 16, 'power').m('lamp', 1, 6, 9, [1,1,1], 17, 'light').p('grille', -1, 6, 9, [2,3,1], 10, 'power').m('nozzle', 0, 3, -1, [1,3,1], 10, 'engine', 2); } },
  siege: { n: 'Old Thumper', kind: 'land', make(k, r, [a, b, c]) {
    k.p('plate', -2, 4, 0, [4,1,9], 12, 'hull').m('wheel', 2, 0, 0, [2,8,3], 12, 'wheel').m('wheel', 2, 0, 6, [2,8,3], 12, 'wheel').p('seat', -1, 5, 0, [2,4,2], 12, 'seat').p('brick', -2, 5, 3, [4,3,4], 12, 'hull').p('tube', -1, 8, 2, [3,8,8], 11, 'gun').m('blade', 1, 5, 8, [1,3,3], 9, 'blade').m('armor', 0, 5, 7, [2,3,1], 10, 'armor').p('rod', 1, 8, 1, [1,3,2], 2, 'sensor', 4).p('brick', 1, 5, 1, [1,3,1], 12, 'hull'); } },
  jaw: { n: 'Pinchbeetle', kind: 'land', make(k, r, [a, b, c]) {
    k.p('plate', -3, 5, 0, [6,1,9], c, 'hull'); for (const z of [0, 3, 6]) k.m('wheel', 3, 0, z, [2,8,3], a, 'wheel');
    k.m('blade', 1, 5, 9, [1,3,5], 9, 'blade').m('slope', 0, 6, 6, [3,3,3], a, 'hull').p('seat', -1, 6, 4, [2,4,2], 11, 'seat').p('orb', -1, 6, 1, [2,5,2], 15, 'power').m('armor', 2, 6, 0, [1,6,6], a, 'armor').m('tube', 1, 9, 4, [1,3,3], 10, 'gun').m('nozzle', 0, 4, -1, [2,3,1], 10, 'engine', 2).m('brick', 1, 6, 2, [1,3,4], b, 'hull'); } },
  // worn builds: small enough for one person's back
  satchel: { n: 'Blast Satchel', kind: 'gear', make(k, r, [a, b, c]) { k.p('brick', -1, 0, 0, [2,3,1], a, 'hull').p('tube', 1, 1, 0, r.chance(.4) ? [1,3,5] : [1,3,3], 10, 'gun'); if (r.chance(.5)) k.p('orb', -1, 3, 0, [1,3,1], 16, 'power'); k.p('tank', -2, 0, 0, [1,3,2], O2(r), 'oxygen', 4); } },
  hopper: { n: 'Hopper Pack', kind: 'gear', make(k, r, [a, b, c]) { k.p('brick', -1, 2, 0, [2,3,1], a, 'hull').m('nozzle', 0, -1, 0, [1,3,1], 10, 'hover', 5).p('tank', -1, 5, 0, [1,3,2], O2(r), 'oxygen', 4).p('tank', 0, 5, 0, [1,3,2], FUEL(r), 'fuel', 4).p('tube', 1, 2, 0, [1,3,3], 10, 'gun'); } },
  digger: { n: 'Pocket Digger', kind: 'gear', make(k, r, [a, b, c]) { k.p('brick', -1, 0, 0, [2,3,1], a, 'hull').p('screw', 1, 0, 0, [2,5,3], 9, 'drill').p('tank', -2, 0, 0, [1,3,2], O2(r), 'oxygen', 4).p('lamp', 0, 3, 0, [1,1,1], 17, 'light').p('crate', -1, 3, 0, [1,2,1], 12, 'cargo'); } },
  // the thing in every vault
  warden: { n: 'Vault Warden', kind: 'boss', make(k, r, [a, b, c]) {
    k.p('plate', -5, 7, 0, [10,1,14], 11, 'hull'); for (const z of [0, 5, 10]) k.m('wheel', 5, 0, z, [2,10,4], a, 'wheel');
    k.p('brick', -4, 8, 1, [8,6,5], 10, 'hull').p('orb', -1, 14, 2, [3,8,3], 15, 'power').p('seat', -1, 8, 8, [2,4,2], 11, 'seat').m('armor', 0, 8, 13, [5,6,1], a, 'armor').m('armor', 4, 8, 6, [1,6,7], a, 'armor').m('tube', 2, 14, 2, [3,8,8], 11, 'gun').m('tube', 1, 8, 9, [2,5,3], 10, 'gun').m('orb', 2, 8, 6, [2,5,2], 14, 'shield').m('blade', 5, 10, 9, [1,3,5], 9, 'blade').p('screw', -2, 0, 14, [4,10,5], 9, 'drill').p('brick', -2, 2, 12, [4,5,2], 10, 'hull').m('nozzle', 1, 8, -2, [3,8,2], 10, 'engine', 2).p('brick', -5, 8, 0, [10,3,1], 10, 'hull'); } },
};
const ADJ = ['Brisk','Patient','Midnight','Second-Hand','Glorious','Borrowed','Rusty','Wandering','Tuesday','Lucky','Grumpy','Polished','Unlikely','Crooked','Velvet','Thunderous'];
export function makeKit(id, seed, palette) {
  const r = rng(seed), d = KITS[id], k = new K(r); d.make(k, r, pal(r, palette));
  return { id, name: r.pick(ADJ) + ' ' + d.n, kind: d.kind, no: 1000 + (seed % 8999), parts: k.parts.map(p => ({ flip: 0, ...p })) };
}
export const kitIds = kind => Object.keys(KITS).filter(i => !kind || KITS[i].kind === kind);
