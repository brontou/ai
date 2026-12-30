import { db } from "@/lib/db";
import { jsonSecure, requireAdminSession } from "@/lib/saas-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = requireAdminSession(request);
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const tenantId = url.searchParams.get("tenantId")?.trim() || undefined;
  const outcome = url.searchParams.get("outcome")?.trim() || undefined;

  const rows = await db.auditLog.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      ...(outcome && ["ok", "denied", "error"].includes(outcome) ? { outcome } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return jsonSecure({
    count: rows.length,
    logs: rows.map((l) => ({
      id: l.id,
      actorType: l.actorType,
      tenantId: l.tenantId,
      action: l.action,
      target: l.target,
      outcome: l.outcome,
      ip: l.ip,
      detail: l.detail,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}
