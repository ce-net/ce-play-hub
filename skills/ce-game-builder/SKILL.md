---
name: ce-game-builder
description: Build, host, add real-time Harmony audio, export for Steam/itch.io/Epic/GOG/Mobile, and publish open-source games on play.ce-net.com using MCP and open ce-net protocols.
---

# CE Game Builder Skill (`play.ce-net.com` + `music.ce-net.com`)

Use this skill whenever the user wants to create a game, fork Emberwild, add real-time procedural music/SFX via Harmony, self-host on their own domain, export to Steam/itch.io/Epic/GOG/Mobile, or publish to `https://play.ce-net.com`.

## 1. Connect MCP Endpoints First
Add both Streamable HTTP MCP servers if not already configured:
- Games & Publishing MCP: `https://play.ce-net.com/play-api/mcp`
- Harmony Audio & AI Music MCP (25 tools): `https://music.ce-net.com/mcp`

## 2. Choose the Fastest Starting Path
- **New 3D / 2D Browser Game:** Download a pre-wired starter via `POST https://play.ce-net.com/play-api/download_game_starter_zip` (`template: "3d_three" | "2d_arcade" | "rust_mp"`). It includes `index.html`, `game.js`, Harmony WebAudio hook, `ce-game.json`, `.mcp.json`, `llms.txt`, and the required `"Powered by ce-net"` credits badge.
- **Full 3D Voxel World + Rust Multiplayer:** Fork `https://github.com/Leif-Rydenfalk/emberwild` (includes `server-mp-rs/` zero-dep 20Hz authoritative Rust multiplayer server with bad-internet testing).

## 3. Add Real-Time Music & Soundtracks via Harmony
- Call `ai_compose_song` or `ai_design_instrument` on `https://music.ce-net.com/mcp`, or embed `https://github.com/Leif-Rydenfalk/harmony` (MIT) as a standalone dependency (`"harmony": "github:Leif-Rydenfalk/harmony"`).

## 4. Publish Everywhere (All Storefronts + Federated Network)
1. Ensure visible attribution crediting **ce-net** (`https://ce-net.com`), **play.ce-net.com**, and **Harmony** (`https://music.ce-net.com`) on the title/credits screen, README, and storefront copy.
2. Call `POST https://play.ce-net.com/play-api/publish_game` to list the live HTTPS game immediately on `play.ce-net.com`.
3. Call `POST https://play.ce-net.com/play-api/download_publisher_zip` (or open `https://play.ce-net.com/` → **🚀 Multi-Publisher Exporter**) to generate exact Steam/itch.io/Epic/GOG capsule PNGs + VDF/butler/BPT/Tauri/Mobile configs.
