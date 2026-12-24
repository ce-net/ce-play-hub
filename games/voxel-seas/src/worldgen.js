// STUB world generator: flat sea floor at y=80 under SEA_LEVEL water. Pure, worker-safe.
import { CHUNK, SEA_LEVEL } from './config.js';
import { B } from './blocks.js';

const FLOOR = 80;
export function createGenerator(seed) {
  const heightAt = (wx, wz) => FLOOR;
  return {
    seed,
    heightAt,
    biomeAt: (wx, wz) => 'ocean',
    spawn: { x: 0, z: 0 },
    fillChunk(cx, cy, cz, out) {
      const y0 = cy * CHUNK;
      for (let y = 0; y < CHUNK; y++) {
        const wy = y0 + y;
        const id = wy <= FLOOR - 3 ? B.STONE : wy <= FLOOR - 1 ? B.DIRT : wy === FLOOR ? B.SAND : wy < SEA_LEVEL ? B.WATER : B.AIR;
        const o = y * CHUNK * CHUNK;
        out.fill(id, o, o + CHUNK * CHUNK);
      }
      return out;
    },
  };
}
