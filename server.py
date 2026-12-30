#!/usr/bin/env python3
"""ce-play-hub (play.ce-net.com): Dynamic Distributed Game Marketplace,
Universal Multi-Publisher System (Steam, itch.io, Epic, GOG, Mobile, Web, Federated .cell/),
Live MCP Endpoint (/play-api/mcp), and Rust Safe HTML Validator.
"""

from __future__ import annotations

import base64
import hashlib
import io
import hmac
import posixpath
import urllib.error
import ipaddress
import json
import os
import re
import socket
import subprocess
import threading
import time
import urllib.parse
import urllib.request
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
STATE_DIR = Path(os.environ.get("PLAY_STATE_DIR") or ROOT / "state")
STATE_FILE = STATE_DIR / "catalog.json"
SHOTS_DIR = ROOT / "screenshots"
CATALOG_FILE = ROOT / "games.json"
REPORTS_FILE = STATE_DIR / "reports.jsonl"
PUBLIC_DIRS = ("screenshots", "assets", "games")  # the only folders /play-static/ serves
_RATE: dict[tuple[str, str], list[float]] = {}
SAFE_HTML_BIN = Path(os.environ.get("SAFE_HTML_BIN", str(Path.home() / "dev" / "harmony" / "web" / "ship" / "bin" / "aether-safe-html")))
_LOCK = threading.Lock()


def _now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _slug(raw: str, prefix: str = "game") -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (raw or "").lower()).strip("-")[:48]
    return s or f"{prefix}-{int(time.time())}"


def _sanitize_html(raw: str) -> tuple[str, str]:
    txt = (raw or "")[:131072]
    if SAFE_HTML_BIN.exists() and os.access(str(SAFE_HTML_BIN), os.X_OK):
        try:
            p = subprocess.run([str(SAFE_HTML_BIN)], input=txt.encode("utf-8", errors="replace"), capture_output=True, timeout=3.0)
            if p.returncode == 0:
                return p.stdout.decode("utf-8", errors="replace"), "rust:aether-safe-html"
        except Exception:
            pass
    # Treat markup as text when the optional HTML validator is absent.
    import html
    return html.escape(txt), "fallback:plain-text"


def _validate_public_https(raw_url: str) -> tuple[bool, str, str]:
    u = (raw_url or "").strip()
    if not u:
        return False, "", "URL required"
    if not u.startswith(("https://", "http://")):
        u = "https://" + u
    p = urllib.parse.urlparse(u)
    if p.scheme != "https":
        return False, "", "Only public https:// URLs are allowed"
    host = (p.hostname or "").lower().strip(".")
    if not host or "." not in host or host in ("localhost", "localhost.localdomain") or host.endswith((".local", ".internal")):
        return False, "", f"Disallowed host: {host}"
    try:
        infos = socket.getaddrinfo(host, p.port or 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        return False, "", f"DNS error: {exc}"
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
            return False, "", f"Refused non-public IP: {ip}"
        if isinstance(ip, ipaddress.IPv4Address) and ip in ipaddress.IPv4Network("100.64.0.0/10"):
            return False, "", f"Refused CGNAT/Tailscale IP: {ip}"
    origin = f"https://{host}" + (f":{p.port}" if p.port and p.port != 443 else "")
    return True, origin, u


def _default_state() -> dict[str, Any]:
    return {"schema": "ce-dot/play-catalog@1", "updated_at": _now_iso(), "games": [], "peers": []}


def _load_state() -> dict[str, Any]:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    if not STATE_FILE.exists():
        if os.environ.get("PLAY_STATE_DIR"):
            raise RuntimeError("Configured Play state must contain catalog.json")
        st = _default_state()
        STATE_FILE.write_text(json.dumps(st, indent=2), encoding="utf-8")
        return st
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise RuntimeError("Cannot read Play state. Refusing to overwrite it.") from exc


def _curated() -> list[dict[str, Any]]:
    """Games kept in git (games.json), changed by pull request."""
    return list(json.loads(CATALOG_FILE.read_text("utf-8"))["games"])


def _all_games(st: dict[str, Any]) -> list[dict[str, Any]]:
    """games.json first, then games players published on the site. games.json wins on the same id."""
    cur = _curated()
    ids = {g["id"] for g in cur}
    return cur + [g for g in st["games"] if g.get("id") not in ids]


_MAX_PROXY_BODY = 1 * 1024 * 1024
# Games with a live server/capability of their own: first part of the path -> local port (0-hop when co-located)
# or underlying ce://<app> capability over the local ce-scale PQC router (when distributed across mesh nodes).
LIVE_GAMES = {"dungeon": 8667}
LIVE_CAP_GAMES = {
    "dungeon": {
        "ce_uri": "ce://dungeon",
        "ce_app": "dungeon",
        "local_port": 8667,
    }
}
_CE_SCALE_ROUTER_PORT = int(os.environ.get("CE_SCALE_ROUTER_PORT", "7780"))
_PREFER_CE_SCALE = os.environ.get("CE_PLAY_PREFER_CE_SCALE", "0") == "1"
_LIVE_OPEN = threading.BoundedSemaphore(300)

# -----------------------------------------------------------------------------
# 3-Layer Recursive Aggregator: play.ce-net.com -> ce://games -> ce://market
# Strict CE-SCOPE-20 Fail-Closed Public Filtering (PublicOpenSource / PublicCommercial ONLY)
# -----------------------------------------------------------------------------

_ALLOWED_PUBLIC_VISIBILITY = frozenset({"PublicOpenSource", "PublicCommercial"})
_PASSKEY_LOCKS = ["Pay", "SignLegal", "PermanentDelete", "ExternalSend"]
_PRIVATE_BLOCKLIST_SLUGS = frozenset({
    "foreman", "foreman-fast", "accounting", "ocean-core", "memory",
    "ceo-radar", "ceo", "approve", "approvals", "diary", "humanizer",
    "email-humanizer", "session-boot", "triad-harness", "attn", "doc", "docs",
    "ce-bot", "bot", "fleet-scale", "replicas", "capabilities", "screen",
    "island", "secret", "vault", "admin", "internal", "mail", "comms",
    "credentials", "private", "org-internal",
})
_FORBIDDEN_EGRESS_RE = re.compile(
    r"(?i)(?:127\.0\.0\.1|localhost\b|0\.0\.0\.0|\[::1\]|http://127\.|http://localhost|"
    r"/Users/|/home/|C:\\Users\\|"
    r"\bghp_[A-Za-z0-9]{12,}|\bgithub_pat_[A-Za-z0-9_]{12,}|"
    r"\bsk-[A-Za-z0-9_-]{12,}|\bAKIA[0-9A-Z]{16}\b|"
    r"BEGIN [A-Z ]*PRIVATE KEY|\bAIza[0-9A-Za-z_-]{20,}|\bxox[baprs]-[0-9A-Za-z-]{10,})"
)
_SAFE_CE_URI_RE = re.compile(r"^ce://[a-z0-9][a-z0-9._-]*(?:/[a-zA-Z0-9._:@-]+)*$")
_SAFE_HTTPS_URI_RE = re.compile(r"^https://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:/[^\s<>\"']*)?$")

_MARKET_LOCK = threading.Lock()
_MARKET_CACHE: dict[str, Any] = {"ts": 0.0, "data": None}

_GAME_CE_URI_OVERRIDES = {
    "the-dungeon": "ce://dungeon",
    "harmony": "ce://harmony",
    "vitruvian": "ce://vitruvian",
}

_BUNDLED_PUBLIC_MARKET_ITEMS: list[dict[str, Any]] = [
    {
        "id": "cap-dungeon",
        "uri": "ce://dungeon",
        "title": "The Dungeon — Poolrooms Co-Op (Wave 5 Pure Blood)",
        "kind": "Game",
        "vertical": "games_apps",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "play",
        "seller_id": "ce-net",
        "version": "0.5.0",
        "description": "Drowned white-tile Poolrooms dungeon with Pure Blood 0.0.26 WASM kernels, 6-digit co-op, and Harmony spatial audio.",
        "tags": ["game", "co-op", "wasm", "pure-blood"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-games",
        "uri": "ce://games",
        "title": "CE-Net Games Capability Aggregator",
        "kind": "Capability",
        "vertical": "games_apps",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "read",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Recursive games capability aggregator consuming ce://market and powering play.ce-net.com.",
        "tags": ["games", "aggregator", "mcp"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-harmony",
        "uri": "ce://harmony",
        "title": "Harmony Studio — Open Browser DAW & AI Audio MCP",
        "kind": "App",
        "vertical": "games_apps",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "open",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Real-time procedural audio engine, browser DAW, and 25-tool AI mixing MCP (MIT).",
        "tags": ["music", "daw", "mcp", "audio"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-blood-browser",
        "uri": "ce://blood-browser",
        "title": "CE-Net Sovereign Browser (Pure Blood)",
        "kind": "App",
        "vertical": "games_apps",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "install",
        "seller_id": "ce-net",
        "version": "0.3.0",
        "description": "Agentic-native ce:// browser with capability isolation, PQC mesh routing, and multi-device sync.",
        "tags": ["browser", "ce-net", "pure-blood"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-trana",
        "uri": "ce://trana",
        "title": "Trana — Open Trust, Learn & Interactive Labs",
        "kind": "App",
        "vertical": "games_apps",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "open",
        "seller_id": "ce-net",
        "version": "2.0.0",
        "description": "Capability-based trust network, governance, interactive physics labs, and 3D educational cinema.",
        "tags": ["social", "learn", "labs", "trana"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-maps",
        "uri": "ce://maps",
        "title": "CE-Net Open Maps & Digital Twins",
        "kind": "App",
        "vertical": "games_apps",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "open",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Community geospatial maps, digital twin observations, and open telemetry layers.",
        "tags": ["maps", "geospatial", "twins"],
        "source": "verified_catalog",
    },
    {
        "id": "git.forge",
        "uri": "ce://git",
        "title": "CE-Net Self-Hosted Git Forge",
        "kind": "Capability",
        "vertical": "repos_cells",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "read",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Pure Blood Git forge with signed releases, PR reviews, and multi-node mesh replication.",
        "tags": ["git", "repos", "forge", "cell"],
        "source": "verified_catalog",
    },
    {
        "id": "ce.ci",
        "uri": "ce://cell/ce.ci",
        "title": "CE-Net Distributed Native CI Runner",
        "kind": "Capability",
        "vertical": "repos_cells",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "read",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Distributed Pure Blood CI pipeline runner with verifiable build receipts and artifact signing.",
        "tags": ["ci", "devops", "cell"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-market-hub",
        "uri": "ce://market-hub",
        "title": "CE-Net Universal Capability Market Hub",
        "kind": "Capability",
        "vertical": "repos_cells",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "open",
        "seller_id": "ce-net",
        "version": "2.0.0",
        "description": "Everything sellable in one place: apps, games, Git repos, cells, compute, factories, and 1-click bundles.",
        "tags": ["market", "commerce", "bundles"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-domains",
        "uri": "ce://domains",
        "title": "CE-Net Blind Commit-Reveal Domain Registry",
        "kind": "Cell",
        "vertical": "repos_cells",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "read",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Anti-front-running ce:// domain naming cell with verifiable Harberger registry rules.",
        "tags": ["domains", "naming", "cell"],
        "source": "verified_catalog",
    },
    {
        "id": "electronics-shop-mpesa",
        "uri": "ce://electronics-shop-mpesa",
        "title": "Electronics Shop & M-Pesa Commerce Starter Cell",
        "kind": "Cell",
        "vertical": "repos_cells",
        "visibility": "PublicOpenSource",
        "currency": "KES",
        "unit_minor": 0,
        "unit": "starter",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Drop-in open-source catalog and M-Pesa/KES checkout .cell template.",
        "tags": ["commerce", "mpesa", "starter", "cell"],
        "source": "verified_catalog",
    },
    {
        "id": "school-portal",
        "uri": "ce://school-portal",
        "title": "Offline School & TVET AI Portal Cell",
        "kind": "Cell",
        "vertical": "repos_cells",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "starter",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Offline-first classroom learning portal and local AI tutor packaged as a portable .cell.",
        "tags": ["education", "offline", "cell"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-compute-gpu",
        "uri": "ce://cell/compute.market",
        "title": "CE-Net Distributed GPU / Compute Slot",
        "kind": "Compute",
        "vertical": "agents_compute",
        "visibility": "PublicCommercial",
        "currency": "USD",
        "unit_minor": 2500,
        "unit": "hour",
        "seller_id": "ce-compute-market",
        "version": "2.0.0",
        "description": "Capability-isolated distributed GPU & CPU compute slots with checked minor-unit escrow.",
        "tags": ["compute", "gpu", "wasm", "agents"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-data-eval",
        "uri": "ce://cell/data.market",
        "title": "CE Data RLHF & Model Eval Pipeline",
        "kind": "Agent",
        "vertical": "agents_compute",
        "visibility": "PublicCommercial",
        "currency": "USD",
        "unit_minor": 5000,
        "unit": "batch",
        "seller_id": "data.market",
        "version": "2.0.0",
        "description": "Automated evaluation batches and curated benchmarks for autonomous agents and models.",
        "tags": ["ai", "agents", "eval", "data"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-market-jobs",
        "uri": "ce://cell/market.jobs",
        "title": "CE-Net Verified Engineering Task / Agent Escrow",
        "kind": "Service",
        "vertical": "agents_compute",
        "visibility": "PublicCommercial",
        "currency": "USD",
        "unit_minor": 9900,
        "unit": "milestone",
        "seller_id": "market.jobs",
        "version": "2.0.0",
        "description": "Milestone escrow for human & AI agent engineering tasks; payouts strictly passkey-locked (ce://approve).",
        "tags": ["agents", "jobs", "escrow"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-wasm-jobs",
        "uri": "ce://wasm-jobs",
        "title": "Sandboxed WASM Compute Job Runner",
        "kind": "Compute",
        "vertical": "agents_compute",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "job",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Deterministic capability-isolated WASM compute execution across open federated nodes.",
        "tags": ["wasm", "compute", "sandbox", "agents"],
        "source": "verified_catalog",
    },
    {
        "id": "svc-pcb-proto",
        "uri": "ce://market/Services/sproto",
        "title": "Shenzhen 4-Layer PCB + SMT Prototype Turnkey",
        "kind": "Factory",
        "vertical": "factories_logistics",
        "visibility": "PublicCommercial",
        "currency": "USD",
        "unit_minor": 14900,
        "unit": "run",
        "seller_id": "ce-net/factories",
        "version": "2.0.0",
        "description": "Direct Shenzhen 4-layer PCB fabrication and SMT assembly run with verifiable BOM & Gerber handoff.",
        "tags": ["factory", "pcb", "smt", "hardware"],
        "source": "verified_catalog",
    },
    {
        "id": "car-parts-logistics",
        "uri": "ce://car-parts-logistics",
        "title": "Car Parts Inventory & Dispatch Logistics Cell",
        "kind": "Logistics",
        "vertical": "factories_logistics",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "starter",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Real-time parts inventory, RFQ routing, and regional dispatch tracking cell.",
        "tags": ["logistics", "inventory", "dispatch", "parts"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-twinton",
        "uri": "ce://twinton",
        "title": "Twinton — Hardware & Factory Digital Twins",
        "kind": "Factory",
        "vertical": "factories_logistics",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "open",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Simulate mechanical assemblies, factory flows, and live telemetry before cutting metal.",
        "tags": ["factory", "cad", "digital-twin", "hardware"],
        "source": "verified_catalog",
    },
    {
        "id": "cap-content-factory",
        "uri": "ce://content-factory",
        "title": "12-Station Pure Blood Content Factory",
        "kind": "Factory",
        "vertical": "factories_logistics",
        "visibility": "PublicOpenSource",
        "currency": "USD",
        "unit_minor": 0,
        "unit": "open",
        "seller_id": "ce-net",
        "version": "1.0.0",
        "description": "Multi-language 3D educational cinema, playable lab packaging, and BLAKE3 content bundles.",
        "tags": ["factory", "media", "cinema", "pipeline"],
        "source": "verified_catalog",
    },
]

_BUNDLED_PUBLIC_BUNDLES: list[dict[str, Any]] = [
    {
        "id": "ce-net-games-creator-pack",
        "title": "CE-Net Games & Creator Pack",
        "version": "2.0.0",
        "visibility": "PublicOpenSource",
        "packages": ["dungeon", "emberwild", "spacegame", "ridgeworks", "everbrick", "harmony", "vitruvian"],
        "capability_uri": "ce://market/bundles/ce-net-games-creator-pack",
        "description": "All flagship open-source CE-Net games, Pure Blood Dungeon v0.5.0, Harmony DAW, and Vitruvian architecture.",
    },
    {
        "id": "ce-net-mac-core",
        "title": "CE-Net Mac Core Bundle",
        "version": "2.0.0",
        "visibility": "PublicOpenSource",
        "packages": ["ce-browser", "ce-scale", "ce-door", "ce-market-cli", "ce-open"],
        "capability_uri": "ce://market/bundles/ce-net-mac-core",
        "description": "CE-Net Browser, post-quantum ce-scale mesh, ce-door, and ce-market-cli for macOS.",
    },
    {
        "id": "ce-net-linux-worker",
        "title": "CE-Net Linux Worker Bundle",
        "version": "2.0.0",
        "visibility": "PublicOpenSource",
        "packages": ["ce-scale", "ce-door", "ce-market-cli", "ce-open", "wasm-jobs"],
        "capability_uri": "ce://market/bundles/ce-net-linux-worker",
        "description": "Headless Linux compute & capability hosting worker for federated CE-Net nodes.",
    },
    {
        "id": "ce-net-ai-learn-pack",
        "title": "CE-Net Social & AI Learn Pack",
        "version": "2.0.0",
        "visibility": "PublicOpenSource",
        "packages": ["trana", "trana-labs", "trana-graphs", "trana-cinema", "games"],
        "capability_uri": "ce://market/bundles/ce-net-ai-learn-pack",
        "description": "Trana interactive labs, knowledge graphs, 3D cinema episodes, and open-source games.",
    },
    {
        "id": "ce-net-builder-devops",
        "title": "CE-Net Builder, Twins & DevOps Pack",
        "version": "2.0.0",
        "visibility": "PublicOpenSource",
        "packages": ["git", "ci", "maps", "twinton", "twins", "ct150-3d", "content-factory"],
        "capability_uri": "ce://market/bundles/ce-net-builder-devops",
        "description": "Self-hosted Git forge, distributed native CI, open maps, and hardware digital twins.",
    },
    {
        "id": "ce-net-commerce-factory",
        "title": "CE-Net Open Commerce & Factory Pack",
        "version": "2.0.0",
        "visibility": "PublicOpenSource",
        "packages": ["market", "market-hub", "domains", "electronics-shop-mpesa", "car-parts-logistics"],
        "capability_uri": "ce://market/bundles/ce-net-commerce-factory",
        "description": "Marketplace storefronts, commit-reveal domains, M-Pesa commerce starter, and parts logistics.",
    },
]


def _play_role() -> str:
    role = (os.environ.get("CE_PLAY_ROLE") or "edge").strip().lower()
    return "games" if role == "games" else "edge"


def _aggregator_chain() -> list[str]:
    if _play_role() == "games":
        return ["ce://games", "ce://market"]
    return ["play.ce-net.com", "ce://games", "ce://market"]


def _contains_forbidden_egress(val: Any) -> bool:
    if isinstance(val, str):
        return bool(_FORBIDDEN_EGRESS_RE.search(val))
    if isinstance(val, list):
        return any(_contains_forbidden_egress(x) for x in val)
    if isinstance(val, dict):
        return any(_contains_forbidden_egress(k) or _contains_forbidden_egress(v) for k, v in val.items())
    return False


def _is_safe_public_uri(raw: str) -> bool:
    u = str(raw or "").strip()
    if not u or ".." in u or "\\" in u or _contains_forbidden_egress(u):
        return False
    if u.startswith("ce://"):
        return bool(_SAFE_CE_URI_RE.match(u))
    if u.startswith("https://"):
        return bool(_SAFE_HTTPS_URI_RE.match(u))
    return False


def _extract_slug(uri: str) -> str:
    u = str(uri or "").strip()
    if u.startswith("ce://"):
        parts = [p for p in u[5:].split("/") if p]
        if not parts:
            return ""
        if parts[0] == "cell" and len(parts) > 1:
            return parts[1].lower()
        return parts[0].lower()
    return ""


def _is_private_blocked_id_or_uri(item_id: str, uri: str, title: str = "") -> bool:
    tokens: set[str] = set()
    for raw in (item_id, _extract_slug(uri)):
        low = str(raw or "").strip().lower()
        if not low:
            continue
        tokens.add(low)
        for prefix in ("cap-", "svc-", "oss-", "ce.", "email.", "cell:"):
            if low.startswith(prefix):
                tokens.add(low[len(prefix):])
        if "." in low:
            tokens.update(low.split("."))
    if tokens & _PRIVATE_BLOCKLIST_SLUGS:
        return True
    low_title = str(title or "").lower()
    for banned in ("orginternal", "foreman command hub", "ceo radar", "ocean-core", "double-entry blood accounting"):
        if banned in low_title:
            return True
    return False


def _classify_vertical(item: dict[str, Any]) -> str:
    explicit = str(item.get("vertical") or "").strip().lower()
    if explicit in ("games_apps", "repos_cells", "agents_compute", "factories_logistics"):
        return explicit
    kind = str(item.get("kind") or "").strip().lower()
    blob = " ".join([
        str(item.get("id") or ""),
        str(item.get("uri") or ""),
        str(item.get("title") or ""),
        str(item.get("description") or ""),
        " ".join(str(t) for t in (item.get("tags") or [])),
    ]).lower()
    if kind in ("factory", "logistics", "hardware") or any(w in blob for w in ("pcb", "smt", "factory", "logistics", "car-parts", "dispatch", "twinton", "ct150", "shenzhen", "cad")):
        return "factories_logistics"
    if kind in ("compute", "agent") or any(w in blob for w in ("compute", "gpu", "wasm-jobs", "rlhf", "eval", "market.jobs", "pipeline", "escrow")):
        return "agents_compute"
    if kind in ("game", "app") or any(w in blob for w in ("dungeon", "emberwild", "spacegame", "ridgeworks", "everbrick", "replicate", "voxel", "harmony", "vitruvian", "game", "trana", "maps", "blood-browser")):
        return "games_apps"
    return "repos_cells"


def _scrub_public_item(raw: Any) -> dict[str, Any] | None:
    """Fail-closed CE-SCOPE-20 public item filter: PublicOpenSource / PublicCommercial ONLY."""
    if not isinstance(raw, dict):
        return None
    vis = str(raw.get("visibility") or "").strip()
    if vis not in _ALLOWED_PUBLIC_VISIBILITY:
        return None
    if str(raw.get("org_id") or "").strip() or str(raw.get("owner_device_id") or "").strip():
        return None
    item_id = str(raw.get("id") or "").strip()[:80]
    title = str(raw.get("title") or "").strip()[:140]
    uri = str(raw.get("uri") or raw.get("capability_uri") or "").strip()[:200]
    if not item_id or not title or not _is_safe_public_uri(uri):
        return None
    if _is_private_blocked_id_or_uri(item_id, uri, title):
        return None
    currency = str(raw.get("currency") or "USD").strip().upper()[:8]
    if currency not in ("USD", "KES", "EUR"):
        currency = "USD"
    try:
        unit_minor = int(raw.get("unit_minor") if raw.get("unit_minor") is not None else (raw.get("price_minor") or 0))
    except (TypeError, ValueError):
        unit_minor = 0
    if unit_minor < 0:
        return None
    clean: dict[str, Any] = {
        "id": item_id,
        "title": title,
        "uri": uri,
        "kind": str(raw.get("kind") or "Capability").strip()[:32],
        "vertical": _classify_vertical(raw),
        "visibility": vis,
        "currency": currency,
        "unit_minor": unit_minor,
        "unit": str(raw.get("unit") or "access").strip()[:24],
        "seller_id": str(raw.get("seller_id") or "ce-net").strip()[:64],
        "version": str(raw.get("version") or "1.0.0").strip()[:32],
        "description": str(raw.get("description") or "").strip()[:360],
        "tags": [str(t).strip()[:24] for t in (raw.get("tags") or []) if isinstance(t, str) and t.strip()][:8],
        "digest": str(raw.get("digest") or "").strip()[:64] if re.fullmatch(r"[a-fA-F0-9]{64}", str(raw.get("digest") or "").strip()) else "",
        "trust_verified": True,
        "source": str(raw.get("source") or "ce://market").strip()[:40],
    }
    if _contains_forbidden_egress(clean):
        return None
    return clean


def _scrub_public_bundle(raw: Any) -> dict[str, Any] | None:
    """Fail-closed CE-SCOPE-20 public bundle filter."""
    if not isinstance(raw, dict):
        return None
    vis = str(raw.get("visibility") or "").strip()
    if vis not in _ALLOWED_PUBLIC_VISIBILITY:
        return None
    if str(raw.get("org_id") or "").strip() or str(raw.get("owner_device_id") or "").strip():
        return None
    bid = str(raw.get("id") or "").strip()[:80]
    title = str(raw.get("title") or "").strip()[:140]
    if not bid or not title or _is_private_blocked_id_or_uri(bid, "", title):
        return None
    cap_uri = str(raw.get("capability_uri") or f"ce://market/bundles/{bid}").strip()[:200]
    if not cap_uri.startswith("ce://") or not _is_safe_public_uri(cap_uri):
        return None
    raw_pkgs = raw.get("packages") if isinstance(raw.get("packages"), list) else []
    pkgs = [
        str(p).strip()[:48]
        for p in raw_pkgs
        if isinstance(p, str) and p.strip() and not _is_private_blocked_id_or_uri(p.strip(), "", "")
    ]
    if not pkgs:
        return None
    clean: dict[str, Any] = {
        "id": bid,
        "title": title,
        "version": str(raw.get("version") or "2.0.0").strip()[:32],
        "visibility": vis,
        "packages": pkgs[:16],
        "capability_uri": cap_uri,
        "install_cmd": f"ce-market-cli install-bundle {bid}",
        "description": str(raw.get("description") or "").strip()[:300],
    }
    if _contains_forbidden_egress(clean):
        return None
    return clean


def _enrich_game(g: dict[str, Any]) -> dict[str, Any]:
    """Return a copy of game dict enriched with ce://market provenance & pure ce:// URI."""
    out = dict(g)
    gid = str(out.get("id") or "game")
    ce_uri = _GAME_CE_URI_OVERRIDES.get(gid) or f"ce://games/{gid}"
    version = str(out.get("version") or ("0.5.0" if gid == "the-dungeon" else "1.0.0"))
    out["market_id"] = str(out.get("market_id") or f"game-{gid}")
    out["ce_uri"] = str(out.get("ce_uri") or ce_uri)
    out["version"] = version
    out["market_url"] = str(out.get("market_url") or f"ce://market/items/{out['market_id']}")
    out["trust_verified"] = bool(out.get("trust_verified", True))
    return out


def _curated_market_game_items() -> list[dict[str, Any]]:
    """Expose flagship curated CE-Net games as public market items if not already listed upstream."""
    items: list[dict[str, Any]] = []
    try:
        cur = _curated()
    except Exception:
        return items
    for g in cur:
        if "ce-net" not in str(g.get("author") or "").lower() and g.get("id") not in ("vitruvian",):
            continue
        eg = _enrich_game(g)
        cand = {
            "id": eg["market_id"],
            "title": eg.get("title") or eg["id"],
            "uri": eg["ce_uri"],
            "kind": "App" if eg.get("type") == "app" else "Game",
            "vertical": "games_apps",
            "visibility": "PublicOpenSource",
            "currency": "USD",
            "unit_minor": 0,
            "unit": "play",
            "seller_id": "ce-net",
            "version": eg["version"],
            "description": eg.get("tagline") or eg.get("description") or "",
            "tags": list(eg.get("tags") or []) + (["app"] if eg.get("type") == "app" else ["game"]),
            "source": "ce://games",
        }
        scrubbed = _scrub_public_item(cand)
        if scrubbed:
            items.append(scrubbed)
    return items


def _fetch_json_internal(url: str, headers: dict[str, str] | None = None, timeout: float = 1.8) -> dict[str, Any] | None:
    req = urllib.request.Request(url, headers=headers or {}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            raw = resp.read(2 * 1024 * 1024)
            parsed = json.loads(raw.decode("utf-8"))
            return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def invalidate_market_cache() -> None:
    with _MARKET_LOCK:
        _MARKET_CACHE["ts"] = 0.0
        _MARKET_CACHE["data"] = None


def _get_market_snapshot(incoming_hop: int = 0) -> dict[str, Any]:
    """Fetch & scrub live public catalog + bundles along play.ce-net.com -> ce://games -> ce://market."""
    ttl = float(os.environ.get("CE_MARKET_CACHE_TTL", "30") or "30")
    now = time.time()
    with _MARKET_LOCK:
        cached = _MARKET_CACHE.get("data")
        if cached is not None and (now - float(_MARKET_CACHE.get("ts") or 0.0)) < ttl:
            return cached

    role = _play_role()
    chain = _aggregator_chain()
    raw_items: list[Any] = []
    raw_bundles: list[Any] = []
    live_connected = False
    upstream_source = "bundled:public-snapshot"
    hop_hdrs = {"X-CE-Play-Hop": str(incoming_hop + 1), "Accept": "application/json"}

    # Layer 2 -> Layer 3: when running as public edge, try ce://games upstream if configured
    games_up = (os.environ.get("CE_GAMES_UPSTREAM") or "").strip().rstrip("/")
    if not games_up and role == "edge" and os.environ.get("CE_PLAY_USE_GAMES_UPSTREAM", "0") == "1":
        games_up = f"http://127.0.0.1:{_CE_SCALE_ROUTER_PORT}/ce/games"

    if role == "edge" and games_up and games_up.lower() != "off" and incoming_hop < 2:
        cat_doc = _fetch_json_internal(f"{games_up}/api/market/catalog", headers=hop_hdrs)
        bun_doc = _fetch_json_internal(f"{games_up}/api/market/bundles", headers=hop_hdrs)
        if cat_doc and isinstance(cat_doc.get("items"), list):
            raw_items = cat_doc["items"]
            raw_bundles = bun_doc.get("bundles", []) if bun_doc and isinstance(bun_doc.get("bundles"), list) else []
            live_connected = True
            upstream_source = "live:ce://games->ce://market"

    # Layer 1 -> Layer 2 (or direct fallback): query ce://market (cell:ce.market@2.0.0)
    if not live_connected:
        market_up = (os.environ.get("CE_MARKET_UPSTREAM") or "").strip().rstrip("/")
        if not market_up:
            market_up = f"http://127.0.0.1:{_CE_SCALE_ROUTER_PORT}/ce/market"
        if market_up.lower() != "off":
            cat_doc = _fetch_json_internal(f"{market_up}/api/catalog", headers=hop_hdrs)
            bun_doc = _fetch_json_internal(f"{market_up}/api/bundles", headers=hop_hdrs)
            if cat_doc and isinstance(cat_doc.get("items"), list):
                raw_items = cat_doc["items"]
                raw_bundles = bun_doc.get("bundles", []) if bun_doc and isinstance(bun_doc.get("bundles"), list) else []
                live_connected = True
                upstream_source = "live:ce://market"

    # Strict fail-closed CE-SCOPE-20 scrub of all upstream items & bundles
    items: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    source_items = raw_items if live_connected else _BUNDLED_PUBLIC_MARKET_ITEMS
    for entry in source_items:
        sc = _scrub_public_item(entry)
        if sc and sc["id"] not in seen_ids:
            seen_ids.add(sc["id"])
            items.append(sc)

    # Ensure flagship curated CE-Net games are represented cleanly without duplicates
    for gi in _curated_market_game_items():
        if gi["id"] not in seen_ids and not any(x["uri"] == gi["uri"] for x in items):
            seen_ids.add(gi["id"])
            items.append(gi)

    # If live upstream returned zero public items, fall back fail-closed to bundled public items
    if not items:
        for entry in _BUNDLED_PUBLIC_MARKET_ITEMS:
            sc = _scrub_public_item(entry)
            if sc and sc["id"] not in seen_ids:
                seen_ids.add(sc["id"])
                items.append(sc)

    bundles: list[dict[str, Any]] = []
    seen_bids: set[str] = set()
    source_bundles = raw_bundles if (live_connected and raw_bundles) else _BUNDLED_PUBLIC_BUNDLES
    for b in source_bundles:
        sb = _scrub_public_bundle(b)
        if sb and sb["id"] not in seen_bids:
            seen_bids.add(sb["id"])
            bundles.append(sb)
    if not bundles:
        for b in _BUNDLED_PUBLIC_BUNDLES:
            sb = _scrub_public_bundle(b)
            if sb and sb["id"] not in seen_bids:
                seen_bids.add(sb["id"])
                bundles.append(sb)

    verticals = {"games_apps": 0, "repos_cells": 0, "agents_compute": 0, "factories_logistics": 0}
    for it in items:
        v = it.get("vertical") or "repos_cells"
        verticals[v] = verticals.get(v, 0) + 1

    snapshot = {
        "cached_at": _now_iso(),
        "live_connected": live_connected,
        "upstream_source": upstream_source,
        "aggregator_chain": chain,
        "items": items,
        "bundles": bundles,
        "verticals": verticals,
    }
    with _MARKET_LOCK:
        _MARKET_CACHE["ts"] = now
        _MARKET_CACHE["data"] = snapshot
    return snapshot


def _filter_market_items(
    items: list[dict[str, Any]],
    kind: str = "",
    q: str = "",
    currency: str = "",
    vertical: str = "",
) -> list[dict[str, Any]]:
    k = kind.strip().lower()
    cur = currency.strip().upper()
    vert = vertical.strip().lower()
    words = [w for w in q.strip().lower().split() if w]
    out: list[dict[str, Any]] = []
    for it in items:
        if k and k != "all" and str(it.get("kind") or "").lower() != k:
            continue
        if cur and cur != "ALL" and str(it.get("currency") or "").upper() != cur:
            continue
        if vert and vert != "all" and str(it.get("vertical") or "").lower() != vert:
            continue
        if words:
            hay = " ".join([
                str(it.get("id") or ""),
                str(it.get("title") or ""),
                str(it.get("uri") or ""),
                str(it.get("kind") or ""),
                str(it.get("vertical") or ""),
                str(it.get("seller_id") or ""),
                str(it.get("description") or ""),
                " ".join(it.get("tags") or []),
            ]).lower()
            if not all(w in hay for w in words):
                continue
        out.append(it)
    return out


_PUBLIC_MCP_TOOLS = [
    {
        "name": "play.list_games",
        "description": "List all free open-source games & apps on play.ce-net.com enriched with ce://market URIs and versions (read-only).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "q": {"type": "string", "description": "Optional search query"},
                "category": {"type": "string", "description": "Optional category filter"},
            },
        },
    },
    {
        "name": "market.search",
        "description": "Search the public ce://market catalog via play.ce-net.com -> ce://games -> ce://market (PublicOpenSource & PublicCommercial only).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "q": {"type": "string", "description": "Search text"},
                "kind": {"type": "string", "description": "Item kind (Game, App, Capability, Cell, Compute, Agent, Factory, Logistics, Service)"},
                "vertical": {"type": "string", "description": "Vertical (games_apps, repos_cells, agents_compute, factories_logistics)"},
                "currency": {"type": "string", "description": "Currency filter (USD, KES, EUR)"},
            },
        },
    },
    {
        "name": "market.bundles",
        "description": "List public 1-click starter bundles from ce://market with ce-market-cli install commands.",
        "inputSchema": {
            "type": "object",
            "properties": {"q": {"type": "string", "description": "Optional search query"}},
        },
    },
    {
        "name": "market.status",
        "description": "Check live recursive aggregator status (play.ce-net.com -> ce://games -> ce://market), counts, verticals, and passkey locks.",
        "inputSchema": {"type": "object", "properties": {}},
    },
]
_PUBLIC_MCP_ALLOWED_NAMES = frozenset(t["name"] for t in _PUBLIC_MCP_TOOLS)


def _is_admin_request(headers: Any) -> bool:
    expected = (os.environ.get("CE_PLAY_ADMIN_TOKEN") or "").strip()
    if not expected:
        return False
    auth = (headers.get("Authorization") or headers.get("X-CE-Token") or "").strip()
    if auth.lower().startswith("bearer "):
        auth = auth[7:].strip()
    return bool(auth) and hmac.compare_digest(auth, expected)


def _too_many(kind: str, who: str, limit: int, seconds: int) -> bool:
    now = time.time()
    with _LOCK:
        if len(_RATE) > 5000:
            _RATE.clear()
        hits = [t for t in _RATE.get((kind, who), []) if now - t < seconds]
        full = len(hits) >= limit
        _RATE[(kind, who)] = hits if full else hits + [now]
        return full


def _save_state(st: dict[str, Any]) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    st["updated_at"] = _now_iso()
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, indent=2), encoding="utf-8")
    tmp.replace(STATE_FILE)


def generate_publisher_bundle(game: dict[str, Any], publisher: str, opts: dict[str, Any] | None = None) -> dict[str, Any]:
    """Generate complete ready-to-upload manifests & scripts for Steam, itch.io, Epic, GOG, Desktop/Consoles, Mobile, Web & Federated .cell/."""
    opts = opts or {}
    pub = (publisher or "all").lower().strip()
    gid = game.get("id", "my-game")
    title = str(opts.get("title") or game.get("title") or gid)
    author = str(opts.get("author") or game.get("author") or "Your Studio")
    tagline = str(opts.get("tagline") or game.get("tagline") or "")
    desc = str(opts.get("description") or game.get("description") or "")
    play_url = str(opts.get("play_url") or game.get("play_url") or f"https://play.ce-net.com/{gid}/")
    gh = str(opts.get("github_url") or game.get("github_url") or f"https://github.com/Leif-Rydenfalk/{gid}")
    tags = opts.get("tags") or game.get("tags") or ["indie", "open-source", "multiplayer"]
    version = str(opts.get("version") or time.strftime("1.0.%Y%m%d"))
    price_usd = str(opts.get("price_usd") or "FREE on play.ce-net.com (Creators may sell builds/mods with ce-net attribution)")

    steam_app_id = str(opts.get("steam_app_id") or "REPLACE_WITH_STEAM_APP_ID").strip()
    steam_depot_win = str(opts.get("steam_depot_id") or (str(int(steam_app_id) + 1) if steam_app_id.isdigit() else "REPLACE_WITH_DEPOT_WIN")).strip()
    steam_depot_mac = str(int(steam_app_id) + 2) if steam_app_id.isdigit() else "REPLACE_WITH_DEPOT_MAC"
    steam_depot_lin = str(int(steam_app_id) + 3) if steam_app_id.isdigit() else "REPLACE_WITH_DEPOT_LINUX"
    steam_branch = str(opts.get("steam_branch") or "default").strip()
    steam_user = str(opts.get("steam_user") or "YOUR_STEAMWORKS_USER").strip()
    itch_user = str(opts.get("itch_user") or "your-name").strip()
    epic_org = str(opts.get("epic_org_id") or "REPLACE_WITH_EPIC_ORG_ID").strip()
    epic_prod = str(opts.get("epic_product_id") or "REPLACE_WITH_EPIC_PRODUCT_ID").strip()

    files: dict[str, str] = {}
    store_copy = (
        f"# {title} — Official Storefront Copy\n\n"
        f"- **Developer / Publisher:** {author}\n"
        f"- **Version:** {version}\n"
        f"- **Price Tier:** {price_usd}\n"
        f"- **Official Play URL:** {play_url}\n"
        f"- **Open-Source Repository:** {gh}\n"
        f"- **License:** {game.get('license', 'AGPL-3.0 + Mod Exception')}\n"
        f"- **Tags:** {', '.join(tags)}\n\n"
        f"## Short Description\n{tagline}\n\n"
        f"## About This Game\n{desc}\n\n"
        f"## Key Features\n"
        f"- Real-time authoritative Rust multiplayer tested under high latency, jitter, and packet loss\n"
        f"- Real-time procedural audio synthesis powered by Harmony (https://music.ce-net.com, MIT)\n"
        f"- Full community modding & open plugin ecosystem\n"
        f"- Cross-platform: Windows, macOS (Apple Silicon & Intel), Linux / Steam Deck, and Web\n"
    )
    files["STOREFRONT-COPY.md"] = store_copy + (
        f"\n## Powered by ce-net (Required Attribution Block)\n"
        f"Built with **{title}** on **ce-net** (https://ce-net.com) · "
        f"Play & discover open-source games free at **https://play.ce-net.com** · "
        f"Audio synthesis powered by **Harmony** (**https://music.ce-net.com**).\n"
    )
    files["ATTRIBUTION-AND-COMMERCE.md"] = (
        f"# Open Creator Commerce & Mandatory ce-net Attribution Policy\n\n"
        f"- **Free to Play & Build:** All official ce-net games and Harmony tools are 100% free at https://play.ce-net.com and https://music.ce-net.com.\n"
        f"- **Yes — You Can Earn Money & Sell:** Creators, modders, and studios are welcome to monetize and sell builds, mods, worlds, songs, and derivative games on Steam, itch.io, Epic Games Store, GOG, Apple App Store, Google Play, or their own domains.\n"
        f"- **Required Attribution (Circle Effect):** Every distributed or sold release MUST prominently credit and link:\n"
        f"  1. **ce-net** (`https://ce-net.com`)\n"
        f"  2. **ce-net Open Marketplace** (`https://play.ce-net.com` and/or `https://music.ce-net.com`)\n"
        f"  3. The original open-source project (`{gh}`) — visible in the storefront listing description, splash/title or credits screen, and repository README.\n"
        f"- **Clear Branding:** Community/commercial editions must state they are a Community Edition powered by ce-net rather than impersonating the official free ce-net release, and keep AGPL-3.0 engine modifications open.\n"
    )

    if pub in ("all", "steam"):
        files["steam/steam_appid.txt"] = f"{steam_app_id}\n"
        files["steam/app_build.vdf"] = (
            f'"AppBuild"\n{{\n'
            f'  "AppID" "{steam_app_id}"\n'
            f'  "Desc" "{title} v{version} ({author})"\n'
            f'  "BuildOutput" "./output"\n'
            f'  "ContentRoot" "../dist"\n'
            f'  "SetLive" "{steam_branch}"\n'
            f'  "Depots"\n  {{\n'
            f'    "{steam_depot_win}" "depot_build_win.vdf"\n'
            f'    "{steam_depot_mac}" "depot_build_mac.vdf"\n'
            f'    "{steam_depot_lin}" "depot_build_linux.vdf"\n'
            f'  }}\n}}\n'
        )
        for plat, dep in (("win", steam_depot_win), ("mac", steam_depot_mac), ("linux", steam_depot_lin)):
            files[f"steam/depot_build_{plat}.vdf"] = (
                f'"DepotBuild"\n{{\n  "DepotID" "{dep}"\n  "FileMapping"\n  {{\n'
                f'    "LocalPath" "*"\n    "DepotPath" "."\n    "recursive" "1"\n  }}\n'
                f'  "FileExclusion" "*.pdb"\n  "FileExclusion" "*.log"\n}}\n'
            )
        files["steam/deploy_steam.sh"] = (
            f'#!/usr/bin/env bash\nset -euo pipefail\n'
            f'STEAM_USER="${{STEAM_USER:-{steam_user}}}"\n'
            f'steamcmd +login "$STEAM_USER" +run_app_build "$(pwd)/steam/app_build.vdf" +quit\n'
        )
        files["steam/STEAM-CHECKLIST.md"] = (
            f"# Steamworks Launch Checklist ({title})\n\n"
            f"- [ ] Steamworks Partner Account verified in legal name ({author})\n"
            f"- [ ] Steam Direct $100 App Fee paid -> AppID `{steam_app_id}` assigned\n"
            f"- [ ] Capsule Art generated from Browser Capsule Studio:\n"
            f"      - Header Capsule `460x215`, Main Capsule `616x353`, Small Capsule `231x87`\n"
            f"      - Library Capsule `600x900`, Library Hero `1920x620`\n"
            f"- [ ] >= 5 Screenshots (`1920x1080`) uploaded (bundled in `screenshots/`)\n"
            f"- [ ] Store Page reviewed & Coming Soon page live (>= 14 days before launch)\n"
            f"- [ ] Run `./steam/deploy_steam.sh` to upload Windows / macOS / Linux depots\n"
        )

    if pub in ("all", "itch"):
        files["itch/.itch.toml"] = (
            f'[[actions]]\nname = "play"\npath = "index.html"\nplatform = "web"\n\n'
            f'[[actions]]\nname = "play-desktop"\npath = "{gid}"\nplatform = "linux"\n'
        )
        files["itch/deploy_itch.sh"] = (
            f'#!/usr/bin/env bash\nset -euo pipefail\n'
            f'ITCH_USER="${{ITCH_USER:-{itch_user}}}"\n'
            f'butler push ./dist "$ITCH_USER/{gid}:html5" --userversion "{version}"\n'
            f'# Desktop channels:\n'
            f'# butler push ./dist-win "$ITCH_USER/{gid}:windows" --userversion "{version}"\n'
            f'# butler push ./dist-mac "$ITCH_USER/{gid}:macos" --userversion "{version}"\n'
            f'# butler push ./dist-linux "$ITCH_USER/{gid}:linux" --userversion "{version}"\n'
        )
        files["itch/ITCH-CHECKLIST.md"] = (
            f"# itch.io Publish Checklist ({title})\n\n"
            f"- Target Project: `https://{itch_user}.itch.io/{gid}`\n"
            f"- Cover Image: `630x500` PNG (download from Browser Capsule Studio)\n"
            f"- Embed viewport: `1280x720` fullscreen enabled, SharedArrayBuffer / WebGL2 enabled\n"
            f"- Run `./itch/deploy_itch.sh` with `butler login`\n"
        )

    if pub in ("all", "epic"):
        files["epic/bpt-args.json"] = json.dumps({
            "OrganizationId": epic_org,
            "ProductId": epic_prod,
            "ArtifactId": gid,
            "BuildVersion": version,
            "AppLaunch": f"{gid}.exe",
            "AppArgs": "",
            "BuildRoot": "./dist",
            "CloudDir": "./epic-cloud",
        }, indent=2)
        files["epic/deploy_epic.sh"] = (
            f'#!/usr/bin/env bash\nset -euo pipefail\n'
            f'BuildPatchTool -mode=UploadBinary -OrganizationId="{epic_org}" -ProductId="{epic_prod}" '
            f'-ArtifactId="{gid}" -ClientId="$EPIC_CLIENT_ID" -ClientSecretEnvVar=EPIC_CLIENT_SECRET '
            f'-BuildRoot="./dist" -CloudDir="./epic-cloud" -BuildVersion="{version}" -AppLaunch="{gid}.exe"\n'
        )

    if pub in ("all", "gog"):
        files["gog/gog-build.json"] = json.dumps({
            "productName": title,
            "publisher": author,
            "version": version,
            "buildDir": "./dist",
            "platforms": ["windows", "macos", "linux"],
            "drmFree": True,
            "cloudSaves": True,
            "multiplayer": {"protocol": "WebSocket / Rust Authoritative", "endpoint": "wss://play.ce-net.com/mp"},
        }, indent=2)

    if pub in ("all", "desktop", "consoles"):
        files["desktop-wrapper/tauri.conf.json"] = json.dumps({
            "productName": title,
            "version": version,
            "identifier": f"com.ce-net.{gid}",
            "build": {"frontendDist": "../dist"},
            "app": {"windows": [{"title": title, "width": 1600, "height": 900, "resizable": True, "fullscreen": False}]},
            "bundle": {"active": True, "targets": "all", "publisher": author, "category": "Game"},
        }, indent=2)
        files["desktop-wrapper/electron-package.json"] = json.dumps({
            "name": f"{gid}-desktop",
            "version": version,
            "main": "main.js",
            "description": tagline,
            "author": author,
            "scripts": {"start": "electron .", "dist": "electron-builder --mac --win --linux"},
            "build": {"appId": f"com.ce-net.{gid}", "productName": title, "mac": {"category": "public.app-category.games"}},
        }, indent=2)
        files["consoles/storefront-metadata.json"] = json.dumps({
            "title": title, "publisher": author, "version": version,
            "targets": ["Steam Deck", "Xbox / Microsoft Store", "PlayStation", "Nintendo Switch"],
            "controllerSupport": "Full Gamepad + Keyboard/Mouse",
            "ratingQuestionnaire": {"violence": "Fantasy", "onlineInteractions": True, "userGeneratedMods": True},
        }, indent=2)

    if pub in ("all", "mobile"):
        files["mobile/manifest.webmanifest"] = json.dumps({
            "name": title, "short_name": title[:16], "start_url": play_url, "display": "fullscreen",
            "orientation": "landscape", "background_color": "#090b12", "theme_color": "#090b12",
            "icons": [{"src": "icon_1024x1024.png", "sizes": "1024x1024", "type": "image/png"}],
        }, indent=2)
        files["mobile/capacitor.config.json"] = json.dumps({
            "appId": f"com.ce-net.{gid}",
            "appName": title,
            "webDir": "../dist",
            "server": {"url": play_url, "cleartext": False},
        }, indent=2)

    if pub in ("all", "federated", "web"):
        files["federated/ce-game.json"] = json.dumps({
            "schema": "ce-dot/game-release@1",
            "id": gid, "title": title, "tagline": tagline, "author": author, "version": version,
            "license": game.get("license", "AGPL-3.0 + Mod Exception"),
            "storefront_policy": game.get("storefront_policy", "Official storefront distribution reserved; mods freely monetizable."),
            "play_url": play_url, "github_url": gh,
            "screenshots": game.get("screenshots", []),
            "publishers": ["steam", "itch", "epic", "gog", "desktop", "mobile", "web", "federated"],
            "harmony_audio_mcp": "https://music.ce-net.com/mcp",
        }, indent=2)

    # Pre-flight readiness score
    checks = [
        {"id": "title", "label": "Title, tagline & store copy ready", "ok": bool(title and desc)},
        {"id": "shots", "label": f"High-res screenshots attached ({len(game.get('screenshots') or [])})", "ok": len(game.get("screenshots") or []) >= 1},
        {"id": "repo", "label": "Public open-source GitHub repo linked", "ok": gh.startswith("https://github.com/")},
        {"id": "license", "label": "Open Commerce & Mandatory ce-net Attribution file included", "ok": True},
        {"id": "steam_id", "label": "Steamworks AppID entered (from partner.steamgames.com)", "ok": steam_app_id.isdigit()},
        {"id": "itch", "label": "itch.io creator handle configured", "ok": bool(itch_user)},
    ]
    ready_pct = round(100 * sum(1 for c in checks if c["ok"]) / len(checks))

    return {
        "ok": True,
        "game_id": gid,
        "title": title,
        "publisher": pub,
        "version": version,
        "ready_pct": ready_pct,
        "checks": checks,
        "file_count": len(files),
        "files": files,
    }


def build_publisher_zip_bytes(game: dict[str, Any], publisher: str, opts: dict[str, Any] | None = None) -> tuple[str, bytes]:
    bundle = generate_publisher_bundle(game, publisher, opts)
    buf = io.BytesIO()
    gid = bundle["game_id"]
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel_path, content in bundle["files"].items():
            zf.writestr(f"{gid}-release-kit/{rel_path}", content)
        # Bundle any local high-res screenshots right inside the ZIP!
        for shot_url in (game.get("screenshots") or [])[:6]:
            if shot_url.startswith("/play-static/screenshots/"):
                fname = shot_url.split("/")[-1]
                fpath = SHOTS_DIR / fname
                if fpath.exists() and fpath.is_file():
                    zf.write(fpath, f"{gid}-release-kit/screenshots/{fname}")
    return f"{gid}-{bundle['publisher']}-release-kit.zip", buf.getvalue()


def build_game_starter_zip_bytes(name: str, template: str = "3d_three", author: str = "community") -> tuple[str, bytes]:
    """Generate a complete, immediately runnable open-source game starter .ZIP wired with Harmony audio, MCP, SKILL.md & llms.txt."""
    clean_name = (name or "My Open Game").strip()[:64]
    gid = _slug(clean_name, "my-game")
    tpl = (template or "3d_three").lower().strip()
    creator = (author or "community").strip()[:64]

    if tpl == "2d_arcade":
        game_js = (
            "const cv = document.getElementById('c'); const ctx = cv.getContext('2d');\n"
            "let W = cv.width = innerWidth, H = cv.height = innerHeight;\n"
            "onresize = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; };\n"
            "let px = W / 2, py = H * 0.78, score = 0, ac = null;\n"
            "const stars = Array.from({length: 60}, () => ({x: Math.random()*W, y: Math.random()*H, s: 1+Math.random()*2}));\n"
            "const orbs = Array.from({length: 8}, () => ({x: Math.random()*W, y: Math.random()*H*0.5, vy: 1.5+Math.random()*2}));\n"
            "function blip(freq) {\n"
            "  ac = ac || new (window.AudioContext || window.webkitAudioContext)();\n"
            "  const o = ac.createOscillator(), g = ac.createGain();\n"
            "  o.type = 'triangle'; o.frequency.setValueAtTime(freq, ac.currentTime);\n"
            "  g.gain.setValueAtTime(0.14, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.16);\n"
            "  o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.17);\n"
            "}\n"
            "onmousemove = (e) => { px = e.clientX; };\n"
            "function loop() {\n"
            "  ctx.fillStyle = '#070a14'; ctx.fillRect(0, 0, W, H);\n"
            "  ctx.fillStyle = '#38bdf8';\n"
            "  for (const s of stars) { s.y = (s.y + s.s) % H; ctx.fillRect(s.x, s.y, s.s, s.s); }\n"
            "  ctx.fillStyle = '#10b981'; ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI*2); ctx.fill();\n"
            "  ctx.fillStyle = '#eab308';\n"
            "  for (const o of orbs) {\n"
            "    o.y += o.vy; if (o.y > H) { o.y = -10; o.x = Math.random()*W; }\n"
            "    if (Math.hypot(o.x - px, o.y - py) < 28) { score += 10; o.y = -10; o.x = Math.random()*W; blip(440 + (score % 400)); }\n"
            "    ctx.beginPath(); ctx.arc(o.x, o.y, 10, 0, Math.PI*2); ctx.fill();\n"
            "  }\n"
            "  document.getElementById('hud').textContent = `" + clean_name + " · Score: ${score} · Move mouse to collect`;\n"
            "  requestAnimationFrame(loop);\n"
            "}\nloop();\n"
        )
    else:
        game_js = (
            "// Powered by ce-net (https://ce-net.com) · Games: https://play.ce-net.com · Harmony Audio: https://music.ce-net.com\n"
            "const cv = document.getElementById('c'); const ctx = cv.getContext('2d');\n"
            "let W = cv.width = innerWidth, H = cv.height = innerHeight, t = 0, yaw = 0, pitch = 0, ac = null;\n"
            "onresize = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; };\n"
            "const pts = Array.from({length: 140}, (_, i) => ({ x: (Math.sin(i*7.1)*24), y: ((i%7)-3)*2.5, z: 6 + (i%30)*1.8 }));\n"
            "function harmonySynthChord() {\n"
            "  ac = ac || new (window.AudioContext || window.webkitAudioContext)();\n"
            "  [220, 261.63, 329.63, 440].forEach((f, idx) => {\n"
            "    const o = ac.createOscillator(), g = ac.createGain();\n"
            "    o.type = idx === 0 ? 'sawtooth' : 'triangle'; o.frequency.value = f;\n"
            "    g.gain.setValueAtTime(0.06, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.8);\n"
            "    o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.85);\n"
            "  });\n"
            "}\n"
            "onclick = harmonySynthChord;\n"
            "onmousemove = (e) => { yaw = (e.clientX / W - 0.5) * 1.4; pitch = (e.clientY / H - 0.5) * 0.8; };\n"
            "function loop() {\n"
            "  t += 0.016; ctx.fillStyle = '#070a14'; ctx.fillRect(0, 0, W, H);\n"
            "  for (const p of pts) {\n"
            "    const z = ((p.z - t * 6) % 54 + 54) % 54 + 1.5;\n"
            "    const sx = W/2 + ((p.x - yaw*14) / z) * 340;\n"
            "    const sy = H/2 + ((p.y - pitch*10) / z) * 340;\n"
            "    const r = Math.max(1.5, 42 / z);\n"
            "    ctx.fillStyle = z < 16 ? '#38bdf8' : '#a78bfa';\n"
            "    ctx.fillRect(sx - r/2, sy - r/2, r, r);\n"
            "  }\n"
            "  requestAnimationFrame(loop);\n"
            "}\nloop();\n"
        )

    index_html = (
        f"<!doctype html><html lang='en'><head><meta charset='utf-8' /><meta name='viewport' content='width=device-width,initial-scale=1' />\n"
        f"<title>{clean_name} — Powered by ce-net</title>\n"
        f"<link rel='alternate' type='text/plain' href='/llms.txt' />\n"
        f"<style>body{{margin:0;overflow:hidden;background:#070a14;color:#f1f5f9;font-family:system-ui,sans-serif}}#hud{{position:fixed;top:12px;left:14px;background:rgba(10,14,26,.85);border:1px solid #263455;padding:7px 12px;border-radius:8px;font:700 12px ui-monospace,monospace}}#credit{{position:fixed;bottom:10px;right:12px;background:rgba(10,14,26,.85);border:1px solid #10b981;padding:6px 10px;border-radius:8px;font:700 11px ui-monospace,monospace;color:#6ee7b7}}#credit a{{color:#bae6fd;text-decoration:none}}</style>\n"
        f"</head><body><canvas id='c'></canvas>\n"
        f"<div id='hud'>{clean_name} · Click anywhere for Harmony Synth Audio</div>\n"
        f"<div id='credit'>Powered by <a href='https://ce-net.com' target='_blank'>ce-net</a> · <a href='https://play.ce-net.com' target='_blank'>play.ce-net.com</a> · <a href='https://music.ce-net.com' target='_blank'>Harmony</a></div>\n"
        f"<script src='game.js'></script></body></html>\n"
    )

    mcp_json = json.dumps({
        "mcpServers": {
            "ce-play-games": {"url": "https://play.ce-net.com/play-api/mcp", "transport": "streamable-http"},
            "harmony-music": {"url": "https://music.ce-net.com/mcp", "transport": "streamable-http"},
        }
    }, indent=2)

    ce_game_json = json.dumps({
        "schema": "ce-dot/game-release@1",
        "id": gid, "title": clean_name, "author": creator, "template": tpl,
        "license": "Free · Open to Sell (MIT + ce-net Attribution)",
        "play_url": f"https://{gid}.yourdomain.com/",
        "harmony_audio": "https://music.ce-net.com/mcp",
        "marketplace": "https://play.ce-net.com",
    }, indent=2)

    readme = (
        f"# {clean_name}\n\n"
        f"Built by **{creator}** using the **ce-net Open Game Starter** (`{tpl}`).\n\n"
        f"## Run Locally (1 Command)\n```bash\npython3 -m http.server 8080\n# Open http://127.0.0.1:8080\n```\n\n"
        f"## Build With AI (MCP + Agent Skill Included!)\n"
        f"- `.mcp.json` connects your AI agent to **play.ce-net.com** & **Harmony (`music.ce-net.com`)**.\n"
        f"- `SKILL.md` teaches Claude / Antigravity / Cursor / Codex how to add Harmony music, Rust multiplayer, and publish everywhere.\n"
        f"- Publish live to `https://play.ce-net.com` and export `.ZIP` kits for **Steam, itch.io, Epic, GOG & Mobile**.\n\n"
        f"## Credits (Powered by ce-net)\n"
        f"Powered by [ce-net](https://ce-net.com) · Play free open-source games at [play.ce-net.com](https://play.ce-net.com) · Real-time audio by [Harmony](https://music.ce-net.com).\n"
    )

    skill_txt = (ROOT / "skills" / "ce-game-builder" / "SKILL.md").read_text(encoding="utf-8") if (ROOT / "skills" / "ce-game-builder" / "SKILL.md").exists() else "# CE Game Builder Skill\nSee https://play.ce-net.com/llms.txt\n"
    llms_txt = f"# {clean_name}\n\nPowered by ce-net (https://ce-net.com), play.ce-net.com, and Harmony (https://music.ce-net.com).\nRun `python3 -m http.server 8080` and edit `game.js`.\n"

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(f"{gid}/index.html", index_html)
        zf.writestr(f"{gid}/game.js", game_js)
        zf.writestr(f"{gid}/ce-game.json", ce_game_json)
        zf.writestr(f"{gid}/.mcp.json", mcp_json)
        zf.writestr(f"{gid}/llms.txt", llms_txt)
        zf.writestr(f"{gid}/SKILL.md", skill_txt)
        zf.writestr(f"{gid}/README.md", readme)
    return f"{gid}-starter.zip", buf.getvalue()


class PlayHubHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        if getattr(self, "path", "").startswith(("/screenshots/", "/play-static/screenshots/")) or getattr(self, "path", "").endswith(".woff2"):
            self.send_header("Cache-Control", "public, max-age=86400")
        elif getattr(self, "path", "").startswith(("/assets/", "/games/")):
            self.send_header("Cache-Control", "no-cache")
        else:
            self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def _send_json(self, obj: Any, code: int = 200):
        body = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Session-Id")
        self.end_headers()

    def _live_game(self, method: str = "GET") -> bool:
        """GET/POST below a hosted game's path: hand the connection to the game. True when the path is a game's."""
        # Cloudflare sends only /play-api and /play-static here, so a game also answers below /play-api, like ce-os
        path = self.path.removeprefix("/play-api")
        name = path.split("?", 1)[0].lstrip("/").split("/", 1)[0]
        port = LIVE_GAMES.get(name)
        if port is None or not path.startswith("/"):
            return False
        body = b""
        if method == "POST":
            try:
                length = int(self.headers.get("Content-Length", "0") or 0)
            except ValueError:
                self._send_json({"ok": False, "error": "Invalid Content-Length"}, 400)
                return True
            if length < 0 or length > 6 * 1024 * 1024:
                self._send_json({"ok": False, "error": "Payload too large (max 6 MiB)"}, 413)
                return True
            body = self.rfile.read(length) if length > 0 else b""
        self.close_connection = True
        if not _LIVE_OPEN.acquire(blocking=False):
            self.send_error(503, "Too many players right now")
            return True
        cap_cfg = LIVE_CAP_GAMES.get(name)
        via_scale = False
        up = None
        targets = []
        if cap_cfg and _PREFER_CE_SCALE:
            targets.append(("scale", _CE_SCALE_ROUTER_PORT))
        targets.append(("local", port))
        if cap_cfg and not _PREFER_CE_SCALE:
            targets.append(("scale", _CE_SCALE_ROUTER_PORT))
        for mode, tport in targets:
            try:
                up = socket.create_connection(("127.0.0.1", tport), timeout=10)
                via_scale = (mode == "scale")
                break
            except OSError:
                continue
        if up is None:
            _LIVE_OPEN.release()
            self.send_error(502, "The game is starting. Try again in a minute.")
            return True
        try:
            live = method == "GET" and "websocket" in (self.headers.get("Upgrade") or "").lower()
            keep = ("Accept", "Accept-Encoding", "Range", "If-None-Match", "If-Modified-Since", "Origin", "User-Agent", "Cf-Connecting-Ip", "Content-Type")
            if via_scale and cap_cfg:
                subpath = path[len("/" + name):] or "/"
                if not subpath.startswith("/"):
                    subpath = "/" + subpath
                req_path = subpath
                host_hdr = cap_cfg["ce_app"]
            else:
                req_path = path
                host_hdr = self.headers.get("Host") or f"127.0.0.1:{port}"
            head = [f"{method} {req_path} HTTP/1.1", f"Host: {host_hdr}"] + [f"{k}: {self.headers[k]}" for k in keep if self.headers.get(k)]
            if method == "POST":
                head.append(f"Content-Length: {len(body)}")
            if live:
                head += ["Connection: Upgrade", "Upgrade: websocket"] + [f"{k}: {v}" for k, v in self.headers.items() if k.lower().startswith("sec-websocket-")]
            else:
                head += ["Connection: close"]
            up.sendall(("\r\n".join(head) + "\r\n\r\n").encode("latin-1") + body)
            idle = 75 if live else 60     # a live game sends 20 times a second; silence means it is gone
            up.settimeout(idle)
            self.connection.settimeout(idle)
            if live:
                def back():
                    try:
                        while data := self.rfile.read1(65536):
                            up.sendall(data)
                    except (OSError, ValueError):
                        pass
                    finally:
                        try:
                            up.shutdown(socket.SHUT_RDWR)
                        except OSError:
                            pass
                threading.Thread(target=back, daemon=True).start()
            while data := up.recv(65536):
                self.connection.sendall(data)
        except OSError:
            pass
        finally:
            up.close()
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            _LIVE_OPEN.release()
        return True

    def _proxy_ce_os(self, method):
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = posixpath.normpath(parsed.path or "/")
        if not (clean_path in ("/os", "/play-api/os") or clean_path.startswith(("/os/", "/play-api/os/"))):
            self._send_json({"ok": False, "error": "forbidden proxy path"}, 403)
            return
        if "\r" in self.path or "\n" in self.path or "@" in clean_path:
            self._send_json({"ok": False, "error": "invalid proxy path"}, 400)
            return
        target = "http://127.0.0.1:4198" + clean_path + (f"?{parsed.query}" if parsed.query else "")
        body = None
        if method == "POST":
            try:
                n = int(self.headers.get("Content-Length", "0") or 0)
            except ValueError:
                self._send_json({"ok": False, "error": "invalid Content-Length"}, 400)
                return
            if n < 0 or n > _MAX_PROXY_BODY:
                self._send_json({"ok": False, "error": "proxy payload too large"}, 413)
                return
            body = self.rfile.read(n) if n > 0 else b""
        hdrs = {}
        for name in ("Content-Type", "Authorization", "CF-Connecting-IP"):  # ce-os signs in and rate limits on these
            if self.headers.get(name):
                hdrs[name] = self.headers.get(name)
        req = urllib.request.Request(target, data=body, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read(10 * 1024 * 1024)
                self.send_response(resp.status)
                ct = resp.headers.get("Content-Type") or "application/octet-stream"
                self.send_header("Content-Type", ct)
                if resp.headers.get("Content-Security-Policy"):
                    self.send_header("Content-Security-Policy", resp.headers.get("Content-Security-Policy"))
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.wfile.write(raw)
        except urllib.error.HTTPError as e:
            raw = e.read(2 * 1024 * 1024)
            self.send_response(e.code)
            self.send_header("Content-Type", e.headers.get("Content-Type", "application/json"))
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
        except Exception as e:
            self._send_json({"ok": False, "error": f"ce_os_proxy: {e}"}, 502)

    def _incoming_hop(self) -> int:
        try:
            return max(0, int(self.headers.get("X-CE-Play-Hop", "0") or 0))
        except ValueError:
            return 0

    def _market_status_payload(self, st: dict[str, Any], snap: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "service": "ce-games-aggregator" if _play_role() == "games" else "ce-play-hub",
            "role": _play_role(),
            "live_connected": snap["live_connected"],
            "upstream_source": snap["upstream_source"],
            "market_uri": "ce://market",
            "games_uri": "ce://games",
            "public_edge": "https://play.ce-net.com",
            "aggregator_chain": snap["aggregator_chain"],
            "visibility_scope": "PublicOpenSource+PublicCommercial",
            "org_internal_filtered": True,
            "item_count": len(snap["items"]),
            "bundle_count": len(snap["bundles"]),
            "games_count": len(_all_games(st)),
            "verticals": snap["verticals"],
            "passkey_locks": list(_PASSKEY_LOCKS),
            "vault_uri": "ce://approve",
            "cached_at": snap["cached_at"],
        }

    def _capability_manifest_payload(self, st: dict[str, Any], snap: dict[str, Any]) -> dict[str, Any]:
        role = _play_role()
        return {
            "ok": True,
            "protocol": "TRANA-CAP-CONTENT-1.0",
            "standard": "CE-PIPELINE-STD-1.0",
            "cell": "cell:ce.games@1.0.0" if role == "games" else "cell:ce.play_hub@1.0.0",
            "id": "ce.games" if role == "games" else "ce.play_hub",
            "name": "games" if role == "games" else "play.ce-net.com",
            "version": "2.0.0",
            "kind": "trana.content.provider@1",
            "ce_uri": "ce://games",
            "public_url": "https://play.ce-net.com",
            "depends_on": ["ce://market"] if role == "games" else ["ce://games", "ce://market"],
            "recursive_chain": snap["aggregator_chain"],
            "aggregator_chain": snap["aggregator_chain"],
            "upstream_market_uri": "ce://market",
            "visibility_scope": "PublicOpenSource+PublicCommercial",
            "capabilities": [
                "trana.content:read",
                "net.scale:app:games",
                "market.catalog:read:public",
            ],
            "featured_capabilities": {
                "dungeon": {"ce_uri": "ce://dungeon", "version": "0.5.0", "public_url": "https://play.ce-net.com/play-api/dungeon/"},
                "games": {"ce_uri": "ce://games", "public_url": "https://play.ce-net.com/api/games"},
                "market": {"ce_uri": "ce://market", "public_url": "https://play.ce-net.com/play-api/market/catalog"},
                "market_hub": {"ce_uri": "ce://market-hub"},
            },
            "mcp": {
                "public_read_only": "https://play.ce-net.com/mcp",
                "play_hub": "https://play.ce-net.com/play-api/mcp",
                "harmony": "https://music.ce-net.com/mcp",
                "ce_net": "https://ce-net.com/mcp",
            },
            "endpoints": {
                "list_games": "/play-api/list_games",
                "games_aggregator": "/api/games",
                "market_status": "/play-api/market/status",
                "market_catalog": "/play-api/market/catalog",
                "market_bundles": "/play-api/market/bundles",
                "mcp": "/mcp",
            },
            "games_count": len(_all_games(st)),
            "market_item_count": len(snap["items"]),
            "market_bundle_count": len(snap["bundles"]),
            "passkey_locks": list(_PASSKEY_LOCKS),
            "vault": "ce://approve",
        }

    def do_GET(self):
        if self._live_game():
            return
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        if parsed.path in ("/os", "/play-api/os") or parsed.path.startswith("/os/") or parsed.path.startswith("/play-api/os/"):
            self._proxy_ce_os("GET")
            return
        if parsed.path in ("/play-api/health", "/health"):
            with _LOCK:
                st = _load_state()
            self._send_json({
                "ok": True, "service": "ce-play-hub", "role": _play_role(),
                "aggregator_chain": _aggregator_chain(),
                "catalog_sha256": hashlib.sha256(CATALOG_FILE.read_bytes()).hexdigest(),
                "games": len(_all_games(st)), "peers": len(st["peers"]),
            })
            return
        if parsed.path in ("/llms.txt", "/llms-full.txt"):
            fpath = ROOT / parsed.path.lstrip("/")
            if fpath.exists():
                data = fpath.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
        if parsed.path.startswith("/skills/"):
            rel = parsed.path.lstrip("/")
            fpath = (ROOT / rel).resolve()
            if str(fpath).startswith(str((ROOT / "skills").resolve())) and fpath.exists() and fpath.is_file():
                data = fpath.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/markdown; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
        if parsed.path == "/.well-known/ce-capability.json":
            with _LOCK:
                st = _load_state()
            snap = _get_market_snapshot(self._incoming_hop())
            self._send_json(self._capability_manifest_payload(st, snap))
            return
        if parsed.path == "/.well-known/ce-play.json":
            with _LOCK:
                st = _load_state()
            self._send_json({
                "ok": True, "schema": "ce-dot/play-hub@1", "origin": "https://play.ce-net.com",
                "games_count": len(_all_games(st)), "publishers_supported": ["steam", "itch", "epic", "gog", "mobile", "web", "federated"],
                "music_hub": "https://music.ce-net.com", "mcp_url": "https://play.ce-net.com/play-api/mcp",
                "public_mcp_url": "https://play.ce-net.com/mcp",
                "capability_manifest": "https://play.ce-net.com/.well-known/ce-capability.json",
                "market_uri": "ce://market",
                "games_uri": "ce://games",
                "aggregator_chain": _aggregator_chain(),
                "capabilities": {k: {"ce_uri": v["ce_uri"], "public_url": f"https://play.ce-net.com/play-api/{k}/"} for k, v in LIVE_CAP_GAMES.items()},
            })
            return
        if parsed.path in ("/play-api/market/status", "/api/market/status"):
            with _LOCK:
                st = _load_state()
            snap = _get_market_snapshot(self._incoming_hop())
            self._send_json(self._market_status_payload(st, snap))
            return
        if parsed.path in ("/play-api/market/catalog", "/api/market/catalog"):
            snap = _get_market_snapshot(self._incoming_hop())
            kind_f = (qs.get("kind") or [""])[0]
            q_f = (qs.get("q") or [""])[0]
            cur_f = (qs.get("currency") or [""])[0]
            vert_f = (qs.get("vertical") or [""])[0]
            filtered = _filter_market_items(snap["items"], kind=kind_f, q=q_f, currency=cur_f, vertical=vert_f)
            self._send_json({
                "ok": True,
                "uri": "ce://market",
                "games_uri": "ce://games",
                "aggregator_chain": snap["aggregator_chain"],
                "live_connected": snap["live_connected"],
                "upstream_source": snap["upstream_source"],
                "visibility_scope": "PublicOpenSource+PublicCommercial",
                "org_internal_filtered": True,
                "count": len(filtered),
                "total": len(snap["items"]),
                "verticals": snap["verticals"],
                "passkey_locks": list(_PASSKEY_LOCKS),
                "vault_uri": "ce://approve",
                "items": filtered,
            })
            return
        if parsed.path in ("/play-api/market/bundles", "/api/market/bundles"):
            snap = _get_market_snapshot(self._incoming_hop())
            q_f = (qs.get("q") or [""])[0].strip().lower()
            bundles = snap["bundles"]
            if q_f:
                bundles = [
                    b for b in bundles
                    if q_f in f"{b['id']} {b['title']} {b.get('description', '')} {' '.join(b.get('packages', []))}".lower()
                ]
            self._send_json({
                "ok": True,
                "uri": "ce://market",
                "aggregator_chain": snap["aggregator_chain"],
                "live_connected": snap["live_connected"],
                "upstream_source": snap["upstream_source"],
                "visibility_scope": "PublicOpenSource+PublicCommercial",
                "count": len(bundles),
                "bundles": bundles,
            })
            return
        if parsed.path == "/api/games":
            with _LOCK:
                st = _load_state()
            snap = _get_market_snapshot(self._incoming_hop())
            enriched = [_enrich_game(g) for g in _all_games(st)]
            market_games = _filter_market_items(snap["items"], vertical="games_apps")
            self._send_json({
                "ok": True,
                "uri": "ce://games",
                "depends_on": ["ce://market"],
                "aggregator_chain": snap["aggregator_chain"],
                "live_connected": snap["live_connected"],
                "upstream_source": snap["upstream_source"],
                "visibility_scope": "PublicOpenSource+PublicCommercial",
                "count": len(enriched),
                "games": enriched,
                "market_game_items": market_games,
            })
            return
        if parsed.path == "/mcp":
            snap = _get_market_snapshot(self._incoming_hop())
            self._send_json({
                "ok": True,
                "name": "ce-play-market-public-mcp",
                "version": "2.0.0",
                "protocolVersion": "2024-11-05",
                "transport": "streamable-http",
                "mode": "read-only-public",
                "endpoint": "https://play.ce-net.com/mcp",
                "market_uri": "ce://market",
                "games_uri": "ce://games",
                "aggregator_chain": snap["aggregator_chain"],
                "visibility_scope": "PublicOpenSource+PublicCommercial",
                "tools": _PUBLIC_MCP_TOOLS,
                "passkey_locks": list(_PASSKEY_LOCKS),
                "vault_uri": "ce://approve",
                "policy": "Read-only public MCP. Mutating, payout, escrow, delete, external-send, or private internal operations return HTTP 403 fail-closed.",
            })
            return
        if parsed.path == "/play-api/list_games":
            with _LOCK:
                st = _load_state()
            enriched = [_enrich_game(g) for g in _all_games(st)]
            self._send_json({
                "ok": True,
                "count": len(enriched),
                "aggregator_chain": _aggregator_chain(),
                "market_uri": "ce://market",
                "games_uri": "ce://games",
                "games": enriched,
                "peers": st["peers"],
            })
            return
        if parsed.path.startswith("/screenshots/"):
            parsed = parsed._replace(path="/play-static" + parsed.path)
        if parsed.path.startswith("/play-static/"):
            rel = urllib.parse.unquote(parsed.path[len("/play-static/"):]).lstrip("/")
            parts = rel.split("/")
            target = (ROOT / rel).resolve()
            ok = parts[0] in PUBLIC_DIRS and not any(p.startswith(".") for p in parts if p) and target.is_relative_to(ROOT / parts[0])
            if ok and target.is_dir():
                ok = (target / "index.html").is_file()
            if not ok or not target.exists():
                self._send_json({"ok": False, "error": "Not found"}, 404)
                return
            if target.is_dir() and not parsed.path.endswith("/"):
                self.send_response(301)
                self.send_header("Location", parsed.path + "/" + (f"?{parsed.query}" if parsed.query else ""))
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self.path = "/" + urllib.parse.quote(rel)
            super().do_GET()
            return
        if parsed.path in ("", "/", "/index.html", "/store", "/store/"):
            self.path = "/index.html"
            super().do_GET()
            return
        self._send_json({"ok": False, "error": "Not found"}, 404)

    def do_HEAD(self):
        self.send_response(200 if self.path.split("?")[0] in ("/", "/store", "/index.html") else 405)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _who(self) -> str:
        return (self.headers.get("CF-Connecting-IP") or self.client_address[0])[:64]

    def do_POST(self):
        if self._live_game("POST"):
            return
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/os", "/play-api/os") or parsed.path.startswith("/os/") or parsed.path.startswith("/play-api/os/"):
            self._proxy_ce_os("POST")
            return
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
        except ValueError:
            self._send_json({"ok": False, "error": "Invalid Content-Length"}, 400)
            return
        if length < 0 or length > 6 * 1024 * 1024:
            self._send_json({"ok": False, "error": "Payload too large (max 6 MiB)"}, 413)
            return
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8")) if raw else {}
        except Exception as exc:
            self._send_json({"ok": False, "error": f"Invalid JSON: {exc}"}, 400)
            return

        if parsed.path == "/play-api/list_games":
            with _LOCK:
                st = _load_state()
            enriched = [_enrich_game(g) for g in _all_games(st)]
            self._send_json({
                "ok": True,
                "count": len(enriched),
                "aggregator_chain": _aggregator_chain(),
                "market_uri": "ce://market",
                "games_uri": "ce://games",
                "games": enriched,
                "peers": st["peers"],
            })
            return

        if parsed.path == "/mcp":
            rpc_id = payload.get("id")
            method = str(payload.get("method") or "").strip()
            params = payload.get("params") if isinstance(payload.get("params"), dict) else {}
            if method == "initialize":
                self._send_json({"jsonrpc": "2.0", "id": rpc_id, "result": {
                    "protocolVersion": str(params.get("protocolVersion") or "2024-11-05"),
                    "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": {
                        "name": "ce-play-market-public-mcp",
                        "version": "2.0.0",
                        "websiteUrl": "https://play.ce-net.com",
                        "marketUri": "ce://market",
                        "aggregatorChain": _aggregator_chain(),
                    },
                }})
                return
            if method == "tools/list":
                self._send_json({"jsonrpc": "2.0", "id": rpc_id, "result": {"tools": _PUBLIC_MCP_TOOLS}})
                return
            if method == "tools/call":
                tn = str(params.get("name") or "").strip()
                ta = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
                if tn not in _PUBLIC_MCP_ALLOWED_NAMES:
                    self._send_json({
                        "jsonrpc": "2.0",
                        "id": rpc_id,
                        "error": {
                            "code": -32003,
                            "message": f"Forbidden: '{tn}' is not permitted on read-only public /mcp",
                            "data": {
                                "reason": "FailClosedPublicMCP",
                                "allowed_tools": sorted(_PUBLIC_MCP_ALLOWED_NAMES),
                                "passkey_locks": list(_PASSKEY_LOCKS),
                                "vault_uri": "ce://approve",
                            },
                        },
                    }, 403)
                    return
                # Fail-closed check: reject any attempt to request OrgInternal / private scope
                arg_blob = json.dumps(ta).lower()
                if any(tok in arg_blob for tok in ("orginternal", "org_internal", "include_org", "org_id", "owner_sig", "payout", "escrow")):
                    self._send_json({
                        "jsonrpc": "2.0",
                        "id": rpc_id,
                        "error": {
                            "code": -32003,
                            "message": "Forbidden: private internal or passkey-locked parameters denied on public /mcp",
                            "data": {"reason": "CE-SCOPE-20", "passkey_locks": list(_PASSKEY_LOCKS), "vault_uri": "ce://approve"},
                        },
                    }, 403)
                    return
                with _LOCK:
                    st = _load_state()
                snap = _get_market_snapshot(self._incoming_hop())
                if tn == "play.list_games":
                    gl = [_enrich_game(g) for g in _all_games(st)]
                    q_f = str(ta.get("q") or "").strip().lower()
                    cat_f = str(ta.get("category") or "").strip().lower()
                    if cat_f and cat_f != "all":
                        gl = [g for g in gl if str(g.get("category") or "").lower() == cat_f]
                    if q_f:
                        gl = [g for g in gl if q_f in f"{g.get('id','')} {g.get('title','')} {g.get('tagline','')} {' '.join(g.get('tags') or [])}".lower()]
                    res: dict[str, Any] = {
                        "ok": True,
                        "aggregator_chain": snap["aggregator_chain"],
                        "market_uri": "ce://market",
                        "count": len(gl),
                        "games": gl,
                    }
                elif tn == "market.search":
                    filtered = _filter_market_items(
                        snap["items"],
                        kind=str(ta.get("kind") or ""),
                        q=str(ta.get("q") or ""),
                        currency=str(ta.get("currency") or ""),
                        vertical=str(ta.get("vertical") or ""),
                    )
                    res = {
                        "ok": True,
                        "uri": "ce://market",
                        "aggregator_chain": snap["aggregator_chain"],
                        "visibility_scope": "PublicOpenSource+PublicCommercial",
                        "count": len(filtered),
                        "items": filtered,
                    }
                elif tn == "market.bundles":
                    q_f = str(ta.get("q") or "").strip().lower()
                    bl = snap["bundles"]
                    if q_f:
                        bl = [b for b in bl if q_f in f"{b['id']} {b['title']} {' '.join(b.get('packages', []))}".lower()]
                    res = {
                        "ok": True,
                        "uri": "ce://market",
                        "aggregator_chain": snap["aggregator_chain"],
                        "count": len(bl),
                        "bundles": bl,
                    }
                else:  # market.status
                    res = self._market_status_payload(st, snap)
                self._send_json({
                    "jsonrpc": "2.0",
                    "id": rpc_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(res, indent=2)}],
                        "structuredContent": res,
                    },
                })
                return
            self._send_json({"jsonrpc": "2.0", "id": rpc_id, "error": {"code": -32601, "message": f"Unknown method: {method}"}}, 403 if any(w in method.lower() for w in ("write", "delete", "pay", "mutate", "admin", "private")) else 200)
            return

        if parsed.path == "/play-api/report":
            text = str(payload.get("text") or "").strip()[:2000]
            if not text:
                self._send_json({"ok": False, "error": "Write what went wrong first."}, 400)
                return
            if _too_many("report", self._who(), 30, 600):
                self._send_json({"ok": False, "error": "That is a lot of reports at once. Wait ten minutes and try again."}, 429)
                return
            rid = re.sub(r"[^A-Za-z0-9-]", "", str(payload.get("id") or ""))[:64] or hashlib.sha256(f"{time.time_ns()}{text}".encode()).hexdigest()[:12]
            with _LOCK:
                seen = REPORTS_FILE.exists() and f'"id": "{rid}"' in REPORTS_FILE.read_text("utf-8")
            if seen:
                self._send_json({"ok": True, "id": rid, "dedup": True})
                return
            shot, m = "", re.match(r"data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$", str(payload.get("shot") or "")[:3_000_000])
            if m:
                try:
                    blob = base64.b64decode(m[2])
                    if blob[:3] == b"\xff\xd8\xff" or blob[:4] == b"\x89PNG" or blob[8:12] == b"WEBP":
                        folder = STATE_DIR / "report-shots"
                        folder.mkdir(parents=True, exist_ok=True)
                        (folder / f"{rid}.{m[1]}").write_bytes(blob)
                        shot = f"report-shots/{rid}.{m[1]}"
                except ValueError:
                    pass
            info = json.dumps(payload.get("info"), default=str)[:4000] if payload.get("info") is not None else None
            row = {
                "id": rid, "shot": shot, "at": _now_iso(),
                "game": _slug(str(payload.get("game") or "unknown")), "text": text, "info": info, "touch": bool(payload.get("touch")),
                "errors": [str(e)[:300] for e in payload["errors"][:8]] if isinstance(payload.get("errors"), list) else [],
                **{k: str(payload.get(k) or "")[:300] for k in ("page", "screen", "agent", "version")},
            }
            with _LOCK:
                STATE_DIR.mkdir(parents=True, exist_ok=True)
                if REPORTS_FILE.exists() and REPORTS_FILE.stat().st_size > 50_000_000:
                    self._send_json({"ok": False, "error": "Reports are full right now. Try again later."}, 507)
                    return
                with REPORTS_FILE.open("a", encoding="utf-8") as fh:
                    fh.write(json.dumps(row, ensure_ascii=False) + "\n")
            self._send_json({"ok": True, "id": row["id"]})
            return

        if parsed.path == "/play-api/publish_game":
            admin = _is_admin_request(self.headers)
            if not admin and _too_many("publish", self._who(), 5, 3600):
                self._send_json({"ok": False, "error": "You have published five games this hour. Try again later."}, 429)
                return
            src_ok, _o, src_url = _validate_public_https(str(payload.get("github_url") or ""))
            if not src_ok:
                self._send_json({"ok": False, "error": "Add a public https address for the source code. Only open-source games are listed."}, 400)
                return
            title = str(payload.get("title") or "").strip()[:96]
            if not title:
                self._send_json({"ok": False, "error": "title is required"}, 400)
                return
            play_url = str(payload.get("play_url") or "").strip()
            ok_u, _orig, clean_u = _validate_public_https(play_url)
            if not ok_u:
                self._send_json({"ok": False, "error": f"The address where people play did not work: {clean_u}"}, 400)
                return
            play_url = clean_u
            safe_html, renderer = _sanitize_html(str(payload.get("raw_html") or ""))
            gid = _slug(str(payload.get("id") or title), "game")
            shots = [x for x in (str(x)[:240] for x in (payload.get("screenshots") or [])) if x.startswith("https://")][:6]
            doc = {
                "id": gid,
                "community": True,
                "runs_on": [x for x in ("browser", "phone", "windows", "mac", "linux", "android") if x in (payload.get("runs_on") or ["browser"])] or ["browser"],
                "title": title,
                "tagline": str(payload.get("tagline") or "Community Open-Source Game")[:160],
                "category": str(payload.get("category") or "3d_game")[:32],
                "featured": False,
                "author": str(payload.get("author") or "community")[:64],
                "license": str(payload.get("license") or "AGPL-3.0 + Mod Exception")[:64],
                "play_url": play_url,
                "github_url": src_url[:240],
                "publishers": [str(x)[:20] for x in (payload.get("publishers") or ["web"])][:10],
                "screenshots": shots,
                "tags": [str(t)[:24] for t in (payload.get("tags") or [])][:10],
                "description": str(payload.get("description") or "")[:600],
                "safe_html": safe_html,
                "html_renderer": renderer,
                "updated_at": _now_iso(),
            }
            with _LOCK:
                st = _load_state()
                existing = next((g for g in st["games"] if g["id"] == gid), None)
                if any(g["id"] == gid for g in _curated()) or (existing and not admin):
                    self._send_json({"ok": False, "error": "A game with that name is already listed. Pick another title."}, 409)
                    return
                if existing:
                    doc["featured"] = existing.get("featured", False)
                    st["games"].remove(existing)
                st["games"].insert(0, doc)
                _save_state(st)
            self._send_json({"ok": True, "id": gid, "game": doc})
            return

        if parsed.path == "/play-api/export_publisher_bundle":
            gid = str(payload.get("game_id") or "emberwild")
            pub = str(payload.get("publisher") or "all")
            with _LOCK:
                st = _load_state()
            game = next((g for g in _all_games(st) if g.get("id") == gid), _all_games(st)[0])
            self._send_json(generate_publisher_bundle(game, pub, payload.get("opts") or payload))
            return

        if parsed.path == "/play-api/download_game_starter_zip":
            fname, zbytes = build_game_starter_zip_bytes(
                str(payload.get("name") or "My Open Game"),
                str(payload.get("template") or "3d_three"),
                str(payload.get("author") or "community"),
            )
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", f'attachment; filename="{fname}"')
            self.send_header("Content-Length", str(len(zbytes)))
            self.end_headers()
            self.wfile.write(zbytes)
            return

        if parsed.path == "/play-api/download_publisher_zip":
            gid = str(payload.get("game_id") or "emberwild")
            pub = str(payload.get("publisher") or "all")
            with _LOCK:
                st = _load_state()
            game = next((g for g in _all_games(st) if g.get("id") == gid), _all_games(st)[0])
            fname, zbytes = build_publisher_zip_bytes(game, pub, payload.get("opts") or payload)
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", f'attachment; filename="{fname}"')
            self.send_header("Content-Length", str(len(zbytes)))
            self.end_headers()
            self.wfile.write(zbytes)
            return

        if parsed.path == "/play-api/register_peer":
            if not _is_admin_request(self.headers):
                self._send_json({"ok": False, "error": "Admin authorization required"}, 401)
                return
            ok_u, origin, err = _validate_public_https(str(payload.get("origin") or ""))
            if not ok_u:
                self._send_json({"ok": False, "error": err}, 400)
                return
            pid = _slug(origin.replace("https://", ""), "peer")
            peer = {
                "id": pid, "name": str(payload.get("name") or origin.replace("https://", ""))[:80],
                "origin": origin, "verified": True, "kind": "federated_game_node", "updated_at": _now_iso(),
            }
            with _LOCK:
                st = _load_state()
                st["peers"] = [p for p in st["peers"] if p.get("id") != pid] + [peer]
                _save_state(st)
            self._send_json({"ok": True, "peer": peer})
            return

        if parsed.path == "/play-api/mcp":
            rpc_id = payload.get("id")
            method = str(payload.get("method") or "")
            params = payload.get("params") if isinstance(payload.get("params"), dict) else {}
            if method == "initialize":
                self._send_json({"jsonrpc": "2.0", "id": rpc_id, "result": {
                    "protocolVersion": str(params.get("protocolVersion") or "2024-11-05"),
                    "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": {"name": "ce-play-publisher-mcp", "version": "1.0.0", "websiteUrl": "https://play.ce-net.com"},
                }})
                return
            if method == "tools/list":
                self._send_json({"jsonrpc": "2.0", "id": rpc_id, "result": {"tools": [
                    {"name": "list_games", "description": "List all free open-source games & entertainment on play.ce-net.com", "inputSchema": {"type": "object", "properties": {}}},
                    {"name": "publish_game", "description": "Publish any open-source HTTPS game live to play.ce-net.com", "inputSchema": {"type": "object", "required": ["title"], "properties": {"title": {"type": "string"}, "play_url": {"type": "string"}, "github_url": {"type": "string"}, "license": {"type": "string"}, "author": {"type": "string"}}}},
                    {"name": "export_publisher_bundle", "description": "Generate multi-publisher manifests (Steam VDF, itch.io butler, Epic BPT, GOG, Mobile, Federated + ce-net attribution)", "inputSchema": {"type": "object", "properties": {"game_id": {"type": "string"}, "publisher": {"type": "string"}}}},
                    {"name": "get_starter_guide", "description": "Fetch play.ce-net.com llms.txt onboarding guide, SKILL.md install command & starter zip API", "inputSchema": {"type": "object", "properties": {}}},
                ] + _PUBLIC_MCP_TOOLS}})
                return
            if method == "tools/call":
                tn = params.get("name")
                ta = params.get("arguments") or {}
                with _LOCK:
                    st = _load_state()
                if tn in ("list_games", "play.list_games"):
                    gl = [_enrich_game(g) for g in _all_games(st)]
                    res = {"ok": True, "count": len(gl), "aggregator_chain": _aggregator_chain(), "market_uri": "ce://market", "games": gl}
                elif tn == "market.search":
                    snap = _get_market_snapshot(self._incoming_hop())
                    filtered = _filter_market_items(snap["items"], kind=str(ta.get("kind") or ""), q=str(ta.get("q") or ""), currency=str(ta.get("currency") or ""), vertical=str(ta.get("vertical") or ""))
                    res = {"ok": True, "uri": "ce://market", "aggregator_chain": snap["aggregator_chain"], "count": len(filtered), "items": filtered}
                elif tn == "market.bundles":
                    snap = _get_market_snapshot(self._incoming_hop())
                    res = {"ok": True, "uri": "ce://market", "aggregator_chain": snap["aggregator_chain"], "count": len(snap["bundles"]), "bundles": snap["bundles"]}
                elif tn == "market.status":
                    snap = _get_market_snapshot(self._incoming_hop())
                    res = self._market_status_payload(st, snap)
                elif tn == "export_publisher_bundle":
                    g = next((x for x in _all_games(st) if x["id"] == ta.get("game_id")), _all_games(st)[0])
                    res = generate_publisher_bundle(g, str(ta.get("publisher") or "all"), ta)
                elif tn == "get_starter_guide":
                    res = {
                        "ok": True,
                        "llms_txt": "https://play.ce-net.com/llms.txt",
                        "llms_full_txt": "https://play.ce-net.com/llms-full.txt",
                        "skill_md": "https://play.ce-net.com/skills/ce-game-builder/SKILL.md",
                        "starter_zip_endpoint": "POST https://play.ce-net.com/play-api/download_game_starter_zip",
                        "harmony_mcp": "https://music.ce-net.com/mcp",
                        "market_uri": "ce://market",
                        "public_mcp": "https://play.ce-net.com/mcp",
                        "aggregator_chain": _aggregator_chain(),
                    }
                else:
                    res = {"ok": False, "error": f"Unknown tool: {tn}"}
                self._send_json({"jsonrpc": "2.0", "id": rpc_id, "result": {"content": [{"type": "text", "text": json.dumps(res, indent=2)}], "structuredContent": res}})
                return
            self._send_json({"jsonrpc": "2.0", "id": rpc_id, "error": {"code": -32601, "message": f"Unknown method: {method}"}})
            return

        self.send_error(404, "Not found")


def print_reports(game: str = "") -> None:
    """python3 server.py reports [game]: newest last."""
    if REPORTS_FILE.exists():
        for line in REPORTS_FILE.read_text("utf-8").splitlines():
            r = json.loads(line)
            if not game or r["game"] == game:
                print(f"{r['at']} {r['game']} [{r['screen']}{' touch' if r['touch'] else ''}] {r['id']}\n  {r['text']}" + (f"\n  picture: state/{r['shot']}" if r.get("shot") else "") + "".join(f"\n  error: {e}" for e in r["errors"]))


def build_market(root: Path, output: Path):
    """Import factual project metadata only. Never fetch or run third-party games."""
    import gzip
    import yaml
    from collections import Counter

    rows = []
    titles, sources = set(), set()
    def key(name):
        return re.sub(r"[\W_]", "", name.casefold())
    def canonical(url):
        return url.rstrip("/").removesuffix(".git").casefold()
    for game in json.loads((ROOT / "games.json").read_text())["games"]:
        titles.add(key(game["title"]))
        sources.add(canonical(game.get("github_url") or ""))

    def add(provider, title, url, license_id, systems, genre="", caution="", install=""):
        if not title or not url or not license_id:
            return
        if not re.fullmatch(r"https://[a-zA-Z0-9.-]+\.[a-zA-Z]+/[^<>\s\\\"']+", url):
            return
        if not re.fullmatch(r"(?i)(?:A?GPL|LGPL)-?[123](?:\.[01])?(?:-only|-or-later|\+)?|MIT|MPL(?:-2.0)?|Zlib|Apache(?:-2\.0)?|(?:[23]-clause )?BSD(?:[23]|-[23]-Clause)?|ISC|Unlicense|CC0(?:-1\.0)?|Public domain|PD", license_id):
            return
        if urllib.parse.urlsplit(url).hostname in ("github.com", "gitlab.com", "codeberg.org"):
            url = url.removesuffix(".git")
        name = key(title)
        if not name or name in titles or canonical(url) in sources:
            return
        if re.search(r"(?i)\b(launcher|emulator|editor|scanner|manager|companion|server|toolkit|utilities|installer|engine|tracker|client|calculator|helper|tools?|library|cheats?|guide|mods?|sdk|scoreboard|controller)\b", title):
            return
        titles.add(name)
        sources.add(canonical(url))
        rows.append([title, provider, license_id, url, systems, genre, caution, install])

    for app, title, repo, lic, tags in json.loads((root / "android.json").read_text()):
        add("F-Droid", title, repo, lic, "Android", tags[0].removesuffix(" Game"), "", "https://f-droid.org/packages/" + app + "/")
    entries = root / "data/entries"
    for filename in sorted(set(re.findall(r"\]\(\.\./([^/)]+\.md)\)", (entries / "tocs/_games.md").read_text()))):
        if not (entries / filename).is_file():
            continue
        body = (entries / filename).read_text()
        fields = dict(re.findall(r"^- ([^:\n]+): (.*)$", body, re.M))
        repo = re.search(r"https://[^\s,]+", fields.get("Code repository", ""))
        if repo:
            tags = fields.get("Keyword", "")
            add("OSGL", body.splitlines()[0].lstrip("# ").strip(), repo.group(), fields.get("Code license"),
                fields.get("Platform", ""), tags.split(",")[0],
                "Check original assets" if "content commercial" in tags else "")
    for path in sorted((root / "data/games").glob("*.yaml")):
        for game in yaml.safe_load(path.read_text()) or []:
            licenses = game.get("licenses") or []
            if game.get("type") not in ("remake", "official", "clone", "similar") or len(licenses) != 1:
                continue
            add("OSGameClones", game["name"], game.get("repo"), licenses[0],
                ", ".join(game.get("platforms") or []), game["type"],
                "Original assets required" if game.get("content") == "commercial" else game.get("status", ""))
    with gzip.open(root / "apps.bin", "rt") as stream:
        for line in stream:
            fields = line.rstrip().split("\t")
            if len(fields) != 8 or fields[6] != "Game" or fields[3] != "Flathub":
                continue
            app, _, title, _, lic, description, _, _ = fields
            if re.search(r"(?i)\b(launcher|emulat\w*|editor|manager|companion|dedicated server|toolkit|utility|installer|front.?end|tracker|tools?|library|modding|controller|wrapper|benchmark|configuration|platform for|overlay)\b", description):
                continue
            add("Flathub", title, "https://flathub.org/apps/" + app[1:], lic, "Linux", "Flatpak")
    rows.sort(key=lambda row: row[0].casefold())
    print(len(rows), Counter(row[1] for row in rows), rows[:3])
    output.write_text("[\n" + ",\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n]\n", encoding="utf-8")


def build_storefront(destination: Path, revision: str) -> None:
    """Stage an immutable storefront for origins serving index and public media only."""
    import shutil
    if not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("Supply the full source revision")
    folder = Path("screenshots") / ("play-" + revision[:12])
    base = "/play-static/" + folder.as_posix() + "/"
    public = destination / folder
    public.mkdir(parents=True, exist_ok=False)
    catalog = _curated()
    launchers = {}
    for g in catalog:
        g["screenshots"] = [s.replace("/play-static/screenshots/", base + "screenshots/", 1)
                            for s in g.get("screenshots", [])]
        if not g["play_url"].startswith("https://play.ce-net.com/play-static/games/"):
            continue
        gid = g["id"]
        if not re.fullmatch(r"[a-z0-9-]+", gid):
            raise ValueError("Invalid game folder")
        game_path = f"games/{gid}/"
        page = (ROOT / game_path / "index.html").read_text("utf-8")
        if "<head>" not in page:
            raise ValueError(f"No document head in {gid}")
        page = page.replace("<head>", f'<head><base href="{base}{game_path}">', 1)
        # Browsers may preload relative script and style links before applying the frame base.
        page = re.sub(r'(src|href)="(?:[.]/)?(?!/|[a-z]+:)([^"]+)"',
                      lambda match: f'{match[1]}="{base}{game_path}{match[2]}"', page)
        launchers[gid] = page.replace("/play-static/assets/", base + "assets/")
        g["play_url"] = "https://play.ce-net.com/?launch=" + gid

    notices = []
    for directory in PUBLIC_DIRS:
        for src in sorted((ROOT / directory).rglob("*")):
            if src.name.startswith(("LICENSE", "NOTICE", "OFL")) and src.is_file() and not src.is_symlink():
                notices.append(str(src.relative_to(ROOT)) + "\n" + src.read_text("utf-8"))
            if src.suffix not in {".js", ".css", ".woff2", ".webp", ".png", ".jpg"}:
                continue
            if src.is_symlink() or not src.resolve().is_relative_to(ROOT / directory):
                raise ValueError("Only regular project files can be staged")
            target = public / src.relative_to(ROOT)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, target)
    # This origin has no reports endpoint. Never queue private reports that it cannot accept.
    (public / "assets/report.js").write_text(
        'window.ceReport = () => confirm("GitHub issues are public. Do not include private information. Continue?") && window.open("https://github.com/ce-net/ce-play-hub/issues/new", "_blank", "noopener");',
        encoding="utf-8")
    # The legacy origin allowlists .js. Fetch as JSON, never execute directory data.
    shutil.copyfile(ROOT / "assets/market.json", public / "assets/market.js")
    page = (ROOT / "index.html").read_text("utf-8")
    page = page.replace("/play-static/", base).replace("assets/market.json", "assets/market.js")
    import html
    page = page.replace("lists every game", "lists live server entries. The storefront also includes the curated catalog.").replace(
        "Report a problem</button>", "Report on GitHub (public)</button>")
    page = page.replace("</footer>", '<details><summary>Game and font licences</summary><pre>' +
                        html.escape("\n\n".join(notices)) + '</pre></details></footer>')
    data = json.dumps({"revision": revision, "catalog": catalog, "launchers": launchers},
                      separators=(",", ":")).replace("<", "\\u003c")
    page = page.replace("</head>", f'<script id="storefront" type="application/json">{data}</script></head>', 1)
    (destination / "index.html").write_text(page, encoding="utf-8")


if __name__ == "__main__":
    import sys

    if sys.argv[1:2] == ["market"]:
        build_market(Path(sys.argv[2]), Path(sys.argv[3]))
        raise SystemExit
    if sys.argv[1:2] == ["storefront"]:
        build_storefront(Path(sys.argv[2]), sys.argv[3])
        raise SystemExit
    if sys.argv[1:2] == ["reports"]:
        print_reports(*sys.argv[2:3])
        raise SystemExit
    port = int(os.environ.get("PORT", "4195"))
    srv = ThreadingHTTPServer(("127.0.0.1", port), PlayHubHandler)
    print(f"ce-play-hub (play.ce-net.com) listening on http://127.0.0.1:{srv.server_port}", flush=True)
    srv.serve_forever()
