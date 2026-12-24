// STUB ship: a tiny hull box with a mast. Pure, no DOM.
import { B } from './blocks.js';

export function buildShip() {
  const sx = 40, sy = 40, sz = 16;
  const data = new Uint8Array(sx * sy * sz);
  const set = (x, y, z, id) => { data[(y * sz + z) * sx + x] = id; };
  for (let y = 0; y < 6; y++) for (let z = 2; z < 14; z++) for (let x = 4; x < 36; x++) {
    const shell = y === 0 || z === 2 || z === 13 || x === 4 || x === 35;
    if (y < 5 ? shell : true) set(x, y, z, y === 5 ? B.PLANK : B.PLANK_DARK);
  }
  for (let y = 6; y < 36; y++) set(20, y, 8, B.LOG);
  for (let y = 16; y < 32; y++) for (let z = 4; z < 12; z++) set(21, y, z, B.CLOTH);
  return {
    size: [sx, sy, sz], data, pivot: [20, 3, 8], deckY: 5,
    stations: { helm: [8, 6, 8], cannons: [[20, 6, 3, 0, -1], [20, 6, 12, 0, 1]], spawn: [14, 6, 8] },
    hullBox: [2.0, 0.75, 0.5],
  };
}
