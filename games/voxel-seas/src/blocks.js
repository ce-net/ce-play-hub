// Block palette. Append new ids at the END only (max 255).
const defs = [
  // name, [r,g,b] sRGB 0..1, rough, metal, emissive, transparent, solid
  ['AIR', [0, 0, 0], 1, 0, 0, true, false],
  ['WATER', [0.10, 0.45, 0.62], 0.05, 0, 0, true, false],
  ['SAND', [0.90, 0.82, 0.58], 0.95, 0, 0, false, true],
  ['GRASS', [0.30, 0.65, 0.22], 0.9, 0, 0, false, true],
  ['DIRT', [0.46, 0.32, 0.20], 0.95, 0, 0, false, true],
  ['STONE', [0.52, 0.53, 0.55], 0.85, 0, 0, false, true],
  ['SNOW', [0.95, 0.97, 1.0], 0.8, 0, 0, false, true],
  ['PLANK', [0.66, 0.46, 0.26], 0.75, 0, 0, false, true],
  ['PLANK_DARK', [0.38, 0.24, 0.13], 0.75, 0, 0, false, true],
  ['LOG', [0.35, 0.24, 0.14], 0.85, 0, 0, false, true],
  ['LEAF', [0.20, 0.52, 0.18], 0.9, 0, 0, false, true],
  ['PALM_LEAF', [0.28, 0.70, 0.25], 0.85, 0, 0, false, true],
  ['ROPE', [0.72, 0.62, 0.42], 0.95, 0, 0, false, true],
  ['CLOTH', [0.93, 0.90, 0.80], 0.95, 0, 0, false, true],
  ['CLOTH_RED', [0.72, 0.12, 0.12], 0.95, 0, 0, false, true],
  ['CLOTH_BLACK', [0.07, 0.07, 0.08], 0.95, 0, 0, false, true],
  ['IRON', [0.22, 0.23, 0.26], 0.45, 0.9, 0, false, true],
  ['BRASS', [0.78, 0.60, 0.22], 0.35, 0.9, 0, false, true],
  ['GOLD', [1.0, 0.78, 0.18], 0.25, 1.0, 0, false, true],
  ['LANTERN', [1.0, 0.75, 0.35], 0.4, 0, 1.0, false, true],
  ['GLASS', [0.70, 0.88, 0.92], 0.05, 0, 0, true, true],
  ['BARREL', [0.55, 0.36, 0.18], 0.8, 0, 0, false, true],
  ['CORAL', [0.95, 0.38, 0.45], 0.8, 0, 0, false, true],
  ['SEAWEED', [0.12, 0.45, 0.25], 0.9, 0, 0, false, true],
  ['CRATE', [0.60, 0.44, 0.24], 0.8, 0, 0, false, true],
  ['BONE', [0.92, 0.90, 0.82], 0.7, 0, 0, false, true],
  ['GRAVEL', [0.50, 0.48, 0.45], 0.95, 0, 0, false, true],
  ['SANDSTONE', [0.80, 0.68, 0.45], 0.9, 0, 0, false, true],
  ['PLANK_LIGHT', [0.82, 0.64, 0.40], 0.75, 0, 0, false, true],
  ['PAINT_BLUE', [0.14, 0.30, 0.55], 0.6, 0, 0, false, true],
  ['PAINT_WHITE', [0.92, 0.92, 0.90], 0.6, 0, 0, false, true],
  ['TREASURE', [0.95, 0.70, 0.12], 0.3, 1.0, 0.15, false, true],
  ['COBBLE', [0.42, 0.43, 0.45], 0.9, 0, 0, false, true],
  ['SHELL', [0.98, 0.86, 0.80], 0.6, 0, 0, false, true],
];
export const BLOCKS = defs.map(([name, color, rough, metal, emissive, transparent, solid]) =>
  ({ name, color, rough, metal, emissive, transparent, solid }));
export const B = {};
BLOCKS.forEach((b, i) => { B[b.name] = i; });
export const isSolid = (id) => BLOCKS[id] !== undefined && BLOCKS[id].solid;
export const isOpaque = (id) => BLOCKS[id] !== undefined && BLOCKS[id].solid && !BLOCKS[id].transparent;
