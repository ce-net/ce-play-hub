# Contributing

Everyone is welcome: games, fixes, design, translations, better screenshots.

## Add a game

1. Add an entry to `games.json`:

```json
{
 "id": "nebula-drifter",
 "title": "Nebula Drifter",
 "tagline": "One plain sentence about what you do in it.",
 "category": "racing",
 "author": "Your name or team",
 "license": "GPL-3.0",
 "play_url": "https://game.yourdomain.com/",
 "github_url": "https://github.com/you/nebula-drifter",
 "runs_on": ["browser", "phone"],
 "friends": false,
 "kit": true,
 "screenshots": ["/play-static/screenshots/nebula-drifter-1.webp"],
 "tags": [],
 "description": "Two or three sentences.",
 "price": "FREE"
}
```

   `category`: adventure, action, strategy, racing, sandbox, puzzle, music, platformer, survival or simulation.
   `runs_on`: browser, phone, windows, mac, linux, android. Say phone only if you have played it with your thumbs.
2. Add a real screenshot from the game in both sizes. With ImageMagick:
   `magick shot.png -resize 1280x screenshots/nebula-drifter-1.webp` and
   `magick shot.png -resize 640x screenshots/nebula-drifter-1-s.webp`
3. Run `python3 server.py`, check that your game shows up with its picture, then open a pull request.

The game must be open source, free to play and safe for a family. No git? Use Publish on the site.

## Change the site

Run `python3 server.py`, edit, reload. Check it at 375 and 1440 pixels wide. Write short, plain texts.
