// Minimal HUD: crosshair + stats line. The phone gets the short line, so it fits one row at 375 px.
export class Hud {
  constructor(root, opts = {}) {
    this.short = !!opts.short;
    this.el = document.createElement('div'); this.el.id = 'hud-stats';
    const ch = document.createElement('div'); ch.id = 'crosshair';
    root.append(ch, this.el);
  }
  update(s, g) {
    this.el.textContent = this.short
      ? `${s.fps.toFixed(0)} fps · ${s.chunks} chunks`
      : `${s.fps.toFixed(0)} fps | chunks ${s.chunks} | q ${s.queued} | ${s.triangles} tris | scale ${s.resolutionScale}`;
  }
}
