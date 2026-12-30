/**
 * Obscura integration — lightweight Rust headless browser with V8 + stealth TLS
 * (https://github.com/h4ckf0r0day/obscura, Apache-2.0).
 *
 * Security invariants:
 * - Always invoked via execFile (argument array, zero shell interpolation).
 * - Only accepts http(s) URLs validated by validateHttpUrl().
 * - Never passes --allow-private-network (keeps Obscura's built-in SSRF guard active).
 */
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";

const execFileAsync = promisify(execFile);

export type ObscuraDumpMode = "markdown" | "text" | "html" | "links";

export interface ObscuraStatus {
  available: boolean;
  binPath?: string;
  workerPath?: string;
  workerAvailable: boolean;
  version?: string;
}

export interface ObscuraFetchResult {
  ok: boolean;
  url: string;
  content?: string;
  error?: string;
  durationMs: number;
}

export interface ObscuraCaptureResult {
  ok: boolean;
  engine: "obscura";
  url: string;
  finalUrl?: string;
  title?: string;
  text?: string;
  error?: string;
  durationMs: number;
}

const DEFAULT_TIMEOUT_SEC = 30;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

export function resolveObscuraBin(): string | null {
  const candidates = [
    path.join(process.cwd(), "bin", "obscura"),
    "/app/applet/bin/obscura",
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        fs.accessSync(c, fs.constants.X_OK);
        return c;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

export function resolveObscuraWorkerBin(): string | null {
  const bin = resolveObscuraBin();
  if (!bin) return null;
  const worker = path.join(path.dirname(bin), "obscura-worker");
  try {
    if (fs.existsSync(worker)) {
      fs.accessSync(worker, fs.constants.X_OK);
      return worker;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Pure URL validator for unit testing and SSRF hygiene. */
export function validateHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (!host) return null;
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host === "169.254.169.254" ||
      host.endsWith(".local")
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Extract a clean page title from markdown or plain text output. */
export function extractTitleFromContent(content: string, fallbackUrl: string): string {
  const mdHeading = content.match(/^#\s+(.+)$/m);
  if (mdHeading?.[1]) {
    const clean = mdHeading[1].replace(/\s+/g, " ").trim();
    if (clean.length >= 3) return clean.slice(0, 200);
  }
  const htmlTitle = content.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (htmlTitle?.[1]) {
    const clean = htmlTitle[1].replace(/\s+/g, " ").trim();
    if (clean.length >= 3) return clean.slice(0, 200);
  }
  const firstLine = content
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length >= 8 && l.length <= 140 && !/^https?:\/\//i.test(l));
  if (firstLine) return firstLine.slice(0, 200);
  try {
    return new URL(fallbackUrl).hostname.replace(/^www\./, "");
  } catch {
    return fallbackUrl.slice(0, 80);
  }
}

/** Parse a JSON value from obscura --eval stdout (which may contain minor whitespace/logs). */
export function parseObscuraEvalJson<T = unknown>(raw: string): T | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    const arrMatch = text.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        return JSON.parse(arrMatch[0]) as T;
      } catch {
        /* ignore */
      }
    }
    const objMatch = text.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]) as T;
      } catch {
        /* ignore */
      }
    }
  }
  return null;
}

export async function obscuraStatus(): Promise<ObscuraStatus> {
  const binPath = resolveObscuraBin();
  const workerPath = resolveObscuraWorkerBin();
  if (!binPath) {
    return { available: false, workerAvailable: false };
  }
  let version: string | undefined;
  try {
    const { stdout } = await execFileAsync(binPath, ["--version"], { timeout: 10000 });
    const match = stdout.trim().match(/obscura\s+([^\s]+)/i);
    version = match?.[1] ?? stdout.trim().split("\n").pop();
  } catch {
    /* ignore */
  }
  return {
    available: true,
    binPath,
    workerPath: workerPath ?? undefined,
    workerAvailable: Boolean(workerPath),
    version,
  };
}

export async function obscuraFetchText(
  url: string,
  opts: {
    dump?: ObscuraDumpMode;
    waitSec?: number;
    timeoutSec?: number;
    stealth?: boolean;
  } = {}
): Promise<ObscuraFetchResult> {
  const started = Date.now();
  const safeUrl = validateHttpUrl(url);
  if (!safeUrl) {
    return { ok: false, url, error: "invalid or disallowed URL", durationMs: Date.now() - started };
  }
  const bin = resolveObscuraBin();
  if (!bin) {
    return { ok: false, url: safeUrl, error: "obscura binary not found", durationMs: Date.now() - started };
  }
  const timeoutSec = Math.min(Math.max(Math.round(opts.timeoutSec ?? DEFAULT_TIMEOUT_SEC), 5), 120);
  const dump = opts.dump ?? "markdown";
  const args = ["fetch", safeUrl, "--dump", dump, "--timeout", String(timeoutSec)];
  if (opts.stealth !== false) args.push("--stealth");
  if (typeof opts.waitSec === "number" && opts.waitSec > 0) {
    args.push("--wait", String(Math.min(opts.waitSec, 15)));
  }

  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout: (timeoutSec + 10) * 1000,
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    const content = stdout.trim();
    if (!content) {
      return { ok: false, url: safeUrl, error: "obscura returned empty output", durationMs: Date.now() - started };
    }
    return { ok: true, url: safeUrl, content, durationMs: Date.now() - started };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, url: safeUrl, error: msg.slice(0, 300), durationMs: Date.now() - started };
  }
}

export async function obscuraEval<T = unknown>(
  url: string,
  jsExpr: string,
  opts: { waitSec?: number; timeoutSec?: number; stealth?: boolean } = {}
): Promise<{ ok: boolean; value: T | null; raw?: string; error?: string; durationMs: number }> {
  const started = Date.now();
  const safeUrl = validateHttpUrl(url);
  if (!safeUrl) {
    return { ok: false, value: null, error: "invalid or disallowed URL", durationMs: Date.now() - started };
  }
  const bin = resolveObscuraBin();
  if (!bin) {
    return { ok: false, value: null, error: "obscura binary not found", durationMs: Date.now() - started };
  }
  const timeoutSec = Math.min(Math.max(Math.round(opts.timeoutSec ?? DEFAULT_TIMEOUT_SEC), 5), 120);
  const args = ["fetch", safeUrl, "--eval", jsExpr, "--timeout", String(timeoutSec)];
  if (opts.stealth !== false) args.push("--stealth");
  if (typeof opts.waitSec === "number" && opts.waitSec > 0) {
    args.push("--wait", String(Math.min(opts.waitSec, 15)));
  }

  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout: (timeoutSec + 10) * 1000,
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    const raw = stdout.trim();
    return {
      ok: raw.length > 0,
      value: parseObscuraEvalJson<T>(raw),
      raw,
      durationMs: Date.now() - started,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, value: null, error: msg.slice(0, 300), durationMs: Date.now() - started };
  }
}

/**
 * Capture readable article content from a web page using Obscura's V8 + stealth engine.
 */
export async function obscuraCapturePage(
  url: string,
  opts: { settleMs?: number; timeoutMs?: number; stealth?: boolean } = {}
): Promise<ObscuraCaptureResult> {
  const started = Date.now();
  const timeoutSec = Math.min(Math.max(Math.round((opts.timeoutMs ?? 35000) / 1000), 10), 90);
  const waitSec = opts.settleMs ? Math.min(Math.max(Math.round(opts.settleMs / 1000), 1), 8) : undefined;

  let res = await obscuraFetchText(url, {
    dump: "markdown",
    timeoutSec,
    waitSec,
    stealth: opts.stealth !== false,
  });

  if (!res.ok || !res.content || res.content.length < 200) {
    const textRes = await obscuraFetchText(url, {
      dump: "text",
      timeoutSec,
      waitSec,
      stealth: opts.stealth !== false,
    });
    if (textRes.ok && (textRes.content?.length ?? 0) > (res.content?.length ?? 0)) {
      res = textRes;
    }
  }

  if (!res.ok || !res.content) {
    return {
      ok: false,
      engine: "obscura",
      url,
      error: res.error || "obscura capture failed",
      durationMs: Date.now() - started,
    };
  }

  const text = res.content.trim();
  const title = extractTitleFromContent(text, res.url);
  return {
    ok: text.length > 200,
    engine: "obscura",
    url,
    finalUrl: res.url,
    title,
    text,
    durationMs: Date.now() - started,
    ...(text.length <= 200 ? { error: `page too thin (${text.length} chars)` } : {}),
  };
}
