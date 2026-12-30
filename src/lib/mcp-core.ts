import crypto from "crypto";

/* ── PURE MCP (Model Context Protocol) CORE — v2.0 Full Studio Control ───
 *  Zero DB / network side effects — easy to unit-test with node:test.
 *  Implements Streamable HTTP JSON-RPC 2.0 dispatch (spec 2025-03-26)
 *  with Tools (30), Resources (5), and Prompts (3).
 * ──────────────────────────────────────────────────────────────────── */

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SERVER_INFO = {
  name: "gta6-vibes-ai-studio",
  version: "2.0.0",
} as const;

export const SAFE_MCP_SETTING_KEYS = new Set<string>([
  "aiEnabled",
  "hunterEnabled",
  "hunterAutoPublish",
  "hunterIntervalMin",
  "hunterMaxShorts",
  "hunterAudience",
  "hunterKeywords",
  "hunterMinViews",
  "hunterDownloadMinutes",
  "hunterKickChannels",
  "romanceEnabled",
  "romanceAutoPublish",
  "romanceMaxShorts",
  "romanceMinScore",
  "romanceKickChannels",
  "romanceTwitchChannels",
  "romanceYtPrivacy",
  "tipsEnabled",
  "tipsAutoPublish",
  "tipsMaxShorts",
  "tipsMinScore",
  "tipsKickChannels",
  "tipsYtPrivacy",
  "wildEnabled",
  "wildAutoPublish",
  "wildMaxShorts",
  "wildMinScore",
  "wildTopic",
  "wildKickChannels",
  "wildTwitchChannels",
  "wildYtPrivacy",
  "ytAutoPublish",
  "ytPrivacy",
  "clipMinDuration",
  "clipMaxDuration",
  "chunkSeconds",
  "sceneThreshold",
  "outputWidth",
  "outputHeight",
  "maxClips",
  "quality",
  "subtitlesEnabled",
  "captionsEnabled",
  "verticalFraming",
  "watermarkText",
  "browsQuery",
  "browsDashboard",
  "tgStorageEnabled",
  "tgDeleteLocalAfterUpload",
]);

const BOOLEAN_KEYS = new Set([
  "aiEnabled",
  "hunterEnabled",
  "hunterAutoPublish",
  "romanceEnabled",
  "romanceAutoPublish",
  "tipsEnabled",
  "tipsAutoPublish",
  "wildEnabled",
  "wildAutoPublish",
  "ytAutoPublish",
  "subtitlesEnabled",
  "captionsEnabled",
  "browsDashboard",
  "tgStorageEnabled",
  "tgDeleteLocalAfterUpload",
]);

const NUMBER_LIMITS: Record<string, [number, number]> = {
  clipMinDuration: [5, 180],
  clipMaxDuration: [15, 180],
  chunkSeconds: [30, 600],
  sceneThreshold: [0.05, 0.95],
  outputWidth: [360, 2160],
  outputHeight: [640, 3840],
  maxClips: [1, 20],
  hunterIntervalMin: [15, 1440],
  hunterMaxShorts: [1, 12],
  hunterMinViews: [0, 100_000_000],
  hunterDownloadMinutes: [1, 60],
  romanceMaxShorts: [1, 12],
  romanceMinScore: [0, 100],
  tipsMaxShorts: [1, 12],
  tipsMinScore: [0, 100],
  wildMaxShorts: [1, 12],
  wildMinScore: [0, 100],
};

const PRIVACY_KEYS = new Set(["ytPrivacy", "romanceYtPrivacy", "tipsYtPrivacy", "wildYtPrivacy"]);

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface McpResourceDef {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpPromptDef {
  name: string;
  description: string;
  arguments?: { name: string; description: string; required?: boolean }[];
}

export const MCP_TOOLS: readonly McpToolDef[] = [
  /* ── System & Diagnostics ── */
  {
    name: "get_studio_status",
    description: "Read live studio health (CPU/RAM/disk), video/clip counts, active jobs, runtime capabilities (python3/ffmpeg/db), and toggles.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_runtime_diagnostics",
    description: "Inspect full non-secret runtime diagnostics: Cloud Run detection, binary availability, writable storage, active processes, and recent MCP log.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "stop_all_background",
    description: "Emergency stop: terminate active FFmpeg/yt-dlp processes, running jobs, and hunt runs.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },

  /* ── Videos & Imports ── */
  {
    name: "list_videos",
    description: "List imported source videos with status, clip count, duration, size, and source URL.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["imported", "processing", "analyzed", "failed"] },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_video_details",
    description: "Inspect a single video record including all generated clips and recent pipeline jobs.",
    inputSchema: {
      type: "object",
      properties: { videoId: { type: "string" } },
      required: ["videoId"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_video",
    description: "Delete a video record from the database (and its local file if present).",
    inputSchema: {
      type: "object",
      properties: { videoId: { type: "string" } },
      required: ["videoId"],
      additionalProperties: false,
    },
  },
  {
    name: "import_from_url",
    description: "Import a YouTube, Kick VOD, or Twitch video URL into the studio processing pipeline.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "HTTPS URL from youtube.com, youtu.be, kick.com, or twitch.tv." },
        wild: { type: "boolean", description: "Route into the WILD channel pipeline if true." },
        maxMinutes: { type: "integer", minimum: 1, maximum: 45 },
        startMinutes: { type: "integer", minimum: 0, maximum: 300 },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },

  /* ── Clips Full Control ── */
  {
    name: "list_clips",
    description: "List Shorts clips across main or isolated channels (wild/romance/tips) with status and source filters.",
    inputSchema: {
      type: "object",
      properties: {
        channel: { type: "string", enum: ["main", "wild", "romance", "tips"] },
        status: { type: "string", enum: ["pending", "approved", "rejected"] },
        onlyUnpublished: { type: "boolean" },
        onlyYassplaystv: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_clip_details",
    description: "Read complete metadata (title, description, hashtags, score, timing, file existence, publish status) for a single clip.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        channel: { type: "string", enum: ["main", "wild", "romance", "tips"] },
      },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  {
    name: "update_clip",
    description: "Edit title, description, hashtags, status, or audience pack on an unpublished clip.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        channel: { type: "string", enum: ["main", "wild", "romance", "tips"] },
        title: { type: "string" },
        description: { type: "string" },
        hashtags: { type: "array", items: { type: "string" } },
        status: { type: "string", enum: ["pending", "approved", "rejected"] },
        audience: { type: "string", enum: ["international", "arabic"] },
      },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  {
    name: "set_clip_status",
    description: "Approve, reject, or reset to pending an unpublished clip.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        channel: { type: "string", enum: ["main", "wild", "romance", "tips"] },
        status: { type: "string", enum: ["pending", "approved", "rejected"] },
      },
      required: ["clipId", "status"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_clip",
    description: "Delete an unpublished clip record safely.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        channel: { type: "string", enum: ["main", "wild", "romance", "tips"] },
      },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  {
    name: "publish_clip_now",
    description: "Immediately publish an approved unpublished main-channel Short to YouTube (restores from Telegram Cloud Storage if needed).",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
      },
      required: ["clipId"],
      additionalProperties: false,
    },
  },

  /* ── Scheduler & Auto-Publishing ── */
  {
    name: "get_schedule",
    description: "Read the 3/day global peak slots (13/17/21 UTC), source policy, and sorted scheduled Shorts queue.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "auto_schedule_main",
    description: "Auto-schedule approved unpublished yassplaystv clips into the next free 13/17/21 UTC peak slots.",
    inputSchema: {
      type: "object",
      properties: { count: { type: "integer", minimum: 1, maximum: 12 } },
      additionalProperties: false,
    },
  },
  {
    name: "auto_schedule_all",
    description: "Auto-schedule approved clips across all connected YouTube channels (main, romance, tips, wild).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "schedule_clip",
    description: "Schedule or reschedule a single unpublished clip to a specific future ISO UTC timestamp.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        channel: { type: "string", enum: ["main", "wild", "romance", "tips"] },
        at: { type: "string", description: "Future ISO 8601 timestamp (e.g. 2026-12-27T17:00:00.000Z)." },
      },
      required: ["clipId", "at"],
      additionalProperties: false,
    },
  },
  {
    name: "cancel_scheduled_clip",
    description: "Cancel a clip's scheduled publish time while keeping it approved in the library.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        channel: { type: "string", enum: ["main", "wild", "romance", "tips"] },
      },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  {
    name: "run_scheduler_tick",
    description: "Trigger the studio scheduler tick immediately to publish any due scheduled Shorts.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },

  /* ── Discovery, Brows & Auto-Hunter ── */
  {
    name: "brows_hunt",
    description: "Search live Kick GTA VI streams, Kick VODs, and YouTube videos using the resilient pure Node.js engine (works on Cloud Run without python3).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        kickLimit: { type: "integer", minimum: 1, maximum: 20 },
        ytLimit: { type: "integer", minimum: 1, maximum: 15 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "trigger_hunt_now",
    description: "Start a single Auto-Hunter cycle in the background if none is currently running.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_hunt_runs",
    description: "Read recent Auto-Hunter runs with stage, source URL, status, counts, and message.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 25 } },
      additionalProperties: false,
    },
  },

  /* ── Learning Engine & SKILL.md Playbooks ── */
  {
    name: "list_learning_playbooks",
    description: "List all active SKILL.md playbooks, learning topics, and auto-applied AI packaging rules.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "read_learning_playbook",
    description: "Read the full Markdown content of a specific SKILL.md playbook by slug.",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string" } },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_learning_playbook",
    description: "Create or update a creator SKILL.md playbook in skills/<slug>/SKILL.md and refresh the AI rules cache.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Lowercase hyphenated slug (e.g. viral-gta6-hooks)." },
        content: { type: "string", description: "Full Markdown content including YAML frontmatter." },
      },
      required: ["slug", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "add_learning_note",
    description: "Save a new creator lesson note and re-compile skills/creator-learning/SKILL.md.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string" },
        lesson: { type: "string" },
        howToApply: { type: "string" },
        url: { type: "string" },
        quality: { type: "integer", minimum: 1, maximum: 5 },
      },
      required: ["lesson"],
      additionalProperties: false,
    },
  },
  {
    name: "research_learning_topic",
    description: "Run the studio Learning Engine to research a creator topic and digest new lessons into SKILL.md.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string" },
        query: { type: "string" },
        sources: { type: "integer", minimum: 1, maximum: 5 },
      },
      required: ["topic"],
      additionalProperties: false,
    },
  },

  /* ── Settings & Channels ── */
  {
    name: "get_studio_settings",
    description: "Read all safe non-secret studio settings (secret API keys, OAuth secrets, and bot tokens are never exposed).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "update_studio_setting",
    description: "Update any safe non-secret studio setting (automation switches, framing, captions, durations, privacy, channels, watermark).",
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string" },
        value: { type: ["string", "number", "boolean"] },
      },
      required: ["key", "value"],
      additionalProperties: false,
    },
  },
  {
    name: "get_channels_overview",
    description: "Overview of all studio channels (main, romance, tips, wild) connection state, clip counts, scheduled counts, and Telegram Cloud Storage summary.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
] as const;

export const MCP_RESOURCES: readonly McpResourceDef[] = [
  {
    uri: "studio://status",
    name: "Studio Status",
    description: "Live system resources, runtime capabilities, clip counts, and safe toggles.",
    mimeType: "application/json",
  },
  {
    uri: "studio://schedule",
    name: "Publishing Schedule",
    description: "3/day global peak slots (13/17/21 UTC), yassplaystv policy, and queue.",
    mimeType: "application/json",
  },
  {
    uri: "studio://playbooks",
    name: "Creator Playbooks",
    description: "Loaded SKILL.md playbooks and active prompt rules.",
    mimeType: "application/json",
  },
  {
    uri: "studio://settings",
    name: "Studio Settings (Safe)",
    description: "All non-secret studio settings and configuration values.",
    mimeType: "application/json",
  },
  {
    uri: "studio://channels",
    name: "Channels & Cloud Storage",
    description: "Main + isolated channels overview and TCSE storage counts.",
    mimeType: "application/json",
  },
] as const;

export const MCP_PROMPTS: readonly McpPromptDef[] = [
  {
    name: "studio_daily_manager",
    description: "Inspect studio status, queue, and unpublished yassplaystv clips, then fill the next 3/day global slots safely.",
    arguments: [{ name: "targetSlots", description: "How many slots to fill (default 6).", required: false }],
  },
  {
    name: "optimize_clip_packaging",
    description: "Read active SKILL.md playbooks and optimize title, description, and hashtags for a clip before scheduling or publishing.",
    arguments: [{ name: "clipId", description: "Clip ID to optimize.", required: true }],
  },
  {
    name: "audit_and_fix_pipeline",
    description: "Run runtime diagnostics, check failed/stuck videos and hunt runs, and propose safe corrective actions.",
  },
] as const;

/* ── Token & Auth helpers ────────────────────────────────────────────── */

export function generateMcpToken(): string {
  return `gta_mcp_${crypto.randomBytes(24).toString("hex")}`;
}

export function hashMcpToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

function safeEqualHexOrText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Verify a presented bearer token against env token (preferred) or stored SHA-256 hash. */
export function verifyMcpToken(
  presented: string | null | undefined,
  opts: { envToken?: string; storedHash?: string }
): boolean {
  const token = (presented ?? "").trim();
  if (!token) return false;
  const envTok = (opts.envToken ?? "").trim();
  if (envTok) {
    return safeEqualHexOrText(hashMcpToken(token), hashMcpToken(envTok));
  }
  const stored = (opts.storedHash ?? "").trim();
  if (!stored) return false;
  return safeEqualHexOrText(hashMcpToken(token), stored);
}

export function extractBearerToken(headers: {
  authorization?: string | null;
  xMcpToken?: string | null;
}): string | null {
  const auth = headers.authorization?.trim() ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const t = auth.slice(7).trim();
    return t || null;
  }
  const alt = headers.xMcpToken?.trim() ?? "";
  return alt || null;
}

/* ── Validation helpers ──────────────────────────────────────────────── */

export function validatePlaybookSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,48}$/.test(slug.trim());
}

export function validateImportUrl(url: string): boolean {
  return /^https:\/\/(www\.)?(youtube\.com\/(watch|shorts|live)|youtu\.be\/|kick\.com\/|twitch\.tv\/)/i.test(
    url.trim()
  );
}

export function validateSafeSettingUpdate(
  key: string,
  rawValue: unknown
): { ok: true; key: string; value: string | number | boolean } | { ok: false; error: string } {
  if (!SAFE_MCP_SETTING_KEYS.has(key)) {
    return { ok: false, error: `Setting '${key}' is not editable via MCP.` };
  }
  if (BOOLEAN_KEYS.has(key)) {
    if (typeof rawValue === "boolean") return { ok: true, key, value: rawValue };
    if (rawValue === "true" || rawValue === "false") return { ok: true, key, value: rawValue === "true" };
    return { ok: false, error: `Expected boolean for '${key}'.` };
  }
  if (key in NUMBER_LIMITS) {
    const n = typeof rawValue === "number" ? rawValue : Number(rawValue);
    const [min, max] = NUMBER_LIMITS[key];
    if (!Number.isFinite(n)) return { ok: false, error: `Expected finite number for '${key}'.` };
    if (n < min || n > max) return { ok: false, error: `${key} must be between ${min} and ${max}.` };
    return { ok: true, key, value: key === "sceneThreshold" ? Math.round(n * 100) / 100 : Math.round(n) };
  }
  if (key === "quality") {
    const s = String(rawValue);
    if (!["fast", "balanced", "high"].includes(s)) {
      return { ok: false, error: "quality must be fast, balanced, or high." };
    }
    return { ok: true, key, value: s };
  }
  if (key === "verticalFraming") {
    const s = String(rawValue);
    if (!["crop", "blur"].includes(s)) {
      return { ok: false, error: "verticalFraming must be crop or blur." };
    }
    return { ok: true, key, value: s };
  }
  if (PRIVACY_KEYS.has(key)) {
    const s = String(rawValue);
    if (!["public", "unlisted", "private"].includes(s)) {
      return { ok: false, error: `${key} must be public, unlisted, or private.` };
    }
    return { ok: true, key, value: s };
  }
  const str = String(rawValue ?? "").trim();
  if (str.length > 500) return { ok: false, error: `Value for '${key}' is too long (max 500 chars).` };
  return { ok: true, key, value: str };
}

/* ── Prompt builder ──────────────────────────────────────────────────── */

export function buildMcpPrompt(name: string, args: Record<string, unknown>): {
  description: string;
  messages: { role: "user"; content: { type: "text"; text: string } }[];
} | null {
  switch (name) {
    case "studio_daily_manager": {
      const target = Math.min(Math.max(Number(args.targetSlots) || 6, 1), 12);
      return {
        description: "Daily GTA 6 Vibes AI Studio scheduling & health check.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Run get_studio_status, get_schedule, and list_clips(onlyUnpublished=true, onlyYassplaystv=true). Review titles against list_learning_playbooks, then call auto_schedule_main(count=${target}) to keep the 13:00/17:00/21:00 UTC peak queue filled. Report exact slot times and any issues.`,
            },
          },
        ],
      };
    }
    case "optimize_clip_packaging": {
      const clipId = typeof args.clipId === "string" ? args.clipId.trim() : "<clipId>";
      return {
        description: "Rewrite clip title, description, and hashtags using active SKILL.md playbooks.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Read get_clip_details(clipId="${clipId}") and list_learning_playbooks(). Apply the viral hook, GTA 6 SEO, and MENA/global rules to update the clip via update_clip with an accurate Arabic+English hook title, concise description + CTA, and 3-5 focused hashtags.`,
            },
          },
        ],
      };
    }
    case "audit_and_fix_pipeline":
      return {
        description: "Diagnose runtime capabilities, failed videos, and hunt runs.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Call get_runtime_diagnostics(), list_videos(), list_hunt_runs(), and get_channels_overview(). Summarize which binaries/features are active on this host, any failed videos/runs, and recommended next actions.",
            },
          },
        ],
      };
    default:
      return null;
  }
}

/* ── JSON-RPC 2.0 Dispatcher ─────────────────────────────────────────── */

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpHandlers {
  callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  readResource: (uri: string) => Promise<unknown>;
  onLog?: (entry: { method: string; target?: string; ok: boolean }) => void;
}

export async function dispatchMcpMessage(
  msg: unknown,
  handlers: McpHandlers
): Promise<JsonRpcResponse | null> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request object" } };
  }
  const req = msg as JsonRpcRequest;
  if (req.jsonrpc !== "2.0" || typeof req.method !== "string" || !req.method.trim()) {
    return {
      jsonrpc: "2.0",
      id: req.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 envelope" },
    };
  }

  const isNotification = req.id === undefined;
  const id = req.id ?? null;
  const params = req.params && typeof req.params === "object" ? req.params : {};

  if (req.method === "notifications/initialized" || req.method.startsWith("notifications/")) {
    return isNotification ? null : { jsonrpc: "2.0", id, result: {} };
  }

  if (req.method === "initialize") {
    handlers.onLog?.({ method: "initialize", ok: true });
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false, subscribe: false },
          prompts: { listChanged: false },
        },
        serverInfo: MCP_SERVER_INFO,
      },
    };
  }

  if (req.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (req.method === "tools/list") {
    handlers.onLog?.({ method: "tools/list", ok: true });
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }

  if (req.method === "tools/call") {
    const name = typeof params.name === "string" ? params.name : "";
    const tool = MCP_TOOLS.find((t) => t.name === name);
    if (!tool) {
      handlers.onLog?.({ method: "tools/call", target: name, ok: false });
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown tool: ${name}` },
      };
    }
    const args =
      params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};
    try {
      const output = await handlers.callTool(name, args);
      handlers.onLog?.({ method: "tools/call", target: name, ok: true });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
          isError: false,
        },
      };
    } catch (err) {
      const message = (err as Error).message || "Tool execution failed";
      handlers.onLog?.({ method: "tools/call", target: name, ok: false });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: message }],
          isError: true,
        },
      };
    }
  }

  if (req.method === "resources/list") {
    handlers.onLog?.({ method: "resources/list", ok: true });
    return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };
  }

  if (req.method === "resources/read") {
    const uri = typeof params.uri === "string" ? params.uri : "";
    const resource = MCP_RESOURCES.find((r) => r.uri === uri);
    if (!resource) {
      handlers.onLog?.({ method: "resources/read", target: uri, ok: false });
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32002, message: `Resource not found: ${uri}` },
      };
    }
    try {
      const data = await handlers.readResource(uri);
      handlers.onLog?.({ method: "resources/read", target: uri, ok: true });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri: resource.uri,
              mimeType: resource.mimeType,
              text: JSON.stringify(data, null, 2),
            },
          ],
        },
      };
    } catch (err) {
      handlers.onLog?.({ method: "resources/read", target: uri, ok: false });
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: (err as Error).message || "Resource read failed" },
      };
    }
  }

  if (req.method === "prompts/list") {
    handlers.onLog?.({ method: "prompts/list", ok: true });
    return { jsonrpc: "2.0", id, result: { prompts: MCP_PROMPTS } };
  }

  if (req.method === "prompts/get") {
    const name = typeof params.name === "string" ? params.name : "";
    const args =
      params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};
    const prompt = buildMcpPrompt(name, args);
    if (!prompt) {
      handlers.onLog?.({ method: "prompts/get", target: name, ok: false });
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown prompt: ${name}` },
      };
    }
    handlers.onLog?.({ method: "prompts/get", target: name, ok: true });
    return { jsonrpc: "2.0", id, result: prompt };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}
