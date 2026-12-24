/* Report a problem, for any game.
 *   <script src="https://play.ce-net.com/play-static/assets/report.js" data-game="your-game-id"></script>
 * Options: data-corner="top-right|top-left|bottom-right|bottom-left" (default top-right), data-button="off",
 * data-into="#menu" (puts a plain button inside that element of your page, styled by your own CSS).
 * Open it from your own menu with ceReport(). Attach game state with ceReport.info = () => ({level: 3}).
 * It sends what the player wrote, a picture of the game if the player leaves it in, the page address without its query, screen size, browser and the last errors.
 * A report that cannot be sent is kept on the device and tried again until it arrives. */
(() => {
  const tag = document.currentScript, d = (tag && tag.dataset) || {};
  const api = new URL('/play-api/report', tag ? tag.src : location.href).href;
  const errors = [];
  const note = (m) => { errors.push(String(m).slice(0, 300)); if (errors.length > 8) errors.shift(); };
  addEventListener('error', (e) => note(e.message ? `${e.message} ${(e.filename || '').split('/').pop()}:${e.lineno}` : `failed to load ${(e.target && (e.target.src || e.target.href)) || ''}`), true);
  addEventListener('unhandledrejection', (e) => note(e.reason && e.reason.message || e.reason));
  let host;
  const KEY = 'ce-reports';
  const queue = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const keep = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q)); return true; } catch { try { localStorage.setItem(KEY, JSON.stringify(q.map((r) => ({ ...r, shot: '' })))); return true; } catch { return false; } } };
  let busy = false, wait = 4000;
  async function flush() {
    if (busy) return; busy = true;
    try {
      for (const row of queue()) {
        const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(row) });
        if (!res.ok && res.status !== 400) throw new Error('later');
        keep(queue().filter((r) => r.id !== row.id));
      }
      wait = 4000;
    } catch { setTimeout(flush, wait); wait = Math.min(wait * 2, 120000); }
    busy = false;
  }
  addEventListener('online', flush); if (queue().length) setTimeout(flush, 3000);
  const shrink = (src, w, h) => { const k = Math.min(1, 1280 / Math.max(w, h)), c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const x = c.getContext('2d'); x.drawImage(src, 0, 0, c.width, c.height); return [c, x]; };
  // The biggest canvas on the page. WebGL canvases can only be read in the frame that drew them, so an empty one is left out.
  const snap = () => new Promise((done) => {
    const cv = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!cv || cv.width < 200) return done('');
    let n = 0; const next = () => requestAnimationFrame(() => { try { const [c, x] = shrink(cv, cv.width, cv.height), px = x.getImageData(0, 0, c.width, c.height).data; const first = px[0] + px[1] + px[2]; let same = true; for (let i = 0; i < px.length && same; i += 4 * 997) same = px[i + 3] < 9 || Math.abs(px[i] + px[i + 1] + px[i + 2] - first) < 6; if (!same) return done(c.toDataURL('image/jpeg', .7)); } catch { return done(''); } if (++n < 6) next(); else done(''); });
    setTimeout(() => done(''), 600); next();
  });
  async function open(game, title) {
    let shot = await snap();
    if (host) host.remove();
    if (document.pointerLockElement) document.exitPointerLock();
    host = document.createElement('div'); const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      dialog{all:revert;box-sizing:border-box;width:min(460px,100vw - 24px);border:0;border-radius:10px;padding:22px;background:#30254a;color:#fbf6ec;font:16px/1.5 Hanken,system-ui,sans-serif;user-select:text;-webkit-user-select:text}
      dialog::backdrop{background:rgba(16,10,28,.78)} h2{margin:0 0 4px;font-size:22px;line-height:1.2} p{margin:0 0 14px;color:#c9bfdc}
      textarea{box-sizing:border-box;width:100%;min-height:120px;padding:12px;border-radius:8px;border:2px solid #4b3d6c;background:#1a1329;color:inherit;font:inherit}
      div{display:flex;gap:10px;margin-top:14px} button{min-height:46px;padding:9px 18px;border-radius:8px;border:2px solid #4b3d6c;background:none;color:inherit;font:inherit;font-weight:650;cursor:pointer}
      button.go{background:#ffcb45;border-color:#ffcb45;color:#2a1c00} :focus-visible{outline:3px solid #ffcb45;outline-offset:2px} .bad{color:#ff8f73} figure{margin:0 0 12px} figure[hidden],label[hidden]{display:none} img{display:block;max-width:100%;max-height:26vh;border-radius:6px;margin-bottom:8px} label{display:block;padding:10px 0;color:#ffcb45;text-decoration:underline;text-underline-offset:3px;cursor:pointer} input{position:absolute;opacity:0;width:1px;height:1px} label:focus-within{outline:3px solid #ffcb45}
      </style><dialog aria-labelledby="t"><form method="dialog"><h2 id="t"></h2><p id="s">What went wrong, or what should be better? Your screen size, browser and recent errors are sent along.</p>
      <figure hidden><img alt="Picture that will be sent"><button type="button" id="r">Remove picture</button></figure>
      <textarea maxlength="2000" aria-label="Your report" placeholder="For example: I fell through the floor by the second slide"></textarea>
      <label id="a">Add a picture<input type="file" accept="image/*"></label>
      <div><button class="go" type="submit">Send report</button><button type="button" id="c">Cancel</button></div></form></dialog>`;
    document.body.append(host);
    const $ = (s) => root.querySelector(s), dlg = $('dialog'), box = $('textarea');
    $('h2').textContent = title ? `Report a problem with ${title}` : 'Report a problem';
    for (const t of ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'touchstart', 'touchmove', 'touchend', 'wheel', 'click']) host.addEventListener(t, (e) => e.stopPropagation());
    $('#c').onclick = () => dlg.close(); dlg.onclose = () => { host && host.remove(); host = null; };
    const show = () => { $('figure').hidden = !shot; $('#a').hidden = !!shot; if (shot) $('img').src = shot; };
    show(); $('#r').onclick = () => { shot = ''; show(); };
    $('input').onchange = async (e) => { try { const b = await createImageBitmap(e.target.files[0]); shot = shrink(b, b.width, b.height)[0].toDataURL('image/jpeg', .7); show(); } catch { $('#s').textContent = 'That picture could not be opened. Pick another one.'; } };
    $('form').onsubmit = async (e) => {
      e.preventDefault(); const text = box.value.trim(); if (!text) { box.focus(); return; }
      let info = null; try { info = api_.info ? api_.info() : null; } catch {}
      const id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      const saved = keep([...queue(), { id, game: game || d.game || location.hostname, text, page: location.origin + location.pathname, screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, touch: matchMedia('(pointer:coarse)').matches, agent: navigator.userAgent, version: d.version || '', errors, info, shot }]);
      if (!saved) { $('#s').className = 'bad'; $('#s').textContent = 'This browser does not allow saving, so the report was not sent. Your text is still here.'; return; }
      const go = $('.go'); go.disabled = true; go.textContent = 'Sending'; await flush();
      const sent = !queue().some((r) => r.id === id);
      $('#s').textContent = sent ? 'Report sent. Thank you.' : 'No connection right now. The report is saved on this device and is sent as soon as it can be.';
      box.remove(); go.remove(); $('figure').remove(); $('#a').remove(); $('#c').textContent = 'Close';
    };
    dlg.showModal(); box.focus();
  }
  const api_ = window.ceReport = (game, title) => open(typeof game === 'string' ? game : '', title);
  if (d.button === 'off') return;
  const add = () => {
    if (d.into) { const at = document.querySelector(d.into); if (at) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Report a problem'; b.className = d.class || ''; b.onclick = (e) => { e.stopPropagation(); open(); }; at.append(b); return; } }
    const c = (d.corner || 'top-right').split('-'), b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Report'; b.setAttribute('aria-label', 'Report a problem');
    b.style.cssText = `position:fixed;${c[0]}:calc(8px + env(safe-area-inset-${c[0]}));${c[1]}:calc(8px + env(safe-area-inset-${c[1]}));z-index:2147483000;min-height:36px;padding:6px 12px;border:0;border-radius:8px;background:rgba(26,19,41,.72);color:#fbf6ec;font:600 13px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation`;
    for (const t of ['pointerdown', 'mousedown', 'touchstart']) b.addEventListener(t, (e) => e.stopPropagation());
    b.onclick = (e) => { e.stopPropagation(); open(); b.blur(); }; document.body.append(b);
  };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add();
})();
