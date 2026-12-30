import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Serves media files (frames, thumbnails, clips) from the storage dir.
 * Path traversal is blocked: the resolved path must stay inside storage.
 */
type Ctx = { params: Promise<{ path: string[] }> };

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

export async function GET(_req: Request, ctx: Ctx) {
  const { path: parts } = await ctx.params;
  if (!Array.isArray(parts) || parts.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const safeParts: string[] = [];
  for (const rawPart of parts) {
    let seg: string;
    try {
      seg = decodeURIComponent(rawPart);
    } catch {
      return NextResponse.json({ error: "Invalid path" }, { status: 400 });
    }
    if (!seg || seg === ".") continue;
    if (seg === ".." || seg.includes("\0") || seg.includes("/") || seg.includes("\\")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    safeParts.push(seg);
  }
  if (safeParts.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const rel = safeParts.join("/");
  const storageDir = process.env.STORAGE_ROOT || path.join(process.cwd(), "storage");
  if (!fs.existsSync(storageDir)) {
    fs.mkdirSync(storageDir, { recursive: true });
  }
  const storageRoot = fs.realpathSync(storageDir);
  const target = path.resolve(storageRoot, ...safeParts);
  if (!target.startsWith(storageRoot + path.sep)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  let real: string;
  try {
    real = fs.realpathSync(target);
    if (!fs.statSync(real).isFile()) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  } catch {
    const reqExt = path.extname(rel).toLowerCase();
    if (reqExt === ".jpg" || reqExt === ".jpeg" || reqExt === ".png") {
      const fallbackPath = path.join(process.cwd(), "public", "gta6-bg.jpg");
      if (fs.existsSync(fallbackPath)) {
        const fb = fs.readFileSync(fallbackPath);
        return new NextResponse(new Uint8Array(fb), {
          headers: {
            "Content-Type": "image/jpeg",
            "Content-Length": String(fb.length),
            "Cache-Control": "public, max-age=300",
            "X-Media-Fallback": "1",
          },
        });
      }
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!real.startsWith(storageRoot + path.sep)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const ext = path.extname(real).toLowerCase();
  const mime = MIME[ext] ?? "application/octet-stream";
  const buf = fs.readFileSync(real);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(buf.length),
      "Cache-Control": "public, max-age=60",
    },
  });
}
