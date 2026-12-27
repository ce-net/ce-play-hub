# play.ce-net.com

A marketplace for free, open-source games: play in the browser or on a phone, download, start your own game with AI, get it ready for the stores, and publish it.

## Run it

Python 3.10 or newer, nothing to install:

```sh
python3 server.py            # http://127.0.0.1:4195, set PORT to change it
python3 server.py reports    # problem reports players sent, newest last
```

## What is where

- `games.json`: the games. Add yours with a pull request, see [CONTRIBUTING.md](CONTRIBUTING.md).
- `screenshots/`: two sizes per picture, `name-1.webp` (1280 wide) and `name-1-s.webp` (640 wide).
- `games/`: browser games hosted here, copied from their own repositories, with the report button added.
- `index.html`, `assets/site.css`, `assets/site.js`: the site. No build step.
- `assets/report.js`: a report button any game can use.
- `server.py`: the API, the store kit exporter, the starter ZIP and the MCP endpoint.
- `state/`: made at run time (published games, reports). Never served and never committed.

The server only hands out files from `screenshots/`, `assets/` and `games/`.

## Report button for your game

```html
<script src="https://play.ce-net.com/play-static/assets/report.js" data-game="your-game-id"></script>
```

Options are described at the top of the file. A report that cannot be sent stays on the device and is tried again.

## Licence

The site is AGPL-3.0. Every game keeps its own licence, named in `games.json`. Screenshots belong to the projects they show.

## Release checks

Run `node tests/catalog.cjs` and `node tests/catalog.cjs --integration` on an isolated worker. Confirm the five legacy IDs remain in the catalog, with Spacegame and Voxel Seas opening their own pages. Check browser navigation from the catalog to a game and back. Verify the four hosted game folders, the external Emberwild route, Dungeon multiplayer, CE OS, and the Harmony links.

Keep mutable state outside the release. Set PLAY_STATE_DIR to the existing persistent directory containing catalog.json and reports. An explicitly configured directory must already have a readable catalog. Preserve the existing public routes, peer registration authorization and gameplay services. The health endpoint includes catalog_sha256 to compare against games.json. A rollback must switch code only and retain the same state directory. Confirm a previously added community listing survives both switches before production activation.

## Serving the storefront with an older Play API

On an isolated worker with a clean archive, run `node tests/catalog.cjs --integration --storefront` and `python3 server.py storefront OUT COMMIT` using the full revision. The older service serves the homepage and media from disk. Its live API and state stay independent of this package. The package embeds the reviewed catalog and four game documents, appends live entries by ID and limits exports to listings the live API knows. Problem reports open GitHub Issues on these origins.

Stage the versioned assets under the existing public media root, verify their hashes and public delivery, then switch the homepage atomically. Check the previous homepage hash before switching. Roll back by restoring the verified prior homepage and keep both asset versions. Never replace private state. Verify the public homepage revision, visible listing count, game launches and API separately.

### Game market

The project directory uses a factual snapshot, separate from the launchable catalog and publisher API.
Run `python3 server.py market INPUT assets/market.json` with PyYAML and the following inputs.

* data/entries from Trilarion/opensourcegames 19df36d66a2915d2125fc8c0cf2798685fbb49b1 (CC0)
* data/games from opengaming/osgameclones 3a6994d85c9e007325a1040f439d778a7ca49a26 (CC BY 4.0, attribution in the market)
* apps.bin from ce-market da8fff8157fc903d3977465e419f4937caf4aea4
* android.json from https://f-droid.org/repo/index-v2.json packages in index order. Select metadata with a name and categories ending in " Game". Write arrays of package ID, en-US name (fallback first available), sourceCode, license and matching categories.

The importer filters reported licences and common utilities, collapses matching normalized titles or URLs, and skips curated duplicates. Data is incomplete. Shared names may hide distinct games, aliases and non-game projects can remain, upstream links may expire, and open code does not establish asset rights or playability. No third-party game content runs in the directory. The media-only legacy origin serves the same JSON bytes under a versioned .js path read by fetch.
