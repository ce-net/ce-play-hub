'use strict';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const url = (u) => { u = String(u || ''); return /^(https:\/\/|\/(?!\/))/.test(u) ? esc(u) : '#'; };
const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const small = (s) => /^\/play-static\/screenshots\/.*\d\.webp$/.test(s) ? s.replace('.webp', '-s.webp') : s;
const KINDS = { all: 'All', apps: 'Apps', adventure: 'Adventure', action: 'Action', strategy: 'Strategy', racing: 'Racing', sandbox: 'Sandbox and sim', puzzle: 'Puzzle', music: 'Music and audio' };
const OLD = { '3d_game': 'adventure', sandbox_sim: 'sandbox', simulation: 'sandbox', survival: 'adventure', platformer: 'action', music_audio: 'music' };
const RUNS = { browser: 'Browser', phone: 'Phone', windows: 'Windows', mac: 'Mac', linux: 'Linux', android: 'Android' };
const STORES = { steam: 'Steam', itch: 'itch.io', epic: 'Epic Games', gog: 'GOG', web: 'Web', federated: 'Federated .cell/' };
const onPhone = matchMedia('(pointer:coarse) and (max-width:900px)').matches;

let games = [], songs = [], view = 'market', kitFor = 'emberwild';
const f = { multiplayer: false, kind: 'all', on: 'all', q: '', tag: '', sort: 'featured' };
const kind = (g) => OLD[g.category] || g.category;
const runs = (g) => g.runs_on || ['browser'];
const web = (g) => runs(g).includes('browser');
const where = (g) => runs(g).map((r, i) => i && r === 'phone' ? 'phone' : RUNS[r] || r).join(', ').replace(/, ([^,]*)$/, ' and $1');
const action = (g) => !web(g) ? 'Download' : g.type === 'app' ? 'Open' : 'Play';
const inKind = (g, k) => k === 'apps' ? g.type === 'app' : k === 'all' || kind(g) === k;
const go = (g) => `<a class="btn go" href="${url(String(g.play_url).replace('https://play.ce-net.com/play-static/', '/play-static/'))}"${web(g) ? '' : ' target="_blank" rel="noopener"'} aria-label="${action(g)} ${esc(g.title)}">${action(g)}</a>`;

function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); }
async function copy(text, what) { try { await navigator.clipboard.writeText(text); toast(`Copied ${what}`); } catch { toast('Your browser blocked copying. Select the text instead.'); } }
async function save(res, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

/* games */
function versionLabel(g) {
  return typeof g.version === 'string' && /^[a-z0-9][a-z0-9.+_-]{0,47}$/i.test(g.version)
    ? 'v' + g.version.replace(/^v(?=\d)/i, '') : '';
}
function gameCeUri(g) {
  if (typeof g.ce_uri === 'string' && g.ce_uri.startsWith('ce://')) return g.ce_uri;
  if (g.id === 'the-dungeon') return 'ce://dungeon';
  if (g.id === 'harmony') return 'ce://harmony';
  if (g.id === 'vitruvian') return 'ce://vitruvian';
  return 'ce://games/' + String(g.id || 'game');
}
function matches() {
  const words = f.q.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  return games.filter((g) => inKind(g, f.kind)
    && (!f.multiplayer || g.friends === true)
    && (f.on === 'all' || (f.on.startsWith('store:') ? g.kit !== false && (g.publishers || []).includes(f.on.slice(6)) : runs(g).includes(f.on)))
    && (!f.tag || (g.tags || []).includes(f.tag))
    && words.every((word) => `${g.id} ${g.type === 'app' ? 'apps' : 'games'} ${g.title} ${g.tagline} ${g.description} ${g.author} ${(g.tags || []).join(' ')} ${KINDS[kind(g)]}`.toLowerCase().includes(word)))
    .map((g, i) => [g, i]).sort(([a, i], [b, j]) => f.sort === 'az' ? a.title.localeCompare(b.title)
      : onPhone ? runs(b).includes('phone') - runs(a).includes('phone') || i - j : i - j).map(([g]) => g);
}
function card(g) {
  const s = (g.screenshots || [])[g.cover || 0];
  const ver = versionLabel(g);
  const ceUri = gameCeUri(g);
  const verified = g.trust_verified !== false && !g.community;
  return `<article class="game"><button class="pic" data-open="${esc(g.id)}" aria-label="About ${esc(g.title)}">${s ? `<img src="${url(small(s))}" srcset="${url(small(s))} 640w, ${url(s)} 1280w" sizes="(max-width:760px) 100vw, (max-width:900px) 50vw, 40vw" alt="" loading="lazy">` : `<span class="noshot">${esc(g.title)}</span>`}</button>
    <div class="row"><div><h3><button data-open="${esc(g.id)}">${esc(g.title)}</button></h3><p>${esc(g.tagline)}</p><p class="where">${esc(where(g))}${g.friends ? ' · Multiplayer' : ''}${ver ? ' · '+esc(ver) : ''}</p><div class="mbadges">${ver ? `<span class="mbadge ver">${esc(ver)}</span>` : ''}${verified ? '<span class="mbadge verified">Verified on ce://market</span>' : ''}<span class="mbadge ceuri">${esc(ceUri)}</span>${g.github_url ? `<a class="mbadge" href="${url(g.github_url)}" target="_blank" rel="noopener">Git Repo</a>` : ''}<span class="mbadge mcp">Agent MCP</span></div></div>${go(g)}</div></article>`;
}
function list() {
  const m = matches(), all = f.kind === 'all' && f.on === 'all' && !f.q && !f.tag && !f.multiplayer;
  $('#count').textContent = `${all ? games.length : m.length + " / " + games.length}`;
  $('#games').innerHTML = m.map(card).join('');
  $('#none').hidden = m.length > 0;
  $('#tag').hidden = !f.tag; $('#tag').textContent = `Tagged ${f.tag}. Clear`;
  $$('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.kind === f.kind));
}
let featuredId = 'emberwild';
function spotlight() {
  const picks = ['emberwild', 'spacegame', 'everbrick', 'the-dungeon'].map(id => games.find(g => g.id === id)).filter(Boolean);
  if (!picks.length) picks.push(games[0]);
  const art = g => g.screenshots?.[g.id === 'emberwild' ? 2 : 0] || g.screenshots?.[0];
  const render = g => {
    featuredId = g.id;
    $('#spot').innerHTML = `${art(g) ? `<img class="scene" src="${url(art(g))}" alt="" fetchpriority="high">` : ''}
      <div class="lead-in">
        <div class="eyebrow"><i></i>Featured game</div>
        <h1>${esc(g.title)}</h1>
        <div class="meta">${esc(KINDS[kind(g)] || kind(g))} <b>✦</b> ${esc(where(g))}${g.friends ? ' <b>✦</b> Multiplayer' : ''}</div>
        <p>${esc(g.tagline)}</p>
        <div class="btns">${go(g)}${g.id === 'emberwild' ? '<a class="btn" href="https://play.ce-net.com/emberwild/?potato=1&amp;fps=120">⚡ 120 FPS Turbo</a><a class="btn" href="https://play.ce-net.com/emberwild/dist/lite.html">📱 2009 iPad Lite</a>' : ''}<button class="btn" data-open="${esc(g.id)}">Game details</button></div>
      </div>`;
    $$('[data-feature]').forEach(b => b.setAttribute('aria-pressed', b.dataset.feature === g.id));
  };
  $('.reel').innerHTML = picks.map(g => `<button data-feature="${esc(g.id)}" aria-label="Feature ${esc(g.title)}">${art(g) ? `<img src="${url(small(art(g)))}" alt="">` : esc(g.title)}</button>`).join('');
  $$('[data-feature]').forEach((b,i) => b.onclick = () => render(picks[i]));
  render(picks.find(g => g.id === featuredId) || picks[0]);
}
// The independent project directory never enters launch, export or publishing flows.
let directory;
function browse(rows) {
  const panel = $('#directory');
  if (!panel) return;
  const curated = (snapshot?.catalog || games).filter(g => !g.community && g.type !== 'app' && g.github_url).map(g =>
    [g.title, 'Curated', g.license || 'See project', g.github_url,
      runs(g).map(k => ({browser:'Web',mac:'macOS'}[k] || RUNS[k] || k)).join(', '), KINDS[kind(g)] || '', '', '', g.id]);
  rows = rows.concat(curated);
  const count = rows.length.toLocaleString('en-US');
  const select = (name, values) => `<select aria-label="${name}"><option value="">All ${name}</option>${values.map(v => `<option>${esc(v)}</option>`).join('')}</select>`;
  panel.innerHTML = `<div class="find-top"><h2>Game market <span>${count}</span></h2>
    <a href="#shelf" id="skip-market">Jump to games and apps ↓</a></div>
    <p>Explore open-source projects. Some are unfinished or need original game files. Check each project’s code and asset licences before use.</p>
    <div class="filters"><input type="search" aria-label="Search projects" placeholder="Search by game, genre or licence">
    ${select('platforms', ['Windows','Linux','macOS','Android','iOS','Web'])}
    ${select('licences', [...new Set(rows.map(r => r[2]))].sort())}
    ${select('catalogs', [...new Set(rows.map(r => r[1]))].sort())}</div>
    <div class="pages"><span role="status"></span><button class="btn" disabled>Previous</button><button class="btn">Next</button></div>
    <div class="projects"></div>
    <details><summary>Sources and licensing</summary>Filtered, normalized and deduplicated data from
    <a href="https://github.com/Trilarion/opensourcegames">OSGL</a>,
    <a href="https://f-droid.org/">F-Droid</a>,
    <a href="https://flathub.org/">Flathub</a> and
    <a href="https://github.com/opengaming/osgameclones">OSGameClones</a>
    © 2011–2016 Vsevolod Solovyov, Alexander Solovyov and other contributors
    (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). Licences are reported by the catalogs. Availability may change.</details>`;
  $('#skip-market').onclick = e => { e.preventDefault(); $('#shelf').scrollIntoView(); };
  const [query, platform, licence, provider] = $$('.filters input,.filters select', panel);
  const [prev, next] = $$('.pages button', panel);
  const index = rows.map(row => row.join(' ').toLowerCase());
  let start = 0;
  const size = 8;
  function refresh() {
    const words = query.value.toLowerCase().trim().split(/\s+/);
    const found = rows.filter((row, i) => (!provider.value || provider.value === row[1])
      && (!licence.value || licence.value === row[2])
      && (!platform.value || row[4].split(', ').includes(platform.value))
      && words.every(w => index[i].includes(w)));
    const link = (href, label) => `<a href="${url(href)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
    $('.projects', panel).innerHTML = found.slice(start, start + size).map(([title, catalog, lic, href, platforms, genre, status, install, id]) =>
      `<article><div><small>${esc(catalog)} · ${esc(lic)}</small><h3>${esc(title)}</h3>
      <p>${esc([genre, platforms === 'None' ? '' : platforms, status].filter(Boolean).join(' · '))}</p></div>
      <div>${link(href, catalog === 'Flathub' ? 'Get on Flathub' : 'Source')}${id ? `<button class="link" data-open="${esc(id)}">Details</button>` : ''}${install ? link(install, 'Install') : ''}</div></article>`).join('');
    $('.pages span', panel).textContent = found.length ? `${start + 1}–${Math.min(start + size, found.length)} of ${found.length.toLocaleString('en-US')}` : 'No matches. Try fewer filters.';
    prev.disabled = start === 0;
    next.disabled = start + size >= found.length;
  }
  prev.onclick = () => { start -= size; refresh(); };
  next.onclick = () => { start += size; refresh(); };
  $('.filters', panel).oninput = () => { start = 0; refresh(); };
  refresh();
}
function loadDirectory() {
  directory ??= fetch($('[data-directory]').dataset.directory, {signal: globalThis.AbortSignal?.timeout?.(12000)})
    .then(r => { if (!r.ok) throw Error(); return r.json(); });
  directory.then(browse).catch(() => {
    directory = null;
    const panel = $('#directory');
    if (panel) {
      panel.innerHTML = 'The project directory is unavailable. <button class="btn">Retry</button>';
      $('button', panel).onclick = loadDirectory;
    }
  });
}

/* Connected to ce://market — Everything Sellable in One Place */
const cmState = { tab: 'games_apps', q: '', currency: 'ALL', status: null, items: [], bundles: [], loaded: false };
const CM_TABS = [
  ['games_apps', 'Games & Apps'],
  ['repos_cells', 'Git Repos & Cells'],
  ['agents_compute', 'AI Agents & Compute'],
  ['factories_logistics', 'Factories & Logistics'],
  ['bundles', '1-Click Bundles'],
];
function fmtMoneyMinor(currency, minor, unit) {
  const n = Number(minor || 0);
  if (!Number.isFinite(n) || n <= 0) return 'FREE';
  const digits = String(Math.round(n)).padStart(3, '0');
  return `${currency || 'USD'} ${digits.slice(0, -2)}.${digits.slice(-2)}${unit ? ' / ' + unit : ''}`;
}
function mcpCallSnippet(item) {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'market.search', arguments: { q: item.id || item.title } },
  }, null, 2);
}
function updateTopRibbon() {
  const pill = $('#ceChainPill'), meta = $('#ceMarketMeta');
  if (!pill || !cmState.status) return;
  const st = cmState.status;
  const chainTxt = Array.isArray(st.aggregator_chain) && st.aggregator_chain.length
    ? st.aggregator_chain.join(' → ')
    : 'play.ce-net.com → ce://games → ce://market';
  pill.className = 'chain-pill' + (st.live_connected ? '' : ' fallback');
  pill.innerHTML = `<i class="pulse" aria-hidden="true"></i>${esc(chainTxt)}`;
  if (meta) {
    meta.textContent = `${st.live_connected ? 'LIVE' : 'SNAPSHOT'} · ${st.item_count || cmState.items.length} public items · ${st.bundle_count || cmState.bundles.length} bundles · CE-SCOPE-20`;
  }
}
function renderCeMarketGrid() {
  const grid = $('#cmGrid');
  if (!grid) return;
  $$('[data-cmtab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cmtab === cmState.tab)));
  const q = cmState.q.trim().toLowerCase();
  if (cmState.tab === 'bundles') {
    const rows = cmState.bundles.filter((b) => !q || `${b.id} ${b.title} ${b.description || ''} ${(b.packages || []).join(' ')}`.toLowerCase().includes(q));
    if (!rows.length) {
      grid.innerHTML = '<p class="cm-desc">No public bundles match that search.</p>';
      return;
    }
    grid.innerHTML = rows.map((b) => `<article class="cm-card">
      <div class="cm-card-top"><h3>${esc(b.title)}</h3><span class="cm-price">1-CLICK</span></div>
      <div class="cm-uri">${esc(b.capability_uri || 'ce://market/bundles/' + b.id)}</div>
      <p class="cm-desc">${esc(b.description || 'Verified public starter bundle from ce://market.')}</p>
      <div class="cm-chips">${(b.packages || []).map((p) => `<span class="cm-chip">${esc(p)}</span>`).join('')}</div>
      <div class="cm-uri" style="color:var(--sun);background:#12100a;border-color:#3a2f18">${esc(b.install_cmd || ('ce-market-cli install-bundle ' + b.id))}</div>
      <div class="cm-actions">
        <button type="button" class="btn go" data-copy-text="${esc(b.install_cmd || ('ce-market-cli install-bundle ' + b.id))}" data-copy-lbl="install command">Copy Install Cmd</button>
        <button type="button" class="btn" data-copy-text="${esc(b.capability_uri || ('ce://market/bundles/' + b.id))}" data-copy-lbl="ce:// URI">Copy ce:// URI</button>
      </div>
    </article>`).join('');
    return;
  }
  const rows = cmState.items.filter((it) => {
    if (it.vertical !== cmState.tab) return false;
    if (cmState.currency !== 'ALL' && (it.currency || 'USD').toUpperCase() !== cmState.currency) return false;
    if (q) {
      const hay = `${it.id} ${it.title} ${it.uri} ${it.kind} ${it.seller_id} ${it.description || ''} ${(it.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if (!rows.length) {
    grid.innerHTML = '<p class="cm-desc">No public items in this vertical match your filter.</p>';
    return;
  }
  grid.innerHTML = rows.map((it) => {
    const paid = Number(it.unit_minor || 0) > 0;
    const priceTxt = fmtMoneyMinor(it.currency, it.unit_minor, it.unit);
    const mcpTxt = mcpCallSnippet(it);
    return `<article class="cm-card">
      <div class="cm-card-top"><h3>${esc(it.title)}</h3><span class="cm-price${paid ? ' paid' : ''}">${esc(priceTxt)}</span></div>
      <div class="cm-uri">${esc(it.uri)}</div>
      <p class="cm-desc">${esc(it.description || '')}</p>
      <div class="cm-chips">
        <span class="cm-chip">${esc(it.kind || 'Capability')}</span>
        <span class="cm-chip ${it.visibility === 'PublicCommercial' ? 'com' : 'pub'}">${esc(it.visibility || 'PublicOpenSource')}</span>
        <span class="cm-chip">v${esc(String(it.version || '1.0.0').replace(/^v/, ''))}</span>
        <span class="cm-chip">${esc(it.seller_id || 'ce-net')}</span>
      </div>
      <div class="cm-actions">
        <button type="button" class="btn" data-copy-text="${esc(it.uri)}" data-copy-lbl="ce:// URI">Copy ce:// URI</button>
        <button type="button" class="btn" data-copy-text="${esc(mcpTxt)}" data-copy-lbl="Agent MCP JSON-RPC">Copy Agent MCP Call</button>
        <a class="btn" href="${esc(it.uri)}" data-ce-copy="${esc(it.uri)}">Open ce:// ↗</a>
      </div>
    </article>`;
  }).join('');
}
function renderCeMarketSection() {
  const sec = $('#ce-market-showcase');
  if (!sec) return;
  const st = cmState.status || {
    aggregator_chain: ['play.ce-net.com', 'ce://games', 'ce://market'],
    item_count: cmState.items.length,
    bundle_count: cmState.bundles.length,
    live_connected: false,
  };
  const chainStr = (st.aggregator_chain || ['play.ce-net.com', 'ce://games', 'ce://market']).join(' → ');
  sec.innerHTML = `<div class="cm-head">
      <div>
        <div class="eyebrow"><i></i>Recursive Aggregator · ${esc(chainStr)}</div>
        <h2>Connected to <em>ce://market</em> — Everything Sellable in One Place</h2>
        <p class="cm-sub">Systems use systems: <code>play.ce-net.com</code> consumes <code>ce://games</code>, which dynamically consumes <code>ce://market</code> (<code>cell:ce.market@2.0.0</code>). Strict <code>CE-SCOPE-20</code> public boundary — <code>PublicOpenSource</code> &amp; <code>PublicCommercial</code> only, 100% ready for humans and AI agents over <code>POST /mcp</code>.</p>
      </div>
      <div class="cm-kpis">
        <div class="cm-kpi"><strong>${esc(String(st.item_count || cmState.items.length))}</strong><span>Public Items</span></div>
        <div class="cm-kpi"><strong>${esc(String(st.bundle_count || cmState.bundles.length))}</strong><span>1-Click Bundles</span></div>
        <div class="cm-kpi"><strong>${st.live_connected ? 'LIVE' : 'SYNC'}</strong><span>ce://market Link</span></div>
      </div>
    </div>
    <div class="cm-controls">
      <div class="cm-tabs" role="group" aria-label="Market verticals">${CM_TABS.map(([id, label]) => `<button type="button" data-cmtab="${id}" aria-pressed="${cmState.tab === id}">${label}</button>`).join('')}</div>
      <input type="search" id="cmSearch" placeholder="Search ce://market items, cells, compute…" aria-label="Search ce://market" value="${esc(cmState.q)}">
      <select id="cmCurr" aria-label="Currency filter"><option value="ALL"${cmState.currency === 'ALL' ? ' selected' : ''}>All currencies</option><option value="USD"${cmState.currency === 'USD' ? ' selected' : ''}>USD</option><option value="KES"${cmState.currency === 'KES' ? ' selected' : ''}>KES</option><option value="EUR"${cmState.currency === 'EUR' ? ' selected' : ''}>EUR</option></select>
      <button type="button" class="btn" id="cmRefresh">Refresh</button>
    </div>
    <div class="cm-grid" id="cmGrid"><p class="cm-desc">Loading live public catalog from ce://market…</p></div>
    <div class="cm-foot">
      <span>Public MCP: <code>POST https://play.ce-net.com/mcp</code> · Manifest: <a href="/.well-known/ce-capability.json">/.well-known/ce-capability.json</a></span>
      <span class="lock-note">4 Passkey Locks honored (Pay · SignLegal · PermanentDelete · ExternalSend → ce://approve)</span>
    </div>`;
  $('#cmSearch').oninput = (e) => { cmState.q = e.target.value; renderCeMarketGrid(); };
  $('#cmCurr').onchange = (e) => { cmState.currency = e.target.value; renderCeMarketGrid(); };
  $('#cmRefresh').onclick = () => loadCeMarket(true);
  if (cmState.loaded) renderCeMarketGrid();
}
async function loadCeMarket(force = false) {
  if (cmState.loaded && !force) { updateTopRibbon(); renderCeMarketSection(); return; }
  try {
    const [stR, catR, bunR] = await Promise.all([
      fetch('/play-api/market/status', { signal: AbortSignal.timeout(5000) }),
      fetch('/play-api/market/catalog', { signal: AbortSignal.timeout(5000) }),
      fetch('/play-api/market/bundles', { signal: AbortSignal.timeout(5000) }),
    ]);
    if (stR.ok) cmState.status = await stR.json();
    if (catR.ok) { const j = await catR.json(); cmState.items = Array.isArray(j.items) ? j.items : []; }
    if (bunR.ok) { const j = await bunR.json(); cmState.bundles = Array.isArray(j.bundles) ? j.bundles : []; }
    cmState.loaded = true;
  } catch {
    cmState.loaded = true;
  }
  updateTopRibbon();
  renderCeMarketSection();
}

function market() {
  const g = games.find((x) => x.featured) || games[0];
  if (!g) { $('#root').innerHTML = '<div class="page"><h1>The game list did not load</h1><p class="intro">Check your connection, then try again.</p><button class="btn go" onclick="location.reload()">Try again</button></div>'; return; }

  const kinds = Object.keys(KINDS).filter((k) => k === 'all' || games.some((x) => inKind(x, k)));
  const opt = (v, t) => `<option value="${v}"${f.on === v ? ' selected' : ''}>${t}</option>`;
  $('#root').innerHTML = `
  <section class="lead" aria-label="Featured games">
    <div id="spot" aria-live="polite"></div>
    <div class="reel" role="group" aria-label="Choose a featured game"></div>
  </section>
  <section class="shelf" id="shelf"><div class="find"><div class="find-top"><h2>Games and apps <span id="count" role="status"></span></h2>
      <input type="search" id="q" placeholder="Search games, apps and creators" aria-label="Search games, apps and creators" value="${esc(f.q)}">
      <select id="on" aria-label="Where it plays">${opt('all', 'All devices')}<optgroup label="Plays on">${Object.entries(RUNS).map(([k, v]) => opt(k, v)).join('')}</optgroup><optgroup label="Store kit ready for">${Object.entries(STORES).map(([k, v]) => opt('store:' + k, v)).join('')}</optgroup></select>
      <select id="sort" aria-label="Order">${[['featured', 'Featured first'], ['az', 'A to Z']].map(([k, v]) => `<option value="${k}"${f.sort === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="kinds" role="group" aria-label="Game filters"><button id="multiplayer" aria-pressed="${f.multiplayer}">Multiplayer</button>${kinds.map((k) => `<button data-kind="${k}">${KINDS[k]}</button>`).join('')}</div>
      <button class="link" id="tag" hidden></button></div>
    <div id="games" class="games"></div>
    <div class="empty" id="none" hidden><p>No matches. Try fewer filters, or add the one you were looking for.</p><div class="btns"><button class="btn go" id="clear">Show everything</button><button class="btn" data-view="publish">Publish a game</button></div></div></section>
  <section class="ce-market-sec" id="ce-market-showcase" aria-label="Connected to ce://market"></section>
  <section id="directory" aria-label="Game market">Loading the project directory…</section>
  <aside class="terms"><h2>Open by design</h2><p>Play for free, explore the source, or build your own version. Check each project’s licence for sharing and commercial use. Credit ce-net, play.ce-net.com and Harmony when adapting ce-net games.</p><button class="btn" data-view="build">Start building →</button></aside>
  <div id="music"></div>`;
  renderMusic();
  spotlight();
  loadDirectory();
  list();
  loadCeMarket();
  $('#q').oninput = (e) => { f.q = e.target.value; list(); };
  $('#multiplayer').onclick = e => {
    f.multiplayer = !f.multiplayer;
    e.currentTarget.setAttribute('aria-pressed', String(f.multiplayer));
    list();
  };
  $('#on').onchange = (e) => { f.on = e.target.value; list(); };
  $('#sort').onchange = (e) => { f.sort = e.target.value; list(); };
  $('#clear').onclick = () => {  $('#multiplayer').setAttribute('aria-pressed','false'); Object.assign(f, { multiplayer: false, kind: 'all', on: 'all', q: '', tag: '' }); $('#q').value = ''; $('#on').value = 'all'; list(); };
}
function renderMusic() {
  if (!$('#music')) return;
  $('#music').innerHTML = `${songs.length ? `<section class="songs"><div class="songs-top"><h2>Songs from Harmony</h2><a class="btn" href="https://music.ce-net.com/marketplace.html">All music</a></div><div class="song-list">${songs.map((s) => `
    <div class="song"><div><h3>${esc(String(s.name).replace(/^\P{L}+/u, ''))}</h3><p>${esc(s.author || 'community')}, ${esc(s.license || 'MIT')}${s.bpm ? `, ${esc(s.bpm)} BPM` : ''}. <a href="https://music.ce-net.com/marketplace.html?item=${encodeURIComponent(s.id)}" target="_blank" rel="noopener">Details</a></p></div>
    <a class="btn" target="_blank" rel="noopener" href="https://music.ce-net.com/${esc((s.launch_url || 'marketplace.html').replace(/^\//, ''))}">Listen</a></div>`).join('')}</div></section>` : ''}`;
}

/* one game */
function openGame(id, push = true) {
  const g = games.find((x) => x.id === id); if (!g) return;
  const shots = g.screenshots || [], el = $('#sheet');
  el.innerHTML = `<button class="x" data-close aria-label="Close">×</button>${shots[0] ? `<img class="sheet-pic" src="${url(shots[0])}" alt="${esc(g.title)}">` : ''}
    ${shots.length > 1 ? `<div class="strip">${shots.map((s, i) => `<button data-pic="${url(s)}" aria-pressed="${!i}" aria-label="Picture ${i + 1}"><img src="${url(small(s))}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    <div class="sheet"><h2>${esc(g.title)}</h2><p><b>${esc(g.tagline)}</b></p><p>${esc(g.description)}</p>${g.note ? `<p>${esc(g.note)}</p>` : ''}${g.community ? '<p>Added by a player. We have not checked this game yet.</p>' : ''}
    <div class="btns">${go(g)}${g.id === 'emberwild' ? '<a class="btn" href="https://play.ce-net.com/emberwild/?potato=1&amp;fps=120">⚡ 120 FPS Turbo</a><a class="btn" href="https://play.ce-net.com/emberwild/dist/lite.html">📱 2009 iPad Lite</a>' : ''}${g.github_url ? `<a class="btn" href="${url(g.github_url)}" target="_blank" rel="noopener">Source code</a>` : ''}<button class="btn" data-copy-text="${esc(gameCeUri(g))}" data-copy-lbl="ce:// URI">Copy ${esc(gameCeUri(g))}</button>${g.kit !== false ? `<button class="btn" data-kit="${esc(g.id)}">Store kit</button>` : ''}<button class="btn" data-share="${esc(g.id)}">Share</button><button class="btn" data-report="${esc(g.id)}">${snapshot ? 'Report on GitHub (public)' : 'Report a problem'}</button></div>
    <dl class="facts">${versionLabel(g) ? '<dt>Version</dt><dd>'+esc(versionLabel(g))+'</dd>' : ''}<dt>CE-Net URI</dt><dd><code>${esc(gameCeUri(g))}</code> · Verified on <code>ce://market</code></dd><dt>Made by</dt><dd>${esc(g.author)}</dd><dt>Plays on</dt><dd>${esc(where(g))}</dd>${g.publishers?.length ? `<dt>Platforms</dt><dd>${esc(g.publishers.map(k => STORES[k] || k).join(', '))}</dd>` : ''}<dt>Licence</dt><dd>${esc(g.license)}</dd>${g.friends ? '<dt>Friends</dt><dd>You can play together</dd>' : ''}</dl>
    ${(g.tags || []).length ? `<div class="tags">${g.tags.map((t) => `<button data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}</div>`;
  if (!el.open) el.showModal(); el.scrollTop = 0;
  if (push) history.pushState({detail:true}, '', `/?game=${encodeURIComponent(id)}`);
}
$('#sheet').addEventListener('close', () => { if (location.search.includes('game=')) { if (history.state?.detail) history.back(); else history.replaceState(null, '', '/' + location.hash); } });

/* build with AI */
const MCP = JSON.stringify({ mcpServers: { 'ce-play-games': { url: 'https://play.ce-net.com/play-api/mcp', transport: 'streamable-http' }, 'harmony-music': { url: 'https://music.ce-net.com/mcp', transport: 'streamable-http' } } }, null, 2);
const SKILL = 'mkdir -p ~/.agents/skills/ce-game-builder ~/.agents/skills/harmony-music-studio && \\\ncurl -sSL https://play.ce-net.com/skills/ce-game-builder/SKILL.md -o ~/.agents/skills/ce-game-builder/SKILL.md && \\\ncurl -sSL https://music.ce-net.com/skills/harmony-music-studio/SKILL.md -o ~/.agents/skills/harmony-music-studio/SKILL.md';
function build() {
  $('#root').innerHTML = `<div class="page"><h1>Build With AI &amp; Skills</h1><p class="intro">Download a small game that already runs, then ask Claude, Cursor, Codex or Antigravity to turn it into yours.</p>
  <section class="part"><h2>Start from a working game</h2><p>The ZIP has the game, Harmony audio and the files your AI reads: <code>SKILL.md</code>, <code>.mcp.json</code>, <code>llms.txt</code> and <code>ce-game.json</code>. It is free to use and sell with a "Powered by ce-net" credit.</p>
    <form id="starter"><div class="fields"><label><span>Name of your game</span><input name="name" value="Starlight Frontier" required maxlength="60"></label>
      <label><span>Category</span><select name="template"><option value="3d_three">3D world with Harmony sound</option><option value="2d_arcade">2D arcade with Harmony sound</option><option value="rust_mp">Multiplayer with a Rust server</option></select></label>
      <label><span>Your name</span><input name="author" placeholder="community" maxlength="60"></label></div>
      <div class="btns"><button class="btn go">Download starter game</button><a class="btn" href="https://github.com/Leif-Rydenfalk/emberwild" target="_blank" rel="noopener">Fork Emberwild</a><a class="btn" href="https://github.com/Leif-Rydenfalk/harmony" target="_blank" rel="noopener">Fork Harmony</a></div><p class="say" role="status"></p></form></section>
  <section class="part split"><div><h2>Install the skills</h2><p>One command teaches Claude Code, Codex, Cursor or Antigravity how to build games and music here.</p><pre>${esc(SKILL)}</pre>
      <div class="btns"><button class="btn" id="cpSkill">Copy command</button><a class="btn" href="/skills/ce-game-builder/SKILL.md">Read SKILL.md</a><a class="btn" href="/llms.txt">llms.txt</a><a class="btn" href="/llms-full.txt">llms-full.txt</a><a class="btn" href="https://music.ce-net.com/llms.txt">Music llms.txt</a></div></div>
    <div><h2>Connect over MCP</h2><p>Paste this into Claude Desktop, Cursor, Antigravity or any MCP client to reach games and music.</p><pre>${esc(MCP)}</pre>
      <div class="btns"><button class="btn" id="cpMcp">Copy settings</button><button class="btn" id="tryMcp">Test the connection</button></div><pre id="mcpOut" hidden style="margin-top:14px"></pre></div></section>
  ${snapshot ? '' : `<section class="part"><h2>Let players report problems</h2><p>Add this line to your game. Players get a report button, and you get the text with screen size, browser and errors.</p><pre>${esc('<script src="https://play.ce-net.com/play-static/assets/report.js" data-game="your-game-id"></script>')}</pre></section>`}</div>`;
  $('#cpSkill').onclick = () => copy(SKILL, 'the command'); $('#cpMcp').onclick = () => copy(MCP, 'the settings');
  $('#tryMcp').onclick = async () => { const o = $('#mcpOut'); o.hidden = false; o.textContent = 'Asking the server for its tools'; try { const j = await (await post('/play-api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })).json(); o.textContent = JSON.stringify(j.result || j, null, 2); } catch { o.textContent = 'The server did not answer. Try again in a moment.'; } };
  $('#starter').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)), s = $('.say', e.target); s.className = 'say'; s.textContent = 'Making your starter game';
    try { const r = await post('/play-api/download_game_starter_zip', { ...d, author: d.author || 'community' }); if (!r.ok) throw 0; await save(r, `${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'my-game'}-starter.zip`); s.textContent = 'Downloaded. Unzip it and open index.html.'; }
    catch { s.className = 'say bad'; s.textContent = 'The starter game could not be made. Try again in a moment.'; }
  };
}

/* store exporter */
const CAPS = [['steam_header', 'Steam header', 460, 215], ['steam_main', 'Steam main capsule', 616, 353], ['steam_small', 'Steam small capsule', 231, 87], ['steam_lib', 'Steam library portrait', 600, 900], ['steam_hero', 'Steam library hero', 1920, 620], ['itch_cover', 'itch.io cover', 630, 500], ['epic_hero', 'Epic and GOG landscape', 1920, 1080], ['app_icon', 'iOS and Android icon', 1024, 1024]];
function exporter() {
  const kits = games.filter((g) => g.kit !== false); if (!kits.some((g) => g.id === kitFor)) kitFor = (kits[0] || {}).id;
  if (!kits.length) {
    $('#root').innerHTML = '<div class="page"><h1>Store kits are offline</h1><p>Try again once the catalog service reconnects.</p><button class="btn" data-view="market">Browse games</button></div>';
    return;
  }
  $('#root').innerHTML = `<div class="page"><h1>Multi-Publisher Exporter</h1><p class="intro">Get your game ready for Steam, itch.io, Epic, GOG, consoles, phones and the web. You download one ZIP with the store files, pictures in the exact sizes and the texts.</p>
  <section class="part"><h2>Release kit</h2><form id="kit"><div class="fields">
      <label><span>Game</span><select name="game">${kits.map((g) => `<option value="${esc(g.id)}"${g.id === kitFor ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}</select></label>
      <label><span>Store or platform</span><select name="target"><option value="all">All of them</option><option value="steam">Steam</option><option value="itch">itch.io</option><option value="epic">Epic Games Store</option><option value="gog">GOG Galaxy</option><option value="desktop">Desktop and consoles</option><option value="mobile">iOS, Android and web app</option><option value="federated">Your own ce-net node</option></select></label>
      <label><span>Publisher's legal name</span><input name="author" placeholder="Your name or studio"></label><label><span>Version</span><input name="version" value="1.0.0"></label>
      <label><span>Steam AppID <small>from Steamworks</small></span><input name="steam_app_id" inputmode="numeric" placeholder="3456780"></label><label><span>Steam branch</span><input name="steam_branch" value="default"></label>
      <label><span>itch.io user name</span><input name="itch_user" placeholder="your-name"></label><label><span>Epic organisation ID <small>optional</small></span><input name="epic_org_id" placeholder="o-xxxxxxxx"></label></div>
      <div class="btns"><button class="btn go">Download release kit</button><button type="button" class="btn" id="again">Update files and checklist</button><button type="button" class="btn" id="cpKit">Copy as JSON</button></div><p class="say" role="status"></p></form></section>
  <section class="part"><h2>Checklist <span id="ready"></span></h2><ul class="checks" id="checks"></ul><p style="margin-top:22px">Upload the kit at <a href="https://partner.steamgames.com/" target="_blank" rel="noopener">Steamworks</a>, <a href="https://itch.io/dashboard" target="_blank" rel="noopener">itch.io</a>, <a href="https://dev.epicgames.com/portal/" target="_blank" rel="noopener">Epic</a> or <a href="https://www.gog.com/submit-your-game" target="_blank" rel="noopener">GOG</a>.</p></section>
  <section class="part"><h2>Store pictures</h2><p>Made in your browser from a screenshot, in the exact size each store asks for.</p>
    <div class="btns" style="align-items:center"><select id="shot" aria-label="Screenshot" style="width:auto"></select><label class="tick"><input type="checkbox" id="words" checked> Show title and tagline</label></div><div class="caps" id="caps"></div></section>
  <section class="part"><h2>Files in the kit <span id="nfiles"></span></h2><div id="files"></div></section></div>`;
  const form = $('#kit'), val = () => Object.fromEntries(new FormData(form)); let last = null;
  const body = () => { const { game, target, ...o } = val(); return { game_id: game, publisher: target, opts: { ...o, author: o.author.trim() || 'Your Studio', version: o.version.trim() || '1.0.0', steam_branch: o.steam_branch.trim() || 'default', itch_user: o.itch_user.trim() || 'your-name' } }; };
  const load = async () => {
    try {
      const request = body();
      const bundle = await (await post('/play-api/export_publisher_bundle', request)).json();
      if (!form.isConnected || request.game_id !== val().game || request.publisher !== val().target) return;
      if (request.game_id !== bundle.game_id) throw Error('Wrong game');
      last = bundle;
    } catch { $('#checks').innerHTML = '<li>The checklist did not load. Press Update files and checklist.</li>'; return; }
    if (!$('#ready')) return;
    $('#ready').textContent = `${last.ready_pct || 0}% ready`; $('#nfiles').textContent = last.file_count || '';
    $('#checks').innerHTML = (last.checks || []).map((c) => `<li class="${c.ok ? 'ok' : ''}"><span class="sr">${c.ok ? 'Done:' : 'To do:'} </span>${esc(c.label)}</li>`).join('');
    $('#files').innerHTML = Object.entries(last.files || {}).map(([n, t], i) => `<details><summary>${esc(n)}</summary><pre>${esc(t)}</pre><button class="btn" data-file="${i}" style="margin-bottom:16px">Copy file</button></details>`).join('');
    $$('[data-file]').forEach((b) => b.onclick = () => copy(Object.values(last.files)[b.dataset.file], 'the file'));
  };
  const shots = () => { const g = games.find((x) => x.id === val().game) || {}; $('#shot').innerHTML = (g.screenshots || []).map((s, i) => `<option value="${url(s)}">Screenshot ${i + 1}</option>`).join('') || '<option value="">No screenshot</option>'; };
  const draw = async () => {
    const g = games.find((x) => x.id === val().game) || {}, src = $('#shot').value, host = $('#caps'), words = $('#words').checked;
    if (!src) { host.innerHTML = '<p>This game has no screenshot to work from yet.</p>'; return; }
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src;
    try { await img.decode(); await document.fonts.load('900 40px Anybody'); } catch { host.innerHTML = '<p>That screenshot could not be opened.</p>'; return; }
    host.innerHTML = '';
    for (const [id, name, w, h] of CAPS) {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), k = Math.max(w / img.width, h / img.height);
      x.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
      if (words) {
        const gr = x.createLinearGradient(0, h * .35, 0, h); gr.addColorStop(0, 'rgba(26,19,41,0)'); gr.addColorStop(1, 'rgba(26,19,41,.9)'); x.fillStyle = gr; x.fillRect(0, 0, w, h);
        let z = Math.min(w * .13, h * .28); x.font = `900 ${z}px Anybody, sans-serif`; const m = x.measureText(g.title).width; if (m > w * .9) { z *= w * .9 / m; x.font = `900 ${z}px Anybody, sans-serif`; }
        x.fillStyle = '#fbf6ec'; x.fillText(g.title, w * .05, h * (h >= 200 ? .82 : .86));
        if (h >= 200) { let t = Math.max(12, Math.min(z * .36, w * .034)); x.font = `600 ${t}px Hanken, sans-serif`; const mt = x.measureText(g.tagline || '').width; if (mt > w * .9) x.font = `600 ${t * w * .9 / mt}px Hanken, sans-serif`; x.fillStyle = '#ffcb45'; x.fillText(g.tagline || '', w * .05, h * .92); }
      }
      let png; try { png = c.toDataURL('image/png'); } catch { host.innerHTML = '<p>The site that hosts this screenshot does not allow it to be edited.</p>'; return; }
      const el = document.createElement('div'); el.style.display = 'block';
      el.innerHTML = `<button aria-label="View ${name}"><img alt="${name}"></button><div><span>${name}<small>${w} × ${h}</small></span><a download="${esc(g.id)}_${id}_${w}x${h}.png">Download</a></div>`;
      $('img', el).src = $('a', el).href = png; $('button', el).onclick = () => { $('#sheet').innerHTML = `<button class="x" data-close aria-label="Close">×</button><img class="sheet-pic" style="aspect-ratio:auto;max-height:88dvh" src="${png}" alt="${name}">`; $('#sheet').showModal(); };
      host.append(el);
    }
  };
  form.game.onchange = () => { kitFor = form.game.value; shots(); draw(); load(); }; form.target.onchange = load; $('#again').onclick = load; $('#shot').onchange = $('#words').onchange = draw;
  $('#cpKit').onclick = () => last && copy(JSON.stringify(last, null, 2), 'the kit as JSON');
  form.onsubmit = async (e) => { e.preventDefault(); const s = $('.say', form); s.className = 'say'; s.textContent = 'Making your release kit'; try { const request = body();
      const filename = `${request.game_id}-${request.publisher}-release-kit.zip`;
      const r = await post('/play-api/download_publisher_zip', request);
      if (!r.ok || !r.headers.get('Content-Disposition')?.includes('"' + filename + '"')) throw Error('Wrong download');
      await save(r, filename); s.textContent = 'Downloaded.'; } catch { s.className = 'say bad'; s.textContent = 'The release kit could not be made. Try again in a moment.'; } };
  shots(); draw(); load();
}

/* publish */
function publish() {
  $('#root').innerHTML = `<div class="page"><h1>Publish Your Game</h1><p class="intro">Any open-source game is welcome, on any address you host. It shows up in the marketplace right away, marked as added by a player.</p>
  <section class="part"><form id="pub"><div class="fields">
    <label><span>Title</span><input name="title" required maxlength="96" placeholder="Nebula Drifter"></label><label><span>One line about it</span><input name="tagline" required maxlength="160" placeholder="Drift through a collapsing nebula"></label>
    <label><span>Where people play or download it</span><input name="play_url" required type="url" pattern="https://.*" placeholder="https://game.yourdomain.com/"></label><label><span>Source code</span><input name="github_url" required type="url" pattern="https://.*" placeholder="https://github.com/you/your-game"></label>
    <label><span>Made by</span><input name="author" placeholder="Your name or studio" maxlength="64"></label><label><span>Licence</span><input name="license" required value="AGPL-3.0" maxlength="64"></label>
    <label><span>Category</span><select name="category">${Object.entries(KINDS).slice(2).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label><span>Plays on</span><select name="runs"><option value="browser phone">Browser and phone</option><option value="browser">Browser on a computer</option><option value="windows mac linux">Windows, Mac and Linux</option><option value="android">Android</option></select></label>
    <label class="all"><span>Screenshot address <small>optional</small></span><input name="shot" type="url" pattern="https://.*" placeholder="https://yourdomain.com/screenshot.png"></label>
    <label class="all"><span>Description</span><textarea name="description" rows="4" maxlength="600"></textarea></label></div>
    <button class="btn go">Publish game</button><p class="say" role="status"></p></form></section>
  <section class="part"><h2>Contribute on GitHub</h2><p>This whole site is open source. Add a game to <code>games.json</code>, fix a page or improve the exporter with a pull request.</p><div class="btns"><a class="btn" href="https://github.com/ce-net/ce-play-hub" target="_blank" rel="noopener">Open the repository</a><a class="btn" href="https://github.com/ce-net/ce-play-hub/blob/main/CONTRIBUTING.md" target="_blank" rel="noopener">How to contribute</a></div></section></div>`;
  $('#pub').onsubmit = async (e) => {
    e.preventDefault(); const { shot, runs: r, ...d } = Object.fromEntries(new FormData(e.target)), s = $('.say', e.target); s.className = 'say'; s.textContent = 'Publishing';
    const id = d.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    if (id && games.some(g => g.id === id)) {
      s.className = 'say bad';
      s.textContent = 'This title is already listed. Choose a different title or update the original on GitHub.';
      return;
    }
    try { const j = await (await post('/play-api/publish_game', { ...d, author: d.author || 'community', runs_on: r.split(' '), screenshots: shot ? [shot] : [] })).json(); if (!j.ok) throw new Error(j.error); toast(`Published ${j.game.title}`); await load(); show('market'); openGame(j.id); }
    catch (err) { s.className = 'say bad'; s.textContent = err.message || 'The game could not be published. Try again in a moment.'; }
  };
}

/* Game Room — Dreams, Origins, Writing & Live System Chat */
const IDEA_GAMES = { 'new-game': 'Brand New Game', spacegame: 'Spacegame', ridgeworks: 'Ridgeworks (Islands Factory)', emberwild: 'Emberwild', everbrick: 'Everbrick (Lego Game)', 'the-dungeon': 'The Dungeon', replicate: 'Replicate', 'voxel-seas': 'Voxel Seas', harmony: 'Music / Sounds' };
const IDEA_STAGES = { idea: 'New Idea', concepting: 'Concepting', building: 'Building', playable: 'Playable!' };
const DREAM_ORIGINS = [
  {
    id: 'spacegame', tag: 'Dream & Story · 2026-11-14', title: 'Spacegame — Living Alien Moon to Interstellar Fleet',
    quote: 'its a massive scale rpg where you build ships and factories like factory but on a planetary scale and start on a alien planet... once you reach space it plasy top down and u mine asteroids, setup mining platforms and orbital debots and supply chains between planets completely automatically building new ships in your fleet.',
    cite: 'Leif Rydenfalk, Spacegame LeifSays.md (verbatim)',
    summary: 'Earth sent prisoners to a neighbouring star system to do research — and it went wrong. You wake inside a torn wreck without your exosuit, haul out the 140 kg reactor and ship gun by hand, survive underground alien hives and a hidden older civilization, automate factories from belts and builder drones to floating-balloon logistics, and launch into 1:1 orbital space over 1,000 in-game years.',
    full: [
      'Origin brief (Leif Rydenfalk, verbatim, 2026-11-14): "its a massive scale rpg where you build ships and factories like factory but on a planetary scale and start on a alien planet. ive written a lot of storyfor it. i want the start to play like terraria but with realistic physics and set in a dark scary alien world like avatar where you setup everything and build factories first manually and then autoamte more and more of the process tnhen once you reach space it plasy top down and u mine asteroids, setup mining platforms and orbital debots and supply chains between planets completely automatically building new ships in your fleet."',
      'The world & lore: "its a neighboring star system where we put prisoners of earth to do research on other plaanets which is where it got messed up... aliens live in hives underground and come out when they sense more and more polution and noise... Undergroand there is not just dumb aliens and hives. there is a nother alien species which is much more progressed hten humans who has been at ware with the hive for a long long time hiding undergroand and fighting with them."',
      'The 1,000-year endgame: "trade with earth is very slow and depends on how you act. if you give them the warp tech tehy can give yo uresults quickly.. in reality this game plays out over maybe 1000 years of in game time... humanity will die without you. all of earth wiped out if you dont play it and just let the simulation run. you have to beat humanity to save humanity by escaping and fighting the sentinels and ships occassionally coming tokill you. and at the end you can choose i you want to save earth or not."'
    ],
    links: [['Play Spacegame', 'https://play.ce-net.com/?launch=spacegame']],
    riff: 'Let us expand Leif\'s Spacegame dream — what alien ruin, orbital ship module, or hive encounter should we add next?'
  },
  {
    id: 'ridgeworks', tag: 'Dream & Story · 2026-12-19', title: 'Ridgeworks — The Islands Factory Game (Leaf Clothes to Spaceships)',
    quote: 'A survivor can fly a homemade spacecraft while still wearing a tunic woven from leaves. Everyone wakes on a beach. There are no bridges, cities or factories until someone builds them... Someone spots an iron island across the channel.',
    cite: 'Leif Rydenfalk, Ridgeworks Vision (2026-12-19)',
    summary: 'Wake on a beach with friends, lash driftwood into your first sailing raft, catch visible white wind ribbons across the sea to an iron island, build docks, marine wave power, blast furnaces, and trace quartz rock all the way to a working CPU and programmable robots — before launching homemade rockets to mine asteroids together.',
    full: [
      'Leaf clothes to spaceships (Leif\'s direction, 19 December 2026): "A survivor can fly a homemade spacecraft while still wearing a tunic woven from leaves. That image captures the game. Keep the stakes understandable and the action child-friendly. People get rescued, broken vehicles can be repaired, and a defeat gives friends a reason to help."',
      'The first afternoon: "Everyone wakes on a beach. There are no bridges, cities or factories until someone builds them. A few friends collect driftwood while another fishes. There is enough timber for a sailing raft or a shelter. Which should come first? Someone spots an iron island across the channel. A crew sets sail, gets caught heading into the wind, and finds a faster course back. Now a second boat and a dock make sense."',
      'From islands to microchips and orbit: Trace quartz rock through silicon purification, crystal growth, wafer cutting, circuit fabrication, and packaging to build a real CPU for a programmable robot — then weld a spacecraft from blocks, orbit Juniper, and mine shared asteroids with friends.'
    ],
    links: [['Play Ridgeworks', 'https://play.ce-net.com/?launch=ridgeworks'], ['Play Voxel Seas', 'https://play.ce-net.com/?launch=voxel-seas'], ['Play Replicate', 'https://play.ce-net.com/?launch=replicate']],
    riff: 'Let us brainstorm a new island biome, boat blueprint, or quartz-to-CPU factory challenge for Ridgeworks (the Islands Factory game)!'
  },
  {
    id: 'emberwild', tag: 'Dream & World · 2026-11-27', title: 'Emberwild — A World Whose Story Already Happened',
    quote: 'all birds chirps, all blocks, all music must be using this powerful phaseplant like synth... genrate music and beautiful sympohneis and piano sequences and reverb and hevenly frequencies.',
    cite: 'Leif Rydenfalk, Emberwild & Aetherplant notes (verbatim)',
    summary: 'You wake in a medieval dark-fantasy voxel world of 58 biomes and three realms (Overworld, Ember Realm, Void Isles) after the Hollow Warden tore the Dawn Heart from the sky. Dead colonies revive through trade, and every bird chirp, block break, and symphony is synthesized live in real time — now tuned to run fast with 120 FPS Turbo and 2009 iPad Lite.',
    full: [
      'The First Tablet (Emberwild — The Fading Dawn): "Kindler, you wake because the sun is dying. Once the Dawn Heart burned at the center of the sky. The Keepers of Lumen tended it, and the world was warm. Then the Hollow Warden came out of the Void Isles, a thing made of the silence between stars. It tore the Heart from the sky and carried it home."',
      'Real-time procedural sound & music (Leif, verbatim, 2026-11-27): "I want a synth and sound genration for it... make it highly optimized so it can run in real tiem and be parametric adn it should drive a mayority of the sounds in the game in real time. all birds chirps, all blocks, all music must be using this powerful phaseplant like synth... genrate music and beautiful sympohneis and piano sequences and reverb and hevenly frequencies."',
      'Built for every device: Just open Play Emberwild — modern devices run Full 3D across 58 biomes, old phones auto-switch to 120 FPS Potato Turbo, and 2009 iPads without WebGL2 automatically launch our pure-ES5 Canvas 2D engine.'
    ],
    links: [['Play Emberwild', 'https://play.ce-net.com/emberwild/'], ['⚡ Force 120 FPS Turbo', 'https://play.ce-net.com/emberwild/?potato=1&fps=120'], ['📱 Force Classic Lite', 'https://play.ce-net.com/emberwild/?lite=1']],
    riff: 'Let us invent a new Emberwild realm secret, boss, or procedural synth sound for the Overworld or Void Isles!'
  },
  {
    id: 'everbrick', tag: 'Dream & Sandbox · 2026-12-24', title: 'Everbrick — The Lego Game (Open World of Loose Bricks)',
    quote: 'An open world made of loose bricks... 21 original kit designs — the last argument of a part is what a child would say it is for. Vehicles only do what their surviving parts can do.',
    cite: 'Everbrick (originally Clutchlands), README & rules',
    summary: 'Every street, roof, car, and tower in eight regions is built from loose physical bricks. Pull the world apart, snap bricks together on a workbench into wheeled haulers, hover rigs, winged flyers, or cannons, and the engine automatically figures out what your creation can do from the surviving parts — while quirky townsfolk run their own rumours and feuds.',
    full: [
      'Originally built as Clutchlands on 24 December 2026 and renamed Everbrick: an entire open world where streets, buildings, vehicles, and towns are made of loose physical bricks.',
      'How the rules engine works: Every part in the 21 original kits carries what a child would say it is for (wheel, cargo, hover, light, gun, armor, drill, oxygen, engine, wing, shield, power). Snap anything together on the workbench and the game judges your creation from its surviving parts — if your wing gets knocked off, it flies like a brick with one wing!',
      'Living brick towns: Residents across eight regions (city, keep, isles, dust, orbit, grow, frost, ember) have jobs, traits, rumours, and feuds with gangs like the Prybar Gang and the Loose Studs.'
    ],
    links: [['Play Everbrick', 'https://play.ce-net.com/?launch=everbrick']],
    riff: 'Let us design a crazy new brick kit, vehicle part, or town feud for Everbrick (the Lego game)!'
  },
  {
    id: 'the-dungeon', tag: 'Actual Dream · 2026-12-22', title: 'The Dungeon — The Christmas Family Water-Slide Dream',
    quote: 'I had a dream. I played a game with my family. It was like doom. It was level based and a dungeon. Theres monsters and bosses and cool ass rooms with epic bossfights. Water and lava flowing down which you ride along like a water slide down and down into the dungeon... Do you know what a dream feels like? THAT is the vibe.',
    cite: 'Leif Rydenfalk, the-dungeon/DREAM.md (verbatim)',
    summary: 'Literally dreamed word-for-word before it was built for Christmas: claustrophobic white-tile Poolrooms, rushing water slides vs a lower lava slide you must not jump into, no map, a hidden loot stash in the elevator, a giant black-and-purple alien boss arena with two stars and a central staircase, doors that suddenly open onto kilometres-wide valleys, and rooms that are never the same twice.',
    full: [
      'Leif\'s dream log, verbatim (2026-12-22): "I had a dream. I played a game with my family. It was like doom. It was level based and a dungeon. Theres monsters and bosses and cool ass rooms with epic bossfights. Water and lava flowing down which you ride along like a water slide down and down into the dungeon."',
      '"There was no map and if you picked the wrong turn or corridor in the dungeon you might have gone to a boss way harder than you can manage (but theres more loot there)... The game was very fun to play with my family (in my dreams) at least with all of the complex but claustrophobic rooms (the whole game is claustrophobic) with puzzles and hidden loot stashes like one i found in the elevator."',
      '"The final level you get to go outside and up above the water which is powering the whole place (its underwater powered by seawater flowing through the dungeon). In the final level you find a huge elevator which takes you up. It only goes up once so you all better be there."',
      'Dream architecture rules: "Do you know what a dream feels like? THAT is the vibe." White tile Poolrooms, rushing slides, a giant black-and-purple alien boss room with two stars and a central staircase, doors in ordinary walls that suddenly open onto kilometres-wide valleys and bridges above the clouds — and rooms that are never the same twice.'
    ],
    links: [['Play The Dungeon (Co-op)', 'https://play.ce-net.com/play-api/dungeon/']],
    riff: 'Let us invent a new surreal dream room, water-slide trap, or boss arena for The Dungeon!'
  },
  {
    id: 'origin', tag: 'Personal Blog & Writing · What Started It All', title: 'Age 11, Shenzhen Staircase Letter & The Dream Manifesto',
    origin: true,
    quote: 'When I was eleven I was thinking about simulating reality and what would happen if you perfectly simulated reality - could you modify something in the simulation and it would happen in real life? ... Someone will define the next million years. It should be everyone.',
    cite: 'Leif Rydenfalk, rydenfalk.com/writing/ & Shenzhen Letter (2026-09-14, verbatim)',
    summary: 'Every game and tool here comes from the same thread in Leif\'s personal writing: simulating reality before cutting metal (Twinton), connecting every computer into one open OS everyone shares (ce-net), building an open intelligence named Alice, and turning life into an open game where any kid or creator can build their wildest dreams.',
    full: [
      'The question at age eleven (written on a staircase in Shenzhen, 2026-09-14, verbatim): "When I was eleven I was thinking about simulating reality and what would happen if you perfectly simulated reality - could you modify something in the simulation and it would happen in real life? Over time I realized it would be too computationally expensive and you cannot 1:1 simulate reality within itself... So the next step would be digital twins connecting everything together in a distributed operating system."',
      'Why open alternatives matter (2026-09-14, verbatim): "I\'m motivated by the thought that someone will define the next million years of human history and I don\'t want it to be greedy coorporations... I\'m motivated by my childhood dream of simulating reality and creating a superintelligence I named \'Alice\' as in artificial life in ce... I want the world to be how it was when I was little because those where the happiest years."',
      'The Dream Manifesto (2026-12-02, verbatim): "Everyone builds their dreams. And achieves their wildest ambitions. I NEED to see what beauty we create of this world! ... we make a game out of life. We turn life into the easiest of tycoon simulators... we will have dreams and simulations and games of reality."'
    ],
    links: [['Read Personal Writing', 'https://rydenfalk.com/writing/'], ['rydenfalk.com', 'https://rydenfalk.com/']],
    riff: 'I just read Leif\'s personal writing and dreams — let us invent a brand-new game concept that connects simulating reality with playing together!'
  }
];
function relAgo(sec) {
  const d = Math.floor(Date.now() / 1000) - (sec || 0);
  return d < 60 ? 'just now' : d < 3600 ? Math.floor(d / 60) + 'm ago' : d < 86400 ? Math.floor(d / 3600) + 'h ago' : Math.floor(d / 86400) + 'd ago';
}
let ideasTimer = null;
function gameRoom() {
  clearInterval(ideasTimer);
  const savedName = (() => { try { return localStorage.getItem('ce-play-name') || ''; } catch { return ''; } })();
  const gameOpts = Object.entries(IDEA_GAMES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  const dreamCards = DREAM_ORIGINS.map((d) => `<article class="dcard${d.origin ? ' origin' : ''}">
    <div class="dtag">${esc(d.tag)}</div>
    <h3>${esc(d.title)}</h3>
    <blockquote>“${esc(d.quote)}”<cite>— ${esc(d.cite)}</cite></blockquote>
    <p>${esc(d.summary)}</p>
    <div class="dacts">
      ${d.links.map(([lbl, href], idx) => `<a class="btn${idx === 0 ? ' go' : ''}" href="${esc(href)}"${href.startsWith('https://rydenfalk.com') ? ' target="_blank" rel="noopener"' : ''}>${esc(lbl)}</a>`).join('')}
      <button type="button" class="btn" data-dread="${esc(d.id)}">Read Full Story</button>
      <button type="button" class="btn" data-driff="${esc(d.riff)}">Riff with System</button>
    </div>
  </article>`).join('');
  $('#root').innerHTML = `<div class="page">
    <h1>Game Room · Dreams, Ideas &amp; Live System Chat</h1>
    <p class="intro">Every game here started as one of Leif’s real dreams or notes. Read the origin stories and personal writing below, jump straight into any game, draw concept sketches, or talk live with the CE-Net System — open to everyone at <code>play.ce-net.com/game-room</code>.</p>

    <section class="ideas-chat" aria-labelledby="sysChatH">
      <div class="ideas-head">
        <div>
          <div class="eyebrow"><i></i>Live CE-Net System · AI Game Co-Creator</div>
          <h2 id="sysChatH">Talk to the System</h2>
        </div>
        <label class="ideas-name"><span>Your name</span><input id="cAuthor" maxlength="32" placeholder="Player" value="${esc(savedName)}"></label>
      </div>
      <div class="ideas-chips" id="cChips">
        <button type="button" data-prompt="I want to design a crazy new boss for Emberwild! Help me invent its attacks, arena, and loot.">Emberwild Boss</button>
        <button type="button" data-prompt="Let us invent a new island factory chain or boat for Ridgeworks (Leaf clothes to spaceships)!">Islands Factory Idea</button>
        <button type="button" data-prompt="I want to add a wild alien ruin or modular ship to Spacegame! Help me design it.">Spacegame Ship / Ruin</button>
        <button type="button" data-prompt="Let us design a crazy loose-brick machine or town quest for Everbrick (the Lego game)!">Everbrick Lego Machine</button>
        <button type="button" data-prompt="Let us invent a surreal new water-slide room or hidden loot secret for The Dungeon!">The Dungeon Dream Room</button>
      </div>
      <div id="chatLog" class="chat-log" aria-live="polite"><p class="muted">Loading live conversation…</p></div>

      <div id="skBox" class="sk-wrap" hidden>
        <div class="sk-top">
          <b>Concept Sketchpad</b>
          <div class="sk-sw" id="skColors">
            <button type="button" data-col="#ffc438" style="background:#ffc438" aria-pressed="true" title="Sun"></button>
            <button type="button" data-col="#ff5f56" style="background:#ff5f56" title="Lava"></button>
            <button type="button" data-col="#4ade80" style="background:#4ade80" title="Forest"></button>
            <button type="button" data-col="#61dbf6" style="background:#61dbf6" title="Sky"></button>
            <button type="button" data-col="#c084fc" style="background:#c084fc" title="Magic"></button>
            <button type="button" data-col="#ffffff" style="background:#ffffff" title="White"></button>
            <button type="button" data-col="#090d16" style="background:#090d16" title="Eraser"></button>
          </div>
          <div class="btns"><button type="button" class="btn" id="skClear" style="min-height:34px;padding:4px 10px;font-size:13px">Clear</button><button type="button" class="btn" id="skHide" style="min-height:34px;padding:4px 10px;font-size:13px">Hide</button></div>
        </div>
        <canvas id="skCv" width="440" height="220"></canvas>
      </div>

      <form id="chatForm">
        <textarea id="cInput" rows="2" maxlength="1500" placeholder="Pitch a game idea, dream, boss, weapon, world, or ask the System anything…"></textarea>
        <div class="chat-bar">
          <div>
            <button type="button" class="btn" id="btnSketch" style="min-height:40px;padding:7px 13px;font-size:14px">Draw Sketch</button>
            <button type="button" class="btn" id="btnMic" hidden style="min-height:40px;padding:7px 13px;font-size:14px">Voice Input</button>
            <span id="skStatus" class="say" style="margin:0"></span>
          </div>
          <div>
            <span id="cStatus" class="say" style="margin:0"></span>
            <button type="submit" class="btn go" id="cSend">Talk to System</button>
          </div>
        </div>
      </form>
      <div class="quick-play" aria-label="Jump straight into a game">
        <a class="btn go" href="https://play.ce-net.com/emberwild/">Play Emberwild</a>
        <a class="btn" href="https://play.ce-net.com/emberwild/?potato=1&amp;fps=120">⚡ 120 FPS Turbo</a>
        <a class="btn" href="https://play.ce-net.com/emberwild/?lite=1">📱 Classic Lite</a>
        <a class="btn" href="https://play.ce-net.com/play-api/dungeon/">The Dungeon (Co-op)</a>
        <a class="btn" href="https://play.ce-net.com/?launch=spacegame">Spacegame</a>
        <a class="btn" href="https://play.ce-net.com/?launch=ridgeworks">🏝️ Ridgeworks</a>
        <a class="btn" href="https://play.ce-net.com/?launch=everbrick">Everbrick</a>
        <a class="btn" href="https://play.ce-net.com/?launch=voxel-seas">Voxel Seas</a>
        <a class="btn" href="https://play.ce-net.com/?launch=replicate">Replicate</a>
        <a class="btn" href="https://music.ce-net.com/">♫ Harmony</a>
      </div>
    </section>

    <section class="part" aria-labelledby="dreamsH">
      <h2 id="dreamsH">The Dreams &amp; Personal Writing That Started Every Game</h2>
      <p>Spacegame, Ridgeworks (the Islands Factory game), Emberwild, Everbrick (the Lego game), and The Dungeon all came from real dreams Leif wrote down — rooted in his personal writing at <a href="https://rydenfalk.com/writing/" target="_blank" rel="noopener">rydenfalk.com/writing</a>.</p>
      <div class="dreams-grid" id="dreamOrigins">${dreamCards}</div>
    </section>

    <section class="part split">
      <div>
        <h2>Submit an Idea Card</h2>
        <p>Pitch directly onto the shared board, or tell the System above to save it for you.</p>
        <form id="ideaForm"><div class="fields">
          <label><span>Your name</span><input id="iAuthor" name="author" maxlength="32" required placeholder="Player" value="${esc(savedName)}"></label>
          <label><span>Game</span><select name="game">${gameOpts}</select></label>
          <label class="all"><span>Idea title</span><input name="title" required maxlength="100" placeholder="e.g. Sky Islands with Grapple Hooks &amp; Lava Dragons"></label>
          <label><span>Category</span><select name="kind"><option value="game-idea">Full Game Idea</option><option value="boss-mob">Boss / Creature</option><option value="item-weapon">Weapon / Power</option><option value="world-biome">World / Biome</option><option value="mechanic">Gameplay Mechanic</option><option value="speed-fix">Speed / Bug / Polish</option></select></label>
          <label><span>Excitement</span><select name="hype"><option value="must-build">MUST BUILD!</option><option value="epic" selected>Epic Idea</option><option value="cool">Cool Concept</option></select></label>
          <label class="all"><span>How does it play?</span><textarea name="body" rows="3" required maxlength="2000" placeholder="Rules, powers, art vibe, secrets…"></textarea></label>
        </div><button class="btn go">Post Idea</button><p class="say" id="iSay" role="status"></p></form>
      </div>
      <div>
        <h2>Co-op Codes &amp; Quick Wall</h2>
        <p>Drop a 6-digit Dungeon code, play invite, or quick thought for everyone.</p>
        <form id="wallForm"><div class="fields">
          <label><span>Your name</span><input id="wAuthor" name="author" maxlength="32" required placeholder="Player" value="${esc(savedName)}"></label>
          <label><span>Tag</span><select name="tag"><option value="note">Quick Note</option><option value="coop">Co-op Code</option><option value="concept">Concept Spark</option><option value="feedback">Playtest Note</option></select></label>
          <label class="all"><span>Message</span><input name="body" required maxlength="400" placeholder="Join my Dungeon room or drop a note…"></label>
        </div><button class="btn">Post to Wall</button></form>
        <div id="wallList" class="wall-list"><p class="muted">Loading wall…</p></div>
      </div>
    </section>

    <section class="part">
      <div class="find-top">
        <h2>Shared Idea &amp; Concept Board</h2>
        <input id="iFiltQ" type="search" placeholder="Search dreams &amp; ideas…" aria-label="Search ideas" style="width:min(240px,100%);min-height:42px;padding:7px 12px">
        <select id="iFiltGame" aria-label="Filter by game"><option value="all">All games</option>${gameOpts}</select>
        <select id="iFiltStage" aria-label="Filter by stage"><option value="all">All stages</option>${Object.entries(IDEA_STAGES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <button type="button" class="btn" id="iRefresh">Refresh</button>
      </div>
      <div id="ideaList" class="ideas-grid"><p class="muted">Loading ideas…</p></div>
    </section>
  </div>`;

  let stIdeas = [], stWall = [], stChat = [], skDirty = false, sending = false;
  const syncName = (v) => {
    v = (v || '').trim(); if (!v) return;
    try { localStorage.setItem('ce-play-name', v); } catch {}
    for (const id of ['#cAuthor', '#iAuthor', '#wAuthor']) { const el = $(id); if (el && el.value !== v) el.value = v; }
  };

  /* sketchpad */
  const cv = $('#skCv'), ctx = cv.getContext('2d');
  let skCol = '#ffc438', drawing = false;
  const clearSk = () => { ctx.fillStyle = '#090d16'; ctx.fillRect(0, 0, cv.width, cv.height); skDirty = false; $('#skStatus').textContent = ''; };
  clearSk();
  const pt = (ev) => { const r = cv.getBoundingClientRect(), t = ev.touches?.[0] || ev; return { x: (t.clientX - r.left) * (cv.width / r.width), y: (t.clientY - r.top) * (cv.height / r.height) }; };
  const sDown = (ev) => { ev.preventDefault(); drawing = true; const p = pt(ev); ctx.strokeStyle = skCol; ctx.lineWidth = skCol === '#090d16' ? 14 : 4; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + .1, p.y + .1); ctx.stroke(); skDirty = true; $('#skStatus').textContent = 'Sketch attached'; };
  const sMove = (ev) => { if (!drawing) return; ev.preventDefault(); const p = pt(ev); ctx.lineTo(p.x, p.y); ctx.stroke(); };
  const sUp = () => { drawing = false; };
  cv.addEventListener('mousedown', sDown); cv.addEventListener('mousemove', sMove); addEventListener('mouseup', sUp);
  cv.addEventListener('touchstart', sDown, { passive: false }); cv.addEventListener('touchmove', sMove, { passive: false }); cv.addEventListener('touchend', sUp);
  $('#skColors').onclick = (e) => { const b = e.target.closest('[data-col]'); if (!b) return; skCol = b.dataset.col; $$('#skColors button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
  $('#skClear').onclick = clearSk;
  $('#skHide').onclick = () => { $('#skBox').hidden = true; };
  $('#btnSketch').onclick = () => { $('#skBox').hidden = !$('#skBox').hidden; };

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    const mb = $('#btnMic'); mb.hidden = false;
    mb.onclick = () => { try { const r = new SR(); r.lang = 'en-US'; mb.textContent = 'Listening…'; r.onresult = (e) => { const t = e.results?.[0]?.[0]?.transcript || ''; if (t) $('#cInput').value = ($('#cInput').value ? $('#cInput').value + ' ' : '') + t; }; r.onend = r.onerror = () => { mb.textContent = 'Voice Input'; }; r.start(); } catch { mb.textContent = 'Voice Input'; } };
  }

  function drawChat() {
    const log = $('#chatLog'); if (!log) return;
    const intro = `<div class="cmsg assistant"><div class="ch"><b>CE-Net System</b> · Live Co-Creator</div><div class="cb">Hey! Tell me any game idea, boss, weapon, world, or mechanic you want to build — or draw a concept sketch! I will brainstorm with you live and automatically save your ideas onto the shared board on play.ce-net.com.</div></div>`;
    log.innerHTML = intro + stChat.map((m) => `<div class="cmsg ${esc(m.role)}"><div class="ch"><b>${esc(m.author)}</b> · ${relAgo(m.created_at)}</div><div class="cb">${esc(m.body)}</div>${m.sketch ? `<img src="${esc(m.sketch)}" alt="Concept sketch">` : ''}${m.linked_idea_id ? `<div class="csaved">Saved to Idea Board (#${m.linked_idea_id})</div>` : ''}</div>`).join('');
    log.scrollTop = log.scrollHeight;
  }
  function drawWall() {
    const el = $('#wallList'); if (!el) return;
    el.innerHTML = stWall.length ? stWall.map((w) => `<div class="witem"><small><b>${esc(w.author)}</b> · ${relAgo(w.created_at)}<span class="wtag">${esc(w.tag)}</span></small>${esc(w.body)}</div>`).join('') : '<p class="muted">No wall notes yet. Drop a co-op code or quick note!</p>';
  }
  function drawIdeas() {
    const el = $('#ideaList'); if (!el) return;
    const fg = $('#iFiltGame').value, fs = $('#iFiltStage').value, fq = ($('#iFiltQ')?.value || '').trim().toLowerCase();
    const rows = stIdeas.filter((x) => (fg === 'all' || x.game === fg) && (fs === 'all' || x.status === fs) && (!fq || (x.title + ' ' + x.body + ' ' + x.author + ' ' + (IDEA_GAMES[x.game] || '')).toLowerCase().includes(fq)));
    if (!rows.length) { el.innerHTML = '<p class="muted">No ideas match yet — pitch one to the System above!</p>'; return; }
    el.innerHTML = rows.map((it) => `<article class="icard${it.hype === 'must-build' ? ' must' : ''}">
      <div class="ipills"><span class="ipill">${esc(IDEA_GAMES[it.game] || it.game)}</span><span class="ipill">${esc(it.kind)}</span><span class="ipill st-${esc(it.status)}">${esc(IDEA_STAGES[it.status] || it.status)}</span></div>
      <h3>${esc(it.title)}</h3>
      <p>${esc(it.body)}</p>
      ${it.sketch ? `<img src="${esc(it.sketch)}" alt="Concept sketch">` : ''}
      <small style="color:var(--soft)">By <b style="color:var(--ink)">${esc(it.author)}</b> · ${relAgo(it.created_at)}${it.hype === 'must-build' ? ' · <b style="color:var(--sun)">MUST BUILD</b>' : ''}</small>
      <div class="iacts">
        <button type="button" class="btn" data-ivote="${it.id}">Boost (${it.votes})</button>
        <button type="button" class="btn" data-iriff="${esc(it.title)}">Brainstorm with System</button>
        <select data-istatus="${it.id}" aria-label="Stage">${Object.entries(IDEA_STAGES).map(([k, v]) => `<option value="${k}"${it.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
      </div>
      <div class="inotes">${(it.notes || []).map((n) => `<div class="inote"><b>${esc(n.author)}:</b> ${esc(n.body)}</div>`).join('')}
        <form class="inote-f" data-inote="${it.id}"><input maxlength="400" required placeholder="Add a concept note or reply…"><button class="btn" type="submit">Reply</button></form>
      </div></article>`).join('');
  }
  async function refreshIdeas() {
    try {
      const r = await fetch('/ideas-api/state', { signal: AbortSignal.timeout(8000) });
      const d = await r.json();
      if (!r.ok || !d.ok) return;
      stIdeas = d.ideas || []; stWall = d.wall || []; stChat = d.chat || [];
      drawChat(); drawWall(); drawIdeas();
    } catch { if ($('#chatLog')) $('#chatLog').innerHTML = '<p class="say bad">Could not reach the Ideas service right now. Press Refresh in a moment.</p>'; }
  }
  async function sendChat(custom) {
    if (sending) return;
    const msg = String(custom ?? $('#cInput').value).trim();
    const sketch = skDirty ? cv.toDataURL('image/png') : '';
    if (!msg && !sketch) return;
    const author = $('#cAuthor').value.trim() || savedName || 'Player';
    syncName(author);
    sending = true; $('#cSend').disabled = true; $('#cStatus').className = 'say'; $('#cStatus').textContent = 'System is thinking…';
    if (custom == null) $('#cInput').value = '';
    stChat.push({ role: 'user', author, body: msg || 'Check out my concept sketch!', sketch, created_at: Math.floor(Date.now() / 1000) });
    drawChat();
    try {
      const r = await post('/ideas-api/chat', { author, message: msg, sketch });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Could not reach System');
      $('#cStatus').textContent = d.saved_idea_id ? `Saved Idea #${d.saved_idea_id}!` : '';
      if (sketch) { clearSk(); $('#skBox').hidden = true; }
      await refreshIdeas();
    } catch (e) { $('#cStatus').className = 'say bad'; $('#cStatus').textContent = e.message || 'Try again in a moment'; }
    finally { sending = false; if ($('#cSend')) $('#cSend').disabled = false; }
  }

  $('#chatForm').onsubmit = (e) => { e.preventDefault(); sendChat(null); };
  $('#cInput').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(null); } };
  $('#cChips').onclick = (e) => { const b = e.target.closest('[data-prompt]'); if (b) sendChat(b.dataset.prompt); };
  $('#dreamOrigins').onclick = (e) => {
    const rb = e.target.closest('[data-dread]');
    if (rb) {
      const d = DREAM_ORIGINS.find((x) => x.id === rb.dataset.dread);
      if (!d) return;
      const sh = $('#sheet');
      sh.innerHTML = `<button class="x" data-close aria-label="Close">×</button><div class="sheet-body" style="max-width:68ch"><div class="dtag" style="color:var(--sun);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em">${esc(d.tag)}</div><h2 style="margin:6px 0 12px">${esc(d.title)}</h2>${(d.full || [d.summary]).map((p) => `<p style="color:var(--ink);line-height:1.6;margin:0 0 12px">${esc(p)}</p>`).join('')}<div class="btns" style="margin-top:16px">${d.links.map(([lbl, href], idx) => `<a class="btn${idx === 0 ? ' go' : ''}" href="${esc(href)}"${href.startsWith('https://rydenfalk.com') ? ' target="_blank" rel="noopener"' : ''}>${esc(lbl)}</a>`).join('')}<button type="button" class="btn" id="shRiff">Brainstorm with System</button></div></div>`;
      $('#shRiff', sh).onclick = () => { sh.close(); $('#cInput').value = d.riff; $('#cInput').focus(); scrollTo(0, 0); };
      sh.showModal();
      return;
    }
    const b = e.target.closest('[data-driff]');
    if (b) { $('#cInput').value = b.dataset.driff; $('#cInput').focus(); scrollTo(0, 0); }
  };
  $('#ideaForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); syncName(d.author);
    const say = $('#iSay'); say.className = 'say'; say.textContent = 'Saving…';
    try {
      const r = await post('/ideas-api/ideas', { ...d, sketch: skDirty ? cv.toDataURL('image/png') : '' });
      const j = await r.json(); if (!r.ok || !j.ok) throw new Error(j.error);
      e.target.title.value = ''; e.target.body.value = ''; if (skDirty) clearSk();
      say.textContent = 'Idea posted!'; await refreshIdeas();
    } catch (err) { say.className = 'say bad'; say.textContent = err.message || 'Could not save'; }
  };
  $('#wallForm').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); syncName(d.author);
    try { const r = await post('/ideas-api/wall', d); if ((await r.json()).ok) { e.target.body.value = ''; await refreshIdeas(); } } catch {}
  };
  $('#ideaList').onclick = async (e) => {
    const vb = e.target.closest('[data-ivote]');
    if (vb) { await post('/ideas-api/ideas/' + vb.dataset.ivote + '/vote', {}); refreshIdeas(); return; }
    const rb = e.target.closest('[data-iriff]');
    if (rb) { $('#cInput').value = `Let us brainstorm and expand this idea: "${rb.dataset.iriff}" — what cool mechanics, art, or secrets should we add?`; $('#cInput').focus(); scrollTo(0, 0); }
  };
  $('#ideaList').onchange = async (e) => {
    const sel = e.target.closest('[data-istatus]');
    if (sel) { await post('/ideas-api/ideas/' + sel.dataset.istatus + '/status', { status: sel.value }); refreshIdeas(); }
  };
  $('#ideaList').onsubmit = async (e) => {
    const fm = e.target.closest('[data-inote]'); if (!fm) return; e.preventDefault();
    const inp = $('input', fm), author = $('#cAuthor').value.trim() || savedName || 'Player';
    const r = await post('/ideas-api/ideas/' + fm.dataset.inote + '/notes', { author, body: inp.value });
    if ((await r.json()).ok) { inp.value = ''; refreshIdeas(); }
  };
  $('#iFiltGame').onchange = $('#iFiltStage').onchange = drawIdeas;
  if ($('#iFiltQ')) $('#iFiltQ').oninput = drawIdeas;
  $('#iRefresh').onclick = refreshIdeas;
  refreshIdeas();
  ideasTimer = setInterval(() => { if (view === 'game-room' && !sending) refreshIdeas(); else if (view !== 'game-room') clearInterval(ideasTimer); }, 25000);
}

/* moving around */
const VIEWS = { market, 'game-room': gameRoom, build, export: exporter, publish };
const VIEW_ALIAS = { ideas: 'game-room', gameroom: 'game-room' };
function show(v, push = true) {
  v = VIEW_ALIAS[v] || v;
  view = Object.hasOwn(VIEWS, v) ? v : 'market';
  $$('.tabs [data-view]').forEach((b) => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (push) history.pushState(null, '', view === 'market' ? '/' : `/#${view}`);
  VIEWS[view](); scrollTo(0, 0);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-view],[data-open],[data-kit],[data-kind],[data-tag],[data-pic],[data-close],[data-share],[data-report],[data-cmtab],[data-copy-text],[data-ce-copy],[data-jump],#tag,#siteReport'); if (e.target === $('#sheet')) return $('#sheet').close(); if (!t) return;
  const d = t.dataset;
  if (d.cmtab) { cmState.tab = d.cmtab; renderCeMarketGrid(); }
  else if (d.copyText) copy(d.copyText, d.copyLbl || 'text');
  else if (d.ceCopy) { copy(d.ceCopy, `${d.ceCopy} (open in CE Browser)`); }
  else if (d.jump) {
    e.preventDefault();
    if (view !== 'market') show('market');
    requestAnimationFrame(() => document.getElementById(d.jump)?.scrollIntoView({ behavior: 'smooth' }));
  }
  else if (d.view) show(d.view);
  else if (d.open) openGame(d.open);
  else if (d.kit) { kitFor = d.kit; $('#sheet').close(); show('export'); }
  else if (d.kind) { f.kind = d.kind; list(); }
  else if (d.tag) { f.tag = d.tag; $('#sheet').close(); if (view !== 'market') show('market'); else list(); $('#shelf').scrollIntoView(); }
  else if (d.pic) { $('.sheet-pic').src = d.pic; $$('[data-pic]').forEach((b) => b.setAttribute('aria-pressed', b === t)); }
  else if ('close' in d) $('#sheet').close();
  else if (d.report) { const g = games.find((x) => x.id === d.report); ceReport(g.id, g.title); }
  else if (d.share) { const g = games.find((x) => x.id === d.share), link = `https://play.ce-net.com/?game=${encodeURIComponent(g.id)}`; navigator.share ? navigator.share({ title: g.title, text: g.tagline, url: link }).catch(() => {}) : copy(link, 'the link'); }
  else if (t.id === 'tag') { f.tag = ''; list(); }
  else if (t.id === 'siteReport') ceReport();
});
function fromUrl() {
  const next = location.hash.slice(1) || 'market';
  const id = new URLSearchParams(location.search).get('game');
  if (next !== view || !$('#root').dataset.ready) show(next, false);
  $('#root').dataset.ready = 'true';
  if (id) openGame(id, false);
  else if ($('#sheet').open) $('#sheet').close();
}
addEventListener('popstate', fromUrl);

function mergeCatalog(curated, live) {
  const available = new Map(live.map(g => [g.id, g.play_url]));
  const ids = new Set(curated.map(g => g.id));
  // Older publishers silently export the first game when asked for an unknown ID.
  return curated.map(g => available.get(g.id) === g.play_url ? g : {...g, kit: false})
    .concat(live.filter(g => !ids.has(g.id)));
}
const snapshot = JSON.parse($('#storefront')?.textContent || 'null');
async function load() {
  let live = [];
  try {
    const response = await fetch('/play-api/list_games', {signal: AbortSignal.timeout(6000)});
    const data = await response.json();
    if (response.ok && Array.isArray(data.games)) live = data.games;
  } catch { /* The static catalog remains playable while the API is offline. */ }
  games = snapshot ? mergeCatalog(snapshot.catalog, live) : live;
  // Independently deployed games own their release number. Never label an older build in advance.
  for (const [id, path] of [['emberwild','/emberwild/version.txt'], ['the-dungeon','/play-api/dungeon/version.txt']]) {
    const game = games.find(g => g.id === id && !g.community);
    if (!game) continue;
    fetch(path, {cache:'no-store', signal:globalThis.AbortSignal?.timeout?.(3000)})
      .then(r => r.ok ? r.text() : '').then(text => {
        const version = text.trim();
        if (!versionLabel({version})) return;
        game.version = version;
        const row = document.querySelector('#games [data-open="'+id+'"]')?.closest('article');
        if (row) row.querySelector('.where').textContent = [where(game), game.friends && 'Multiplayer', versionLabel(game)].filter(Boolean).join(' · ');
      }).catch(() => {});
  }
}
const launch = new URLSearchParams(location.search).get('launch');
if (launch && snapshot && Object.hasOwn(snapshot.launchers, launch)) {
  const game = snapshot.catalog.find(g => g.id === launch);
  document.title = game.title + ' · play.ce-net.com';
  const frame = document.createElement('iframe');
  frame.title = game.title;
  frame.allowFullscreen = true;
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
  // Only game documents packaged from this revision can be launched.
  frame.srcdoc = snapshot.launchers[launch];
  document.body.replaceChildren(frame);
  frame.focus();
} else {
  load().then(fromUrl);
post('https://music.ce-net.com/ops/list_marketplace', { kind: 'song', status: 'published' }).then((r) => r.json()).then((j) => { songs = (j.items || []).slice(0, 6); renderMusic(); }).catch(() => {});
}
