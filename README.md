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
