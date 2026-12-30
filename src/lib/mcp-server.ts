import fs from "fs";
import path from "path";
import { db } from "@/lib/db";
import { getSettings, saveSettings, type StudioSettings } from "@/lib/settings";
import { getKillStatus, killAllBackground } from "@/lib/kill";
import { sysStats } from "@/lib/term";
import { getRuntimeCapabilities, getSelfBaseUrl } from "@/lib/runtime";
import { getInternalLoopbackHeaders } from "@/lib/saas-crypto";
import { runBrowsHuntNode } from "@/lib/brows-node";
import {
  GLOBAL_SLOTS,
  MAIN_SOURCE_CHANNEL,
  autoScheduleAll,
  autoScheduleMain,
  getAudienceSlotMeta,
  isYassplaystvSource,
} from "@/lib/autoschedule";
import {
  addManualNote,
  listSkillPlaybooks,
  researchTopic,
} from "@/lib/learning";
import { getTitleRules, invalidateLessonsCache } from "@/lib/lessons";
import { publishShort, ytConnected } from "@/lib/youtubePublish";
import { romanceConnected } from "@/lib/romance";
import { tipsConnected } from "@/lib/tips";
import { wildConnected } from "@/lib/wild";
import { afterPublishCleanup, ensureClipFileForPublish } from "@/lib/tcse/engine";
import {
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  SAFE_MCP_SETTING_KEYS,
  generateMcpToken,
  hashMcpToken,
  validateImportUrl,
  validatePlaybookSlug,
  validateSafeSettingUpdate,
  verifyMcpToken,
} from "@/lib/mcp-core";

const SETTING_MCP_ENABLED = "mcpEnabled";
const SETTING_MCP_TOKEN_HASH = "mcpTokenHash";
const SETTING_MCP_TOKEN_LAST4 = "mcpTokenLast4";

type ChannelKind = "main" | "wild" | "romance" | "tips";

export interface McpActivityEntry {
  ts: string;
  method: string;
  target?: string;
  ok: boolean;
}

const g = globalThis as typeof globalThis & { __gtaMcpLog?: McpActivityEntry[] };

export function logMcpActivity(entry: Omit<McpActivityEntry, "ts">): void {
  const list = g.__gtaMcpLog ?? [];
  list.unshift({ ...entry, ts: new Date().toISOString() });
  g.__gtaMcpLog = list.slice(0, 40);
}

export function getRecentMcpActivity(): McpActivityEntry[] {
  return g.__gtaMcpLog ?? [];
}

export interface McpConfigState {
  enabled: boolean;
  authSource: "env" | "db" | "none";
  tokenConfigured: boolean;
  tokenLast4: string;
  endpointPath: string;
  protocolVersion: string;
  serverInfo: typeof MCP_SERVER_INFO;
  tools: typeof MCP_TOOLS;
  resources: typeof MCP_RESOURCES;
  prompts: typeof MCP_PROMPTS;
  recentCalls: McpActivityEntry[];
  capabilities: ReturnType<typeof getRuntimeCapabilities>;
}

async function readMcpSettingsRaw(): Promise<{
  enabled: boolean;
  envToken: string;
  storedHash: string;
  last4: string;
}> {
  const rows = await db.setting.findMany({
    where: { key: { in: [SETTING_MCP_ENABLED, SETTING_MCP_TOKEN_HASH, SETTING_MCP_TOKEN_LAST4] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const envToken = (process.env.MCP_API_TOKEN ?? "").trim();
  const storedHash = (map[SETTING_MCP_TOKEN_HASH] ?? "").trim();
  const last4 = envToken ? envToken.slice(-4) : (map[SETTING_MCP_TOKEN_LAST4] ?? "");
  const enabled = map[SETTING_MCP_ENABLED] === "true";
  return { enabled, envToken, storedHash, last4 };
}

export async function getMcpConfigState(): Promise<McpConfigState> {
  const raw = await readMcpSettingsRaw();
  const authSource: McpConfigState["authSource"] = raw.envToken
    ? "env"
    : raw.storedHash
      ? "db"
      : "none";
  return {
    enabled: raw.enabled,
    authSource,
    tokenConfigured: authSource !== "none",
    tokenLast4: raw.last4,
    endpointPath: "/api/mcp",
    protocolVersion: MCP_PROTOCOL_VERSION,
    serverInfo: MCP_SERVER_INFO,
    tools: MCP_TOOLS,
    resources: MCP_RESOURCES,
    prompts: MCP_PROMPTS,
    recentCalls: getRecentMcpActivity(),
    capabilities: getRuntimeCapabilities(),
  };
}

export async function setMcpEnabled(enabled: boolean): Promise<McpConfigState> {
  await db.setting.upsert({
    where: { key: SETTING_MCP_ENABLED },
    update: { value: String(Boolean(enabled)) },
    create: { key: SETTING_MCP_ENABLED, value: String(Boolean(enabled)) },
  });
  return getMcpConfigState();
}

export async function rotateMcpToken(): Promise<{ token: string; config: McpConfigState }> {
  const token = generateMcpToken();
  const hash = hashMcpToken(token);
  const last4 = token.slice(-4);
  await db.$transaction([
    db.setting.upsert({
      where: { key: SETTING_MCP_TOKEN_HASH },
      update: { value: hash },
      create: { key: SETTING_MCP_TOKEN_HASH, value: hash },
    }),
    db.setting.upsert({
      where: { key: SETTING_MCP_TOKEN_LAST4 },
      update: { value: last4 },
      create: { key: SETTING_MCP_TOKEN_LAST4, value: last4 },
    }),
    db.setting.upsert({
      where: { key: SETTING_MCP_ENABLED },
      update: { value: "true" },
      create: { key: SETTING_MCP_ENABLED, value: "true" },
    }),
  ]);
  return { token, config: await getMcpConfigState() };
}

export async function revokeMcpToken(): Promise<McpConfigState> {
  await db.$transaction([
    db.setting.deleteMany({ where: { key: { in: [SETTING_MCP_TOKEN_HASH, SETTING_MCP_TOKEN_LAST4] } } }),
    db.setting.upsert({
      where: { key: SETTING_MCP_ENABLED },
      update: { value: "false" },
      create: { key: SETTING_MCP_ENABLED, value: "false" },
    }),
  ]);
  return getMcpConfigState();
}

export async function authorizeMcpRequest(presentedToken: string | null): Promise<{
  ok: boolean;
  status: number;
  error?: string;
}> {
  const raw = await readMcpSettingsRaw();
  if (!raw.enabled) {
    return { ok: false, status: 403, error: "MCP server is paused. Enable it in the Studio MCP tab." };
  }
  if (!raw.envToken && !raw.storedHash) {
    return {
      ok: false,
      status: 401,
      error: "MCP token not configured. Generate a token in the Studio MCP tab or set MCP_API_TOKEN.",
    };
  }
  if (!verifyMcpToken(presentedToken, { envToken: raw.envToken, storedHash: raw.storedHash })) {
    return { ok: false, status: 401, error: "Invalid or missing MCP bearer token." };
  }
  return { ok: true, status: 200 };
}

/* ── Helpers ─────────────────────────────────────────────────────────── */

function parseChannel(raw: unknown): ChannelKind {
  if (raw === "wild" || raw === "romance" || raw === "tips") return raw;
  return "main";
}

function parseHashtags(raw: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

async function readSafeSettings(): Promise<Record<string, unknown>> {
  const s = await getSettings();
  const out: Record<string, unknown> = {};
  const rec = s as unknown as Record<string, unknown>;
  for (const key of SAFE_MCP_SETTING_KEYS) {
    if (key in rec) out[key] = rec[key];
  }
  return out;
}

async function readStudioStatus() {
  const [stats, safeSettings, kill, clipGroups, videoCount, scheduledCount] = await Promise.all([
    sysStats(),
    readSafeSettings(),
    getKillStatus(),
    db.clip.groupBy({ by: ["status"], _count: { _all: true } }),
    db.video.count(),
    db.clip.count({ where: { scheduledAt: { not: null }, youtubeId: null } }),
  ]);
  return {
    cpuPercent: stats.cpuPercent,
    ramPercent: stats.memPercent,
    diskPercent: stats.disk.percent,
    diskFreeGb: stats.disk.freeGb,
    videoCount,
    scheduledCount,
    clipsByStatus: Object.fromEntries(clipGroups.map((g) => [g.status, g._count._all])),
    runningJobs: kill.runningJobs.length,
    runningProcesses: stats.processes.length,
    hunterRunning: Boolean(kill.runningHunt),
    capabilities: getRuntimeCapabilities(),
    toggles: safeSettings,
  };
}

async function readScheduleState() {
  const now = new Date();
  const queue = await db.clip.findMany({
    where: { scheduledAt: { not: null }, youtubeId: null },
    include: { video: { select: { filename: true, sourceUrl: true } } },
    orderBy: { scheduledAt: "asc" },
  });
  return {
    now: now.toISOString(),
    sourcePolicy: MAIN_SOURCE_CHANNEL,
    slots: GLOBAL_SLOTS,
    queue: queue.map((c) => {
      const at = c.scheduledAt as Date;
      const meta = getAudienceSlotMeta(at);
      return {
        id: c.id,
        title: c.title,
        video: c.video.filename,
        isYassplaystv: isYassplaystvSource(c.video.sourceUrl, c.video.filename),
        durationSec: Math.max(0, Math.round((c.endSec ?? 0) - (c.startSec ?? 0))),
        score: Math.round(c.score ?? 0),
        status: c.status,
        scheduledAt: at.toISOString(),
        slotTag: meta?.shortTag ?? null,
        slotRegion: meta?.region ?? null,
        due: at.getTime() <= now.getTime(),
      };
    }),
  };
}

async function readPlaybooksState() {
  const playbooks = listSkillPlaybooks().map((p) => ({
    slug: p.slug,
    title: p.title,
    description: p.description,
    sizeBytes: p.sizeBytes,
    updatedAt: p.updatedAt,
  }));
  const titleRules = getTitleRules();
  return {
    playbookCount: playbooks.length,
    playbooks,
    activeRules: {
      rules: titleRules.rules,
      seoRules: titleRules.seoRules,
      pacingRules: titleRules.pacingRules,
      golden: titleRules.golden,
    },
  };
}

async function readChannelsOverview() {
  const [settings, mainTotal, mainSched, mainPub, wildTotal, wildSched, romTotal, romSched, tipsTotal, tipsSched, tcseGroups] =
    await Promise.all([
      getSettings(),
      db.clip.count(),
      db.clip.count({ where: { scheduledAt: { not: null }, youtubeId: null } }),
      db.clip.count({ where: { youtubeId: { not: null } } }),
      db.wildClip.count(),
      db.wildClip.count({ where: { scheduledAt: { not: null }, youtubeId: null } }),
      db.romanceClip.count(),
      db.romanceClip.count({ where: { scheduledAt: { not: null }, youtubeId: null } }),
      db.tipsClip.count(),
      db.tipsClip.count({ where: { scheduledAt: { not: null }, youtubeId: null } }),
      db.telegramClip.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);

  return {
    channels: {
      main: {
        connected: ytConnected(settings),
        privacy: settings.ytPrivacy,
        totalClips: mainTotal,
        scheduled: mainSched,
        published: mainPub,
      },
      romance: {
        connected: romanceConnected(settings),
        enabled: settings.romanceEnabled,
        totalClips: romTotal,
        scheduled: romSched,
      },
      tips: {
        connected: tipsConnected(settings),
        enabled: settings.tipsEnabled,
        totalClips: tipsTotal,
        scheduled: tipsSched,
      },
      wild: {
        connected: wildConnected(settings),
        enabled: settings.wildEnabled,
        totalClips: wildTotal,
        scheduled: wildSched,
      },
    },
    telegramCloudStorage: {
      enabled: settings.tgStorageEnabled,
      configured: Boolean(settings.tgStorageBotToken && settings.tgChatId),
      byStatus: Object.fromEntries(tcseGroups.map((g) => [g.status, g._count._all])),
    },
  };
}

/* ── Tool Executors ──────────────────────────────────────────────────── */

export async function executeMcpTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "get_studio_status":
      return readStudioStatus();

    case "get_runtime_diagnostics": {
      const [stats, kill] = await Promise.all([sysStats(), getKillStatus()]);
      return {
        serverInfo: MCP_SERVER_INFO,
        capabilities: getRuntimeCapabilities(),
        selfBaseUrl: getSelfBaseUrl(),
        system: {
          cpuPercent: stats.cpuPercent,
          cores: stats.cores,
          memUsedMb: stats.memUsedMb,
          memTotalMb: stats.memTotalMb,
          memPercent: stats.memPercent,
          disk: stats.disk,
          uptimeSec: stats.uptimeSec,
        },
        activeJobs: kill.runningJobs.length,
        activeHunt: Boolean(kill.runningHunt),
        recentMcpCalls: getRecentMcpActivity().slice(0, 15),
      };
    }

    case "stop_all_background": {
      const report = await killAllBackground();
      return {
        ok: true,
        killedProcesses: report.killedProcesses.length,
        killedJobs: report.killedJobs.length,
        killedVideos: report.killedVideos.length,
        killedHuntRuns: report.killedHuntRuns.length,
      };
    }

    /* ── Videos ── */
    case "list_videos": {
      const limit = Math.min(Math.max(Math.round(Number(args.limit) || 20), 1), 50);
      const status =
        typeof args.status === "string" && ["imported", "processing", "analyzed", "failed"].includes(args.status)
          ? args.status
          : undefined;
      const rows = await db.video.findMany({
        where: status ? { status } : {},
        include: { _count: { select: { clips: true } } },
        orderBy: { createdAt: "desc" },
        take: limit,
      });
      return {
        count: rows.length,
        videos: rows.map((v) => ({
          id: v.id,
          filename: v.filename,
          sourceUrl: v.sourceUrl,
          status: v.status,
          durationSec: Math.round(v.durationSec),
          sizeMb: Math.round(v.sizeMb * 10) / 10,
          clipCount: v._count.clips,
          fileExists: Boolean(v.path && fs.existsSync(v.path)),
          createdAt: v.createdAt.toISOString(),
        })),
      };
    }

    case "get_video_details": {
      const videoId = typeof args.videoId === "string" ? args.videoId.trim() : "";
      if (!videoId) throw new Error("videoId is required.");
      const video = await db.video.findUnique({
        where: { id: videoId },
        include: {
          clips: { orderBy: { startSec: "asc" } },
          jobs: { orderBy: { createdAt: "desc" }, take: 5 },
        },
      });
      if (!video) throw new Error("Video not found.");
      return {
        id: video.id,
        filename: video.filename,
        sourceUrl: video.sourceUrl,
        status: video.status,
        durationSec: Math.round(video.durationSec),
        sizeMb: Math.round(video.sizeMb * 10) / 10,
        fileExists: Boolean(video.path && fs.existsSync(video.path)),
        clips: video.clips.map((c) => ({
          id: c.id,
          title: c.title,
          status: c.status,
          score: Math.round(c.score),
          startSec: c.startSec,
          endSec: c.endSec,
          youtubeId: c.youtubeId,
          scheduledAt: c.scheduledAt?.toISOString() ?? null,
        })),
        recentJobs: video.jobs.map((j) => ({
          id: j.id,
          kind: j.kind,
          status: j.status,
          stage: j.stage,
          progress: j.progress,
          error: j.error,
        })),
      };
    }

    case "delete_video": {
      const videoId = typeof args.videoId === "string" ? args.videoId.trim() : "";
      if (!videoId) throw new Error("videoId is required.");
      const existing = await db.video.findUnique({ where: { id: videoId } });
      if (!existing) throw new Error("Video not found.");
      if (existing.path && fs.existsSync(existing.path)) {
        try {
          fs.unlinkSync(existing.path);
        } catch {
          /* ignore unlink failure */
        }
      }
      await db.video.delete({ where: { id: videoId } });
      return { ok: true, deletedVideoId: videoId };
    }

    case "import_from_url": {
      const url = typeof args.url === "string" ? args.url.trim() : "";
      if (!validateImportUrl(url)) {
        throw new Error("Only HTTPS YouTube, Kick, or Twitch URLs are allowed.");
      }
      const maxMinutes = Math.min(Math.max(Math.round(Number(args.maxMinutes) || 20), 1), 45);
      const startMinutes = Math.min(Math.max(Math.round(Number(args.startMinutes) || 0), 0), 300);
      const res = await fetch(`${getSelfBaseUrl()}/api/youtube/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getInternalLoopbackHeaders() },
        body: JSON.stringify({
          url,
          wild: Boolean(args.wild),
          maxMinutes,
          startMinutes,
        }),
      });
      const text = await res.text();
      const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      if (!res.ok) throw new Error(String(data.error ?? `Import failed (HTTP ${res.status})`));
      return { ok: true, ...data };
    }

    /* ── Clips Full Control ── */
    case "list_clips": {
      const channel = parseChannel(args.channel);
      const limit = Math.min(Math.max(Math.round(Number(args.limit) || 15), 1), 50);
      const status =
        typeof args.status === "string" && ["pending", "approved", "rejected"].includes(args.status)
          ? args.status
          : undefined;
      const onlyUnpublished = Boolean(args.onlyUnpublished);
      const onlyYassplaystv = Boolean(args.onlyYassplaystv);

      if (channel === "main") {
        const rows = await db.clip.findMany({
          where: {
            ...(status ? { status } : {}),
            ...(onlyUnpublished ? { youtubeId: null } : {}),
          },
          include: { video: { select: { filename: true, sourceUrl: true } } },
          orderBy: [{ score: "desc" }, { createdAt: "desc" }],
          take: onlyYassplaystv ? limit * 3 : limit,
        });
        const filtered = onlyYassplaystv
          ? rows.filter((c) => isYassplaystvSource(c.video.sourceUrl, c.video.filename)).slice(0, limit)
          : rows.slice(0, limit);
        return {
          channel,
          count: filtered.length,
          clips: filtered.map((c) => ({
            id: c.id,
            title: c.title,
            status: c.status,
            score: Math.round(c.score ?? 0),
            durationSec: Math.max(0, Math.round((c.endSec ?? 0) - (c.startSec ?? 0))),
            isYassplaystv: isYassplaystvSource(c.video.sourceUrl, c.video.filename),
            youtubeId: c.youtubeId,
            scheduledAt: c.scheduledAt?.toISOString() ?? null,
            fileExists: Boolean(c.path && fs.existsSync(c.path)),
            video: c.video.filename,
          })),
        };
      }

      const where = { ...(status ? { status } : {}), ...(onlyUnpublished ? { youtubeId: null } : {}) };
      const rows =
        channel === "wild"
          ? await db.wildClip.findMany({ where, orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: limit })
          : channel === "romance"
            ? await db.romanceClip.findMany({ where, orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: limit })
            : await db.tipsClip.findMany({ where, orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: limit });

      return {
        channel,
        count: rows.length,
        clips: rows.map((c) => ({
          id: c.id,
          title: c.title,
          status: c.status,
          score: Math.round(c.score ?? 0),
          durationSec: Math.max(0, Math.round((c.endSec ?? 0) - (c.startSec ?? 0))),
          youtubeId: c.youtubeId,
          scheduledAt: c.scheduledAt?.toISOString() ?? null,
          fileExists: Boolean(c.path && fs.existsSync(c.path)),
        })),
      };
    }

    case "get_clip_details": {
      const channel = parseChannel(args.channel);
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");

      if (channel === "main") {
        const c = await db.clip.findUnique({
          where: { id: clipId },
          include: { video: { select: { filename: true, sourceUrl: true } } },
        });
        if (!c) throw new Error("Clip not found.");
        return {
          channel,
          id: c.id,
          videoId: c.videoId,
          video: c.video.filename,
          sourceUrl: c.video.sourceUrl,
          isYassplaystv: isYassplaystvSource(c.video.sourceUrl, c.video.filename),
          title: c.title,
          description: c.description,
          hashtags: parseHashtags(c.hashtags),
          score: Math.round(c.score),
          status: c.status,
          audience: c.audience,
          startSec: c.startSec,
          endSec: c.endSec,
          durationSec: Math.max(0, Math.round(c.endSec - c.startSec)),
          fileExists: Boolean(c.path && fs.existsSync(c.path)),
          youtubeId: c.youtubeId,
          publishedAt: c.publishedAt?.toISOString() ?? null,
          scheduledAt: c.scheduledAt?.toISOString() ?? null,
        };
      }

      const c =
        channel === "wild"
          ? await db.wildClip.findUnique({ where: { id: clipId } })
          : channel === "romance"
            ? await db.romanceClip.findUnique({ where: { id: clipId } })
            : await db.tipsClip.findUnique({ where: { id: clipId } });
      if (!c) throw new Error("Clip not found.");
      return {
        channel,
        id: c.id,
        videoId: c.videoId,
        title: c.title,
        description: c.description,
        hashtags: parseHashtags(c.hashtags),
        score: Math.round(c.score),
        status: c.status,
        glmReason: c.glmReason,
        durationSec: Math.max(0, Math.round(c.endSec - c.startSec)),
        fileExists: Boolean(c.path && fs.existsSync(c.path)),
        youtubeId: c.youtubeId,
        scheduledAt: c.scheduledAt?.toISOString() ?? null,
      };
    }

    case "update_clip": {
      const channel = parseChannel(args.channel);
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");

      const data: Record<string, unknown> = {};
      if (typeof args.title === "string") data.title = args.title.trim().slice(0, 100);
      if (typeof args.description === "string") data.description = args.description.trim().slice(0, 4000);
      if (Array.isArray(args.hashtags)) {
        const cleanTags = args.hashtags
          .map((t) => String(t).trim())
          .filter(Boolean)
          .slice(0, 15);
        data.hashtags = JSON.stringify(cleanTags);
      }
      if (typeof args.status === "string" && ["pending", "approved", "rejected"].includes(args.status)) {
        data.status = args.status;
        if (args.status !== "approved") data.scheduledAt = null;
      }
      if (channel === "main" && (args.audience === "international" || args.audience === "arabic")) {
        data.audience = args.audience;
      }
      if (Object.keys(data).length === 0) throw new Error("No valid fields provided to update.");

      const existing =
        channel === "main"
          ? await db.clip.findUnique({ where: { id: clipId } })
          : channel === "wild"
            ? await db.wildClip.findUnique({ where: { id: clipId } })
            : channel === "romance"
              ? await db.romanceClip.findUnique({ where: { id: clipId } })
              : await db.tipsClip.findUnique({ where: { id: clipId } });
      if (!existing) throw new Error("Clip not found.");
      if (existing.youtubeId) throw new Error("Cannot edit an already-published clip.");

      const updated =
        channel === "main"
          ? await db.clip.update({ where: { id: clipId }, data })
          : channel === "wild"
            ? await db.wildClip.update({ where: { id: clipId }, data })
            : channel === "romance"
              ? await db.romanceClip.update({ where: { id: clipId }, data })
              : await db.tipsClip.update({ where: { id: clipId }, data });

      return { ok: true, channel, id: updated.id, title: updated.title, status: updated.status };
    }

    case "set_clip_status": {
      const channel = parseChannel(args.channel);
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      const status = typeof args.status === "string" ? args.status : "";
      if (!clipId || !["pending", "approved", "rejected"].includes(status)) {
        throw new Error("Valid clipId and status (pending | approved | rejected) are required.");
      }
      const existing =
        channel === "main"
          ? await db.clip.findUnique({ where: { id: clipId } })
          : channel === "wild"
            ? await db.wildClip.findUnique({ where: { id: clipId } })
            : channel === "romance"
              ? await db.romanceClip.findUnique({ where: { id: clipId } })
              : await db.tipsClip.findUnique({ where: { id: clipId } });
      if (!existing) throw new Error("Clip not found.");
      if (existing.youtubeId) throw new Error("Cannot change status of an already-published clip.");

      const data = { status, ...(status !== "approved" ? { scheduledAt: null } : {}) };
      const updated =
        channel === "main"
          ? await db.clip.update({ where: { id: clipId }, data })
          : channel === "wild"
            ? await db.wildClip.update({ where: { id: clipId }, data })
            : channel === "romance"
              ? await db.romanceClip.update({ where: { id: clipId }, data })
              : await db.tipsClip.update({ where: { id: clipId }, data });
      return { ok: true, channel, id: updated.id, status: updated.status };
    }

    case "delete_clip": {
      const channel = parseChannel(args.channel);
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");
      const existing =
        channel === "main"
          ? await db.clip.findUnique({ where: { id: clipId } })
          : channel === "wild"
            ? await db.wildClip.findUnique({ where: { id: clipId } })
            : channel === "romance"
              ? await db.romanceClip.findUnique({ where: { id: clipId } })
              : await db.tipsClip.findUnique({ where: { id: clipId } });
      if (!existing) throw new Error("Clip not found.");
      if (existing.youtubeId) throw new Error("Cannot delete an already-published clip.");

      if (channel === "main") await db.clip.delete({ where: { id: clipId } });
      else if (channel === "wild") await db.wildClip.delete({ where: { id: clipId } });
      else if (channel === "romance") await db.romanceClip.delete({ where: { id: clipId } });
      else await db.tipsClip.delete({ where: { id: clipId } });
      return { ok: true, channel, deletedClipId: clipId };
    }

    case "publish_clip_now": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");
      const settings = await getSettings();
      if (!ytConnected(settings)) throw new Error("Main YouTube channel is not connected.");
      const clip = await db.clip.findUnique({ where: { id: clipId } });
      if (!clip) throw new Error("Clip not found.");
      if (clip.youtubeId) throw new Error(`Already published: https://www.youtube.com/shorts/${clip.youtubeId}`);

      const { path: filePath } = await ensureClipFileForPublish("main", clipId);
      const hashtags = parseHashtags(clip.hashtags);
      const { youtubeId } = await publishShort(settings, {
        filePath,
        title: clip.title || "GTA 6 Epic Moment! #Shorts",
        description: clip.description || "",
        tags: hashtags.map((t) => t.replace(/^#/, "")),
        privacy: settings.ytPrivacy,
      });
      await db.clip.update({
        where: { id: clipId },
        data: { youtubeId, publishedAt: new Date(), scheduledAt: null, status: "approved" },
      });
      await afterPublishCleanup("main", clipId).catch(() => {});
      return {
        ok: true,
        clipId,
        youtubeId,
        url: `https://www.youtube.com/shorts/${youtubeId}`,
      };
    }

    /* ── Scheduler ── */
    case "get_schedule":
      return readScheduleState();

    case "auto_schedule_main": {
      const count = Math.min(Math.max(Math.round(Number(args.count) || 12), 1), 12);
      return autoScheduleMain(count);
    }

    case "auto_schedule_all":
      return autoScheduleAll();

    case "schedule_clip": {
      const channel = parseChannel(args.channel);
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      const atStr = typeof args.at === "string" ? args.at.trim() : "";
      if (!clipId || !atStr) throw new Error("Both clipId and at (ISO UTC timestamp) are required.");
      const at = new Date(atStr);
      if (Number.isNaN(at.getTime())) throw new Error("Invalid ISO date format for 'at'.");
      if (at.getTime() < Date.now() - 60_000) throw new Error("Scheduled time must be in the future.");

      const existing =
        channel === "main"
          ? await db.clip.findUnique({ where: { id: clipId } })
          : channel === "wild"
            ? await db.wildClip.findUnique({ where: { id: clipId } })
            : channel === "romance"
              ? await db.romanceClip.findUnique({ where: { id: clipId } })
              : await db.tipsClip.findUnique({ where: { id: clipId } });
      if (!existing) throw new Error("Clip not found.");
      if (existing.youtubeId) throw new Error("Clip is already published.");

      const data = { scheduledAt: at, status: "approved" };
      const updated =
        channel === "main"
          ? await db.clip.update({ where: { id: clipId }, data })
          : channel === "wild"
            ? await db.wildClip.update({ where: { id: clipId }, data })
            : channel === "romance"
              ? await db.romanceClip.update({ where: { id: clipId }, data })
              : await db.tipsClip.update({ where: { id: clipId }, data });
      return { ok: true, channel, id: updated.id, scheduledAt: updated.scheduledAt?.toISOString() ?? null };
    }

    case "cancel_scheduled_clip": {
      const channel = parseChannel(args.channel);
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "";
      if (!clipId) throw new Error("clipId is required.");
      if (channel === "main") await db.clip.update({ where: { id: clipId }, data: { scheduledAt: null } });
      else if (channel === "wild") await db.wildClip.update({ where: { id: clipId }, data: { scheduledAt: null } });
      else if (channel === "romance") await db.romanceClip.update({ where: { id: clipId }, data: { scheduledAt: null } });
      else await db.tipsClip.update({ where: { id: clipId }, data: { scheduledAt: null } });
      return { ok: true, channel, clipId, cancelled: true };
    }

    case "run_scheduler_tick": {
      const res = await fetch(`${getSelfBaseUrl()}/api/scheduler`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getInternalLoopbackHeaders() },
        body: JSON.stringify({ action: "tick" }),
      });
      const text = await res.text();
      return text ? JSON.parse(text) : { ok: res.ok, status: res.status };
    }

    /* ── Discovery & Hunter ── */
    case "brows_hunt": {
      const settings = await getSettings();
      const query = (typeof args.query === "string" && args.query.trim() ? args.query.trim() : settings.browsQuery || "gta 6").slice(0, 60);
      const kickLimit = Math.min(Math.max(Math.round(Number(args.kickLimit) || 12), 1), 20);
      const ytLimit = Math.min(Math.max(Math.round(Number(args.ytLimit) || 8), 1), 15);
      return runBrowsHuntNode(query, kickLimit, ytLimit);
    }

    case "trigger_hunt_now": {
      const busy = await db.huntRun.findFirst({ where: { status: { in: ["running", "processing"] } } });
      if (busy) return { ok: false, error: "A hunt cycle is already running." };
      const { runHuntCycle } = await import("@/lib/hunter");
      const settings = await getSettings();
      void runHuntCycle(settings);
      return { ok: true, message: "Hunt cycle started in the background." };
    }

    case "list_hunt_runs": {
      const limit = Math.min(Math.max(Math.round(Number(args.limit) || 10), 1), 25);
      const runs = await db.huntRun.findMany({ orderBy: { createdAt: "desc" }, take: limit });
      return {
        count: runs.length,
        runs: runs.map((r) => ({
          id: r.id,
          status: r.status,
          stage: r.stage,
          title: r.title,
          channel: r.channel,
          sourceUrl: r.sourceUrl,
          approved: r.approved,
          published: r.published,
          message: r.message,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    }

    /* ── Learning Engine & SKILL.md ── */
    case "list_learning_playbooks":
      return readPlaybooksState();

    case "read_learning_playbook": {
      const slug = typeof args.slug === "string" ? args.slug.trim() : "";
      if (!validatePlaybookSlug(slug)) throw new Error("Invalid playbook slug.");
      const playbook = listSkillPlaybooks().find((p) => p.slug === slug);
      if (!playbook) throw new Error(`Playbook '${slug}' not found.`);
      return playbook;
    }

    case "upsert_learning_playbook": {
      const slug = typeof args.slug === "string" ? args.slug.trim() : "";
      const content = typeof args.content === "string" ? args.content : "";
      if (!validatePlaybookSlug(slug)) {
        throw new Error("Invalid slug. Use lowercase letters, numbers, and hyphens (2-49 chars).");
      }
      if (!content.trim() || content.length > 60_000) {
        throw new Error("Playbook content must be between 1 and 60,000 characters.");
      }
      const dir = path.join(process.cwd(), "skills", slug);
      fs.mkdirSync(dir, { recursive: true });
      const filePath = path.join(dir, "SKILL.md");
      fs.writeFileSync(filePath, content, "utf8");
      invalidateLessonsCache();
      return { ok: true, slug, path: `skills/${slug}/SKILL.md`, bytes: Buffer.byteLength(content, "utf8") };
    }

    case "add_learning_note": {
      const lesson = typeof args.lesson === "string" ? args.lesson.trim() : "";
      if (!lesson) throw new Error("lesson is required.");
      const note = addManualNote({
        topic: typeof args.topic === "string" && args.topic.trim() ? args.topic.trim() : "hooks-titles",
        lesson,
        howToApply: typeof args.howToApply === "string" ? args.howToApply.trim() : undefined,
        url: typeof args.url === "string" ? args.url.trim() : undefined,
        quality: Math.min(Math.max(Math.round(Number(args.quality) || 5), 1), 5),
      });
      return { ok: true, note };
    }

    case "research_learning_topic": {
      const topic = typeof args.topic === "string" ? args.topic.trim() : "hooks-titles";
      const query = typeof args.query === "string" && args.query.trim() ? args.query.trim() : undefined;
      const sources = Math.min(Math.max(Math.round(Number(args.sources) || 2), 1), 5);
      return researchTopic(topic, { query, sources });
    }

    /* ── Settings & Channels ── */
    case "get_studio_settings":
      return { settings: await readSafeSettings(), editableKeys: [...SAFE_MCP_SETTING_KEYS] };

    case "update_studio_setting": {
      const key = typeof args.key === "string" ? args.key.trim() : "";
      const check = validateSafeSettingUpdate(key, args.value);
      if (!check.ok) throw new Error(check.error);
      await saveSettings({ [check.key]: check.value } as Partial<StudioSettings>);
      return { ok: true, key: check.key, value: check.value };
    }

    case "get_channels_overview":
      return readChannelsOverview();

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export async function executeMcpResource(uri: string): Promise<unknown> {
  switch (uri) {
    case "studio://status":
      return readStudioStatus();
    case "studio://schedule":
      return readScheduleState();
    case "studio://playbooks":
      return readPlaybooksState();
    case "studio://settings":
      return readSafeSettings();
    case "studio://channels":
      return readChannelsOverview();
    default:
      throw new Error(`Unknown resource: ${uri}`);
  }
}
