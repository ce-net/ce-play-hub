// A Rig is any build that lives in the world. It can only do what its remaining parts can do.
import * as THREE from 'three';
import { H, PL, clamp, angDiff, hash } from './util.js';
import { PARTS, COLORS, dims, volume, centre, buildGeometry } from './parts.js';
import { stats, connected, judge, FN } from './rules.js';
import { Body } from './physics.js';
import { partMat } from './render.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), a = V(), b = V(), c = V(), F = V(), UP = V(0, 1, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ');
export class Rig {
  constructor(game, kit, pos, yaw = 0, team = 'folk') {
    this.game = game; this.name = kit.name; this.kind = kit.kind; this.team = team; this.parts = kit.parts.map(p => ({ ...p, s: [...p.s] })); if (!this.parts[0].g) judge(this.parts);
    for (const p of this.parts) p.max = p.hp = PARTS[p.id].hp * Math.pow(volume(p), .6) * (team === 'raider' ? .8 : team === 'boss' ? 2.6 : 1.4);
    this.cost = Math.round(this.parts.reduce((s, p) => s + volume(p), 0)); this.ctl = { thr: 0, steer: 0, lift: 0, pitch: 0, yaw, fire: false, boost: false }; this.driver = null; this.shield = 0; this.alive = true; this.dead = 0; this.kin = null;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), partMat); this.mesh.castShadow = this.mesh.receiveShadow = true; game.view.scene.add(this.mesh);
    this.body = new Body(pos, 10, [1, 1, 1], []); this.body.q.setFromAxisAngle(UP, yaw); this.body.mu = .35; this.com = null; this.refresh(); this.shield = this.s.shield; this.fuel = 100;
  }
  refresh() {
    const keep = connected(this.parts), off = this.parts.filter(p => !keep.has(p)); if (off.length) { this.parts = this.parts.filter(p => keep.has(p)); for (const p of off) this.shed(p, 2); }
    if (!this.parts.length) { this.alive = false; return; } const s = this.s = stats(this.parts); if (this.com) { a.set(s.com[0] - this.com[0], s.com[1] - this.com[1], s.com[2] - this.com[2]).applyQuaternion(this.body.q); this.body.p.add(a); } this.com = s.com;
    this.mesh.geometry.dispose(); this.mesh.geometry = buildGeometry(this.parts, s.com); const B = this.body, seen = new Set(), pts = []; let lo = V(1e9, 1e9, 1e9), hi = V(-1e9, -1e9, -1e9);
    for (const p of this.parts) { const d = dims(p), wh = p.fn === 'wheel'; for (let i = 0; i < 8; i++) { const x = p.x + (i & 1 ? d[0] : 0) - s.com[0], y = (p.y + (i & 2 ? d[1] : 0)) * PL - s.com[1], z = p.z + (i & 4 ? d[2] : 0) - s.com[2]; lo.min(a.set(x, y, z)); hi.max(a); if (wh && !(i & 2)) continue; const k = Math.round(x / 1.6) + '|' + Math.round(y / 1.6) + '|' + Math.round(z / 1.6); if (!seen.has(k)) { seen.add(k); pts.push(V(x, y, z)); } } }
    if (pts.length > 44) { pts.sort((p, q) => q.lengthSq() - p.lengthSq()); pts.length = 44; } B.pts = pts; B.m = s.mass; B.setBox([Math.max(1, (hi.x - lo.x) / 2), Math.max(.8, (hi.y - lo.y) / 2), Math.max(1, (hi.z - lo.z) / 2)]); this.lo = lo; this.hi = hi; this.rad = Math.max(hi.x - lo.x, hi.z - lo.z, hi.y - lo.y) / 2;
    this.shield = Math.min(this.shield, s.shield); this.dirty = false; if (!s.seats) this.lost();
  }
  lost() { if (!this.alive) return; this.alive = false; this.dead = 0; this.game.onRigLost(this); }
  toWorld(rel, out = V()) { return out.set(rel[0], rel[1], rel[2]).applyQuaternion(this.body.q).add(this.body.p); }
  seatPos(out = V()) { const p = this.parts.find(p => p.fn === 'seat') || this.parts[0]; if (!p) return out.copy(this.body.p); const k = centre(p); return this.toWorld([k[0] - this.com[0], (p.y * PL + .4) - this.com[1], k[2] - this.com[2] - .2], out); }
  fwd(out = V()) { return out.set(0, 0, 1).applyQuaternion(this.body.q); }
  yaw() { this.fwd(a); return Math.atan2(a.x, a.z); }
  shed(p, kick = 4) { const k = centre(p), w = this.toWorld([k[0] - this.com[0], k[1] - this.com[1], k[2] - this.com[2]]); const v = this.body.v.clone().add(V(Math.random() - .5, Math.random() * .8, Math.random() - .5).multiplyScalar(kick * 2)); this.game.loosePart(p, w, this.body.q, v); }
  // damage lands on real parts: lose the engine and you lose the push
  hurt(at, dmg, rad = 1.5, by = null) {
    if (this.kin) this.kin = null; this.body.asleep = false; this.lastHit = by; this.angry = 12; if (this.shield > 0) { const k = Math.min(this.shield, dmg); this.shield -= k; dmg -= k; this.game.fx.burst(at, 6, 0x66e0ff, 5, .35, 1); this.shT = 4; if (dmg <= 0) return; }
    q1.copy(this.body.q).conjugate(); const l = a.copy(at).sub(this.body.p).applyQuaternion(q1).clone(); l.x += this.com[0]; l.y += this.com[1]; l.z += this.com[2]; const near = [];
    for (const p of this.parts) { const d = dims(p), dx = Math.max(p.x - l.x, 0, l.x - p.x - d[0]), dy = Math.max(p.y * PL - l.y, 0, l.y - (p.y + d[1]) * PL), dz = Math.max(p.z - l.z, 0, l.z - p.z - d[2]), D = Math.hypot(dx, dy, dz); if (D < rad + 1.2) near.push([D, p]); } if (!near.length) return;
    near.sort((x, y) => x[0] - y[0]); const plate = near.find(n => n[1].fn === 'armor' && n[0] < 2.2); if (plate) { plate[1].hp -= dmg * .7; dmg *= .3; } let gone = 0, boom = 0;
    for (const [D, p] of near) p.hp -= dmg * (D < .3 ? 1 : Math.max(0, 1 - D / (rad + 1.2)) * .7); for (const p of this.parts) if (p.hp <= 0) { gone++; if (p.fn === 'fuel') boom += volume(p); this.shed(p, 5); }
    if (gone) { this.parts = this.parts.filter(p => p.hp > 0); this.game.sfx('snap', at); this.refresh(); } if (boom && this.parts.length) { this.game.explode(at.clone(), 2.5 + boom * .35, 22 + boom * 5, by); }
  }
  shoot(target) {
    for (const g of this.s.guns) { if (g.cd > 0) continue; this.toWorld(g.rel, b); c.set(...g.d).applyQuaternion(this.body.q); const d = V(); if (target) { d.copy(target).sub(b).normalize(); if (d.dot(c) < .78) { if (g.d[2] < .5) continue; d.copy(c); } } else d.copy(c); g.cd = g.every * (.9 + Math.random() * .2); this.game.bolt(b, d, g.dmg, g.speed, this, this.body.v); a.copy(c).multiplyScalar(-g.dmg * 1.1); this.body.v.addScaledVector(a, 1 / this.s.mass); }
  }
  update(dt) {
    const B = this.body, s = this.s, W = this.game.world, th = W.themeAt(B.p.x, B.p.z), g = 24 * (th.g || 1), t = this.ctl, on = this.alive && this.driver; if (this.dirty) this.refresh(); for (const q of s.guns) q.cd -= dt; if (this.angry > 0) this.angry -= dt;
    if (this.shT > 0) this.shT -= dt; else if (this.shield < s.shield) this.shield = Math.min(s.shield, this.shield + dt * (3 + s.power)); if (!this.alive) { this.dead += dt; if (this.dead > 1.6) { this.game.scrap(this); return; } }
    if (this.kin) { this.sync(); return; }
    this.fwd(F); const f = F.clone(), sp = B.v.dot(f), cap = (s.lift + s.wing * Math.min(1.25, Math.abs(sp) / 16)) * (on ? 1 : 0), fly = cap / s.mass >= g * .98; this.flying = fly; let grounded = 0, sub = 0;
    if (B.p.y < 40 && W.water(B.p.x, B.p.y - this.rad * .3, B.p.z)) { for (const p of B.pts) { a.copy(p).applyQuaternion(B.q); if (a.y + B.p.y < 36.1) sub++; } sub /= B.pts.length; const lift = s.vol * sub * 30 / s.mass * (on && t.lift < 0 ? .1 : 1); if (on && t.lift < 0) B.v.y -= sub * 14 * dt; B.v.y += Math.min(lift, g * 2.2) * dt; const dr = Math.exp(-dt * sub * 1.6); B.v.y *= Math.exp(-dt * sub * 3); B.w.multiplyScalar(dr); a.set(0, 1, 0).applyQuaternion(B.q).cross(UP).multiplyScalar(sub * 5 * dt); B.w.add(a); }
    this.sub = sub;
    for (const w of s.wheels) { this.toWorld(w.rel, b); let gap = 9; for (let y = .7; y > -w.r - .9; y -= .15) if (W.solidAt(b.x, b.y + y, b.z)) { gap = -(Math.floor((b.y + y) / H) + 1) * H + b.y; break; } const rest = w.r + .35, x = rest - gap; if (gap < rest) { grounded++; a.copy(B.w).cross(c.copy(b).sub(B.p)).add(B.v); const k = s.mass * g / s.wheels.length, j = clamp((k * 2.6 * x + k * .5 - a.y * k * .22), 0, k * 7) * dt; B.impulse(c.set(0, j, 0), b); w.p.spin = sp; } }
    this.grounded = grounded; const roll = grounded >= Math.min(3, Math.ceil(s.wheels.length / 2)) && s.wheels.length > 2;
    let boost = 1; if (on && t.boost && s.fuel > 0 && this.fuel > 0) { boost = 1.9; this.fuel = Math.max(0, this.fuel - dt * 1600 / (s.fuel + 20)); this.boosting = true; } else { this.fuel = Math.min(100, this.fuel + dt * 7); this.boosting = false; }
    if (on) {
      const acc = Math.min(58, s.acc) * boost; let gain = roll ? 1 : fly ? 1 : sub > .05 ? .75 : B.touch ? .25 : .3; if (sub > .05 && s.sail) { const wind = Math.min(16, s.sail * 7 / s.mass * 2); f.y = 0; B.v.addScaledVector(f, wind * Math.max(0, t.thr) * dt); this.fwd(f); }
      if (!fly) { f.y *= .4; } B.v.addScaledVector(f, acc * gain * (t.thr < 0 ? t.thr * .55 : t.thr) * dt);
      a.copy(this.fwd(c)).cross(UP).normalize(); const side = B.v.dot(a), grip = roll ? 7 : fly ? 1.7 : sub ? 2 : 0; B.v.addScaledVector(a, -side * (1 - Math.exp(-dt * grip)));
      const drag = roll ? (t.thr ? 1.3 : 2.4) : fly ? 1.05 : sub ? 1.1 : .05; B.v.x *= Math.exp(-dt * drag); B.v.z *= Math.exp(-dt * drag); if (fly || cap > 0) { const want = t.lift * 13 + (t.thr > 0 ? Math.max(-1, Math.min(1, c.y)) * Math.abs(sp) : 0), up = clamp(g + (want - B.v.y) * 4, 0, cap / s.mass); if ((fly && !(sub > .3 && t.lift < 0)) || t.lift > 0) B.v.y += up * dt; }
      if (fly && !roll) {                       // the flight assistant fights to keep you level; missing engines still pull
        let pull = 0; for (const e of s.engines) if (e.d[2] < 0) pull += e.rel[0] * e.F; pull = clamp(pull / (s.thrust * 2 + 1), -1, 1); const dy = angDiff(this.yaw(), t.yaw), rate = clamp(dy * 3, -2.4, 2.4) + pull * t.thr * .9; eu.set(-t.pitch * .8, this.yaw() + rate * .25, clamp(-rate * .28, -.7, .7)); q2.setFromEuler(eu); q1.copy(B.q).conjugate(); q2.multiply(q1); if (q2.w < 0) q2.set(-q2.x, -q2.y, -q2.z, -q2.w); a.set(q2.x, q2.y, q2.z).multiplyScalar(2 * 4.2); B.w.lerp(a, 1 - Math.exp(-dt * 7));
      } else { const k = roll || sub > .05 ? clamp(Math.abs(sp) / 7, .15, 1) * (sp < -1 ? -1 : 1) : .4, want = t.steer * 1.9 * k; B.w.y += (want - B.w.y) * (1 - Math.exp(-dt * 7)); a.set(0, 1, 0).applyQuaternion(B.q); if (a.y < .75 || !B.touch) { c.copy(a).cross(UP).multiplyScalar(dt * 7); B.w.add(c); } B.w.x *= Math.exp(-dt * 1.6); B.w.z *= Math.exp(-dt * 1.6); }
      if (t.fire) this.shoot(this.aim); if (s.drill && (t.fire || t.thr > 0)) this.drill(dt);
    } else if (roll) { const k = Math.exp(-dt * 2.4); B.v.x *= k; B.v.z *= k; B.w.y *= k; }
    const pv = B.v.length(); B.step(dt, W, g); if (B.hit > 13 && pv > 12) { const ram = s.blade || s.drill * 2, dmg = (B.hit - 11) * .9; this.game.crash(this, B.hitAt, B.hit, ram); if (dmg > ram * .2 + s.armor) this.hurt(B.hitAt.clone(), dmg - ram * .2, 1.4, null); } if (B.p.y < -5) B.p.y = 60; this.sync();
  }
  drill(dt) { for (const p of this.parts) if (p.fn === 'drill') { p.dt = (p.dt || 0) - dt; if (p.dt > 0) continue; p.dt = .09; const k = centre(p), d = p.s; this.toWorld([k[0] - this.com[0], k[1] - this.com[1], k[2] - this.com[2] + d[2] / 2 + .4], b); this.game.carve(b, Math.max(d[0], d[1] * PL) * .5 + 1.5, 2 + volume(p) * .18, this, this.ctl.lift < 0 ? -1e9 : this.body.p.y + this.lo.y - .1 + (this.ctl.lift > 0 ? 1.2 : 0)); } }
  sync() { this.mesh.position.copy(this.body.p); this.mesh.quaternion.copy(this.body.q); }
  remove() { this.game.view.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.gone = true; }
}
