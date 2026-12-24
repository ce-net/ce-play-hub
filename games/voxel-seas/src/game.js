// Boot, main loop, test hooks.
import * as THREE from 'three';
import { VOX, SEA_LEVEL, SEED } from './config.js';
import { VoxelRenderer } from './renderer.js';
import { ChunkManager } from './chunks.js';
import { Controls } from './controls.js';
import { Hud } from './hud.js';
import { createGenerator } from './worldgen.js';
import { buildShip } from './ship.js';
import { meshVolume } from './mesher.js';

const SHOTS = { // pos metres, yaw, pitch
  world: [[-10, 16, 18], -0.2, -0.2], ship: [[-9, 14.5, 9], -0.6, -0.15], island: [[0, 14, 30], 0, -0.1],
  water: [[0, 12.8, 0], 0, -0.05], sky: [[0, 13, 0], 0, 0.5], deck: [[-1.2, 13.4, 0], 1.57, -0.2],
};

export async function startGame(canvas, root) {
  const q = new URLSearchParams(location.search);
  const T = window.__voxelseas = { errors: [], ready: false, stats: {}, setCamera: null, step: null };
  addEventListener('error', (e) => T.errors.push(String(e.message)));
  addEventListener('unhandledrejection', (e) => T.errors.push('rejection: ' + (e.reason && e.reason.message || e.reason)));
  const loading = document.getElementById('loading'), msg = (s) => { if (loading) loading.querySelector('p').textContent = s; };

  // A phone has no mouse to lock and a fraction of the fill rate, so it gets its own controls and a smaller world.
  const TOUCH = q.get('touch') === '1' ? true : q.get('touch') === '0' ? false
    : (matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints | 0) > 0);
  T.touch = TOUCH;
  if (TOUCH) { // nothing on the page may scroll, zoom, select or pop a callout while you are flying
    document.body.classList.add('touch');
    for (const t of ['gesturestart', 'gesturechange', 'gestureend']) addEventListener(t, (e) => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault());
  }
  const help = document.getElementById('boot-help');
  if (help) help.textContent = TOUCH
    ? 'Left thumb stick to fly. Drag anywhere else to look around. Up, Down and Fast are the buttons on the right.'
    : 'Click the game to capture the mouse. WASD move, Space and C up and down, Shift fast.';

  const fixed = q.get('w') || q.get('h');
  const scale = +q.get('rs') || (TOUCH ? 0.6 : 1); // render below CSS resolution on a phone
  const size = () => (fixed ? [+q.get('w') || innerWidth, +q.get('h') || innerHeight]
    : [Math.max(1, Math.round(innerWidth * scale)), Math.max(1, Math.round(innerHeight * scale))]);
  let [W, H] = size();
  canvas.width = W; canvas.height = H; canvas.style.width = '100%'; canvas.style.height = '100%';
  const seed = +q.get('seed') || SEED, shot = q.get('shot');
  const quality = q.get('quality') || 'auto';

  msg('Starting renderer');
  const renderer = new VoxelRenderer(canvas, { quality });
  await renderer.init();
  renderer.resize(W, H);
  if (!fixed) {
    const onResize = () => { [W, H] = size(); canvas.width = W; canvas.height = H; renderer.resize(W, H); };
    addEventListener('resize', onResize);
    addEventListener('orientationchange', () => { onResize(); setTimeout(onResize, 250); });
  }

  msg('Building ship');
  const gen = createGenerator(seed), ship = buildShip();
  const sm = meshVolume(ship.data, ship.size[0], ship.size[1], ship.size[2], null);
  renderer.setShip(sm, ship.pivot);
  const shipPos = [gen.spawn.x * VOX, SEA_LEVEL * VOX, gen.spawn.z * VOX];
  renderer.setShipTransform(shipPos, [0, 0, 0, 1]);

  const chunks = new ChunkManager(renderer, seed, TOUCH ? 2 : Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)));
  if (q.get('vd')) chunks.viewDist = +q.get('vd'); else if (shot) chunks.viewDist = 3; else if (TOUCH) chunks.viewDist = 7;
  chunks.farDist = shot ? 300 : TOUCH ? 600 : chunks.farDist;

  // Start looking at the ship: the open sea on its own is an empty screen.
  const off = [-6, 3.5, 6], look = [shipPos[0], shipPos[1] + 1.8, shipPos[2]];
  const start = [shipPos[0] + off[0], shipPos[1] + off[1], shipPos[2] + off[2]];
  const dx = look[0] - start[0], dy = look[1] - start[1], dz = look[2] - start[2];
  const game = { player: { pos: start, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }, timeOfDay: 0.3, chunks, renderer, ship };
  const intro = document.createElement('div');
  intro.id = 'intro';
  intro.textContent = TOUCH
    ? 'Left thumb stick to fly · drag to look around · Up, Down and Fast on the right'
    : 'Click to capture the mouse · WASD to fly · Space and C for up and down · Shift for fast';
  const dropIntro = () => { intro.classList.add('gone'); setTimeout(() => intro.remove(), 900); };
  const controls = new Controls(canvas, game, { touch: TOUCH, root, onInput: dropIntro }), hud = new Hud(root, { short: TOUCH });
  T.game = game; T.controls = controls;
  T.setCamera = (pos, yp) => { game.player.pos = [...pos]; if (yp) { game.player.yaw = yp[0]; game.player.pitch = yp[1]; } };
  if (shot && SHOTS[shot]) T.setCamera(SHOTS[shot][0], [SHOTS[shot][1], SHOTS[shot][2]]);

  const e = new THREE.Euler(), qt = new THREE.Quaternion();
  let time = 0;
  const frame = (dt) => {
    time += dt;
    controls.update(dt);
    chunks.update(game.player.pos);
    e.set(game.player.pitch, game.player.yaw, 0, 'YXZ'); qt.setFromEuler(e);
    renderer.render(dt, { camera: { position: game.player.pos, quaternion: [qt.x, qt.y, qt.z, qt.w], fov: 70 }, time, timeOfDay: game.timeOfDay, quality });
    T.stats = { ...renderer.stats(), ...chunks.stats() };
    hud.update(T.stats, game);
  };
  T.step = (n = 1) => { for (let i = 0; i < n; i++) frame(1 / 60); };

  msg('Streaming world');
  if (shot) {
    const t0 = performance.now();
    await new Promise((res) => {
      const tick = () => {
        T.step(1);
        const s = chunks.stats();
        if ((s.chunks > 50 && s.queued === 0 && chunks.farPending.size === 0) || performance.now() - t0 > 90000) res();
        else setTimeout(tick, 30);
      };
      tick();
    });
    T.step(3);
    if (loading) loading.style.display = 'none';
    T.ready = true;
    return T;
  }
  if (loading) loading.style.display = 'none';
  root.append(intro); setTimeout(dropIntro, 9000);
  T.ready = true;
  let last = performance.now();
  const loop = (now) => { frame(Math.min(0.1, (now - last) / 1000)); last = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  return T;
}
