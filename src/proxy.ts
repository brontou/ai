import { NextResponse, type NextRequest } from "next/server";
import { verifyAdminRequestSession } from "@/lib/saas-auth";
import { getOwnerStudioSecretSlug } from "@/lib/saas-config";
import {
  SECURITY_HEADERS,
  classifyRouteAccess,
  isSameOriginMutation,
  isValidInternalLoopback,
  safeEqualStr,
} from "@/lib/saas-crypto";

function applyPrivateHeaders(res: NextResponse): NextResponse {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    res.headers.set(k, v);
  }
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

function notFoundResponse(): NextResponse {
  return applyPrivateHeaders(
    new NextResponse("Not Found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  );
}

function unauthorizedApiResponse(): NextResponse {
  return applyPrivateHeaders(
    new NextResponse(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    })
  );
}

/**
 * Centralized fail-closed access gate (Next.js 16 Node.js proxy).
 *
 * Public client-facing routes stay reachable ONLY through their own token/key gates:
 *   - / (neutral private gateway page — zero branding or links)
 *   - /connect/[token] & /connect/result (single-use invite)
 *   - /api/oauth/invite/[token] & /api/oauth/callback (signed state + nonce)
 *   - /api/mcp (Bearer token: owner master key OR isolated gta_cli_* key)
 *   - /api/admin/auth (rate-limited owner login / first-run setup)
 *
 * Everything else (studio UI, /learning, /mcp, /romance, all owner /api/*) is locked
 * strictly behind the signed HttpOnly owner cookie (or per-process internal loopback key).
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const kind = classifyRouteAccess(pathname);

  if (kind === "static" || kind === "public-info") {
    return NextResponse.next();
  }

  if (
    kind === "client-connect" ||
    kind === "client-oauth-api" ||
    kind === "client-upload" ||
    kind === "client-upload-api" ||
    kind === "client-portal" ||
    kind === "client-portal-api" ||
    kind === "mcp-api" ||
    kind === "admin-auth-api"
  ) {
    const res = NextResponse.next();
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  }

  if (kind === "root") {
    return NextResponse.next();
  }

  if (kind === "secret-studio") {
    const parts = pathname.split("/").filter(Boolean);
    const providedSlug = parts[1] ?? "";
    const { slug } = await getOwnerStudioSecretSlug();
    if (!providedSlug || !safeEqualStr(providedSlug, slug)) {
      return notFoundResponse();
    }
    return applyPrivateHeaders(NextResponse.next());
  }

  if (kind === "protected-api") {
    if (isValidInternalLoopback(request)) {
      return NextResponse.next();
    }
    const session = verifyAdminRequestSession(request);
    if (!session) {
      return unauthorizedApiResponse();
    }
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) &&
      !isSameOriginMutation(request)
    ) {
      return applyPrivateHeaders(
        new NextResponse(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        })
      );
    }
    return applyPrivateHeaders(NextResponse.next());
  }

  // protected-page (/learning, /mcp, /romance, /go-studio, any other owner path)
  const session = verifyAdminRequestSession(request);
  if (!session) {
    return notFoundResponse();
  }
  if (pathname === "/go-studio") {
    const { slug } = await getOwnerStudioSecretSlug();
    return applyPrivateHeaders(NextResponse.redirect(new URL(`/v/${slug}`, request.url)));
  }
  return applyPrivateHeaders(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
