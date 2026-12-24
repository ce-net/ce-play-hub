// Shared constants. Y up, 1 voxel = 0.125 m, chunk = 32^3, world infinite in X/Z, y in [0,255].
export const VOX = 0.125;
export const CHUNK = 32;
export const CY = 8;
export const SEA_LEVEL = 96;
export const VIEW_DIST = 14;
export const FAR_DIST = 900;
export const SEED = 1337;

// Water surface offset in metres. GLSL copy lives in renderer.js (WAVE_GLSL); keep in sync.
export const WAVES = [
  // dirX, dirZ, wavelength(m), amplitude(m), speed(m/s)
  [1.0, 0.0, 38.0, 0.30, 3.2],
  [0.7, 0.7, 21.0, 0.18, 2.4],
  [-0.4, 0.9, 11.0, 0.09, 1.8],
  [0.2, -1.0, 6.0, 0.04, 1.2],
];
export function waveHeight(x, z, t) {
  let h = 0;
  for (const [dx, dz, wl, a, s] of WAVES) {
    const l = Math.hypot(dx, dz), k = (2 * Math.PI) / wl;
    h += a * Math.sin(k * ((dx / l) * x + (dz / l) * z) - k * s * t);
  }
  return h;
}
