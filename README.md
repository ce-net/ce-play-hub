# ce-play-hub

Thin wrapper directory (contents: skills); the substantive code lives in the nested component.

Imported wholesale by the bulk preservation sweep of 2026-12-19 (Leif: “look everywhere and create proper git repos for ALL projects around”); contents committed exactly as found, no history before this point.

## Layout

- `.git`
- `.gitignore`
- `__pycache__`
- `index.html`
- `llms-full.txt`
- `llms.txt`
- `server.py`
- `skills`

## For agents

- Existing code here is canonical until deliberately refactored; never assume this import touched behavior.
- New production capability belongs in a Rust `.cell/` per `ce-fleet/standards/new-code-is-type-safe-rust.md`.
- Indexed by `ce-search` (repos/docs/cells sources); push convention: private `github.com/ce-net/<name>`.
