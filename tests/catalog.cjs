// foreman/win-8582.1 – run with node tests/catalog.cjs from the repository root.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('assets/site.js', 'utf8');
const indexHtml = fs.readFileSync('index.html', 'utf8');
assert.ok(indexHtml.includes('data-view="game-room"'), 'Game Room tab button present in index.html');
assert.ok(source.includes('function gameRoom()') && source.includes('/ideas-api/chat') && source.includes('DREAM_ORIGINS'), 'Game Room live System Chat & Leif Dream Origins present in site.js');
new vm.Script(source);
const {games} = JSON.parse(fs.readFileSync('games.json','utf8'));
const context = {matchMedia: () => ({matches: false}), catalog: games};
vm.runInNewContext(source.slice(0, source.indexOf('function list()')) +
  '\ngames = catalog; globalThis.api = {f, matches, go, card, versionLabel};', context);
const {f, matches, go} = context.api;
assert.equal(new Set(games.map(g => g.id)).size, games.length);
assert.equal(matches().length, games.length);
Object.assign(f, {multiplayer: true, on: 'browser'});
assert.ok(matches().some(g => g.id === 'the-dungeon'));
assert.ok(matches().every(g => g.friends && g.runs_on.includes('browser')));
Object.assign(f, {multiplayer:false, on:'all'});
for (const id of ['spacegame','ridgeworks','voxel-seas','replicate','everbrick']) {
  const game = games.find(g => g.id === id);
  const html = fs.readFileSync('games/'+id+'/index.html','utf8');
  const build = html.match(/data-version="([0-9a-f]{7})"/)[1];
  assert.ok(game.version.endsWith('+' + build));
  assert.ok(html.includes('name="game-version" content="'+game.version+'"'));
  assert.ok(context.api.card(game).includes('v'+game.version));
}
assert.equal(context.api.versionLabel({version:'v0.2.0'}), 'v0.2.0');
assert.equal(context.api.versionLabel({version:'<html>'}), '');
f.kind = 'apps';
const apps = Array.from(matches());
assert.ok(apps.some(g => g.id === 'harmony'));
assert.ok(apps.some(g => g.id === 'vitruvian'));
assert.ok(apps.every(g => g.type === 'app' && go(g).includes('>Open</a>')));
f.q = 'design-vitruvian';
assert.equal(matches()[0].id, 'vitruvian');
f.on = 'phone';
assert.equal(matches().length, 0);
Object.assign(f, {on: 'all', kind: 'music', q: 'Harmony'});
assert.equal(matches()[0].id, 'harmony');
Object.assign(f, {kind: 'all', q: 'voxel_seas'});
assert.match(go(matches()[0]), />Play<\/a>/);
console.log(JSON.stringify({total: games.length, apps: apps.map(g => g.id)}));
for (const id of ['emberwild','the-dungeon','harmony','voxel-seas','spacegame']) {
  assert.ok(games.find(g => g.id === id), 'Missing live listing ' + id);
}
assert.ok(games.length >= 35);
for (const id of ['voxel-seas','spacegame']) {
  const g = games.find(item => item.id === id);
  assert.match(g.play_url, new RegExp('/play-static/games/' + id + '/$'));
  assert.ok(g.publishers.includes('steam'));
}
Object.assign(f, {q:'', sort:'az'});
assert.deepEqual(Array.from(matches(), g => g.title),
  games.map(g => g.title).sort((a,b) => a.localeCompare(b)));
Object.assign(f, {on:'store:web'});
assert.ok(matches().length > 0 && matches().every(g => g.kit !== false));

// foreman/win-4b20. Real HTTP requests, isolated copy of the pre-upgrade state.
async function integration() {
  const {spawn} = require('node:child_process');
  const path = require('node:path');
  const state = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'play-test-'));
  const file = path.join(state, 'catalog.json');
  const original = JSON.stringify({games: [{id:'spacegame', play_url:'/old'}, {id:'community'}],
    peers:[{id:'music'}]});
  fs.writeFileSync(file, original);
  const child = spawn('python3', ['server.py'], {
    env:{...process.env, PORT:'0', PLAY_STATE_DIR:state, CE_PLAY_ADMIN_TOKEN:''},
    stdio:['ignore','pipe','inherit']
  });
  const done = require('node:events').once(child, 'close');
  const timer = setTimeout(() => child.kill(), 10000);
  try {
    const [line] = await Promise.race([require('node:events').once(child.stdout,'data'),
      done.then(() => { throw Error('Server exited during startup'); })]);
    const base = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const get = (url, opts) => fetch(base + url, opts);
    for (const opts of [{}, {method:'POST',body:'{}'}]) {
      const result = await (await get('/play-api/list_games', opts)).json();
      assert.equal(result.count, games.length + 1);
      assert.equal(result.games.find(g => g.id === 'spacegame').play_url,
                   games.find(g => g.id === 'spacegame').play_url);
      assert.equal(result.games.at(-1).id, 'community');
      assert.deepEqual(result.peers, [{id:'music'}]);
    }
    assert.equal((await (await get('/.well-known/ce-play.json')).json()).games_count, games.length+1);
    assert.equal((await get('/play-static/assets/site.css')).status, 200);
    assert.equal((await get('/play-static/state/catalog.json')).status, 404);
    assert.equal((await get('/play-api/register_peer', {method:'POST',body:'{}'})).status, 401);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    console.log('HTTP catalog, state preservation and peer permissions passed');
  } finally {
    clearTimeout(timer);
    child.kill();
    await done;
    fs.rmSync(state, {recursive:true, force:true});
  }
}

// 3-layer recursive aggregator (play.ce-net.com -> ce://games -> ce://market) + CE-SCOPE-20 + fail-closed /mcp
async function marketIntegration() {
  const http = require('node:http');
  const {spawn} = require('node:child_process');
  const path = require('node:path');
  const events = require('node:events');

  const poisonedCatalog = {
    ok: true,
    uri: 'ce://market',
    items: [
      { id: 'cap-compute-gpu', uri: 'ce://cell/compute.market', title: 'CE-Net Distributed GPU / Compute Slot', kind: 'Compute', currency: 'USD', unit_minor: 2500, seller_id: 'ce-compute-market', unit: 'hour', visibility: 'PublicCommercial', org_id: '', owner_device_id: '' },
      { id: 'svc-pcb-proto', uri: 'ce://market/Services/sproto', title: 'Shenzhen 4-Layer PCB + SMT Prototype Turnkey', kind: 'Factory', currency: 'USD', unit_minor: 14900, seller_id: 'ce-net/factories', unit: 'run', visibility: 'PublicCommercial', org_id: '', owner_device_id: '' },
      { id: 'git.forge', uri: 'ce://git', title: 'CE-Net Self-Hosted Git Forge', kind: 'Capability', currency: 'USD', unit_minor: 0, seller_id: 'ce-net', unit: 'read', visibility: 'PublicOpenSource', org_id: '', owner_device_id: '' },
      { id: 'cap-foreman', uri: 'ce://foreman', title: 'Foreman Command Hub', kind: 'Capability', currency: 'USD', unit_minor: 0, visibility: 'OrgInternal', org_id: 'ce-net' },
      { id: 'cap-accounting', uri: 'ce://accounting', title: 'Double-Entry Blood Accounting', kind: 'Capability', currency: 'USD', unit_minor: 0, visibility: 'OrgInternal' },
      { id: 'cap-ocean-core', uri: 'ce://ocean-core', title: 'Ocean Private Document Index', kind: 'Capability', currency: 'USD', unit_minor: 0, visibility: 'OrgInternal' },
      { id: 'cap-ceo-radar', uri: 'ce://ceo-radar', title: 'CEO Radar Internal', kind: 'Capability', currency: 'USD', unit_minor: 0, visibility: 'OrgInternal' },
      { id: 'ce.memory', uri: 'ce://memory', title: 'Shared memory and knowledge graph', kind: 'Capability', currency: 'USD', unit_minor: 0, visibility: 'PublicOpenSource' },
      { id: 'cap-foreman-mislabeled', uri: 'ce://foreman', title: 'Mislabeled Foreman', kind: 'Capability', currency: 'USD', unit_minor: 0, visibility: 'PublicOpenSource' },
      { id: 'bad-loopback', uri: 'http://127.0.0.1:7780/ce/market', title: 'Loopback Item', kind: 'Cell', visibility: 'PublicOpenSource' },
      { id: 'bad-path', uri: 'ce://safe-slug', title: 'Personal Path Leak', description: 'Stored at /Users/alice/private', kind: 'Cell', visibility: 'PublicOpenSource' },
      { id: 'bad-secret', uri: 'ce://secret-item', title: 'API Key Leak sk-live-secret1234567890abcdef', kind: 'Cell', visibility: 'PublicOpenSource' },
      { id: 'bad-org-scoped', uri: 'ce://custom-app', title: 'Org Scoped Item', kind: 'App', visibility: 'PublicOpenSource', org_id: 'private-org' },
    ],
  };
  const poisonedBundles = {
    ok: true,
    uri: 'ce://market',
    bundles: [
      { id: 'ce-net-games-creator-pack', title: 'CE-Net Games & Creator Pack', version: '2.0.0', visibility: 'PublicOpenSource', packages: ['dungeon', 'emberwild', 'foreman', 'accounting', 'harmony'], capability_uri: 'ce://market/bundles/ce-net-games-creator-pack' },
      { id: 'ce-net-internal-ops', title: 'Internal Ops Bundle', version: '2.0.0', visibility: 'OrgInternal', org_id: 'ce-net', packages: ['foreman', 'accounting', 'ocean-core', 'ceo-radar'], capability_uri: 'ce://market/bundles/ce-net-internal-ops' },
    ],
  };

  function assertNoLeaks(raw) {
    const low = raw.toLowerCase();
    for (const bad of ['orginternal', 'ce://foreman', 'ce://accounting', 'ce://ocean-core', 'ce://memory', 'ce://ceo-radar', 'cap-foreman', 'cap-accounting', 'cap-ocean-core', 'cap-ceo-radar', 'ce-net-internal-ops', '127.0.0.1', 'localhost', '/users/', 'sk-live-']) {
      assert.ok(!low.includes(bad), 'Forbidden leak in public payload: ' + bad);
    }
  }

  const mockMarket = http.createServer((req, res) => {
    const payload = req.url.startsWith('/api/bundles') ? poisonedBundles : poisonedCatalog;
    const body = JSON.stringify(payload);
    res.writeHead(200, {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body)});
    res.end(body);
  });
  await new Promise(resolve => mockMarket.listen(0, '127.0.0.1', resolve));
  const mockUrl = `http://127.0.0.1:${mockMarket.address().port}`;

  const state = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'play-mkt-test-'));
  fs.writeFileSync(path.join(state, 'catalog.json'), JSON.stringify({games: [], peers: []}));

  async function spawnSrv(extraEnv) {
    const child = spawn('python3', ['server.py'], {
      env: {...process.env, PORT: '0', PLAY_STATE_DIR: state, CE_PLAY_ADMIN_TOKEN: '', CE_MARKET_CACHE_TTL: '0', ...extraEnv},
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const done = events.once(child, 'close');
    const [line] = await Promise.race([events.once(child.stdout, 'data'), done.then(() => { throw Error('Server exited'); })]);
    const base = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    return {child, done, base};
  }

  const procs = [];
  try {
    // Layer 2: ce://games consuming mock ce://market
    const gamesNode = await spawnSrv({CE_PLAY_ROLE: 'games', CE_MARKET_UPSTREAM: mockUrl});
    procs.push(gamesNode);
    // Layer 3: play.ce-net.com consuming ce://games (direct market disabled to prove real recursion)
    const edgeNode = await spawnSrv({CE_PLAY_ROLE: 'edge', CE_GAMES_UPSTREAM: gamesNode.base, CE_MARKET_UPSTREAM: 'off'});
    procs.push(edgeNode);

    const req = async (base, p, opts) => {
      const r = await fetch(base + p, opts);
      const raw = await r.text();
      return {status: r.status, raw, json: JSON.parse(raw)};
    };

    const st = await req(edgeNode.base, '/play-api/market/status');
    assert.equal(st.status, 200);
    assertNoLeaks(st.raw);
    assert.equal(st.json.live_connected, true);
    assert.equal(st.json.upstream_source, 'live:ce://games->ce://market');
    assert.deepEqual(st.json.aggregator_chain, ['play.ce-net.com', 'ce://games', 'ce://market']);
    assert.deepEqual(st.json.passkey_locks, ['Pay', 'SignLegal', 'PermanentDelete', 'ExternalSend']);

    const cat = await req(edgeNode.base, '/play-api/market/catalog');
    assert.equal(cat.status, 200);
    assertNoLeaks(cat.raw);
    assert.ok(cat.json.items.every(it => it.visibility === 'PublicOpenSource' || it.visibility === 'PublicCommercial'));
    const ids = new Set(cat.json.items.map(it => it.id));
    assert.ok(ids.has('cap-compute-gpu') && ids.has('svc-pcb-proto') && ids.has('git.forge'));

    const filtered = await req(edgeNode.base, '/play-api/market/catalog?kind=Compute&currency=USD&q=gpu');
    assert.equal(filtered.status, 200);
    assertNoLeaks(filtered.raw);
    assert.deepEqual(filtered.json.items.map(it => it.id), ['cap-compute-gpu']);

    const buns = await req(edgeNode.base, '/play-api/market/bundles');
    assert.equal(buns.status, 200);
    assertNoLeaks(buns.raw);
    assert.deepEqual(buns.json.bundles.map(b => b.id), ['ce-net-games-creator-pack']);
    assert.ok(!buns.json.bundles[0].packages.includes('foreman'));

    for (const capPath of ['/.well-known/ce-capability.json', '/play-api/capability.json']) {
      const cap = await req(edgeNode.base, capPath);
      assert.equal(cap.status, 200);
      assertNoLeaks(cap.raw);
      assert.equal(cap.json.standard, 'CE-PIPELINE-STD-1.0');
      assert.deepEqual(cap.json.recursive_chain, ['play.ce-net.com', 'ce://games', 'ce://market']);
    }

    const gcap = await req(gamesNode.base, '/.well-known/ce-capability.json');
    assert.equal(gcap.status, 200);
    assert.deepEqual(gcap.json.depends_on, ['ce://market']);
    assert.deepEqual(gcap.json.recursive_chain, ['ce://games', 'ce://market']);

    const lg = await req(edgeNode.base, '/play-api/list_games');
    assert.equal(lg.status, 200);
    assertNoLeaks(lg.raw);
    const dungeon = lg.json.games.find(g => g.id === 'the-dungeon');
    assert.equal(dungeon.version, '0.5.0');
    assert.equal(dungeon.ce_uri, 'ce://dungeon');
    assert.equal(dungeon.market_id, 'game-the-dungeon');
    assert.equal(dungeon.market_url, 'ce://market/items/game-the-dungeon');
    assert.equal(dungeon.trust_verified, true);

    for (const mcpPath of ['/mcp', '/play-api/mcp']) {
      const mcpGet = await req(edgeNode.base, mcpPath);
      assert.equal(mcpGet.status, 200);
      assertNoLeaks(mcpGet.raw);
      assert.equal(mcpGet.json.mode, 'read-only-public');

      for (const body of [
        {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2024-11-05'}},
        {jsonrpc: '2.0', id: 2, method: 'tools/list', params: {}},
        {jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'play.list_games', arguments: {q: 'dungeon'}}},
        {jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'market.search', arguments: {kind: 'Factory'}}},
        {jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'market.bundles', arguments: {}}},
        {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'market.status', arguments: {}}},
      ]) {
        const r = await req(edgeNode.base, mcpPath, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
        assert.equal(r.status, 200);
        assertNoLeaks(r.raw);
      }

      for (const denied of [
        {jsonrpc: '2.0', id: 10, method: 'tools/call', params: {name: 'publish_game', arguments: {title: 'Evil'}}},
        {jsonrpc: '2.0', id: 11, method: 'tools/call', params: {name: 'register_peer', arguments: {}}},
        {jsonrpc: '2.0', id: 12, method: 'tools/call', params: {name: 'market.payout', arguments: {amount: 999}}},
        {jsonrpc: '2.0', id: 13, method: 'tools/call', params: {name: 'escrow.release', arguments: {}}},
        {jsonrpc: '2.0', id: 14, method: 'tools/call', params: {name: 'market.search', arguments: {q: 'OrgInternal'}}},
        {jsonrpc: '2.0', id: 15, method: 'tools/call', params: {name: 'market.search', arguments: {include_org: true}}},
      ]) {
        const r = await req(edgeNode.base, mcpPath, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(denied)});
        assert.equal(r.status, 403, 'Expected fail-closed 403 on ' + mcpPath + ' for ' + denied.params.name);
        assertNoLeaks(r.raw);
      }
    }

    // Fail-closed offline fallback test
    const offlineNode = await spawnSrv({CE_PLAY_ROLE: 'edge', CE_GAMES_UPSTREAM: 'http://127.0.0.1:1', CE_MARKET_UPSTREAM: 'http://127.0.0.1:1'});
    procs.push(offlineNode);
    const ost = await req(offlineNode.base, '/play-api/market/status');
    assert.equal(ost.status, 200);
    assertNoLeaks(ost.raw);
    assert.equal(ost.json.live_connected, false);
    assert.equal(ost.json.upstream_source, 'bundled:public-snapshot');
    assert.ok(ost.json.item_count >= 15 && ost.json.bundle_count >= 5);

    console.log('3-layer recursive aggregator (play.ce-net.com -> ce://games -> ce://market), CE-SCOPE-20 scrub & fail-closed /mcp passed');
  } finally {
    for (const p of procs) {
      p.child.kill();
      await p.done;
    }
    mockMarket.close();
    fs.rmSync(state, {recursive: true, force: true});
  }
}
if (process.argv.includes('--integration')) integration().then(() => marketIntegration()).catch(e => { console.error(e); process.exitCode = 1; });
if (process.argv.includes('--market')) marketIntegration().catch(e => { console.error(e); process.exitCode = 1; });

// An origin that only serves a homepage and media can still host the full catalog.
if (process.argv.includes('--storefront')) {
  const {execFileSync} = require('node:child_process');
  const state = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'play-store-'));
  try {
    const rev = 'a'.repeat(40);
    execFileSync('python3', ['server.py', 'storefront', state, rev]);
    const html = fs.readFileSync(state + '/index.html','utf8');
    const data = JSON.parse(html.match(/<script id="storefront" type="application\/json">(.*?)<\/script>/s)[1]);
    assert.equal(data.revision, rev);
    const raw = fs.readFileSync("assets/market.json","utf8");
    assert.equal(fs.readFileSync(html.match(/data-directory="([^"]+)"/)[1].replace("/play-static/", state + "/"),"utf8"),raw);
    const projects = JSON.parse(raw);
    assert.ok(projects.length > 3000);
    assert.equal(new Set(projects.map(row => row[3].toLowerCase())).size, projects.length);
    for (const [title, provider, lic, href,,,, install] of projects) {
      assert.ok(title && provider && lic && new URL(href).protocol === "https:");
      if (install) assert.equal(new URL(install).hostname, "f-droid.org");
    }
    const assets = [...html.matchAll(/(?:src|href)="(\/play-static\/[^"]+)"/g)];
    assert.ok(assets.length >= 4);
    for (const [, url] of assets) assert.ok(fs.existsSync(url.replace('/play-static/', state + '/')), url);
    assert.deepEqual(Object.keys(data.launchers).sort(), ['everbrick','replicate','ridgeworks','spacegame','voxel-seas']);
    for (const [id, page] of Object.entries(data.launchers)) {
      const version = data.catalog.find(g => g.id === id).version;
      assert.ok(page.includes('<span id="ceVersion">v' + version + '</span>'));
      assert.ok(page.includes('<base href="/play-static/screenshots/play-aaaaaaaaaaaa/games/' + id + '/">'));
      assert.ok(data.catalog.some(g => g.play_url === 'https://play.ce-net.com/?launch=' + id));
    }
    for (const game of data.catalog) {
      for (const url of game.screenshots) {
        const path = url.replace('/play-static/', state + '/');
        assert.ok(fs.existsSync(path), path);
        assert.ok(fs.existsSync(path.replace('.webp','-s.webp')), path);
      }
    }
    const merge = vm.runInNewContext('(' + source.slice(source.indexOf('function mergeCatalog('),
      source.indexOf('const snapshot =')) + ')');
    const mixed = merge(data.catalog, [{id:'spacegame',play_url:'old'}, {id:'extra'}]);
    assert.equal(mixed.length, games.length + 1);
    assert.ok(mixed.find(g => g.id === 'spacegame').play_url.endsWith('?launch=spacegame'));
    assert.equal(mixed.find(g => g.id === "spacegame").kit, false);
    assert.equal(mixed.find(g => g.id === 'everbrick').kit, false);
    assert.equal(merge(data.catalog, []).length, games.length);
    console.log('Storefront package, launchers, screenshots and mixed catalog passed');
  } finally { fs.rmSync(state, {recursive:true, force:true}); }
}
