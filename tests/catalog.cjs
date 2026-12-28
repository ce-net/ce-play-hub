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
if (process.argv.includes('--integration')) integration().catch(e => { console.error(e); process.exitCode = 1; });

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
