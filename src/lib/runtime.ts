import fs from "fs";
import path from "path";

/** Resolve the app's own base URL safely on both dev (3000) and Cloud Run (PORT=8080). */
export function getSelfBaseUrl(): string {
  const configured = (process.env.APP_BASE_URL || process.env.HUNTER_BASE_URL || "").trim();
  if (configured) return configured.replace(/\/+$/, "");
  const port = process.env.PORT || "3000";
  return `http://127.0.0.1:${port}`;
}

/** Check if an executable exists on PATH or as an explicit filesystem path (no shell). */
export function hasBinary(binName: string): boolean {
  const target = (binName || "").trim();
  if (!target) return false;
  if (path.isAbsolute(target) || target.includes("/") || target.includes("\\")) {
    try {
      fs.accessSync(target, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  const pathEnv = process.env.PATH || "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, target);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      /* continue */
    }
  }
  return false;
}

export interface RuntimeCapabilities {
  nodeVersion: string;
  platform: string;
  port: string;
  isCloudRun: boolean;
  envHasDatabaseUrl: boolean;
  hasPython3: boolean;
  hasFfmpeg: boolean;
  hasFfprobe: boolean;
  hasYtDlpBin: boolean;
  hasObscuraBin: boolean;
  storageWritable: boolean;
  tmpWritable: boolean;
  browsEngine: "node-native" | "python-hybrid";
}

function checkDirWritable(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** Inspect non-secret runtime capabilities so both UI and external MCP agents adapt cleanly. */
export function getRuntimeCapabilities(): RuntimeCapabilities {
  const pythonBin = process.env.PYTHON_BIN || "python3";
  const hasPython3 = hasBinary(pythonBin);
  const hasFfmpeg = hasBinary("ffmpeg");
  const hasFfprobe = hasBinary("ffprobe");
  const localYtDlp = path.join(process.cwd(), "bin", "yt-dlp");
  const standaloneYtDlp = path.join(
    process.cwd(),
    "bin",
    process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux"
  );
  const hasYtDlpBin =
    (fs.existsSync(standaloneYtDlp) && hasBinary(standaloneYtDlp)) ||
    (hasPython3 && fs.existsSync(localYtDlp)) ||
    hasBinary("yt-dlp");
  const localObscura = path.join(process.cwd(), "bin", "obscura");
  const hasObscuraBin = fs.existsSync(localObscura) && hasBinary(localObscura);
  const storageRoot = process.env.STORAGE_ROOT || path.join(process.cwd(), "storage");

  return {
    nodeVersion: process.version,
    platform: `${process.platform}-${process.arch}`,
    port: process.env.PORT || "3000",
    isCloudRun: Boolean(process.env.K_SERVICE || process.env.CLOUD_RUN_JOB),
    envHasDatabaseUrl: Boolean(process.env.DATABASE_URL?.trim()),
    hasPython3,
    hasFfmpeg,
    hasFfprobe,
    hasYtDlpBin,
    hasObscuraBin,
    storageWritable: checkDirWritable(storageRoot),
    tmpWritable: checkDirWritable("/tmp"),
    browsEngine: hasPython3 ? "python-hybrid" : "node-native",
  };
}
