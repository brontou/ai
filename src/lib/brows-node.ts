/**
 * Pure Node.js Brows Hunt engine (zero python3 / Chromium / yt-dlp required).
 * Searches Kick public API v2 (channels + VODs) and YouTube HTML ytInitialData
 * so /api/brows and MCP brows_hunt work identically on Cloud Run production.
 */

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const GTA6_RE =
  /gta\s*(6|vi)|grand theft auto\s*(6|vi)|قراند\s*6|قراند الحياة|جي\s*تي\s*أي\s*6/i;

export interface BrowsKickChannel {
  channel: string;
  kickUrl: string;
  vodsUrl: string;
  cardText: string;
  gta6: boolean;
  mixed: boolean;
}

export interface BrowsKickVod {
  channel: string;
  url: string;
  title: string;
}

export interface BrowsYouTubeItem {
  url: string;
  title: string;
}

export interface BrowsHuntResult {
  query: string;
  engine: "node-native" | "python3";
  kick_channels: BrowsKickChannel[];
  kick_vods: BrowsKickVod[];
  youtube: BrowsYouTubeItem[];
  kick_error?: string;
  category_error?: string;
  youtube_error?: string;
}

interface RawKickCategory {
  slug?: string;
  name?: string;
}

export function hasGta6Category(categories: RawKickCategory[] | undefined | null): boolean {
  for (const c of categories ?? []) {
    const combined = `${c?.slug ?? ""} ${c?.name ?? ""}`;
    if (/grand-theft-auto-vi|gta[-_\s]*(6|vi)\b/i.test(combined)) return true;
  }
  return false;
}

export function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/** Pure parser for YouTube search HTML containing ytInitialData. */
export function parseYouTubeSearchHtml(html: string, limit = 8): BrowsYouTubeItem[] {
  const results: BrowsYouTubeItem[] = [];
  const seen = new Set<string>();

  const match =
    /var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/i.exec(html) ||
    /ytInitialData\s*=\s*(\{[\s\S]*?\});/i.exec(html);

  if (match?.[1]) {
    try {
      const data = JSON.parse(match[1]) as unknown;
      const walk = (node: unknown) => {
        if (results.length >= limit || !node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        const rec = node as Record<string, unknown>;
        const vr = rec.videoRenderer as Record<string, unknown> | undefined;
        if (vr && typeof vr.videoId === "string" && /^[\w-]{11}$/.test(vr.videoId)) {
          const vid = vr.videoId;
          if (!seen.has(vid)) {
            seen.add(vid);
            const titleObj = vr.title as { runs?: { text?: string }[]; simpleText?: string } | undefined;
            const title =
              titleObj?.runs?.map((r) => r.text ?? "").join("").trim() ||
              titleObj?.simpleText?.trim() ||
              `YouTube Video ${vid}`;
            results.push({ url: `https://www.youtube.com/watch?v=${vid}`, title: title.slice(0, 120) });
          }
          return;
        }
        for (const val of Object.values(rec)) walk(val);
      };
      walk(data);
    } catch {
      /* fallback regex below */
    }
  }

  if (results.length === 0) {
    const fallbackRe = /"videoId":"([\w-]{11})".{0,400}?"title":\{"runs":\[\{"text":"([^"\\]{3,120})"/g;
    let m: RegExpExecArray | null;
    while ((m = fallbackRe.exec(html)) !== null && results.length < limit) {
      const vid = m[1];
      if (seen.has(vid)) continue;
      seen.add(vid);
      results.push({ url: `https://www.youtube.com/watch?v=${vid}`, title: m[2].slice(0, 120) });
    }
  }

  return results.slice(0, limit);
}

async function fetchJson(url: string, timeoutMs = 15_000): Promise<unknown> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/json",
      Referer: "https://kick.com/",
      "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchKickChannels(query: string, kickLimit: number): Promise<{ channels: BrowsKickChannel[]; error?: string }> {
  const seen = new Map<string, BrowsKickChannel & { _viewers: number; _qscore: number }>();
  const errors: string[] = [];
  const tokens = queryTokens(query);
  const perLang = Math.max(12, kickLimit * 2);

  for (const lang of ["en", "ar"] as const) {
    const url = `https://kick.com/stream/livestreams/${lang}?subcategory=grand-theft-auto-vi&sort=desc&limit=${perLang}`;
    try {
      const payload = (await fetchJson(url, 12_000)) as { data?: Array<Record<string, unknown>> };
      for (const item of payload?.data ?? []) {
        const ch = (item.channel as Record<string, unknown> | undefined) ?? {};
        const slug = String(ch.slug ?? "").trim();
        if (!slug) continue;
        const key = slug.toLowerCase();
        if (seen.has(key)) continue;
        const title = String(item.session_title ?? "").replace(/\s+/g, " ").trim();
        const viewers = Number(item.viewer_count ?? item.viewers ?? 0) || 0;
        const cats = (item.categories as RawKickCategory[] | undefined) ?? [];
        const hasCat = hasGta6Category(cats);
        const gta6 = hasCat || GTA6_RE.test(title);
        const hay = `${slug} ${title}`.toLowerCase();
        const qscore = tokens.filter((tok) => hay.includes(tok)).length;
        seen.set(key, {
          channel: slug,
          kickUrl: `https://kick.com/${slug}`,
          vodsUrl: `https://kick.com/${slug}/videos`,
          cardText: (viewers ? `LIVE ${viewers.toLocaleString("en-US")} · ${title}` : title).slice(0, 120),
          gta6,
          mixed: !hasCat,
          _viewers: viewers,
          _qscore: qscore,
        });
      }
    } catch (e) {
      errors.push(`${lang}: ${(e as Error).message.slice(0, 100)}`);
    }
  }

  const ranked = [...seen.values()]
    .sort((a, b) => {
      if (a.gta6 !== b.gta6) return a.gta6 ? -1 : 1;
      if (a._qscore !== b._qscore) return b._qscore - a._qscore;
      return b._viewers - a._viewers;
    })
    .slice(0, kickLimit)
    .map(({ channel, kickUrl, vodsUrl, cardText, gta6, mixed }) => ({
      channel,
      kickUrl,
      vodsUrl,
      cardText,
      gta6,
      mixed,
    }));

  return {
    channels: ranked,
    error: ranked.length === 0 && errors.length > 0 ? errors.join("; ") : undefined,
  };
}

async function fetchKickVods(channels: BrowsKickChannel[]): Promise<BrowsKickVod[]> {
  const vods: BrowsKickVod[] = [];
  const seenUrls = new Set<string>();
  const targets = channels.filter((c) => c.gta6).slice(0, 6);

  for (const ch of targets) {
    try {
      const url = `https://kick.com/api/v2/channels/${encodeURIComponent(ch.channel)}/videos?sort_by=created_at`;
      const rows = await fetchJson(url, 12_000);
      if (!Array.isArray(rows)) continue;
      let added = 0;
      for (const row of rows as Array<Record<string, unknown>>) {
        const vidObj = (row.video as Record<string, unknown> | undefined) ?? {};
        const uuid = String(vidObj.uuid ?? row.uuid ?? "").trim();
        if (!uuid) continue;
        const cats = (row.categories as RawKickCategory[] | undefined) ?? [];
        const title = String(row.session_title ?? "").replace(/\s+/g, " ").trim().slice(0, 110);
        if (!hasGta6Category(cats) && !GTA6_RE.test(title)) continue;
        const vodUrl = `https://kick.com/${ch.channel}/videos/${uuid}`;
        if (seenUrls.has(vodUrl)) continue;
        seenUrls.add(vodUrl);
        vods.push({ channel: ch.channel, url: vodUrl, title: title || `Kick VOD — ${ch.channel}` });
        added++;
        if (added >= 3 || vods.length >= 12) break;
      }
      if (vods.length >= 12) break;
    } catch {
      /* skip blocked channel */
    }
  }
  return vods.slice(0, 12);
}

async function fetchYouTubeNode(query: string, ytLimit: number): Promise<{ items: BrowsYouTubeItem[]; error?: string }> {
  try {
    const searchQuery = /gta/i.test(query) ? query : `${query} gta 6`;
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}&hl=en`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { items: [], error: `YouTube HTTP ${res.status}` };
    const html = await res.text();
    const items = parseYouTubeSearchHtml(html, ytLimit);
    return { items, error: items.length === 0 ? "YouTube ما رجعش نتائج قابلة للقراءة" : undefined };
  } catch (e) {
    return { items: [], error: `YouTube: ${(e as Error).message.slice(0, 100)}` };
  }
}

export async function runBrowsHuntNode(
  query: string,
  kickLimit = 14,
  ytLimit = 8
): Promise<BrowsHuntResult> {
  const [kickRes, ytRes] = await Promise.all([
    fetchKickChannels(query, kickLimit),
    fetchYouTubeNode(query, ytLimit),
  ]);
  const vods = kickRes.channels.length > 0 ? await fetchKickVods(kickRes.channels) : [];

  return {
    query,
    engine: "node-native",
    kick_channels: kickRes.channels,
    kick_vods: vods,
    youtube: ytRes.items,
    ...(kickRes.error ? { kick_error: kickRes.error } : {}),
    ...(ytRes.error ? { youtube_error: ytRes.error } : {}),
  };
}
