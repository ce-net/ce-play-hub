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
const f = { kind: 'all', on: 'all', q: '', tag: '', sort: 'featured' };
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
function matches() {
  const words = f.q.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  return games.filter((g) => inKind(g, f.kind)
    && (f.on === 'all' || (f.on.startsWith('store:') ? g.kit !== false && (g.publishers || []).includes(f.on.slice(6)) : f.on === 'friends' ? g.friends : runs(g).includes(f.on)))
    && (!f.tag || (g.tags || []).includes(f.tag))
    && words.every((word) => `${g.id} ${g.type === 'app' ? 'apps' : 'games'} ${g.title} ${g.tagline} ${g.description} ${g.author} ${(g.tags || []).join(' ')} ${KINDS[kind(g)]}`.toLowerCase().includes(word)))
    .map((g, i) => [g, i]).sort(([a, i], [b, j]) => f.sort === 'az' ? a.title.localeCompare(b.title)
      : onPhone ? runs(b).includes('phone') - runs(a).includes('phone') || i - j : i - j).map(([g]) => g);
}
function card(g) {
  const s = (g.screenshots || [])[g.cover || 0];
  return `<article class="game"><button class="pic" data-open="${esc(g.id)}" aria-label="About ${esc(g.title)}">${s ? `<img src="${url(small(s))}" srcset="${url(small(s))} 640w, ${url(s)} 1280w" sizes="(max-width:760px) 100vw, (max-width:900px) 50vw, 40vw" alt="" loading="lazy">` : `<span class="noshot">${esc(g.title)}</span>`}</button>
    <div class="row"><div><h3><button data-open="${esc(g.id)}">${esc(g.title)}</button></h3><p>${esc(g.tagline)}</p><p class="where">${esc(where(g))}</p></div>${go(g)}</div></article>`;
}
function list() {
  const m = matches(), all = f.kind === 'all' && f.on === 'all' && !f.q && !f.tag;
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
        <div class="btns">${go(g)}<button class="btn" data-open="${esc(g.id)}">Game details</button></div>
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
  <section id="directory" aria-label="Game market">Loading the project directory…</section>
  <section class="shelf" id="shelf"><div class="find"><div class="find-top"><h2>Games and apps <span id="count" role="status"></span></h2>
      <input type="search" id="q" placeholder="Search games, apps and creators" aria-label="Search games, apps and creators" value="${esc(f.q)}">
      <select id="on" aria-label="Where it plays">${opt('all', 'All devices')}<optgroup label="Plays on">${Object.entries(RUNS).map(([k, v]) => opt(k, v)).join('')}</optgroup><optgroup label="Playing together">${opt('friends', 'Together with friends')}</optgroup><optgroup label="Store kit ready for">${Object.entries(STORES).map(([k, v]) => opt('store:' + k, v)).join('')}</optgroup></select>
      <select id="sort" aria-label="Order">${[['featured', 'Featured first'], ['az', 'A to Z']].map(([k, v]) => `<option value="${k}"${f.sort === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="kinds" role="group" aria-label="Category">${kinds.map((k) => `<button data-kind="${k}">${KINDS[k]}</button>`).join('')}</div>
      <button class="link" id="tag" hidden></button></div>
    <div id="games" class="games"></div>
    <div class="empty" id="none" hidden><p>No matches. Try fewer filters, or add the one you were looking for.</p><div class="btns"><button class="btn go" id="clear">Show everything</button><button class="btn" data-view="publish">Publish a game</button></div></div></section>
  <aside class="terms"><h2>Open by design</h2><p>Play for free, explore the source, or build your own version. Check each project’s licence for sharing and commercial use. Credit ce-net, play.ce-net.com and Harmony when adapting ce-net games.</p><button class="btn" data-view="build">Start building →</button></aside>
  <div id="music"></div>`;
  renderMusic();
  spotlight();
  loadDirectory();
  list();
  $('#q').oninput = (e) => { f.q = e.target.value; list(); };
  $('#on').onchange = (e) => { f.on = e.target.value; list(); };
  $('#sort').onchange = (e) => { f.sort = e.target.value; list(); };
  $('#clear').onclick = () => { Object.assign(f, { kind: 'all', on: 'all', q: '', tag: '' }); $('#q').value = ''; $('#on').value = 'all'; list(); };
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
    <div class="btns">${go(g)}${g.github_url ? `<a class="btn" href="${url(g.github_url)}" target="_blank" rel="noopener">Source code</a>` : ''}${g.kit !== false ? `<button class="btn" data-kit="${esc(g.id)}">Store kit</button>` : ''}<button class="btn" data-share="${esc(g.id)}">Share</button><button class="btn" data-report="${esc(g.id)}">${snapshot ? 'Report on GitHub (public)' : 'Report a problem'}</button></div>
    <dl class="facts"><dt>Made by</dt><dd>${esc(g.author)}</dd><dt>Plays on</dt><dd>${esc(where(g))}</dd>${g.publishers?.length ? `<dt>Platforms</dt><dd>${esc(g.publishers.map(k => STORES[k] || k).join(', '))}</dd>` : ''}<dt>Licence</dt><dd>${esc(g.license)}</dd>${g.friends ? '<dt>Friends</dt><dd>You can play together</dd>' : ''}</dl>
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

/* moving around */
const VIEWS = { market, build, export: exporter, publish };
function show(v, push = true) {
  view = Object.hasOwn(VIEWS, v) ? v : 'market';
  $$('.tabs [data-view]').forEach((b) => b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (push) history.pushState(null, '', view === 'market' ? '/' : `/#${view}`);
  VIEWS[view](); scrollTo(0, 0);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-view],[data-open],[data-kit],[data-kind],[data-tag],[data-pic],[data-close],[data-share],[data-report],#tag,#siteReport'); if (e.target === $('#sheet')) return $('#sheet').close(); if (!t) return;
  const d = t.dataset;
  if (d.view) show(d.view);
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
