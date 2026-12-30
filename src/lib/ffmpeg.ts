import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import fs from "fs";
import { hasBinary } from "./runtime";

const execFileAsync = promisify(execFile);

export const STORAGE_ROOT = process.env.STORAGE_ROOT || path.join(process.cwd(), "storage");
export const UPLOADS_DIR = path.join(STORAGE_ROOT, "uploads");
export const FRAMES_DIR = path.join(STORAGE_ROOT, "frames");
export const CLIPS_DIR = path.join(STORAGE_ROOT, "clips");
export const THUMBS_DIR = path.join(STORAGE_ROOT, "thumbnails");
export const TMP_DIR = path.join(STORAGE_ROOT, "tmp");

export function ensureStorageDirs() {
  for (const dir of [STORAGE_ROOT, UPLOADS_DIR, FRAMES_DIR, CLIPS_DIR, THUMBS_DIR, TMP_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const FFMPEG_TIMEOUT_MS = 10 * 60 * 1000;

async function run(bin: string, args: string[], timeoutMs = FFMPEG_TIMEOUT_MS) {
  if (!hasBinary(bin)) {
    throw new Error(`أداة معالجة الفيديو (${bin}) غير متوفرة حالياً في بيئة التشغيل المنشورة.`);
  }
  try {
    return await execFileAsync(bin, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "EACCES") {
      throw new Error(`أداة معالجة الفيديو (${bin}) غير متوفرة حالياً في بيئة التشغيل المنشورة.`);
    }
    throw err;
  }
}

export interface ProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
}

export async function probeVideo(filePath: string): Promise<ProbeInfo> {
  const { stdout } = await run("ffprobe", [
    "-v", "error",
    "-print_format", "json",
    "-show_format", "-show_streams",
    filePath,
  ]);
  const data = JSON.parse(stdout);
  const v = (data.streams ?? []).find((s: { codec_type?: string }) => s.codec_type === "video");
  if (!v) throw new Error("No video stream found in file");
  const fpsRaw: string = v.avg_frame_rate ?? "30/1";
  const [num, den] = fpsRaw.split("/").map(Number);
  const fps = den ? num / den : num || 30;
  return {
    durationSec: parseFloat(data.format?.duration ?? "0") || 0,
    width: v.width ?? 0,
    height: v.height ?? 0,
    fps: Math.round(fps * 100) / 100,
  };
}

/**
 * Scene-change detection. Returns timestamps (seconds) where the scene
 * score exceeds the threshold. Falls back to fixed 5s intervals when
 * the filter finds nothing (e.g. static test sources).
 */
export async function detectScenes(filePath: string, threshold: number, durationSec: number): Promise<number[]> {
  try {
    const { stderr } = await run("ffmpeg", [
      "-hide_banner", "-nostats",
      "-threads", "2",
      "-i", filePath,
      "-vf", `select='gt(scene,${threshold})',showinfo`,
      "-f", "null", "-",
    ], 15 * 60 * 1000);
    const times: number[] = [];
    const re = /pts_time:([\d.]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(stderr)) !== null) times.push(parseFloat(m[1]));
    if (times.length > 0) return [0, ...times];
  } catch (err) {
    // ffmpeg exits non-zero on -f null sometimes; parse what we have
    const e = err as { stderr?: string };
    if (e.stderr) {
      const times: number[] = [];
      const re = /pts_time:([\d.]+)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(e.stderr)) !== null) times.push(parseFloat(m[1]));
      if (times.length > 0) return [0, ...times];
    }
  }
  // Fallback: fixed intervals
  const fallback: number[] = [];
  for (let t = 0; t < durationSec; t += 5) fallback.push(t);
  return fallback;
}

export async function extractFrame(filePath: string, tSec: number, outPath: string): Promise<void> {
  await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-ss", tSec.toFixed(2), "-i", filePath,
    "-frames:v", "1", "-q:v", "3", outPath,
  ], 120 * 1000);
}

/**
 * Lightweight frame statistics (brightness mean/std + edge proxy) computed
 * from a downscaled grayscale raw dump — used for heuristic scoring.
 */
export async function frameStats(framePath: string): Promise<{ brightness: number; contrast: number }> {
  const { stdout } = await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-i", framePath,
    "-vf", "scale=64:36,format=gray",
    "-f", "rawvideo", "-pix_fmt", "gray", "-",
  ], 60 * 1000);
  const buf = Buffer.from(stdout);
  if (!buf.length) return { brightness: 0.5, contrast: 0.1 };
  let sum = 0, sumSq = 0;
  for (const b of buf) { sum += b; sumSq += b * b; }
  const n = buf.length;
  const mean = sum / n;
  const variance = sumSq / n - mean * mean;
  return {
    brightness: mean / 255,
    contrast: Math.sqrt(Math.max(variance, 0)) / 255,
  };
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\u2019") // replace straight quotes with typographic ones
    .replace(/%/g, "\\%");
}

const QUALITY_ARGS: Record<string, string[]> = {
  fast: ["-preset", "ultrafast", "-crf", "26", "-x264-params", "rc-lookahead=10:sync-lookahead=0:threads=2"],
  balanced: ["-preset", "veryfast", "-crf", "23", "-x264-params", "rc-lookahead=16:sync-lookahead=0:threads=2"],
  high: ["-preset", "veryfast", "-crf", "21", "-x264-params", "rc-lookahead=20:sync-lookahead=0:threads=2"],
};

export interface CutOptions {
  srcPath: string;
  startSec: number;
  endSec: number;
  outPath: string;
  watermarkText: string;
  outputWidth: number;
  outputHeight: number;
  quality: "fast" | "balanced" | "high";
  subtitlesPath?: string | null;
  /** "blur" = fit_blur full frame over blurred bg (DEFAULT everywhere — keeps full 16:9 & HUD visible)
   *  "crop" = zoom-crop center (only when explicitly chosen) */
  framing?: "crop" | "blur";
}

/**
 * Cut a clip and reframe it to vertical 9:16 (1080x1920) with a branding
 * watermark overlay. Defaults to fit_blur (full uncropped center video +
 * blurred top/bottom vertical background + bottom-right watermark).
 */
export async function cutVerticalClip(opts: CutOptions): Promise<void> {
  const duration = Math.max(1, opts.endSec - opts.startSec);
  const W = opts.outputWidth, H = opts.outputHeight;
  const isAss = (opts.subtitlesPath ?? "").endsWith(".ass");
  const fontsDir = path.join(process.cwd(), "public", "fonts");
  const subFilter = opts.subtitlesPath
    ? `subtitles='${escapeDrawtext(opts.subtitlesPath)}'${isAss ? `:fontsdir='${escapeDrawtext(fontsDir)}'` : ":force_style='Fontsize=18,Alignment=2'"}`
    : null;
  const wmFilter = `drawtext=text='${escapeDrawtext(opts.watermarkText)}':fontcolor=white@0.75:fontsize=44:x=w-tw-36:y=h-th-36:box=1:boxcolor=black@0.35:boxborderw=12`;

  let inputArgs: string[];
  if (opts.framing !== "crop") {
    // Pro fit_blur (memory-safe): 1/4-res creamy Gaussian blur + darkened luminance
    // separation (eq) + subtle edge vignette + crisp lanczos foreground + soft seam
    // divider so the full 16:9 gameplay & HUD pop cleanly over the vertical canvas.
    const bw = Math.max(180, Math.round(W / 4 / 2) * 2);
    const bh = Math.max(320, Math.round(H / 4 / 2) * 2);
    const bg = `[0:v]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},gblur=sigma=12,eq=brightness=-0.18:contrast=1.06:saturation=0.90,scale=${W}:${H}:flags=bilinear,vignette=PI/5[bg]`;
    const fg = `[0:v]scale=${W}:-2:flags=lanczos,pad=iw:ih+10:0:5:color=black@0.48,drawbox=x=0:y=4:w=iw:h=1:color=white@0.14:t=fill,drawbox=x=0:y=ih-5:w=iw:h=1:color=white@0.14:t=fill[fg]`;
    const over = `[bg][fg]overlay=(W-w)/2:(H-h)/2[base]`;
    const nodes = [bg, fg, over];
    let label = "[base]";
    if (subFilter) {
      nodes.push(`${label}${subFilter}[s]`);
      label = "[s]";
    }
    const safeWm = `drawtext=text='${escapeDrawtext(opts.watermarkText)}':fontcolor=white@0.82:fontsize=42:x=w-tw-44:y=h-th-64:box=1:boxcolor=black@0.42:boxborderw=14`;
    nodes.push(`${label}${safeWm}[vout]`);
    inputArgs = [
      "-ss", opts.startSec.toFixed(2),
      "-t", duration.toFixed(2),
      "-i", opts.srcPath,
      "-filter_complex", nodes.join(";"),
      "-map", "[vout]",
      "-map", "0:a?",
    ];
  } else {
    const vf: string[] = [
      `scale=${W}:${H}:force_original_aspect_ratio=increase`,
      `crop=${W}:${H}`,
    ];
    if (subFilter) vf.push(subFilter);
    vf.push(wmFilter);
    inputArgs = [
      "-ss", opts.startSec.toFixed(2),
      "-t", duration.toFixed(2),
      "-i", opts.srcPath,
      "-vf", vf.join(","),
    ];
  }
  await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-threads", "2",
    "-filter_threads", "1",
    "-filter_complex_threads", "1",
    ...inputArgs,
    ...QUALITY_ARGS[opts.quality] ?? QUALITY_ARGS.balanced,
    "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-ar", "48000",
    "-movflags", "+faststart",
    opts.outPath,
  ]);
}

export async function extractThumbnail(clipPath: string, outPath: string): Promise<void> {
  const probe = await probeVideo(clipPath);
  const mid = Math.max(0.5, probe.durationSec / 2);
  await extractFrame(clipPath, mid, outPath);
}

/** Generate a synthetic gameplay-style test video (for the MVP demo). */
export async function generateTestVideo(outPath: string, seconds = 45, width = 854, height = 480): Promise<void> {
  await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `testsrc2=duration=${seconds}:size=${width}x${height}:rate=15`,
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`,
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "96k", "-shortest",
    outPath,
  ], 5 * 60 * 1000);
}

export async function sha256File(filePath: string): Promise<string> {
  const { createHash } = await import("crypto");
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}
