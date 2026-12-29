# `ce-play-hub-blood` (Pure Blood `0.0.26` 1:1 Server for `play.ce-net.com`)

Zero-dependency, 16-worker concurrent Pure Blood `0.0.26` HTTP/1.1 + WebSocket-passthrough server with 1:1 parity for `../server.py` (while keeping `server.py` intact as an instant rollback).

## Features & 1:1 Route Parity

- **Live Capability Proxy (`/play-api/dungeon/*` and `/dungeon/*`, `GET`, `POST`, `HEAD`, `WebSocket Upgrade`):**
  Exposes the underlying **`ce://dungeon`** capability directly — connecting to local co-located `127.0.0.1:8667` (`CE_PLAY_DUNGEON_PORT`) or distributed `ce-scale` PQC router `127.0.0.1:7780` (`CE_SCALE_ROUTER_PORT`) with `Host: dungeon` and path rewrite (`/play-api/dungeon/release.txt` -> `/release.txt`), controlled by `CE_PLAY_PREFER_CE_SCALE=1` with automatic fallback, 300-connection cap, 6 MiB POST limit, and full-duplex non-blocking WebSocket relay (75s idle timeout).
- **Health & Capability Discovery:**
  - `GET /play-api/health` & `GET /health` -> `{"ok":true,"service":"ce-play-hub","runtime":"blood-0.0.26",...}`
  - `GET /.well-known/ce-play.json` -> exact JSON schema with `"capabilities":{"dungeon":{"ce_uri":"ce://dungeon","public_url":"https://play.ce-net.com/play-api/dungeon/"}}`
- **Catalog & MCP:**
  - `GET` / `POST /play-api/list_games` -> merges `games.json` (curated wins on duplicate `id`) with `state/catalog.json` + `peers`
  - `POST /play-api/mcp` -> JSON-RPC 2.0 MCP endpoint (`initialize`, `tools/list`, `tools/call`)
  - `POST /play-api/report` -> rate-limited, deduplicated bug report intake into `state/reports.jsonl`
  - `POST /play-api/register_peer` -> constant-time `CE_PLAY_ADMIN_TOKEN` guard (`401` fail-closed)
  - `GET` / `POST /os*` & `/play-api/os*` -> loopback proxy to `ce-os` (`127.0.0.1:4198`)
- **Static & Docs (`GET` & `HEAD`):**
  - `/`, `/store`, `/index.html`, `/llms.txt`, `/llms-full.txt`, `/skills/*`, `/play-static/*`, `/screenshots/*`
  - Fail-closed pre-normalization path traversal rejection (`..`, `%2e%2e`, `%252e`, `\`, NUL, control chars -> `403 PathTraversalDenied`)
  - Hidden dot-file rejection (`.env`, `.git`, `.DS_Store` -> `403 HiddenFileDenied`)
  - Public directory allowlist (`screenshots`, `assets`, `games` only -> non-public returns `404`) + canonical `Fs.resolve` symlink containment

## Build, Test & Run

```bash
cd blood-server

# 1. Pure Blood VM unit tests
blood test --engine vm

# 2. Typecheck & lint (0 findings)
blood check && blood lint

# 3. Native release binary
blood build --release --opt 3 -o bin/ce-play-hub-blood

# 4. Run (binds loopback 127.0.0.1 only)
PORT=4195 PLAY_ROOT=.. ./bin/ce-play-hub-blood
```
