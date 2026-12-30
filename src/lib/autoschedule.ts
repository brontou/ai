import fs from "fs";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { ytConnected } from "@/lib/youtubePublish";
import { romanceConnected } from "@/lib/romance";
import { tipsConnected } from "@/lib/tips";
import { wildConnected } from "@/lib/wild";
import {
  GLOBAL_SLOTS,
  HORIZON_DAYS,
  MAIN_SOURCE_CHANNEL,
  MAX_CLIPS_PER_CHANNEL,
  SLOT_HOURS_UTC,
  computeGlobalSlots,
  filterEligibleMainClips,
  getAudienceSlotMeta,
  isYassplaystvSource,
} from "@/lib/autoschedule-rules";

export {
  GLOBAL_SLOTS,
  HORIZON_DAYS,
  MAIN_SOURCE_CHANNEL,
  SLOT_HOURS_UTC,
  getAudienceSlotMeta,
  isYassplaystvSource,
};

/* ── AUTO-SCHEDULE: 3 global peak Shorts/day ──────────────────────────────
 *  Main channel: strictly yassplaystv clips only, distributed across
 *  combined MENA/EU (13:00 UTC), Prime MENA/EU (17:00 UTC), and US/Late-MENA
 *  (21:00 UTC) peak hours with 4-day horizon and duplicate protection.
 * ──────────────────────────────────────────────────────────────────── */

type ModuleKey = "main" | "romance" | "tips" | "wild";

export interface ScheduledSlotItem {
  id: string;
  title: string;
  score: number;
  scheduledAt: string;
  slotLabel?: string;
  region?: string;
}

export interface AutoScheduleResult {
  module: ModuleKey;
  connected: boolean;
  sourcePolicy?: string;
  scheduled: ScheduledSlotItem[];
  skipped: string; // reason when not connected or nothing to schedule
}

/** Next free global slots for a module (no double-booking, ordered). */
async function nextFreeSlots(module: ModuleKey, count: number): Promise<Date[]> {
  const taken = await (async () => {
    switch (module) {
      case "main":
        return db.clip.findMany({ where: { scheduledAt: { not: null }, youtubeId: null }, select: { scheduledAt: true } });
      case "romance":
        return db.romanceClip.findMany({ where: { scheduledAt: { not: null }, youtubeId: null }, select: { scheduledAt: true } });
      case "tips":
        return db.tipsClip.findMany({ where: { scheduledAt: { not: null }, youtubeId: null }, select: { scheduledAt: true } });
      case "wild":
        return db.wildClip.findMany({ where: { scheduledAt: { not: null }, youtubeId: null }, select: { scheduledAt: true } });
    }
  })();

  const takenMs = taken
    .map((t) => (t.scheduledAt ? new Date(t.scheduledAt).getTime() : 0))
    .filter(Boolean);

  return computeGlobalSlots({ count, takenMs, horizonDays: HORIZON_DAYS, slotHoursUtc: SLOT_HOURS_UTC });
}

async function fetchEligibleMainClips(limit: number) {
  const [candidates, published, storedCloud] = await Promise.all([
    db.clip.findMany({
      where: { status: "approved", youtubeId: null, scheduledAt: null },
      include: { video: { select: { sourceUrl: true, filename: true } } },
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    }),
    db.clip.findMany({
      where: { youtubeId: { not: null } },
      select: { videoId: true, startSec: true, video: { select: { sourceUrl: true, filename: true } } },
    }),
    db.telegramClip.findMany({
      where: { clipKind: "main", status: "stored" },
      select: { clipId: true },
    }),
  ]);

  const storedIds = new Set(storedCloud.map((t) => t.clipId));
  const publishedStamps = published.map((p) => ({
    videoId: p.videoId,
    startSec: p.startSec,
    sourceUrl: p.video?.sourceUrl ?? null,
    filename: p.video?.filename ?? null,
  }));

  const filtered = filterEligibleMainClips(candidates, publishedStamps, {
    requireYassplaystv: true,
  });

  // Prefer clips whose media file is actually ready locally or stored in TCSE.
  const ready = filtered.filter((c) => (c.path && fs.existsSync(c.path)) || storedIds.has(c.id));
  return ready.slice(0, limit);
}

async function fetchUnscheduled(module: ModuleKey, limit: number) {
  if (module === "main") {
    return fetchEligibleMainClips(limit);
  }
  const base = { status: "approved", youtubeId: null, scheduledAt: null } as const;
  switch (module) {
    case "romance":
      return db.romanceClip.findMany({ where: base, orderBy: { score: "desc" }, take: limit });
    case "tips":
      return db.tipsClip.findMany({ where: base, orderBy: { score: "desc" }, take: limit });
    case "wild":
      return db.wildClip.findMany({ where: base, orderBy: { score: "desc" }, take: limit });
  }
}

async function setScheduled(module: ModuleKey, id: string, at: Date): Promise<void> {
  switch (module) {
    case "main": await db.clip.update({ where: { id }, data: { scheduledAt: at, status: "approved" } }); break;
    case "romance": await db.romanceClip.update({ where: { id }, data: { scheduledAt: at, status: "approved" } }); break;
    case "tips": await db.tipsClip.update({ where: { id }, data: { scheduledAt: at, status: "approved" } }); break;
    case "wild": await db.wildClip.update({ where: { id }, data: { scheduledAt: at, status: "approved" } }); break;
  }
}

/** Schedule strictly yassplaystv approved clips on the main channel (3/day global slots). */
export async function autoScheduleMain(maxCount = MAX_CLIPS_PER_CHANNEL): Promise<AutoScheduleResult> {
  const settings = await getSettings();
  if (!ytConnected(settings)) {
    return {
      module: "main",
      connected: false,
      sourcePolicy: MAIN_SOURCE_CHANNEL,
      scheduled: [],
      skipped: "القناة الرئيسية ماشي مربوطة",
    };
  }
  const clips = await fetchEligibleMainClips(maxCount);
  if (clips.length === 0) {
    return {
      module: "main",
      connected: true,
      sourcePolicy: MAIN_SOURCE_CHANNEL,
      scheduled: [],
      skipped: "ماكاينش كليبات yassplaystv مصادق عليهم وملفهم واجد بلا جدولة",
    };
  }
  const slots = await nextFreeSlots("main", clips.length);
  const scheduled: ScheduledSlotItem[] = [];
  for (let i = 0; i < Math.min(clips.length, slots.length); i++) {
    const clip = clips[i];
    const at = slots[i];
    const meta = getAudienceSlotMeta(at);
    await setScheduled("main", clip.id, at);
    scheduled.push({
      id: clip.id,
      title: clip.title || "(بلا عنوان)",
      score: Math.round(clip.score ?? 0),
      scheduledAt: at.toISOString(),
      slotLabel: meta?.labelUtc,
      region: meta?.region,
    });
  }
  return {
    module: "main",
    connected: true,
    sourcePolicy: MAIN_SOURCE_CHANNEL,
    scheduled,
    skipped:
      slots.length < clips.length
        ? `جدو ${scheduled.length} من ${clips.length} — الأماكن الذهبية معمرين، الباقي فالدور`
        : scheduled.length === 0
          ? `الأماكن الذهبية كاملين معمورين حتى ${HORIZON_DAYS} أيام`
          : "",
  };
}

/** Fill global peak slots sequentially for every connected channel. */
export async function autoScheduleAll(): Promise<AutoScheduleResult[]> {
  const settings = await getSettings();
  const out: AutoScheduleResult[] = [];

  const wildConn = wildConnected(settings);
  const modules: { key: ModuleKey; connected: boolean; label: string }[] = [
    { key: "main", connected: ytConnected(settings), label: "الرئيسية (yassplaystv)" },
    { key: "romance", connected: romanceConnected(settings) && !wildConn, label: "Romance" },
    { key: "tips", connected: tipsConnected(settings), label: "TIPS" },
    { key: "wild", connected: wildConn, label: "WILD (الرومانسية)" },
  ];

  for (const m of modules) {
    if (m.key === "main") {
      out.push(await autoScheduleMain(MAX_CLIPS_PER_CHANNEL));
      continue;
    }
    if (!m.connected) {
      out.push({ module: m.key, connected: false, scheduled: [], skipped: `قناة ${m.label} ماشي مربوطة` });
      continue;
    }
    const clips = await fetchUnscheduled(m.key, MAX_CLIPS_PER_CHANNEL);
    if (clips.length === 0) {
      out.push({ module: m.key, connected: true, scheduled: [], skipped: "ماكاينش كليبات approved بلا جدولة" });
      continue;
    }
    const slots = await nextFreeSlots(m.key, clips.length);
    const scheduled: ScheduledSlotItem[] = [];
    for (let i = 0; i < Math.min(clips.length, slots.length); i++) {
      const clip = clips[i];
      const at = slots[i];
      const meta = getAudienceSlotMeta(at);
      await setScheduled(m.key, clip.id, at);
      scheduled.push({
        id: clip.id,
        title: clip.title || "(بلا عنوان)",
        score: Math.round((clip as unknown as { score: number }).score ?? 0),
        scheduledAt: at.toISOString(),
        slotLabel: meta?.labelUtc,
        region: meta?.region,
      });
    }
    out.push({
      module: m.key,
      connected: true,
      scheduled,
      skipped:
        slots.length < clips.length
          ? `جدو ${scheduled.length} من ${clips.length} — الأماكن الذهبية معمرين، الباقي فالدور`
          : scheduled.length === 0
            ? `الأماكن الذهبية كاملين معمورين حتى ${HORIZON_DAYS} أيام`
            : "",
    });
  }
  return out;
}

/** EXTRA slots: spaced every 3h starting ~30m from now, strictly yassplaystv on main. */
export async function autoScheduleExtra(count: number): Promise<AutoScheduleResult> {
  const settings = await getSettings();
  if (!ytConnected(settings)) {
    return { module: "main", connected: false, sourcePolicy: MAIN_SOURCE_CHANNEL, scheduled: [], skipped: "القناة الرئيسية ماشي مربوطة" };
  }
  const taken = (await db.clip.findMany({ where: { scheduledAt: { not: null }, youtubeId: null }, select: { scheduledAt: true } }))
    .map((t) => (t.scheduledAt ? new Date(t.scheduledAt).getTime() : 0))
    .filter(Boolean);
  const clips = await fetchEligibleMainClips(count);
  if (clips.length === 0) {
    return {
      module: "main",
      connected: true,
      sourcePolicy: MAIN_SOURCE_CHANNEL,
      scheduled: [],
      skipped: "ماكاينش كليبات yassplaystv مصادق عليهم واجدين بلا جدولة",
    };
  }

  const slots: Date[] = [];
  const first = new Date(Math.ceil((Date.now() + 27 * 60_000) / (15 * 60_000)) * 15 * 60_000);
  for (let i = 0; slots.length < clips.length && i < 32; i++) {
    const ts = new Date(first.getTime() + i * 3 * 3600_000);
    if (taken.some((t) => Math.abs(t - ts.getTime()) < 120_000)) continue;
    slots.push(ts);
  }

  const scheduled: ScheduledSlotItem[] = [];
  for (let i = 0; i < Math.min(clips.length, slots.length); i++) {
    await db.clip.update({ where: { id: clips[i].id }, data: { scheduledAt: slots[i], status: "approved" } });
    const meta = getAudienceSlotMeta(slots[i]);
    scheduled.push({
      id: clips[i].id,
      title: clips[i].title || "(بلا عنوان)",
      score: Math.round(clips[i].score ?? 0),
      scheduledAt: slots[i].toISOString(),
      slotLabel: meta?.labelUtc,
      region: meta?.region,
    });
  }
  return {
    module: "main",
    connected: true,
    sourcePolicy: MAIN_SOURCE_CHANNEL,
    scheduled,
    skipped: slots.length < clips.length ? `جدو ${scheduled.length} من ${clips.length}` : "",
  };
}

