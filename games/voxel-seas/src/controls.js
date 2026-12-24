// Flying. Desktop: pointer-lock look + WASD / Space / C / Shift.
// Touch: a thumb stick on the left, a drag anywhere else to look, and Up / Down / Fast buttons.
// Every finger is tracked by its own pointerId, and pointercancel / blur always lets go of everything.

const STICK_R = 54; // px the knob may travel from its base

export class Controls {
  constructor(canvas, game, opts = {}) {
    this.canvas = canvas; this.game = game; this.keys = new Set();
    this.touch = !!opts.touch;
    this.move = { f: 0, r: 0 };   // -1..1, from the stick
    this.lift = 0;                // +1 up, -1 down, from the buttons
    this.fast = false;            // Fast is a toggle on touch, held Shift on a desktop
    this.onInput = opts.onInput || null;
    this._look = null;            // { id, x, y }
    this._stick = null;           // { id, bx, by }
    this._held = new Map();       // pointerId -> button element

    addEventListener('keydown', (e) => { this.keys.add(e.code); this._touched(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });

    if (this.touch) this._buildUi(opts.root || document.body);
    else {
      addEventListener('mousemove', (e) => {
        if (document.pointerLockElement !== canvas) return;
        const p = game.player; p.yaw -= e.movementX * 0.0022;
        p.pitch = Math.max(-1.55, Math.min(1.55, p.pitch - e.movementY * 0.0022));
      });
      canvas.addEventListener('click', () => { this._touched(); try { canvas.requestPointerLock(); } catch (e) {} });
    }
  }

  _touched() { if (this.onInput) { this.onInput(); this.onInput = null; } }

  /** Drop every held finger and key. Called on pointercancel, blur and tab switches so nothing sticks. */
  release() {
    this.keys.clear(); this.move.f = 0; this.move.r = 0; this.lift = 0;
    this._look = null; this._stick = null;
    for (const b of this._held.values()) b.classList.remove('on');
    this._held.clear();
    if (this._knob) this._knob.style.transform = 'translate(-50%,-50%)';
    if (this._base) this._base.classList.remove('live');
  }

  _buildUi(root) {
    const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; return e; };
    const ui = this._ui = el('div', 'tui');
    const zone = el('div', 'tui-stickzone');
    const base = this._base = el('div', 'tui-base');
    const knob = this._knob = el('div', 'tui-knob');
    base.append(knob); zone.append(base); ui.append(zone);

    const pad = el('div', 'tui-pad');
    const up = el('button', 'tui-btn', '<span>▲</span>Up');
    const down = el('button', 'tui-btn', '<span>▼</span>Down');
    const fast = this._fastBtn = el('button', 'tui-btn tui-fast', '<span>»</span>Fast');
    pad.append(up, down, fast); ui.append(pad);
    root.append(ui);

    const hold = (btn, on, off) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); this._touched();
        this._held.set(e.pointerId, btn); btn.classList.add('on');
        try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        on();
      });
      const end = (e) => {
        if (!this._held.has(e.pointerId)) return;
        this._held.delete(e.pointerId); btn.classList.remove('on'); off();
      };
      btn.addEventListener('pointerup', end); btn.addEventListener('pointercancel', end);
      btn.addEventListener('lostpointercapture', end);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold(up, () => { this.lift = 1; }, () => { if (this.lift === 1) this.lift = 0; });
    hold(down, () => { this.lift = -1; }, () => { if (this.lift === -1) this.lift = 0; });
    fast.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); this._touched();
      this.fast = !this.fast; fast.classList.toggle('on', this.fast);
    });
    fast.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---- thumb stick: the base jumps to wherever the thumb lands inside the zone
    const rest = () => { base.style.left = ''; base.style.top = ''; base.classList.remove('live'); };
    zone.addEventListener('pointerdown', (e) => {
      if (this._stick) return;
      e.preventDefault(); this._touched();
      const r = zone.getBoundingClientRect();
      const bx = Math.min(Math.max(e.clientX, r.left + STICK_R + 6), r.right - STICK_R - 6);
      const by = Math.min(Math.max(e.clientY, r.top + STICK_R + 6), r.bottom - STICK_R - 6);
      base.style.left = (bx - r.left) + 'px'; base.style.top = (by - r.top) + 'px';
      base.classList.add('live');
      this._stick = { id: e.pointerId, bx, by };
      try { zone.setPointerCapture(e.pointerId); } catch (_) {}
    });
    zone.addEventListener('pointermove', (e) => {
      const s = this._stick; if (!s || s.id !== e.pointerId) return;
      e.preventDefault();
      let dx = e.clientX - s.bx, dy = e.clientY - s.by;
      const l = Math.hypot(dx, dy);
      if (l > STICK_R) { dx *= STICK_R / l; dy *= STICK_R / l; }
      knob.style.transform = `translate(${dx}px,${dy}px) translate(-50%,-50%)`;
      this.move.r = dx / STICK_R; this.move.f = -dy / STICK_R;
    });
    const stickEnd = (e) => {
      const s = this._stick; if (!s || s.id !== e.pointerId) return;
      this._stick = null; this.move.f = 0; this.move.r = 0;
      knob.style.transform = 'translate(-50%,-50%)'; rest();
    };
    zone.addEventListener('pointerup', stickEnd);
    zone.addEventListener('pointercancel', stickEnd);
    zone.addEventListener('lostpointercapture', stickEnd);

    // ---- look: a drag anywhere the stick and the buttons are not
    const look = (e) => {
      if (this._look) return;
      this._touched();
      this._look = { id: e.pointerId, x: e.clientX, y: e.clientY };
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
    };
    this.canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); look(e); });
    this.canvas.addEventListener('pointermove', (e) => {
      const L = this._look; if (!L || L.id !== e.pointerId) return;
      e.preventDefault();
      const p = this.game.player;
      p.yaw -= (e.clientX - L.x) * 0.004;
      p.pitch = Math.max(-1.5, Math.min(1.5, p.pitch - (e.clientY - L.y) * 0.004));
      L.x = e.clientX; L.y = e.clientY;
    });
    const lookEnd = (e) => { if (this._look && this._look.id === e.pointerId) this._look = null; };
    this.canvas.addEventListener('pointerup', lookEnd);
    this.canvas.addEventListener('pointercancel', lookEnd);
    this.canvas.addEventListener('lostpointercapture', lookEnd);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  update(dt) {
    const p = this.game.player, k = this.keys;
    const fast = this.fast || k.has('ShiftLeft') || k.has('ShiftRight');
    const sp = (fast ? 18 : 6) * dt;
    let f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    let r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    f += this.move.f; r += this.move.r;
    const l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; }
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    p.pos[0] += (-sy * f + cy * r) * sp; p.pos[2] += (-cy * f - sy * r) * sp;
    p.pos[1] += ((k.has('Space') ? 1 : 0) - (k.has('KeyC') ? 1 : 0) + this.lift) * sp;
  }
}
