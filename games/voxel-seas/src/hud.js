// Minimal HUD: crosshair + stats line.
export class Hud {
  constructor(root) {
    this.el = document.createElement('div'); this.el.id = 'hud-stats';
    const ch = document.createElement('div'); ch.id = 'crosshair';
    root.append(ch, this.el);
  }
  update(s, g) {
    this.el.textContent = `${s.fps.toFixed(0)} fps | chunks ${s.chunks} | q ${s.queued} | ${s.triangles} tris | scale ${s.resolutionScale}`;
  }
}
