// Nubs: the folk of Everbrick. Pebble heads, barrel bodies, mitts that float free of the body.
import * as THREE from 'three';
import { Soup } from './parts.js';
import { partMat } from './render.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { rng, angDiff } from './util.js';
const I = new THREE.Matrix4(), T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), C = h => new THREE.Color(h), cache = new Map();
const SKIN = [0xf0a35a, 0xe06b52, 0x6fc3b8, 0x9b86d4, 0xb9d36a, 0x8fb7e8, 0xe89ab8, 0xc98f5c, 0xefe6d2], CLOTH = [0xd8402b, 0x2358b8, 0x149a9c, 0xf1eee6, 0x7a3f98, 0x3f9d46, 0xf0801f, 0x4d565d, 0xd9bd87, 0xec7fae];
const sph = (r, a = 18, b = 12) => new THREE.SphereGeometry(r, a, b), cy = (a, b, h, s = 16) => new THREE.CylinderGeometry(a, b, h, s), rb = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r);
export function lookOf(seed, job) { const r = rng(seed); return { skin: r.pick(SKIN), top: r.pick(CLOTH), low: r.pick(CLOTH), hat: r.int(0, 7), hatC: r.pick(CLOTH), brow: r() * .5 - .2, eye: .075 + r() * .04, wide: .92 + r() * .2, tall: .9 + r() * .22, foe: job === 'foe' }; }
export function person(L) {
  const key = JSON.stringify(L); if (!cache.has(key)) {
    const m = f => { const s = new Soup(); f(s); return s.geometry(); }, sk = C(L.foe ? 0x23262b : L.skin), top = C(L.foe ? 0x6b1f1a : L.top), low = C(L.foe ? 0x17191c : L.low), dk = C(0x15171a);
    cache.set(key, {
      body: m(s => { s.add(cy(.42, .56, .95, 20), T(0, 0, 0), top); s.add(cy(.57, .57, .14, 20), T(0, -.36, 0), dk); s.add(cy(.44, .44, .1, 20), T(0, .44, 0), low); for (const y of [.18, -.08]) s.add(sph(.06, 8, 6), T(0, y, .5), C(0xf6b91c), 0, .7); }),
      head: m(s => { s.add(rb(.98, .84, .86, .3), I, sk); for (const e of [-1, 1]) { s.add(sph(L.eye * 1.25, 10, 8), T(e * .2, .05, .4), L.foe ? C(0xff6a2a) : dk, L.foe ? 3 : 0); if (!L.foe) s.add(sph(.03, 6, 5), T(e * .2 + .035, .09, .49), C(0xffffff), .5); s.add(new THREE.BoxGeometry(.2, .05, .06), T(e * .2, .22, .42).multiply(new THREE.Matrix4().makeRotationZ(e * (L.foe ? .45 : L.brow))), dk); }
        s.add(new THREE.TorusGeometry(.11, .022, 6, 10, Math.PI), T(0, L.foe ? -.24 : -.14, .43).multiply(new THREE.Matrix4().makeRotationZ(L.foe ? 0 : Math.PI)), dk);
        const h = C(L.foe ? 0x8f2a20 : L.hatC); switch (L.foe ? 9 : L.hat) { case 0: s.add(cy(.28, .5, .3), T(0, .5, 0), h); s.add(cy(.62, .62, .07), T(0, .37, 0), h); break; case 1: s.add(new THREE.SphereGeometry(.52, 16, 8, 0, 6.3, 0, 1.5), T(0, .16, 0), h); s.add(new THREE.BoxGeometry(.6, .06, .4), T(0, .22, .55), h); break; case 2: for (let i = 0; i < 5; i++) s.add(new THREE.ConeGeometry(.16, .5 - Math.abs(i - 2) * .08, 6), T(0, .5, -.34 + i * .17), h); break; case 3: for (let i = 0; i < 9; i++) s.add(sph(.2, 8, 6), T(Math.cos(i * .7) * .34, .36 + (i % 2) * .1, Math.sin(i * .7) * .3), h); break; case 4: s.add(new THREE.ConeGeometry(.48, .95, 14), T(0, .78, 0), h); s.add(sph(.12, 8, 6), T(0, 1.28, 0), C(0xffffff)); break; case 5: s.add(cy(.36, .36, .55), T(0, .62, 0), h); s.add(cy(.6, .6, .07), T(0, .37, 0), h); break; case 6: s.add(sph(.24, 12, 8), T(0, .55, -.1), h); s.add(new THREE.SphereGeometry(.52, 16, 8, 0, 6.3, 0, 1.2), T(0, .1, -.04), h); break; case 9: for (const e of [-1, 1]) s.add(new THREE.ConeGeometry(.12, .5, 6), T(e * .34, .55, 0).multiply(new THREE.Matrix4().makeRotationZ(-e * .5)), h); break; default: s.add(cy(.05, .05, .35, 6), T(0, .55, 0), dk); s.add(sph(.1, 8, 6), T(0, .75, 0), h, .8); } }),
      hand: m(s => { s.add(rb(.34, .3, .34, .13), I, sk); s.add(cy(.19, .19, .09, 12), T(0, .18, 0), low); }), foot: m(s => { s.add(rb(.4, .3, .56, .13), T(0, 0, .06), low); s.add(cy(.12, .15, .28, 10), T(0, .22, 0), dk); }),
    });
  }
  const g = cache.get(key), o = new THREE.Group(), M = n => { const q = new THREE.Mesh(g[n], partMat); q.castShadow = true; o.add(q); return q; }; const p = { g: o, body: M('body'), head: M('head'), lh: M('hand'), rh: M('hand'), lf: M('foot'), rf: M('foot'), L, ph: Math.random() * 6, act: 0, t: 0, slot: new THREE.Group() }; p.body.add(p.slot); p.slot.position.set(0, .1, -.55); o.scale.set(L.wide, L.tall, L.wide); return p;
}
// Movement is worked out from speed and intent, on stepped frames like a tabletop animator would shoot it.
export function animate(p, dt, s) {
  p.t += dt; p.ph += dt * (2.2 + s.speed * 1.05) * (s.speed > .3 ? 1 : 0); if (p.act > 0) p.act = Math.max(0, p.act - dt * 3.4); p._k = (p._k || 0) + dt; if (p._k < 1 / 15) return; p._k = 0;
  const m = Math.min(1, s.speed / 6), a = p.ph, S = Math.sin(a), K = Math.cos(a), b = Math.abs(S) * .13 * m, idle = Math.sin(p.t * 1.8) * .025, air = s.air ? 1 : 0, sit = s.sit ? 1 : 0, sw = p.act > 0 ? Math.sin((1 - p.act) * Math.PI) : 0;
  p.lf.position.set(.26, .17 + Math.max(0, K) * .42 * m + air * .2, S * .62 * m + sit * .4); p.rf.position.set(-.26, .17 + Math.max(0, -K) * .42 * m + air * .05, -S * .62 * m + sit * .4); p.lf.rotation.x = -S * .5 * m + air * .5; p.rf.rotation.x = S * .5 * m + air * .3;
  p.body.position.set(0, 1.02 + b + idle, 0); p.body.rotation.set(m * .17 + (s.climb ? -.2 : 0), S * .12 * m, K * .05 * m); p.head.position.set(0, 1.98 + b * 1.25 + idle * 1.6, m * .1); p.head.rotation.set((s.pitch || 0) * -.6 + (s.talk ? Math.sin(p.t * 9) * .08 : 0), s.lookYaw || 0, s.talk ? Math.sin(p.t * 5) * .07 : -K * .04 * m);
  p.lh.position.set(.74, 1.02 + b + air * .5 + (s.talk ? Math.max(0, Math.sin(p.t * 6)) * .4 : 0), -S * .5 * m + .06 + sit * .5); p.rh.position.set(-.74, 1.02 + b + air * .5 + sw * .7 + (s.aim ? .35 : 0), S * .5 * m + .06 + sw * .75 + (s.aim ? .65 : 0) + sit * .5); p.rh.rotation.x = -sw * 1.4; if (s.climb) { p.lh.position.set(.5, 1.9 + S * .4, .5); p.rh.position.set(-.5, 1.9 - S * .4, .5); } if (s.wave) p.lh.position.set(.8, 1.9 + Math.sin(p.t * 9) * .15, .1);
}
export const face = (p, yaw, dt, k = 9) => { p.g.rotation.y += angDiff(p.g.rotation.y, yaw) * (1 - Math.exp(-dt * k)); };
