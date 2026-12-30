import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import { getSettings } from "@/lib/settings";
import { getSelfBaseUrl, hasBinary } from "@/lib/runtime";
import { getInternalLoopbackHeaders } from "@/lib/saas-crypto";
import { runBrowsHuntNode, type BrowsHuntResult } from "@/lib/brows-node";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 🌐 BROWS — resilient content hunt (Node.js native on Cloud Run, optional python3 hybrid in dev).
 *  POST { action: "hunt", query? }  → search Kick + YouTube for GTA VI content
 *  POST { action: "import", url }   → import a found VOD into the WILD pipeline (GTA gates enforced)
 *  GET                              → last hunt result + busy flag + active engine
 */
const execFileAsync = promisify(execFile);
const PYTHON = process.env.PYTHON_BIN || "python3";
const SCRIPT = path.join(process.cwd(), "scripts", "brows_hunt.py");
const MARKER = "===BROWS_JSON===";

const g = globalThis as unknown as {
  __browsBusy?: boolean;
  __browsLast?: { at: string; query: string; result: BrowsHuntResult } | null;
};

export async function GET() {
  return NextResponse.json({
    busy: !!g.__browsBusy,
    engine: hasBinary(PYTHON) && fs.existsSync(SCRIPT) ? "python-hybrid" : "node-native",
    last: g.__browsLast ?? null,
  });
}

async function runPythonHunt(query: string): Promise<BrowsHuntResult> {
  const { stdout } = await execFileAsync(
    PYTHON,
    [SCRIPT, query, "14", "8"],
    { timeout: 240_000, maxBuffer: 12 * 1024 * 1024, env: { ...process.env } },
  );
  const idx = stdout.indexOf(MARKER);
  if (idx === -1) throw new Error("Brows ما رجعتش نتيجة");
  const parsed = JSON.parse(stdout.slice(idx + MARKER.length).trim()) as Omit<BrowsHuntResult, "engine">;
  return { ...parsed, engine: "python3" };
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { action?: string; query?: string; url?: string };
  const settings = await getSettings();

  if (body.action === "hunt") {
    if (g.__browsBusy) return NextResponse.json({ error: "Brows خدام دابا — تسنى شوية" }, { status: 409 });
    const query = (body.query || settings.browsQuery || "gta 6").replace(/["'\\\n]/g, "").slice(0, 60);
    g.__browsBusy = true;
    try {
      let result: BrowsHuntResult;
      const canUsePython = hasBinary(PYTHON) && fs.existsSync(SCRIPT);
      if (canUsePython) {
        try {
          result = await runPythonHunt(query);
        } catch (pyErr) {
          console.warn("[brows] python3 hunt failed, falling back to node-native:", (pyErr as Error).message);
          result = await runBrowsHuntNode(query, 14, 8);
        }
      } else {
        result = await runBrowsHuntNode(query, 14, 8);
      }
      g.__browsLast = { at: new Date().toISOString(), query, result };
      return NextResponse.json({ ok: true, ...g.__browsLast });
    } catch (err) {
      return NextResponse.json({ error: `Brows hunt فشل: ${(err as Error).message.slice(0, 180)}` }, { status: 500 });
    } finally {
      g.__browsBusy = false;
    }
  }

  if (body.action === "import") {
    const url = String(body.url || "");
    if (!/^https:\/\/(www\.youtube\.com\/watch|kick\.com\/[^/]+\/videos\/|www\.kick\.com\/)/.test(url)) {
      return NextResponse.json({ error: "URL ماشي مدعوم (غير Kick VOD أو YouTube)" }, { status: 400 });
    }
    try {
      const maxMinutes = Math.min(Number(settings.hunterDownloadMinutes) || 25, 30);
      const r = await fetch(`${getSelfBaseUrl()}/api/youtube/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getInternalLoopbackHeaders() },
        body: JSON.stringify({ url, wild: true, maxMinutes, startMinutes: 0 }),
      });
      const raw = await r.text();
      const d = raw ? (JSON.parse(raw) as { videoId?: string; error?: string }) : {};
      if (!r.ok) throw new Error(String(d.error ?? `import failed (HTTP ${r.status})`));
      return NextResponse.json({ ok: true, videoId: d.videoId, message: "تحمّل وتحلل — الجدولة من بعد تحقق GTA" });
    } catch (err) {
      return NextResponse.json({ error: `استيراد فشل: ${(err as Error).message.slice(0, 180)}` }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "action غير معروف" }, { status: 400 });
}
