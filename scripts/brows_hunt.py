#!/usr/bin/env python3
"""BROWS — resilient content hunt for the GTA 6 Vibes studio.

Replaces the removed /home/z/.venv + browser_use dependency with:
  1) Kick public API (live GTA VI streams + channel VODs, EN + AR)
  2) Local yt-dlp (bin/yt-dlp) for YouTube search listings
  3) Pre-installed playwright-cli headless Chromium as a fallback when API/yt-dlp
     returns empty results (for example on bot-checked endpoints).

Output: JSON on stdout after the marker line  ===BROWS_JSON===
  {"kick_channels": [...], "kick_vods": [...], "youtube": [...], "query": ...}
"""

import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request

MARKER = "===BROWS_JSON==="
BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
LOCAL_YTDLP = os.path.join(PROJECT_ROOT, "bin", "yt-dlp")
LOCAL_OBSCURA = os.path.join(PROJECT_ROOT, "bin", "obscura")
PYTHON_BIN = os.environ.get("PYTHON_BIN") or sys.executable or "python3"
PW_SESSION = "brows-hunt"

GTA6_RE = re.compile(r"gta\s*(6|vi)|grand theft auto\s*(6|vi)|قراند\s*6|قراند الحياة|جي\s*تي\s*أي\s*6", re.I)


def http_json(url: str, timeout: int = 15):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": BROWSER_UA,
            "Accept": "application/json",
            "Referer": "https://kick.com/",
            "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def has_gta6_category(categories) -> bool:
    for c in categories or []:
        slug = str(c.get("slug") or "")
        name = str(c.get("name") or "")
        if re.search(r"grand-theft-auto-vi|gta[-_\s]*(6|vi)\b", slug + " " + name, re.I):
            return True
    return False


def query_tokens(query: str) -> list:
    return [t for t in re.split(r"\s+", query.lower().strip()) if len(t) >= 2]


def fetch_kick_channels(query: str, kick_limit: int) -> tuple[list, str | None]:
    seen = {}
    errors = []
    tokens = query_tokens(query)
    per_lang = max(12, kick_limit * 2)

    for lang in ("en", "ar"):
        url = (
            f"https://kick.com/stream/livestreams/{lang}"
            f"?subcategory=grand-theft-auto-vi&sort=desc&limit={per_lang}"
        )
        try:
            payload = http_json(url, timeout=15)
            rows = payload.get("data") if isinstance(payload, dict) else []
            for item in rows or []:
                ch = item.get("channel") or {}
                slug = str(ch.get("slug") or "").strip()
                if not slug:
                    continue
                key = slug.lower()
                if key in seen:
                    continue
                title = re.sub(r"\s+", " ", str(item.get("session_title") or "")).strip()
                viewers = int(item.get("viewer_count") or item.get("viewers") or 0)
                gta6 = has_gta6_category(item.get("categories")) or bool(GTA6_RE.search(title))
                hay = f"{slug} {title}".lower()
                qscore = sum(1 for tok in tokens if tok in hay)
                seen[key] = {
                    "channel": slug,
                    "kickUrl": f"https://kick.com/{slug}",
                    "vodsUrl": f"https://kick.com/{slug}/videos",
                    "cardText": (f"LIVE {viewers:,} · {title}" if viewers else title)[:120],
                    "gta6": gta6,
                    "mixed": not has_gta6_category(item.get("categories")),
                    "_viewers": viewers,
                    "_qscore": qscore,
                    "_lang": lang,
                }
        except Exception as e:
            errors.append(f"{lang}: {str(e)[:120]}")

    ranked = sorted(
        seen.values(),
        key=lambda c: (not c["gta6"], -c["_qscore"], -c["_viewers"]),
    )
    cleaned = [
        {k: v for k, v in c.items() if not k.startswith("_")}
        for c in ranked[:kick_limit]
    ]
    return cleaned, ("; ".join(errors) if (not cleaned and errors) else None)


def fetch_kick_vods(channels: list) -> tuple[list, list]:
    vods = []
    errors = []
    seen_urls = set()
    targets = [c["channel"] for c in channels if c.get("gta6")][:6]
    for ch in targets:
        try:
            url = f"https://kick.com/api/v2/channels/{urllib.parse.quote(ch)}/videos?sort_by=created_at"
            rows = http_json(url, timeout=15)
            if not isinstance(rows, list):
                continue
            added = 0
            for row in rows:
                vid_obj = row.get("video") or {}
                uuid = str(vid_obj.get("uuid") or row.get("uuid") or "").strip()
                if not uuid:
                    continue
                cats = row.get("categories") or []
                title = re.sub(r"\s+", " ", str(row.get("session_title") or "")).strip()[:110]
                is_gta6 = has_gta6_category(cats) or bool(GTA6_RE.search(title))
                if not is_gta6:
                    continue
                vod_url = f"https://kick.com/{ch}/videos/{uuid}"
                if vod_url in seen_urls:
                    continue
                seen_urls.add(vod_url)
                vods.append({"channel": ch, "url": vod_url, "title": title or f"Kick VOD — {ch}"})
                added += 1
                if added >= 3 or len(vods) >= 12:
                    break
            if len(vods) >= 12:
                break
        except Exception as e:
            errors.append(f"{ch}: {str(e)[:120]}")
    return vods[:12], errors


def fetch_youtube_ytdlp(query: str, yt_limit: int) -> tuple[list, str | None]:
    if os.path.exists(LOCAL_YTDLP):
        cmd = [PYTHON_BIN, LOCAL_YTDLP]
    else:
        cmd = [PYTHON_BIN, "-m", "yt_dlp"]
    cmd += [
        "--flat-playlist",
        "--no-warnings",
        "--quiet",
        "--print",
        "%(id)s\t%(title)s",
        f"ytsearch{max(yt_limit * 2, 10)}:{query}",
    ]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if r.returncode != 0 and not r.stdout.strip():
            return [], (r.stderr or r.stdout or f"yt-dlp exit {r.returncode}").strip()[:200]
        out = []
        seen = set()
        for line in r.stdout.splitlines():
            parts = line.split("\t", 1)
            if len(parts) < 2:
                continue
            vid_id = parts[0].strip()
            title = parts[1].strip()[:100]
            if not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid_id) or vid_id in seen:
                continue
            seen.add(vid_id)
            out.append({"url": f"https://www.youtube.com/watch?v={vid_id}", "title": title})
            if len(out) >= yt_limit:
                break
        return out, None
    except Exception as e:
        return [], str(e)[:200]


def fetch_youtube_obscura(query: str, yt_limit: int) -> tuple[list, str | None]:
    if not (os.path.exists(LOCAL_OBSCURA) and os.access(LOCAL_OBSCURA, os.X_OK)):
        return [], "obscura not available"
    search_url = (
        f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(query)}&sp=EgIIBA%253D%253D"
    )
    js_expr = (
        "JSON.stringify([...document.querySelectorAll('a#video-title-link, a#video-title, a.yt-lockup-metadata-view-model__title')]"
        ".map(a => ({href: a.href || a.getAttribute('href') || '', t: (a.textContent || a.title || '').replace(/\\s+/g, ' ').trim().slice(0, 100)}))"
        ".filter(x => x.href.includes('watch') && x.t).slice(0, 20))"
    )
    try:
        r = subprocess.run(
            [LOCAL_OBSCURA, "fetch", search_url, "--stealth", "--eval", js_expr, "--timeout", "30"],
            capture_output=True,
            text=True,
            timeout=45,
        )
        raw = (r.stdout or "").strip()
        m = re.search(r"\[[\s\S]*\]", raw)
        if not m:
            return [], (r.stderr or raw or f"obscura exit {r.returncode}").strip()[:200]
        items = json.loads(m.group(0))
        out = []
        seen = set()
        for it in items:
            href = str(it.get("href") or "")
            if href.startswith("/"):
                href = "https://www.youtube.com" + href
            url = href.split("&")[0]
            title = str(it.get("t") or "").strip()[:100]
            if not url or "watch?v=" not in url or url in seen or not title:
                continue
            seen.add(url)
            out.append({"url": url, "title": title})
            if len(out) >= yt_limit:
                break
        return out, None
    except Exception as e:
        return [], str(e)[:200]


def fetch_youtube_playwright(query: str, yt_limit: int) -> tuple[list, str | None]:
    pw = shutil.which("playwright-cli")
    if not pw:
        return [], "playwright-cli not available"
    search_url = (
        f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(query)}&sp=EgIIBA%253D%253D"
    )
    js_expr = (
        "() => [...document.querySelectorAll('a#video-title-link, a.yt-lockup-metadata-view-model__title, ytd-video-renderer a#video-title')]"
        ".map(a => ({href: a.href || '', t: (a.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 100)}))"
        ".filter(x => x.href.includes('watch') && x.t).slice(0, 20)"
    )
    try:
        subprocess.run(
            [pw, f"-s={PW_SESSION}", "open", search_url, "--browser=chromium"],
            capture_output=True,
            text=True,
            timeout=45,
        )
        r = subprocess.run(
            [pw, f"-s={PW_SESSION}", "eval", js_expr],
            capture_output=True,
            text=True,
            timeout=30,
        )
        raw = r.stdout
        m = re.search(r"\[[\s\S]*\]", raw)
        if not m:
            return [], (r.stderr or raw or "no JSON from playwright-cli").strip()[:200]
        items = json.loads(m.group(0))
        out = []
        seen = set()
        for it in items:
            url = str(it.get("href") or "").split("&")[0]
            title = str(it.get("t") or "").strip()[:100]
            if not url or url in seen or not title:
                continue
            seen.add(url)
            out.append({"url": url, "title": title})
            if len(out) >= yt_limit:
                break
        return out, None
    except Exception as e:
        return [], str(e)[:200]
    finally:
        try:
            subprocess.run([pw, f"-s={PW_SESSION}", "close"], capture_output=True, timeout=15)
        except Exception:
            pass


def run_hunt(query: str, kick_limit: int, yt_limit: int) -> dict:
    out = {"kick_channels": [], "kick_vods": [], "youtube": [], "query": query}

    kick_channels, kick_err = fetch_kick_channels(query, kick_limit)
    out["kick_channels"] = kick_channels
    if kick_err:
        out["kick_error"] = kick_err

    kick_vods, vods_errs = fetch_kick_vods(kick_channels)
    out["kick_vods"] = kick_vods
    if vods_errs:
        out["vods_errors"] = vods_errs

    yt, yt_err = fetch_youtube_ytdlp(query, yt_limit)
    if not yt:
        obs_yt, obs_err = fetch_youtube_obscura(query, yt_limit)
        if obs_yt:
            yt = obs_yt
            yt_err = None
        else:
            pw_yt, pw_err = fetch_youtube_playwright(query, yt_limit)
            if pw_yt:
                yt = pw_yt
                yt_err = None
            else:
                parts = [yt_err or "yt-dlp empty"]
                if obs_err:
                    parts.append(f"obscura: {obs_err}")
                if pw_err:
                    parts.append(f"playwright: {pw_err}")
                yt_err = "; ".join(parts)
    out["youtube"] = yt
    if yt_err:
        out["youtube_error"] = yt_err

    return out


def main():
    query = sys.argv[1] if len(sys.argv) > 1 else "gta 6"
    try:
        kick_limit = max(1, min(30, int(sys.argv[2]))) if len(sys.argv) > 2 else 12
    except ValueError:
        kick_limit = 12
    try:
        yt_limit = max(1, min(20, int(sys.argv[3]))) if len(sys.argv) > 3 else 10
    except ValueError:
        yt_limit = 10
    result = run_hunt(query, kick_limit, yt_limit)
    print(MARKER)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
