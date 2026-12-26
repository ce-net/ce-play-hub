// foreman/win-8582.1 – run with node tests/catalog.cjs from the repository root.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('assets/site.js', 'utf8');
new vm.Script(source);
const {games} = JSON.parse(fs.readFileSync('games.json','utf8'));
const context = {matchMedia: () => ({matches: false}), catalog: games};
vm.runInNewContext(source.slice(0, source.indexOf('function list()')) +
  '\ngames = catalog; globalThis.api = {f, matches, go};', context);
const {f, matches, go} = context.api;
assert.equal(new Set(games.map(g => g.id)).size, games.length);
assert.equal(matches().length, games.length);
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
