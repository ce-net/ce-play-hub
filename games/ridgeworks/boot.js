import { FONTS } from './fonts.js';
(async () => {
  const fetchText = async (name) => {
    const r = await fetch(new URL(name, import.meta.url));
    if (!r.ok) throw new Error('Could not load ' + name + ' (' + r.status + ')');
    return await r.text();
  };
  const blobUrl = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  const [coreTxt, threeTxt, utilTxt, physTxt, gameTxt] = await Promise.all([
    fetchText('./lib-core.js'),
    fetchText('./lib-three.js'),
    fetchText('./lib-util.js'),
    fetchText('./lib-physics.js'),
    fetchText('./game-source.js'),
  ]);
  const core = blobUrl(coreTxt);
  const three = blobUrl(threeTxt.replaceAll("'./three.core.js'", "'" + core + "'"));
  const utils = blobUrl(utilTxt.replaceAll("from 'three'", "from '" + three + "'"));
  const physics = blobUrl(physTxt);
  const [font, condensed] = FONTS;
  const game = gameTxt
    .replace("from 'three'", "from '" + three + "'")
    .replace("from 'cannon-es'", "from '" + physics + "'")
    .replace("from 'three/addons/utils/BufferGeometryUtils.js'", "from '" + utils + "'")
    .replace(/^import font from .*$/m, "const font='" + font + "'")
    .replace(/^import condensed from .*$/m, "const condensed='" + condensed + "'");
  await import(blobUrl(game));
})().catch((e) => {
  const box = document.getElementById('toast');
  if (box) { box.hidden = false; box.textContent = 'Startup failed • ' + e.message; }
  console.error(e);
});
