// One small rigid-body solver used by everything that tumbles: loose bricks, falling towers, vehicles.
import * as THREE from 'three';
import { H } from './util.js';
const V = () => new THREE.Vector3(), r = V(), n = V(), v = V(), t = V(), a = V(), b = V(), dq = new THREE.Quaternion(), iq = new THREE.Quaternion();
export class Body {
  constructor(pos, mass, half, pts) {
    this.p = pos.clone(); this.q = new THREE.Quaternion(); this.v = V(); this.w = V(); this.m = mass; this.pts = pts; this.e = .22; this.mu = .6; this.hit = 0; this.touch = 0; this.still = 0; this.asleep = false; this.setBox(half);
  }
  setBox(h) { const k = 3 / this.m; this.ii = [k / (h[1] ** 2 + h[2] ** 2), k / (h[0] ** 2 + h[2] ** 2), k / (h[0] ** 2 + h[1] ** 2)]; this.rad = Math.hypot(...h); }
  invI(x) { iq.copy(this.q).conjugate(); x.applyQuaternion(iq); x.x *= this.ii[0]; x.y *= this.ii[1]; x.z *= this.ii[2]; return x.applyQuaternion(this.q); }
  impulse(j, at) { this.v.addScaledVector(j, 1 / this.m); r.copy(at).sub(this.p).cross(j); this.w.add(this.invI(r)); this.asleep = false; this.still = 0; }
  step(dt, world, g) {
    if (this.asleep) return; this.hit = 0; const k = Math.min(6, Math.max(1, Math.ceil(this.v.length() * dt / .45))), h = dt / k;
    for (let i = 0; i < k; i++) {
      this.v.y -= g * h; this.p.addScaledVector(this.v, h); const w = this.w.length(); if (w > 14) this.w.multiplyScalar(14 / w);
      dq.set(this.w.x * h / 2, this.w.y * h / 2, this.w.z * h / 2, 0).multiply(this.q); this.q.set(this.q.x + dq.x, this.q.y + dq.y, this.q.z + dq.z, this.q.w + dq.w).normalize(); this.contact(world);
    }
    if (this.touch && this.v.lengthSq() < .5 && this.w.lengthSq() < .8) { this.still += dt; if (this.still > .5 && this.canSleep) this.asleep = true; } else this.still = 0;
  }
  contact(world) {
    let px = 0, py = 0, pz = 0; this.touch = 0;
    for (const l of this.pts) {
      a.copy(l).applyQuaternion(this.q); const x = a.x + this.p.x, y = a.y + this.p.y, z = a.z + this.p.z, cx = Math.floor(x), cy = Math.floor(y / H), cz = Math.floor(z); if (!world.solid(cx, cy, cz)) continue;
      const fx = x - cx, fy = y - cy * H, fz = z - cz; let d = 1e9; n.set(0, 1, 0);       // push out through the nearest open face
      if (H - fy < d && !world.solid(cx, cy + 1, cz)) { d = H - fy; n.set(0, 1, 0); } if (fx < d && !world.solid(cx - 1, cy, cz)) { d = fx; n.set(-1, 0, 0); } if (1 - fx < d && !world.solid(cx + 1, cy, cz)) { d = 1 - fx; n.set(1, 0, 0); }
      if (fz < d && !world.solid(cx, cy, cz - 1)) { d = fz; n.set(0, 0, -1); } if (1 - fz < d && !world.solid(cx, cy, cz + 1)) { d = 1 - fz; n.set(0, 0, 1); } if (fy < d && !world.solid(cx, cy - 1, cz)) { d = fy; n.set(0, -1, 0); } if (d > 2) d = .4;
      this.touch++; px = Math.abs(n.x * d) > Math.abs(px) ? n.x * d : px; py = Math.abs(n.y * d) > Math.abs(py) ? n.y * d : py; pz = Math.abs(n.z * d) > Math.abs(pz) ? n.z * d : pz;
      v.copy(this.w).cross(a).add(this.v); const vn = v.dot(n); if (vn >= 0) continue; if (-vn > this.hit) { this.hit = -vn; (this.hitAt ||= V()).set(x, y, z); }
      b.copy(a).cross(n); this.invI(b); const kn = 1 / this.m + b.cross(a).dot(n), j = -(1 + (vn < -2 ? this.e : 0)) * vn / kn; r.copy(n).multiplyScalar(j);
      t.copy(v).addScaledVector(n, -vn); const s = t.length(); if (s > 1e-4) { t.multiplyScalar(1 / s); b.copy(a).cross(t); this.invI(b); const kt = 1 / this.m + b.cross(a).dot(t); r.addScaledVector(t, -Math.min(this.mu * j, s / kt)); }
      this.v.addScaledVector(r, 1 / this.m); b.copy(a).cross(r); this.w.add(this.invI(b));
    }
    if (this.touch) { this.p.x += px * .6; this.p.y += py * .6; this.p.z += pz * .6; this.w.multiplyScalar(.985); }
  }
}
export const boxPts = (x, y, z) => [[1,1,1],[1,1,-1],[1,-1,1],[1,-1,-1],[-1,1,1],[-1,1,-1],[-1,-1,1],[-1,-1,-1]].map(q => new THREE.Vector3(q[0] * x, q[1] * y, q[2] * z));

export function blocked(world, x, y, z, rad, h) {
  for (let cy = Math.floor(y / H); cy <= Math.floor((y + h) / H); cy++) for (let cx = Math.floor(x - rad); cx <= Math.floor(x + rad); cx++) for (let cz = Math.floor(z - rad); cz <= Math.floor(z + rad); cz++) if (world.solid(cx, cy, cz)) return true; return false;
}
export function walk(o, dt, world) {        // upright movers: people
  if (world.chunk && !world.chunk(Math.floor(o.pos.x) >> 4, Math.floor(o.pos.z) >> 4)) { o.vel.set(0, 0, 0); return; } // the ground here has not arrived yet: wait for it
  const R = typeof o.r === 'number' ? o.r : .55, HT = o.h || 3; o.wall = 0;
  for (const ax of ['x', 'z']) { let d = o.vel[ax] * dt; const n = Math.ceil(Math.abs(d) / .4) || 0; for (let i = 0; i < n; i++) { const q = o.pos[ax]; o.pos[ax] += d / n; if (blocked(world, o.pos.x, o.pos.y + .02, o.pos.z, R, HT)) { if ((o.ground || o.swim) && !blocked(world, o.pos.x, o.pos.y + H + .02, o.pos.z, R, HT)) { o.pos.y += H; o.lift = (o.lift || 0) - H; } else { o.pos[ax] = q; o.vel[ax] = 0; o.wall = 1; break; } } } }
  let d = o.vel.y * dt; const n = Math.ceil(Math.abs(d) / .5) || 1; o.ground = false;
  for (let i = 0; i < n; i++) { o.pos.y += d / n; if (blocked(world, o.pos.x, o.pos.y, o.pos.z, R, HT)) { if (d <= 0) { o.pos.y = (Math.floor(o.pos.y / H) + 1) * H; o.ground = true; o.fell = -o.vel.y; } else o.pos.y -= d / n; o.vel.y = 0; break; } }
  o.lift = (o.lift || 0) * Math.exp(-dt * 14);
}
