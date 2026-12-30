import { NextResponse } from "next/server";
import {
  MCP_PROTOCOL_VERSION,
  dispatchMcpMessage,
  extractBearerToken,
} from "@/lib/mcp-core";
import {
  authorizeMcpRequest,
  executeMcpResource,
  executeMcpTool,
  getMcpConfigState,
  logMcpActivity,
} from "@/lib/mcp-server";

import {
  SECURITY_HEADERS,
  getClientIp,
  isClientKeyPrefix,
} from "@/lib/saas-crypto";
import { dispatchClientMcpMessage } from "@/lib/saas-mcp-core";
import {
  authorizeClientMcpKey,
  executeClientResource,
  executeClientTool,
} from "@/lib/saas-mcp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JSON_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  ...SECURITY_HEADERS,
};

function jsonResponse(body: unknown, status = 200) {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

/**
 * GET /api/mcp — Minimal neutral discovery metadata (no secrets, no branding, no internal counts).
 */
export async function GET() {
  try {
    const cfg = await getMcpConfigState();
    return jsonResponse({
      server: "mcp-gateway",
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: "streamable-http",
      enabled: cfg.enabled,
      auth: "bearer-only",
    });
  } catch (err) {
    console.error("[mcp] GET error:", err);
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal MCP server error" },
      },
      500
    );
  }
}

/**
 * OPTIONS /api/mcp — Clean preflight without wildcard credentials.
 */
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: "GET, POST, OPTIONS",
      ...SECURITY_HEADERS,
    },
  });
}

/**
 * POST /api/mcp — Streamable HTTP JSON-RPC 2.0 MCP endpoint.
 * - Client keys (gta_cli_*) route strictly to the isolated SaaS client dispatcher
 *   with tiered scopes (read | schedule | publish), quotas, expiry, and rate limits.
 * - Owner master key (MCP_API_TOKEN / owner hash) keeps full 30-tool access untouched.
 */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const token = extractBearerToken({
      authorization: request.headers.get("authorization"),
      xMcpToken: request.headers.get("x-mcp-token"),
    });

    let payload: unknown;
    const parseBody = async () => {
      try {
        payload = await request.json();
        return true;
      } catch {
        return false;
      }
    };

    /* ── Isolated Multi-Tenant Client Key Path (gta_cli_*) ── */
    if (isClientKeyPrefix(token)) {
      const cliAuth = await authorizeClientMcpKey(token as string, ip);
      if (!cliAuth.ok) {
        return jsonResponse(
          {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32001, message: cliAuth.error },
          },
          cliAuth.status
        );
      }
      if (!(await parseBody())) {
        return jsonResponse(
          { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON" } },
          400
        );
      }
      const cliHandlers = {
        callTool: (name: string, args: Record<string, unknown>) =>
          executeClientTool(cliAuth.ctx, name, args),
        readResource: (uri: string) => executeClientResource(cliAuth.ctx, uri),
        onLog: (entry: { method: string; target?: string; ok: boolean }) =>
          logMcpActivity({ method: `cli:${entry.method}`, target: entry.target, ok: entry.ok }),
      };
      if (Array.isArray(payload)) {
        const responses = [];
        for (const item of payload.slice(0, 15)) {
          const res = await dispatchClientMcpMessage(item, cliAuth.ctx.scope, cliHandlers);
          if (res) responses.push(res);
        }
        if (responses.length === 0) return new NextResponse(null, { status: 202, headers: SECURITY_HEADERS });
        return jsonResponse(responses, 200);
      }
      const response = await dispatchClientMcpMessage(payload, cliAuth.ctx.scope, cliHandlers);
      if (!response) return new NextResponse(null, { status: 202, headers: SECURITY_HEADERS });
      return jsonResponse(response, 200);
    }

    /* ── Owner Master Key Path (Main Channel & Full Studio — Unchanged) ── */
    const auth = await authorizeMcpRequest(token);
    if (!auth.ok) {
      logMcpActivity({ method: "auth", target: String(auth.status), ok: false });
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: auth.error || "Unauthorized" },
        },
        auth.status
      );
    }

    if (!(await parseBody())) {
      return jsonResponse(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON" } },
        400
      );
    }

    const handlers = {
      callTool: executeMcpTool,
      readResource: executeMcpResource,
      onLog: logMcpActivity,
    };

    if (Array.isArray(payload)) {
      const responses = [];
      for (const item of payload.slice(0, 20)) {
        const res = await dispatchMcpMessage(item, handlers);
        if (res) responses.push(res);
      }
      if (responses.length === 0) return new NextResponse(null, { status: 202, headers: SECURITY_HEADERS });
      return jsonResponse(responses, 200);
    }

    const response = await dispatchMcpMessage(payload, handlers);
    if (!response) return new NextResponse(null, { status: 202, headers: SECURITY_HEADERS });
    return jsonResponse(response, 200);
  } catch (err) {
    console.error("[mcp] POST error:", err);
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal MCP server error" },
      },
      500
    );
  }
}

export async function PUT() {
  return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Method Not Allowed — use POST" } }, 405);
}

export async function DELETE() {
  return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Method Not Allowed — use POST" } }, 405);
}

export async function PATCH() {
  return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Method Not Allowed — use POST" } }, 405);
}
