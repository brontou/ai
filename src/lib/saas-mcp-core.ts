/* ── Pure Isolated Client MCP Core (Zero DB / Network Side Effects) ────
 * Strictly scoped MCP dispatcher for paying SaaS clients.
 * Clients can NEVER see or invoke owner tools (settings, kill switch,
 * diagnostics, playbooks, main channel, wild/romance/tips, other tenants).
 */

export type ClientScope = "read" | "schedule" | "publish";

const SCOPE_RANK: Record<ClientScope, number> = {
  read: 1,
  schedule: 2,
  publish: 3,
};

export function normalizeClientScope(raw: unknown): ClientScope {
  if (raw === "publish" || raw === "schedule" || raw === "read") return raw;
  return "read";
}

export function computeEffectiveScope(tenantTier: unknown, keyScope: unknown): ClientScope {
  const t = normalizeClientScope(tenantTier);
  const k = normalizeClientScope(keyScope);
  return SCOPE_RANK[k] <= SCOPE_RANK[t] ? k : t;
}

export function scopeAllows(effectiveScope: ClientScope, requiredScope: ClientScope): boolean {
  return SCOPE_RANK[effectiveScope] >= SCOPE_RANK[requiredScope];
}

export interface ClientMcpToolDef {
  name: string;
  minScope: ClientScope;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export const CLIENT_MCP_SERVER_INFO = {
  name: "yt-shorts-mcp-client",
  version: "1.0.0",
} as const;

export const CLIENT_MCP_PROTOCOL_VERSION = "2025-03-26";

export const CLIENT_MCP_TOOLS: readonly ClientMcpToolDef[] = [
  /* ── read scope ── */
  {
    name: "client_get_channel_info",
    minScope: "read",
    description: "Read your connected YouTube channel status, plan tier, privacy default, and subscription expiry.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "client_get_usage",
    minScope: "read",
    description: "Read your remaining daily/monthly publish quotas and API rate limit.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "client_list_clips",
    minScope: "read",
    description: "List clips belonging strictly to your own channel.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["pending", "approved", "rejected"] },
        onlyUnpublished: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "client_get_clip",
    minScope: "read",
    description: "Inspect details of a single clip belonging to your own channel.",
    inputSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  /* ── schedule scope ── */
  {
    name: "client_create_clip",
    minScope: "schedule",
    description: "Create a new clip draft inside your own channel workspace.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        hashtags: { type: "array", items: { type: "string" } },
        sourceUrl: { type: "string" },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "client_update_clip",
    minScope: "schedule",
    description: "Update title, description, hashtags, or status on an unpublished clip in your channel.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        hashtags: { type: "array", items: { type: "string" } },
        status: { type: "string", enum: ["pending", "approved", "rejected"] },
      },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  {
    name: "client_schedule_clip",
    minScope: "schedule",
    description: "Schedule an approved unpublished clip in your channel to a future ISO UTC timestamp.",
    inputSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        at: { type: "string" },
      },
      required: ["clipId", "at"],
      additionalProperties: false,
    },
  },
  {
    name: "client_cancel_schedule",
    minScope: "schedule",
    description: "Cancel a scheduled publish slot for a clip in your channel.",
    inputSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  {
    name: "client_delete_clip",
    minScope: "schedule",
    description: "Delete an unpublished clip from your own channel.",
    inputSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
  {
    name: "client_import_url_clip",
    minScope: "schedule",
    description: "Import a video/stream/media from any public http(s) URL (YouTube, Kick, Twitch, TikTok, Instagram, X, Facebook, direct MP4/MOV/WEBM, HLS), cut & render a vertical 9:16 Short of your chosen duration (15-180s), and attach it as an approved clip in your channel.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        durationSec: { type: "integer", minimum: 15, maximum: 180 },
        startSec: { type: "number", minimum: 0 },
        title: { type: "string" },
        description: { type: "string" },
        hashtags: { type: "array", items: { type: "string" } },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "client_create_upload_link",
    minScope: "schedule",
    description: "Generate a secure, single-use, 30-minute mobile upload link so you can upload a video directly from your phone gallery, pick your Short duration (15-180s), and prepare it for scheduling or publishing via MCP.",
    inputSchema: {
      type: "object",
      properties: {
        defaultDurationSec: { type: "integer", minimum: 15, maximum: 180 },
        title: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  /* ── publish scope ── */
  {
    name: "client_publish_clip_now",
    minScope: "publish",
    description: "Immediately publish an approved clip (with attached media) to your connected YouTube channel within your daily/monthly quota.",
    inputSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
      additionalProperties: false,
    },
  },
] as const;

export function getClientToolsForScope(scope: ClientScope): ClientMcpToolDef[] {
  return CLIENT_MCP_TOOLS.filter((t) => scopeAllows(scope, t.minScope));
}

export function isClientToolAllowed(scope: ClientScope, toolName: string): boolean {
  const def = CLIENT_MCP_TOOLS.find((t) => t.name === toolName);
  if (!def) return false;
  return scopeAllows(scope, def.minScope);
}

export function getUtcDateKeys(now = new Date()): { dayKey: string; monthKey: string } {
  const iso = now.toISOString();
  return {
    dayKey: iso.slice(0, 10), // YYYY-MM-DD
    monthKey: iso.slice(0, 7), // YYYY-MM
  };
}

export interface QuotaCheckInput {
  tenantStatus: string;
  tenantExpiresAt: Date | null;
  keyRevoked: boolean;
  keyExpiresAt: Date | null;
  dailyPublishLimit: number;
  monthlyPublishLimit: number;
  publishedToday: number;
  publishedMonth: number;
  lastDayKey: string;
  lastMonthKey: string;
}

export function evaluateClientAccess(
  input: QuotaCheckInput,
  isPublishAction: boolean,
  now = new Date()
): { ok: true; effectiveDayCount: number; effectiveMonthCount: number; dayKey: string; monthKey: string } | { ok: false; status: number; error: string } {
  if (input.keyRevoked) {
    return { ok: false, status: 401, error: "API key has been revoked." };
  }
  if (input.keyExpiresAt && input.keyExpiresAt.getTime() <= now.getTime()) {
    return { ok: false, status: 403, error: "API key has expired." };
  }
  if (input.tenantStatus !== "active") {
    return { ok: false, status: 403, error: `Channel subscription is ${input.tenantStatus}.` };
  }
  if (input.tenantExpiresAt && input.tenantExpiresAt.getTime() <= now.getTime()) {
    return { ok: false, status: 403, error: "Channel subscription has expired." };
  }

  const { dayKey, monthKey } = getUtcDateKeys(now);
  const effectiveDayCount = input.lastDayKey === dayKey ? input.publishedToday : 0;
  const effectiveMonthCount = input.lastMonthKey === monthKey ? input.publishedMonth : 0;

  if (isPublishAction) {
    if (effectiveDayCount >= input.dailyPublishLimit) {
      return { ok: false, status: 429, error: `Daily publish quota reached (${input.dailyPublishLimit}/day).` };
    }
    if (effectiveMonthCount >= input.monthlyPublishLimit) {
      return { ok: false, status: 429, error: `Monthly publish quota reached (${input.monthlyPublishLimit}/month).` };
    }
  }

  return { ok: true, effectiveDayCount, effectiveMonthCount, dayKey, monthKey };
}

export interface ClientRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export async function dispatchClientMcpMessage(
  msg: unknown,
  scope: ClientScope,
  handlers: {
    callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    readResource: (uri: string) => Promise<unknown>;
    onLog?: (entry: { method: string; target?: string; ok: boolean }) => void;
  }
): Promise<ClientRpcResponse | null> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request object" } };
  }
  const req = msg as { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
  if (req.jsonrpc !== "2.0" || typeof req.method !== "string" || !req.method.trim()) {
    return { jsonrpc: "2.0", id: req.id ?? null, error: { code: -32600, message: "Invalid JSON-RPC 2.0 envelope" } };
  }

  const isNotification = req.id === undefined;
  const id = req.id ?? null;
  const params = req.params && typeof req.params === "object" ? req.params : {};

  if (req.method.startsWith("notifications/")) {
    return isNotification ? null : { jsonrpc: "2.0", id, result: {} };
  }

  if (req.method === "initialize") {
    handlers.onLog?.({ method: "initialize", ok: true });
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: CLIENT_MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false, subscribe: false },
        },
        serverInfo: CLIENT_MCP_SERVER_INFO,
      },
    };
  }

  if (req.method === "ping") return { jsonrpc: "2.0", id, result: {} };

  if (req.method === "tools/list") {
    handlers.onLog?.({ method: "tools/list", ok: true });
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: getClientToolsForScope(scope).map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      },
    };
  }

  if (req.method === "tools/call") {
    const name = typeof params.name === "string" ? params.name.trim() : "";
    const def = CLIENT_MCP_TOOLS.find((t) => t.name === name);
    if (!def) {
      handlers.onLog?.({ method: "tools/call", target: name, ok: false });
      return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool not available for client keys." } };
    }
    if (!scopeAllows(scope, def.minScope)) {
      handlers.onLog?.({ method: "tools/call", target: name, ok: false });
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32003, message: `Insufficient plan scope: requires '${def.minScope}' (current: '${scope}').` },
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
      handlers.onLog?.({ method: "tools/call", target: name, ok: false });
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: (err as Error).message || "Tool execution failed" }],
          isError: true,
        },
      };
    }
  }

  const clientResources = [
    { uri: "channel://info", name: "Channel Info", description: "Your connected channel status and plan.", mimeType: "application/json" },
    { uri: "channel://usage", name: "Usage & Quotas", description: "Your daily/monthly publish usage and limits.", mimeType: "application/json" },
  ];

  if (req.method === "resources/list") {
    return { jsonrpc: "2.0", id, result: { resources: clientResources } };
  }

  if (req.method === "resources/read") {
    const uri = typeof params.uri === "string" ? params.uri : "";
    if (!clientResources.some((r) => r.uri === uri)) {
      return { jsonrpc: "2.0", id, error: { code: -32002, message: "Resource not found." } };
    }
    const data = await handlers.readResource(uri);
    return {
      jsonrpc: "2.0",
      id,
      result: { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(data, null, 2) }] },
    };
  }

  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${req.method}` } };
}
