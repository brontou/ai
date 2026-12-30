import { execFile, spawn, type ChildProcess, type ExecFileOptions, type SpawnOptions } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";

import { hasBinary } from "./runtime";

const execFileAsync = promisify(execFile);

const PYTHON = process.env.PYTHON_BIN || "python3";
const LOCAL_BIN = path.join(process.cwd(), "bin", "yt-dlp");
const STANDALONE_NAME = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
const LOCAL_STANDALONE_BIN = path.join(process.cwd(), "bin", STANDALONE_NAME);
const RELEASE_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp";
const RELEASE_STANDALONE_URL = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${STANDALONE_NAME}`;
const MISSING_YTDLP_MESSAGE =
  "أداة جلب الفيديو (python3 / yt-dlp) غير متوفرة حالياً في بيئة التشغيل المنشورة. استعمل رابط فيديو مباشر (MP4) أو ارفع الفيديو مباشرة من الهاتف.";

let impersonateCache: boolean | null = null;
let versionCache: { version: string; at: number } | null = null;

export interface YtDlpCommand {
  cmd: string;
  prefixArgs: string[];
  mode: "env" | "standalone" | "local-zipapp" | "system" | "module";
}

function isStandaloneRunnable(): boolean {
  if (!fs.existsSync(LOCAL_STANDALONE_BIN)) return false;
  return hasBinary(LOCAL_STANDALONE_BIN);
}

/** Resolve how to invoke yt-dlp without requiring root, pip, or even python3 on minimal containers. */
export function resolveYtDlp(): YtDlpCommand {
  const envBin = process.env.YTDLP_BIN;
  if (envBin && fs.existsSync(envBin)) {
    return envBin.endsWith(".py")
      ? { cmd: PYTHON, prefixArgs: [envBin], mode: "env" }
      : { cmd: envBin, prefixArgs: [], mode: "env" };
  }
  if (isStandaloneRunnable()) {
    return { cmd: LOCAL_STANDALONE_BIN, prefixArgs: [], mode: "standalone" };
  }
  if (fs.existsSync(LOCAL_BIN) && hasBinary(PYTHON)) {
    return { cmd: PYTHON, prefixArgs: [LOCAL_BIN], mode: "local-zipapp" };
  }
  if (hasBinary("yt-dlp")) {
    return { cmd: "yt-dlp", prefixArgs: [], mode: "system" };
  }
  return { cmd: PYTHON, prefixArgs: ["-m", "yt_dlp"], mode: "module" };
}

function assertYtDlpRunnable(): YtDlpCommand {
  const resolved = resolveYtDlp();
  if (!hasBinary(resolved.cmd)) {
    throw new Error(MISSING_YTDLP_MESSAGE);
  }
  return resolved;
}

/** Check whether this yt-dlp build has a working curl_cffi impersonate target. */
export async function ytDlpSupportsImpersonate(): Promise<boolean> {
  if (impersonateCache !== null) return impersonateCache;
  try {
    const { cmd, prefixArgs } = resolveYtDlp();
    if (!hasBinary(cmd)) {
      impersonateCache = false;
      return false;
    }
    const { stdout } = await execFileAsync(cmd, [...prefixArgs, "--list-impersonate-targets"], {
      timeout: 15_000,
    });
    // Available targets omit "(unavailable)"
    const hasAvailable = String(stdout)
      .split("\n")
      .some((line) => /^(Chrome|Edge|Firefox|Safari|Tor)\b/i.test(line.trim()) && !/unavailable/i.test(line));
    impersonateCache = hasAvailable;
  } catch {
    impersonateCache = false;
  }
  return impersonateCache;
}

/** Build optional impersonate args only when curl_cffi is available. */
export async function ytDlpImpersonateArgs(): Promise<string[]> {
  return (await ytDlpSupportsImpersonate()) ? ["--impersonate", "chrome"] : [];
}

/** Get current yt-dlp version, or null if not installed/runnable. */
export async function getYtDlpVersion(fresh = false): Promise<string | null> {
  if (!fresh && versionCache && Date.now() - versionCache.at < 60_000) {
    return versionCache.version;
  }
  try {
    const { cmd, prefixArgs } = resolveYtDlp();
    if (!hasBinary(cmd)) return null;
    const { stdout } = await execFileAsync(cmd, [...prefixArgs, "--version"], { timeout: 20_000 });
    const v = String(stdout).trim();
    if (v) {
      versionCache = { version: v, at: Date.now() };
      return v;
    }
  } catch {
    /* not found */
  }
  return null;
}

async function downloadBinaryTo(url: string, destPath: string): Promise<boolean> {
  try {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(90_000),
      headers: { "User-Agent": "gta6-vibes-studio" },
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100_000) return false;
    const tmp = `${destPath}.tmp`;
    fs.writeFileSync(tmp, buf, { mode: 0o755 });
    fs.renameSync(tmp, destPath);
    try {
      fs.chmodSync(destPath, 0o755);
    } catch {
      /* ignore */
    }
    return true;
  } catch {
    return false;
  }
}

let ensureInFlight: Promise<string | null> | null = null;

/**
 * Ensure yt-dlp is available:
 * - When python3 exists: auto-downloads the lightweight zipapp into bin/yt-dlp.
 * - When python3 is missing on Linux (e.g. minimal Cloud Run Node container):
 *   auto-downloads the standalone self-contained ELF binary (bin/yt-dlp_linux).
 * Uses a single-flight promise so concurrent callers never race to overwrite the file.
 */
export async function ensureYtDlp(): Promise<string | null> {
  const existing = await getYtDlpVersion();
  if (existing) return existing;

  if (ensureInFlight) return ensureInFlight;

  ensureInFlight = (async () => {
    const canUsePython = hasBinary(PYTHON);
    if (canUsePython) {
      const ok = await downloadBinaryTo(RELEASE_URL, LOCAL_BIN);
      if (ok) {
        impersonateCache = null;
        return await getYtDlpVersion(true);
      }
    } else if (process.platform === "linux" && (process.arch === "x64" || process.arch === "arm64")) {
      const ok = await downloadBinaryTo(RELEASE_STANDALONE_URL, LOCAL_STANDALONE_BIN);
      if (ok) {
        impersonateCache = null;
        return await getYtDlpVersion(true);
      }
    }
    return null;
  })();

  try {
    return await ensureInFlight;
  } finally {
    ensureInFlight = null;
  }
}

/** Execute yt-dlp safely without shell interpolation, auto-downloading standalone binary if needed. */
export async function execYtDlp(
  args: string[],
  options: ExecFileOptions & { includeImpersonate?: boolean } = {},
): Promise<{ stdout: string; stderr: string }> {
  const { includeImpersonate = false, ...execOpts } = options;
  if (!hasBinary(resolveYtDlp().cmd)) {
    await ensureYtDlp();
  }
  const { cmd, prefixArgs } = assertYtDlpRunnable();
  const imp = includeImpersonate ? await ytDlpImpersonateArgs() : [];
  try {
    const res = await execFileAsync(cmd, [...prefixArgs, ...imp, ...args], {
      maxBuffer: 16 * 1024 * 1024,
      ...execOpts,
    });
    return {
      stdout: String(res.stdout ?? ""),
      stderr: String(res.stderr ?? ""),
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "EACCES") {
      throw new Error(MISSING_YTDLP_MESSAGE);
    }
    throw err;
  }
}

/** Spawn yt-dlp safely without shell interpolation. */
export function spawnYtDlp(args: string[], options: SpawnOptions = {}): ChildProcess {
  const { cmd, prefixArgs } = assertYtDlpRunnable();
  return spawn(cmd, [...prefixArgs, ...args], options);
}
