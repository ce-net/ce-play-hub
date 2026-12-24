// The look: glossy moulded plastic, brick seams drawn in the shader, stepped brick sea, sun, depth of field.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { H, hash, fbm, lerp, clamp, smooth } from './util.js';
import { SEA, heightAt, regionAt, THEMES, colorOf, ID } from './worldgen.js';

export const U = { night: { value: 0 }, time: { value: 0 } };
const common = m => { m.onBeforeCompile = s => { s.uniforms.uNight = U.night;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aX; varying vec2 vX;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvX = aX;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vX; uniform float uNight;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max(metalness, vX.y); roughnessFactor = mix(roughnessFactor, .3, vX.y);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vX.x * (1. + uNight);'); }; return m; };
export const partMat = common(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .24, envMapIntensity: 1 }));
export const ghostMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: .55, roughness: .3, emissiveIntensity: .5 });

export const worldMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .3 });
worldMat.onBeforeCompile = s => {
  s.uniforms.uNight = U.night;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aX; varying vec2 vX; varying vec3 vP; varying vec3 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvX = aX; vN = normal; vP = (modelMatrix * vec4(position, 1.)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
    varying vec2 vX; varying vec3 vP; varying vec3 vN; uniform float uNight; vec3 gBump;
    float h31(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
    { vec3 q = vP - vN * .02; float ly = floor(q.y / ${H.toFixed(1)}); bool odd = mod(ly, 2.) > .5; vec2 xz = odd ? q.zx : q.xz; xz.x += floor(h31(vec3(ly, 3., 1.)) * 4.);
      vec2 id = floor(xz / vec2(4., 2.)), f = xz - id * vec2(4., 2.); float fy = q.y - ly * ${H.toFixed(1)}; float dist = length(cameraPosition - vP), near = 1. - smoothstep(45., 110., dist);
      vec3 e = vec3(min(f.x, 4. - f.x), min(fy, ${H.toFixed(1)} - fy), min(f.y, 2. - f.y)); vec3 sg = vec3(f.x < 2. ? -1. : 1., fy < .6 ? -1. : 1., f.y < 1. ? -1. : 1.); vec3 an = odd ? abs(vN.zyx) : abs(vN);
      vec3 b = (1. - an) * (1. - smoothstep(.0, .07, e)) * sg; if (odd) b = b.zyx; gBump = b * near; float seam = max(abs(b.x), max(abs(b.y), abs(b.z)));
      float r = h31(vec3(id, ly)); diffuseColor.rgb *= 1. + (r - .5) * .13; diffuseColor.rgb *= 1. - seam * .42 * near;
      if (vN.y > .5 && dist > 58.) { vec2 c = fract(q.xz) - .5; float d = length(c); float k = smoothstep(58., 70., dist) * (1. - smoothstep(90., 170., dist)); diffuseColor.rgb *= 1. + k * (smoothstep(.34, .3, d) * .07 - smoothstep(.1, .02, abs(d - .33)) * .16); } }`)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + mat3(viewMatrix) * gBump * .55);')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vX.x < 0. ? (vX.x < -.5 ? vec3(1., .72, .36) * uNight * 1.5 : vec3(0.)) : diffuseColor.rgb * vX.x;')
    .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vX.y; reflectedLight.indirectSpecular *= vX.y * vX.y; reflectedLight.directDiffuse *= mix(.55, 1., vX.y);');
};
export const studMat = new THREE.MeshStandardMaterial({ roughness: .26 });

export class View {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.02;
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(62, 1, .15, 2600); const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; this.scene.fog = new THREE.Fog(0xffffff, 90, 900);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 3.2); this.sun.castShadow = true; const sc = this.sun.shadow; sc.mapSize.set(2048, 2048); Object.assign(sc.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 1, far: 330 }); sc.bias = -.0004; sc.normalBias = .06; this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x8a7a63, .8); this.scene.add(this.hemi); this.head = new THREE.PointLight(0xffe3b0, 0, 34, 1.05); this.scene.add(this.head);
    this.sky = this.makeSky(); this.sea = this.makeSea(); this.far = this.makeFar(); this.clouds = this.makeClouds(); this.dof = .8; this.scale = 1; this.quality = 2; this.post(); this.resize();
  }
  makeSky() {
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(0, 1, 0) }, star: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position.z = gl_Position.w * .99999; }',
      fragmentShader: `varying vec3 d; uniform vec3 a, b, sun; uniform float star; float h(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){ vec3 n = normalize(d); float y = max(0., n.y); vec3 c = mix(b, a, pow(y, .55)); float s = dot(n, sun); c += vec3(1., .82, .5) * (smoothstep(.9985, .9992, s) * 6. + pow(max(0., s), 60.) * .35) * (1. - star * .9); vec3 q = floor(n * 130.); float k = step(.9975, h(q)); vec3 f = fract(n * 130.) - .5; c += k * star * smoothstep(.4, .1, length(f)) * 1.6; float m = dot(n, -sun); c += star * vec3(.9, .93, 1.) * smoothstep(.9975, .9982, m) * 1.4; gl_FragColor = vec4(c, 1.); }` });
    const s = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), m); s.frustumCulled = false; s.renderOrder = -10; this.scene.add(s); return s;
  }
  makeSea() {                               // the sea is loose round plates riding a wave
    const n = 78, g = new THREE.CylinderGeometry(.96, .96, .5, 10), m = new THREE.MeshStandardMaterial({ color: 0x1c86b8, roughness: .1, metalness: .05, transparent: true, opacity: .9 }), s = new THREE.InstancedMesh(g, m, n * n), M = new THREE.Matrix4(); let i = 0;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) s.setMatrixAt(i++, M.makeTranslation((a - n / 2) * 2 + (b % 2), 0, (b - n / 2) * 1.75)); s.frustumCulled = false; s.receiveShadow = true;
    m.onBeforeCompile = q => { q.uniforms.t = U.time; q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nuniform float t; varying float vF;').replace('#include <project_vertex>', `vec3 o = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz; float w = sin(o.x * .11 + t) * .42 + sin(o.z * .17 - t * 1.3) * .32 + sin((o.x + o.z) * .3 + t * 2.) * .14; w = floor(w * 6.) / 6.; vF = w; transformed.y += w;\n#include <project_vertex>`);
      q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vF;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.75, .95, 1.), smoothstep(.5, .85, vF) * .7); diffuseColor.rgb *= .85 + vF * .3;'); };
    const flat = new THREE.Mesh(new THREE.RingGeometry(66, 1500, 48, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1c7fae, roughness: .25 })), grp = new THREE.Group(); flat.position.y = -.25; grp.add(s, flat); grp.position.y = SEA * H - .3; this.scene.add(grp); return grp;
  }
  makeFar() {                               // stepped far landscape, so mountains show long before you reach them
    const n = 110, st = 22, g = new THREE.PlaneGeometry(1, 1, n, n), m = new THREE.Mesh(g.toNonIndexed(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, flatShading: true })); m.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3), 3)); m.frustumCulled = false; m.userData = { n, st, x: 1e9, z: 1e9 }; this.scene.add(m); return m;
  }
  updateFar(px, pz, near, force) {
    const f = this.far, { n, st } = f.userData, bx = Math.round(px / 88) * 88, bz = Math.round(pz / 88) * 88; if (!this.farJob && !force && bx === f.userData.x && bz === f.userData.z && near === f.userData.r) return;
    let J = this.farJob; if (!J || J.bx !== bx || J.bz !== bz) { J = this.farJob = { bx, bz, i: 0, h: new Float32Array((n + 1) ** 2), t: new Uint8Array((n + 1) ** 2) }; }
    const N = (n + 1) ** 2, t0 = performance.now(); while (J.i < N && (force || performance.now() - t0 < 2.5)) { const a = J.i % (n + 1), b = (J.i / (n + 1)) | 0, x = bx + (a - n / 2) * st, z = bz + (b - n / 2) * st, R = regionAt(x, z); J.h[J.i] = heightAt(x, z, R); J.t[J.i] = R.a.t; J.i++; } if (J.i < N) return;
    const p = f.geometry.attributes.position, c = f.geometry.attributes.color; let i = 0; const put = (a, b, ty) => { const k = b * (n + 1) + a, x = (a - n / 2) * st, z = (b - n / 2) * st, d = Math.hypot(x + bx - px, z + bz - pz), h = J.h[k]; p.setXYZ(i, x, d < near ? -40 : (h - .6) * H, z); const th = THEMES[ty], id = h > 60 && (th.k === 'keep' || th.k === 'frost') ? ID.snow : h <= SEA && th.k !== 'orbit' ? ID.sand : th.top, q = colorOf(id); c.setXYZ(i++, q.r, q.g, q.b); };
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { const ty = J.t[b * (n + 1) + a]; put(a, b, ty); put(a, b + 1, ty); put(a + 1, b, ty); put(a, b + 1, ty); put(a + 1, b + 1, ty); put(a + 1, b, ty); }
    p.needsUpdate = c.needsUpdate = true; f.geometry.computeVertexNormals(); f.position.set(bx, 0, bz); Object.assign(f.userData, { x: bx, z: bz, r: near }); this.farJob = null;
  }
  makeClouds() {
    const L = []; for (let i = 0; i < 26; i++) { const x = hash(i, 1, 5) * 1100 - 550, z = hash(i, 2, 5) * 1100 - 550, y = 165 + hash(i, 3, 5) * 60, w = 4 + Math.floor(hash(i, 4, 5) * 6); for (let a = -w; a <= w; a++) for (let b = -3; b <= 3; b++) { const k = 1 - Math.hypot(a / w, b / 3.4); if (k > 0) { const h = Math.ceil(k * 4 * (.6 + hash(a, b, i) * .7)); L.push([x + a * 6, y + h * 1.5, z + b * 6, h]); } } }
    const s = new THREE.InstancedMesh(new THREE.BoxGeometry(5.9, 3, 5.9), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .6, emissive: 0x8899aa, emissiveIntensity: .25 }), L.length), M = new THREE.Matrix4(); L.forEach((l, i) => s.setMatrixAt(i, M.makeScale(1, l[3], 1).setPosition(l[0], l[1], l[2]))); s.frustumCulled = false; this.scene.add(s); return s;
  }
  post() {
    const o = { type: THREE.HalfFloatType, samples: 4 }; this.rt = new THREE.WebGLRenderTarget(4, 4, { ...o, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }); this.comp = new EffectComposer(this.r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
    this.lens = new ShaderPass({ uniforms: { tDiffuse: { value: null }, src: { value: null }, dep: { value: null }, px: { value: new THREE.Vector2() }, foc: { value: 14 }, amt: { value: 1 }, wet: { value: 0 }, hurt: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D src, dep; uniform vec2 px; uniform float foc, amt, wet, hurt; float lin(float d){ float n = .15, f = 2600.; return n * f / (f - d * (f - n)); }
        float coc(float z){ return clamp(abs(z - foc) / z * (z < foc ? 1.6 : .9) - .28, 0., 1.) * amt * 5.; }
        void main(){ vec2 w = u; if (wet > 0.) w += vec2(sin(u.y * 30. + wet * 2.), cos(u.x * 26. + wet * 2.)) * .0022; float z = lin(texture2D(dep, w).x), c = coc(z); vec3 s = texture2D(src, w).rgb; float k = 1.; if (c > .35) for (int i = 1; i < 19; i++) { float a = float(i) * 2.39996, r = sqrt(float(i) / 18.); vec2 q = w + vec2(cos(a), sin(a)) * r * c * px; float d = lin(texture2D(dep, q).x), g = d < z - 1. ? clamp(coc(d) / c, 0., 1.) : 1.; s += min(texture2D(src, q).rgb, vec3(6.)) * g; k += g; } s /= k;
          float v = length(u - .5); s *= 1. - smoothstep(.42, .95, v) * .55; if (wet > 0.) s = mix(s, s * vec3(.25, .75, .95) + vec3(0., .04, .06), .8); s = mix(s, vec3(.7, .06, .03), hurt * smoothstep(.2, .8, v)); gl_FragColor = vec4(s, 1.); }` });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .28, .5, 1.05); this.comp.addPass(this.lens); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass());
  }
  resize() { const w = innerWidth, h = innerHeight, p = Math.min(devicePixelRatio, 1.5) * this.scale; this.r.setPixelRatio(p); this.r.setSize(w, h, false); this.rt.setSize(w * p | 0, h * p | 0); this.comp.setPixelRatio(p); this.comp.setSize(w, h); this.lens.uniforms.px.value.set(1.6 / w, 1.6 / h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  // day runs 0..1; th = region theme; dark = how far underground (0..1)
  light(day, th, focus, dark, dt) {
    const a = (day - .25) * Math.PI * 2, el = Math.sin(a), d = new THREE.Vector3(Math.cos(a) * .8, el, .42).normalize(), up = smooth(-.08, .25, el), night = 1 - up, moon = d.y < 0; U.night.value = night;
    const L = moon ? d.clone().negate() : d; if (L.y < .18) { L.y = .18; L.normalize(); } const gx = Math.round(focus.x / 2) * 2, gy = Math.round(focus.y / 2) * 2, gz = Math.round(focus.z / 2) * 2; this.sun.target.position.set(gx, gy, gz); this.sun.position.set(gx + L.x * 150, gy + L.y * 150, gz + L.z * 150);
    const warm = 1 - smooth(.1, .5, Math.abs(el)); this.sun.color.setHex(moon ? 0x8fb0ff : 0xfff2df).lerp(new THREE.Color(0xff9a4d), moon ? 0 : warm * .7); this.sun.intensity = (moon ? .55 : 2.75 * smooth(-.04, .2, el)); this.hemi.intensity = lerp(.22, .75, up); this.scene.environmentIntensity = lerp(.16, .42, up);
    const k = 1 - Math.exp(-dt * 1.4), A = this._a ||= new THREE.Color(th.sky[0]), Bq = this._b ||= new THREE.Color(th.sky[1]); A.lerp(new THREE.Color(th.sky[0]), k); Bq.lerp(new THREE.Color(th.sky[1]), k); const s = this.sky.material.uniforms; s.a.value.copy(A).lerp(new THREE.Color(0x050a1c), night * .94); s.b.value.copy(Bq).lerp(new THREE.Color(0xffa35e), warm * .5 * up).lerp(new THREE.Color(0x16233f), night * .92); s.sun.value.copy(d); s.star.value = Math.max(night, th.k === 'orbit' ? 1 : 0);
    const f = this.scene.fog; f.color.copy(s.b.value).lerp(new THREE.Color(0x07080b), dark); f.near = lerp(110, 12, dark); f.far = lerp(1000, 80, dark); this.hemi.intensity *= 1 - dark * .8; this.clouds.material.color.setHex(0xffffff).lerp(new THREE.Color(0x28324a), night); this.clouds.material.emissiveIntensity = .3 * up; this.clouds.visible = th.k !== 'orbit';
    this.clouds.position.set(focus.x * .8 + (U.time.value * 1.4) % 400, 0, focus.z * .8); this.sea.position.x = Math.round(focus.x / 4) * 4; this.sea.position.z = Math.round(focus.z / 7) * 7; return night;
  }
  draw(focus) {
    const l = this.lens.uniforms; l.foc.value = focus; l.amt.value = this.dof; this.r.setRenderTarget(this.rt); this.r.toneMapping = THREE.NoToneMapping; this.r.render(this.scene, this.cam); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.setRenderTarget(null); l.src.value = this.rt.texture; l.dep.value = this.rt.depthTexture; this.comp.render();
  }
}
