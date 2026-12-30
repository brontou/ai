---
name: obscura-stealth-browser
description: Lightweight Rust headless browser engine (Obscura v0.2.9) with V8 execution and stealth TLS used in GTA 6 Vibes AI Studio for web research, DOM extraction, and YouTube search fallback.
---

# Obscura Stealth Browser Skill

Obscura (`https://github.com/h4ckf0r0day/obscura`, Apache-2.0) is installed locally at `bin/obscura` and `bin/obscura-worker` (`v0.2.9` stealth release, SHA-256 verified).

## When to Use Obscura
- **Web Research & Learning (`/learning`, `src/lib/rea.ts`)**: Primary lightweight engine to render JS-heavy articles into clean Markdown or plain text without launching Chromium.
- **YouTube Search Fallback (`scripts/brows_hunt.py`)**: Runs `fetch_youtube_obscura()` with `--stealth --eval` when `yt-dlp` returns empty, before falling back to Playwright Chromium.
- **Fast JS Evaluation**: Use `obscuraEval()` in `src/lib/obscura.ts` to extract structured JSON from public web pages.

## When NOT to Use Obscura
- **Kick API v2 (`/api/v2/channels/.../clips`)**: Cloudflare WAF blocks direct Obscura API fetches on this container IP. Keep `curl` / Python `urllib` with browser headers as the primary path for Kick API v2.
- **Internal / Private Network URLs**: Never pass `--allow-private-network` for untrusted URLs. Obscura's built-in SSRF protection stays enabled, and `validateHttpUrl()` blocks `localhost`, `127.0.0.1`, `::1`, `169.254.169.254`, and `.local`.

## Safe Invocation Rules
1. Always invoke via `execFile` (Node) or list-based `subprocess.run` (Python) — never build shell strings.
2. Always pass `--timeout` (default `30`s, capped at `90`–`120`s) and `--stealth` for public pages.
3. Prefer `--dump markdown` first, falling back to `--dump text` when extracted text is under 200 characters.
4. Keep `bin/obscura` out of untrusted user-supplied shell flags.
