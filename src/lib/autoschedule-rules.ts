/* ── PURE AUTO-SCHEDULE RULES (unit-testable, zero DB / I/O) ──────────
 *  Defines the global 3-Shorts/day schedule (MENA/EU, Prime MENA/EU,
 *  and US/Late-MENA windows) scoped exclusively to yassplaystv clips
 *  on the main channel.
 * ──────────────────────────────────────────────────────────────────── */

export interface AudienceSlotMeta {
  hourUtc: number;
  labelUtc: string;
  labelMorocco: string;
  region: string;
  shortTag: string;
  audience: string;
}

/**
 * 3 daily global peak slots (UTC), 4 hours apart with 2h pre-peak margin:
 *  - 13:00 UTC → 14:00 Morocco / 15:00–16:00 MENA afternoon & early EU
 *  - 17:00 UTC → 18:00 Morocco / 19:00–20:00 MENA & EU evening prime
 *  - 21:00 UTC → 22:00 Morocco / US East/Central peak & late-night MENA
 */
export const GLOBAL_SLOTS: readonly AudienceSlotMeta[] = [
  {
    hourUtc: 13,
    labelUtc: "13:00 UTC",
    labelMorocco: "14:00 MA",
    region: "MENA / EU",
    shortTag: "MENA/EU",
    audience: "المغرب، الخليج، وأوروبا (العصر)",
  },
  {
    hourUtc: 17,
    labelUtc: "17:00 UTC",
    labelMorocco: "18:00 MA",
    region: "Prime MENA / EU",
    shortTag: "Prime",
    audience: "ذروة المساء — المغرب، MENA وأوروبا",
  },
  {
    hourUtc: 21,
    labelUtc: "21:00 UTC",
    labelMorocco: "22:00 MA",
    region: "US / Late MENA",
    shortTag: "US/MENA",
    audience: "أمريكا + السهرة المتأخرة MENA",
  },
] as const;

export const SLOT_HOURS_UTC: readonly number[] = GLOBAL_SLOTS.map((s) => s.hourUtc);
export const HORIZON_DAYS = 4; // up to 4 days ahead (12 slots max, 3/day)
export const MAX_CLIPS_PER_CHANNEL = 12;
export const MAIN_SOURCE_CHANNEL = "yassplaystv";

/** Kick clip IDs that must never be auto-scheduled (already published or censored). */
export const EXCLUDED_KICK_CLIP_IDS = new Set<string>([
  "clip_01M8A5CZ1577FHA5NYK07K5AXM", // published: 4U9IIEx_5zI
  "clip_01M86XP1E8AC9GM85R4Y4MNJGW", // published: Zjt5M2B-egs
  "clip_01M89MA8V0RHGP04808WRJZHV4", // published: 3gV8eZpwz90
  "clip_01M87RMMWGCKNXQTDZDPBE16QT", // published: G9Q74K03kzU
  "clip_01M8AC67SX4V5S5X30P6M79YX8", // published: Xomx4FNGB_Q
  "clip_01M8AC434JRXSB0N94GEK2PKBE", // published: 2ziRS4fWydc
  "clip_01M8HZW999SPPEATQ0MGVQSBH9", // censored/NSFW: KARITA YA CHABAB
]);

export function getAudienceSlotMeta(dateOrHour: Date | number): AudienceSlotMeta | null {
  const h = typeof dateOrHour === "number" ? dateOrHour : dateOrHour.getUTCHours();
  return GLOBAL_SLOTS.find((s) => s.hourUtc === h) ?? null;
}

/** Extract a Kick clip ID (`clip_...`) from a URL or filename if present. */
export function extractKickClipId(source?: string | null): string | null {
  if (!source) return null;
  const match = source.match(/clip_[A-Za-z0-9]{10,}/);
  return match ? match[0] : null;
}

/** Strict provenance check: true only when the source belongs to yassplaystv. */
export function isYassplaystvSource(sourceUrl?: string | null, filename?: string | null): boolean {
  const url = (sourceUrl ?? "").toLowerCase();
  if (url.includes("kick.com/yassplaystv/")) return true;
  if (url.includes("/yassplaystv/")) return true;
  if (url.includes("yassplaystv")) return true;
  const name = (filename ?? "").toLowerCase();
  return name.includes("yassplaystv");
}

/** Pure slot generator: returns up to `count` free UTC slot Dates without double-booking. */
export function computeGlobalSlots(options: {
  count: number;
  takenMs: number[];
  nowMs?: number;
  horizonDays?: number;
  minLeadMinutes?: number;
  slotHoursUtc?: readonly number[];
}): Date[] {
  const {
    count,
    takenMs,
    nowMs = Date.now(),
    horizonDays = HORIZON_DAYS,
    minLeadMinutes = 10,
    slotHoursUtc = SLOT_HOURS_UTC,
  } = options;

  if (count <= 0) return [];
  const slots: Date[] = [];
  const windowStart = nowMs + minLeadMinutes * 60_000;

  for (let d = 0; d < horizonDays && slots.length < count; d++) {
    for (const h of slotHoursUtc) {
      if (slots.length >= count) break;
      const base = new Date(nowMs);
      base.setUTCHours(h, 0, 0, 0);
      base.setUTCDate(base.getUTCDate() + d);
      const ts = base.getTime();
      if (ts < windowStart) continue;
      if (takenMs.some((t) => Math.abs(t - ts) < 90_000)) continue;
      if (slots.some((s) => Math.abs(s.getTime() - ts) < 90_000)) continue;
      slots.push(base);
    }
  }
  return slots;
}

export interface ClipCandidateLike {
  id: string;
  videoId: string;
  startSec: number;
  endSec?: number;
  score: number;
  status: string;
  youtubeId: string | null;
  scheduledAt: Date | string | null;
  video?: { sourceUrl?: string | null; filename?: string | null } | null;
}

export interface PublishedStampLike {
  videoId: string;
  startSec: number;
  sourceUrl?: string | null;
  filename?: string | null;
}

/** Filter main-channel candidates strictly to eligible, non-duplicate yassplaystv clips. */
export function filterEligibleMainClips<T extends ClipCandidateLike>(
  candidates: T[],
  published: PublishedStampLike[],
  options: { requireYassplaystv?: boolean; excludedKickIds?: Set<string> } = {}
): T[] {
  const { requireYassplaystv = true, excludedKickIds = EXCLUDED_KICK_CLIP_IDS } = options;

  const publishedKickIds = new Set<string>();
  for (const p of published) {
    const id = extractKickClipId(p.sourceUrl) ?? extractKickClipId(p.filename);
    if (id) publishedKickIds.add(id);
  }

  const seenKickIds = new Set<string>();
  const seenStamps: { videoId: string; startSec: number }[] = [];

  return candidates.filter((c) => {
    if (c.status !== "approved") return false;
    if (c.youtubeId) return false;
    if (c.scheduledAt) return false;

    const sourceUrl = c.video?.sourceUrl ?? null;
    const filename = c.video?.filename ?? null;
    if (requireYassplaystv && !isYassplaystvSource(sourceUrl, filename)) return false;

    const kickId = extractKickClipId(sourceUrl) ?? extractKickClipId(filename);
    if (kickId) {
      if (excludedKickIds.has(kickId)) return false;
      if (publishedKickIds.has(kickId)) return false;
      if (seenKickIds.has(kickId)) return false;
      seenKickIds.add(kickId);
    }

    const dupPublished = published.some(
      (p) => p.videoId === c.videoId && Math.abs(p.startSec - c.startSec) <= 3
    );
    if (dupPublished) return false;

    const dupBatch = seenStamps.some(
      (s) => s.videoId === c.videoId && Math.abs(s.startSec - c.startSec) <= 3
    );
    if (dupBatch) return false;
    seenStamps.push({ videoId: c.videoId, startSec: c.startSec });

    return true;
  });
}

/** Detect YouTube daily upload quota exhaustion errors. */
export function isQuotaExceededError(message: string): boolean {
  const m = (message || "").toLowerCase();
  return (
    m.includes("exceeded the number of videos") ||
    m.includes("uploadlimitexceeded") ||
    m.includes("quotaexceeded")
  );
}
