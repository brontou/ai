import { GoogleGenAI } from "@google/genai";

/**
 * Shared server-side Gemini client using the @google/genai Interactions API.
 * Always runs server-side using process.env.GEMINI_API_KEY.
 */
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const ALLOWED_MODELS = new Set([
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-4-argon",
  "gemini-4-carbon",
]);

function isRateLimitError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err ?? "");
  return /429|rate limit|quota|resource_exhausted/i.test(msg);
}

async function createWithFallback<T>(
  model: string,
  createFn: (resolvedModel: string) => Promise<T>
): Promise<T> {
  const primary = resolveGeminiModel(model);
  try {
    return await createFn(primary);
  } catch (err) {
    if (primary !== FALLBACK_MODEL && isRateLimitError(err)) {
      console.warn(`[gemini] ${primary} rate-limited — falling back to ${FALLBACK_MODEL}`);
      return await createFn(FALLBACK_MODEL);
    }
    throw err;
  }
}

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured in the server environment.");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return cachedClient;
}

/**
 * Maps legacy GLM model IDs (or empty/unknown values) to a valid Gemini model ID.
 */
export function resolveGeminiModel(requested?: string | null): string {
  const m = (requested ?? "").trim();
  if (ALLOWED_MODELS.has(m)) return m;
  return DEFAULT_MODEL;
}

export async function geminiGenerateText(opts: {
  prompt: string;
  systemInstruction?: string;
  model?: string;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
}): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await createWithFallback(opts.model ?? DEFAULT_MODEL, (m) =>
    ai.interactions.create({
      model: m,
      input: opts.prompt,
      ...(opts.systemInstruction ? { system_instruction: opts.systemInstruction } : {}),
      ...(opts.thinkingLevel ? { generation_config: { thinking_level: opts.thinkingLevel } } : {}),
      store: false,
    })
  );
  return (interaction.output_text ?? "").trim();
}

export async function geminiGenerateJson<T>(opts: {
  prompt: string;
  systemInstruction?: string;
  schema?: Record<string, unknown>;
  model?: string;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
}): Promise<T | null> {
  const ai = getGeminiClient();
  const interaction = await createWithFallback(opts.model ?? DEFAULT_MODEL, (m) =>
    ai.interactions.create({
      model: m,
      input: opts.prompt,
      ...(opts.systemInstruction ? { system_instruction: opts.systemInstruction } : {}),
      ...(opts.thinkingLevel ? { generation_config: { thinking_level: opts.thinkingLevel } } : {}),
      response_format: {
        type: "text",
        mime_type: "application/json",
        ...(opts.schema ? { schema: opts.schema } : {}),
      },
      store: false,
    })
  );
  const raw = (interaction.output_text ?? "").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(raw.slice(start, end + 1)) as T;
    }
    return null;
  }
}

export async function geminiAnalyzeImagesJson<T>(opts: {
  prompt: string;
  images: Array<{ dataBase64: string; mimeType?: string }>;
  systemInstruction?: string;
  schema?: Record<string, unknown>;
  model?: string;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
}): Promise<T | null> {
  const ai = getGeminiClient();
  const input: Array<
    | { type: "image"; mime_type: string; data: string }
    | { type: "text"; text: string }
  > = [
    ...opts.images.map((img) => ({
      type: "image" as const,
      mime_type: img.mimeType ?? "image/jpeg",
      data: img.dataBase64,
    })),
    { type: "text" as const, text: opts.prompt },
  ];
  const interaction = await createWithFallback(opts.model ?? DEFAULT_MODEL, (m) =>
    ai.interactions.create({
      model: m,
      input,
      ...(opts.systemInstruction ? { system_instruction: opts.systemInstruction } : {}),
      ...(opts.thinkingLevel ? { generation_config: { thinking_level: opts.thinkingLevel } } : {}),
      response_format: {
        type: "text",
        mime_type: "application/json",
        ...(opts.schema ? { schema: opts.schema } : {}),
      },
      store: false,
    })
  );
  const raw = (interaction.output_text ?? "").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(raw.slice(start, end + 1)) as T;
    }
    return null;
  }
}

export interface SearchHit {
  url: string;
  name: string;
  snippet: string;
  host_name: string;
}

/**
 * Web search via Gemini Google Search grounding. Extracts cited URLs from
 * model_output annotations.
 */
export async function geminiWebSearch(query: string, maxResults = 8): Promise<SearchHit[]> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    input: `Find up to ${maxResults} high-quality articles and guides about: ${query}. Briefly summarize each source.`,
    tools: [{ type: "google_search" }],
    store: false,
  });

  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  const steps = (interaction.steps ?? []) as Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string; source?: string }>;
    }>;
  }>;

  for (const step of steps) {
    if (step.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (const block of step.content) {
      if (block.type !== "text" || !Array.isArray(block.annotations)) continue;
      for (const ann of block.annotations) {
        if (ann.type === "url_citation" && ann.url && !seen.has(ann.url)) {
          seen.add(ann.url);
          let host = "";
          try {
            host = new URL(ann.url).hostname.replace(/^www\./, "");
          } catch {
            host = "";
          }
          hits.push({
            url: ann.url,
            name: ann.title || ann.source || host || ann.url,
            snippet: "",
            host_name: host,
          });
          if (hits.length >= maxResults) return hits;
        }
      }
    }
  }
  return hits;
}
