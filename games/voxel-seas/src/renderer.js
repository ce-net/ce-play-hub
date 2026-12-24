// STUB renderer: plain Three.js (WebGL2) lit meshes. Real RT lighting comes later; keep the public API.
import * as THREE from 'three';
import { VOX, SEA_LEVEL, FAR_DIST } from './config.js';

export const WAVE_GLSL = `// keep in sync with config.js waveHeight (stub: unused)`;

function geom(m, withAlphaAO = true) {
  const g = new THREE.BufferGeometry();
  const n = m.position.length / 3, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = m.color[i * 4 + 3] / 255;
    col[i * 3] = Math.pow(m.color[i * 4] / 255, 2.2) * a; col[i * 3 + 1] = Math.pow(m.color[i * 4 + 1] / 255, 2.2) * a; col[i * 3 + 2] = Math.pow(m.color[i * 4 + 2] / 255, 2.2) * a;
  }
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(m.normal), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
}

export class VoxelRenderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas; this.opts = opts;
    this.chunks = new Map(); this.far = new Map();
    this._stats = { fps: 0, drawCalls: 0, triangles: 0, resolutionScale: 1, rt: false };
    this._frames = 0; this._acc = 0;
  }
  async init() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7ec8e8);
    this.scene.fog = new THREE.Fog(0x9bd3ea, 200, FAR_DIST);
    this.sun = new THREE.DirectionalLight(0xfff2d8, 2.2); this.sun.position.set(0.4, 1, 0.3); this.scene.add(this.sun);
    this.scene.add(new THREE.HemisphereLight(0xbfe4ff, 0x405030, 1.2));
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, FAR_DIST * 1.5);
    this.matSolid = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.matWater = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.75 });
    this.matGlass = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.4 });
    this.root = new THREE.Group(); this.root.scale.setScalar(VOX); this.scene.add(this.root);
    this.shipGroup = new THREE.Group(); this.scene.add(this.shipGroup);
    this.resize(this.canvas.clientWidth || 960, this.canvas.clientHeight || 540);
  }
  _build(mesh, scale) {
    const grp = new THREE.Group();
    for (const [k, mat] of [['opaque', this.matSolid], ['water', this.matWater], ['transparent', this.matGlass]]) {
      const m = mesh[k]; if (!m || !m.index.length) continue;
      grp.add(new THREE.Mesh(geom(m), mat));
    }
    return grp;
  }
  _dispose(g) { g.traverse((o) => o.geometry && o.geometry.dispose()); }
  addChunk(key, mesh) {
    this.removeChunk(key);
    const g = this._build(mesh);
    g.position.set(mesh.cx * 32, mesh.cy * 32, mesh.cz * 32);
    this.root.add(g); this.chunks.set(key, g);
  }
  removeChunk(key) { const g = this.chunks.get(key); if (g) { this.root.remove(g); this._dispose(g); this.chunks.delete(key); } }
  addFar(key, mesh) {
    this.removeFar(key);
    const g = new THREE.Group(); g.add(new THREE.Mesh(geom({ ...mesh, normal: new Int8Array(mesh.position.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)) }), this.matSolid));
    g.position.y = -0.5; this.root.add(g); this.far.set(key, g);
  }
  removeFar(key) { const g = this.far.get(key); if (g) { this.root.remove(g); this._dispose(g); this.far.delete(key); } }
  setShip(meshData, pivot) {
    this.shipGroup.clear();
    const inner = this._build(meshData); inner.scale.setScalar(VOX);
    inner.position.set(-pivot[0] * VOX, -pivot[1] * VOX, -pivot[2] * VOX);
    this.shipGroup.add(inner);
  }
  setShipTransform(p, q) { this.shipGroup.position.set(p[0], p[1], p[2]); this.shipGroup.quaternion.set(q[0], q[1], q[2], q[3]); }
  setOccupancy(update) { /* stub: occupancy volume arrives with the RT renderer */ }
  resize(w, h) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  render(dt, state) {
    const c = state.camera;
    this.camera.position.set(...c.position); this.camera.quaternion.set(...c.quaternion);
    if (this.camera.fov !== c.fov) { this.camera.fov = c.fov; this.camera.updateProjectionMatrix(); }
    const a = state.timeOfDay * Math.PI * 2;
    this.sun.position.set(Math.cos(a), Math.sin(a), 0.3);
    this.renderer.render(this.scene, this.camera);
    this._frames++; this._acc += dt;
    if (this._acc >= 0.5) { this._stats.fps = this._frames / this._acc; this._frames = 0; this._acc = 0; }
    const i = this.renderer.info.render; this._stats.drawCalls = i.calls; this._stats.triangles = i.triangles;
  }
  stats() { return this._stats; }
}
