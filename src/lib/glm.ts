import fs from "fs";
import type { StudioSettings } from "./settings";
import { buildLessonsPromptBlock, parseDurationFromContext } from "./lessons";
import {
  getGeminiClient,
  resolveGeminiModel,
  geminiAnalyzeImagesJson,
  geminiGenerateJson,
} from "./gemini";
import { db } from "./db";
import { getSettings, saveSettings } from "./settings";
import { getKillStatus, killAllBackground } from "./kill";
import { sysStats } from "./term";

/**
 * Gemini AI engine (drop-in replacement for legacy GLM adapter).
 * All exported signatures remain compatible with existing studio pipelines
 * (main, hunter, romance, tips, wild, learning, telegram bot, and terminal).
 */

export interface FrameEvaluation {
  index: number;
  score: number; // 0-100
  reason: string;
}

export interface ClipMetadata {
  title: string;
  description: string;
  hashtags: string[];
}

export function parseJsonBlock<T>(raw: string): T | null {
  if (!raw) return null;
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

export interface GameDetection {
  isGta: boolean;
  game: string;
}

const EVAL_SCHEMA = {
  type: "object",
  properties: {
    evaluations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          index: { type: "integer" },
          score: { type: "integer" },
          reason: { type: "string" },
        },
        required: ["index", "score", "reason"],
      },
    },
  },
  required: ["evaluations"],
};

const METADATA_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    description: { type: "string" },
    hashtags: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["title", "description", "hashtags"],
};

const GAME_SCHEMA = {
  type: "object",
  properties: {
    game: { type: "string" },
    is_gta: { type: "boolean" },
  },
  required: ["game", "is_gta"],
};

function sanitizeEvaluations(parsed: { evaluations?: FrameEvaluation[] } | null): FrameEvaluation[] | null {
  if (!parsed?.evaluations?.length) return null;
  return parsed.evaluations
    .filter((e) => typeof e.index === "number" && typeof e.score === "number")
    .map((e) => ({
      index: e.index,
      score: Math.max(0, Math.min(100, Math.round(e.score))),
      reason: String(e.reason ?? "").slice(0, 300),
    }));
}

function sanitizeMetadata(parsed: Partial<ClipMetadata> | null, fallbackTags: string[]): ClipMetadata | null {
  if (!parsed?.title) return null;
  return {
    title: String(parsed.title).slice(0, 100),
    description: String(parsed.description ?? "").slice(0, 500),
    hashtags: Array.isArray(parsed.hashtags) && parsed.hashtags.length
      ? parsed.hashtags.slice(0, 8).map((h) => String(h))
      : fallbackTags,
  };
}

/**
 * Hard visual gate: identify the game in a frame (fail-CLOSED on errors).
 */
export async function detectGameInFrames(
  framePaths: string[],
  settings: StudioSettings
): Promise<GameDetection> {
  const existing = framePaths.filter((p) => fs.existsSync(p));
  if (existing.length === 0) return { isGta: false, game: "no-frame" };
  try {
    const images = existing.map((p) => ({
      dataBase64: fs.readFileSync(p).toString("base64"),
      mimeType: "image/jpeg",
    }));
    const parsed = await geminiAnalyzeImagesJson<{ game?: string; is_gta?: boolean }>({
      model: settings.glmVisionModel,
      systemInstruction: "You are a strict game classifier. Return valid JSON only.",
      prompt:
        `Which game is shown across these ${images.length} screenshot(s) from the same video clip? ` +
        "Set is_gta=true ONLY if it is gameplay from the Grand Theft Auto series (GTA VI / GTA 6, GTA V, GTA Online, GTA RP). " +
        "Important GTA VI cues include: Leonida license plates, Vice City / Mariana County highway signs, Rockstar fictional vehicle brands (Imponte, Bravado, Declasse, Benefactor, etc.), GTA-style rectangular minimap with cyan GPS route and pink health bar / cash HUD. Do NOT misclassify GTA VI driving shots as The Crew 2 or Forza. " +
        'Games like Counter-Strike/CS2, Valorant, Fortnite, Call of Duty, Rust, PUBG, FIFA, Minecraft => is_gta=false. Menus/facecam-only/desktop screens => game:"unknown", is_gta=false.',
      images,
      schema: GAME_SCHEMA,
      thinkingLevel: "minimal",
    });
    if (parsed && typeof parsed.is_gta === "boolean") {
      return { isGta: parsed.is_gta, game: String(parsed.game ?? "unknown").slice(0, 40) };
    }
    return { isGta: false, game: "unparsable-answer" };
  } catch (err) {
    console.warn("[gemini] game detection unavailable:", (err as Error).message);
    return { isGta: false, game: "detection-error" };
  }
}

export async function detectGameInFrame(
  framePath: string,
  settings: StudioSettings
): Promise<GameDetection> {
  return detectGameInFrames([framePath], settings);
}

const EVAL_SYSTEM_PROMPT = `You are a highlight-detection engine for GTA 6 gameplay clips destined for YouTube Shorts.
You are shown a SMALL SAMPLE of frames extracted from candidate moments (never the full video).
Rate the entertainment value of each candidate from 0 to 100, considering action intensity, visual chaos,
crashes, chases, funny/absurd moments and scene variety. Use the 0-based image order as index.`;

export async function evaluateFrames(
  frames: { index: number; framePath: string }[],
  settings: StudioSettings
): Promise<FrameEvaluation[] | null> {
  if (!settings.aiEnabled || frames.length === 0) return null;
  try {
    const images = frames.map((f) => ({
      dataBase64: fs.readFileSync(f.framePath).toString("base64"),
      mimeType: "image/jpeg",
    }));
    const indexList = frames.map((f) => f.index).join(", ");
    const parsed = await geminiAnalyzeImagesJson<{ evaluations: FrameEvaluation[] }>({
      model: settings.glmVisionModel,
      systemInstruction: EVAL_SYSTEM_PROMPT,
      prompt: `Rate these ${frames.length} gameplay frames (candidate indices: [${indexList}]) for YouTube Shorts entertainment value, 0-100 each.`,
      images,
      schema: EVAL_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeEvaluations(parsed);
  } catch (err) {
    console.warn("[gemini] vision evaluation unavailable, falling back to heuristics:", (err as Error).message);
    return null;
  }
}

const METADATA_SYSTEM_PROMPT = `أنت تكتب العناوين والأوصاف لفيديوهات YouTube Shorts من لقطات GTA 6.
اكتب بالعربية الفصحى الجذابة (hype) — لا تستعمل اللهجات أو الدارجة أبداً. العنوان: بالعربية الفصحى ثم " | " ثم جملة إنجليزية قصيرة. الوصف بالعربية الفصحى وينتهي بسؤال أو دعوة تفاعل خفيفة (CTA).
أجب بصيغة JSON فقط:
{"title":"فصحى + | + جملة إنجليزية، حد أقصى 100 حرف، جذاب","description":"بالعربية الفصحى، حد أقصى 500 حرف","hashtags":["#Shorts","#GTA6","..."]}
الهاشتاغات: 3-5 مركّزة فقط (أضف دائماً #Shorts و #GTA6 مع 1-3 وسوم عالية الصلة مثل #GTAVI أو #جيمنج أو #العاب_فيديو بلا حشو).
من أهم القواعد: الهوك في أول 3 كلمات، رقم أو اسم حقيقي بدل صفات غامضة، وفجوة فضول تمنع التمرير.`;

export async function generateMetadata(
  clipContext: string,
  settings: StudioSettings,
  durationSec?: number
): Promise<ClipMetadata | null> {
  if (!settings.aiEnabled) return null;
  try {
    const inferredDur = durationSec ?? parseDurationFromContext(clipContext);
    const lessonsBlock = buildLessonsPromptBlock({ durationSec: inferredDur });
    const parsed = await geminiGenerateJson<Partial<ClipMetadata>>({
      model: settings.glmTextModel,
      systemInstruction: METADATA_SYSTEM_PROMPT + lessonsBlock,
      prompt: clipContext,
      schema: METADATA_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeMetadata(parsed, ["#Shorts", "#GTA6", "#GTAVI", "#جيمنج"]);
  } catch (err) {
    console.warn("[gemini] metadata generation unavailable:", (err as Error).message);
    return null;
  }
}

export const FALLBACK_METADATA: ClipMetadata = {
  title: "لحظة مجنونة من GTA 6 🔥",
  description: "أفضل لحظة مكتشفة أوتوماتيكياً من لقطات GTA 6 — كليب من GTA 6 Vibes AI Studio.",
  hashtags: ["#GTA6", "#GTAVI", "#Shorts", "#GamingClips", "#Gameplay"],
};

/* ── Studio Control Tools for Gemini Assistant ────────────────────────────── */

const SAFE_SETTING_KEYS = new Set([
  "aiEnabled",
  "hunterEnabled",
  "hunterAutoPublish",
  "hunterIntervalMin",
  "hunterMaxShorts",
  "hunterAudience",
  "romanceEnabled",
  "wildAutoPublish",
  "ytAutoPublish",
  "clipMinDuration",
  "clipMaxDuration",
  "maxClips",
  "quality",
  "subtitlesEnabled",
  "watermarkText",
]);

const STUDIO_TOOLS = [
  {
    type: "function" as const,
    name: "get_studio_status",
    description: "Get live studio stats: video/clip counts, running jobs, system CPU/RAM/disk, and current automation toggles.",
    parameters: { type: "object", properties: {} },
  },
  {
    type: "function" as const,
    name: "list_top_clips",
    description: "List the highest-scored clips in the studio database with status and title.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "integer", description: "How many clips to return (1-15)." },
        status: { type: "string", description: "Optional filter: approved, pending, or rejected." },
      },
    },
  },
  {
    type: "function" as const,
    name: "update_studio_setting",
    description: "Update a safe non-secret studio setting or toggle (e.g. hunterEnabled, romanceEnabled, aiEnabled, ytAutoPublish, maxClips, quality, watermarkText).",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "Setting key to update." },
        value: { type: "string", description: "New value encoded as string (e.g. 'true', 'false', '10', 'high')." },
      },
      required: ["key", "value"],
    },
  },
  {
    type: "function" as const,
    name: "trigger_hunt_now",
    description: "Start an Auto-Hunter cycle immediately if none is currently running.",
    parameters: { type: "object", properties: {} },
  },
  {
    type: "function" as const,
    name: "boost_all_clips",
    description: "Run metadata Boost on all pending/approved unpublished clips.",
    parameters: { type: "object", properties: {} },
  },
  {
    type: "function" as const,
    name: "stop_all_background",
    description: "Emergency stop: kill running background processes, jobs, and active hunt runs.",
    parameters: { type: "object", properties: {} },
  },
];

async function executeStudioTool(name: string, rawArgs: unknown): Promise<Record<string, unknown>> {
  const args = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Record<string, unknown>;
  switch (name) {
    case "get_studio_status": {
      const [stats, settings, kill, clipGroups, videoCount] = await Promise.all([
        sysStats(),
        getSettings(),
        getKillStatus(),
        db.clip.groupBy({ by: ["status"], _count: { _all: true } }),
        db.video.count(),
      ]);
      return {
        cpuPercent: stats.cpuPercent,
        ramPercent: stats.memPercent,
        diskPercent: stats.disk.percent,
        diskFreeGb: stats.disk.freeGb,
        videoCount,
        clipsByStatus: Object.fromEntries(clipGroups.map((g) => [g.status, g._count._all])),
        runningJobs: kill.runningJobs.length,
        runningProcesses: stats.processes.length,
        hunterRunning: Boolean(kill.runningHunt),
        toggles: {
          aiEnabled: settings.aiEnabled,
          hunterEnabled: settings.hunterEnabled,
          hunterAutoPublish: settings.hunterAutoPublish,
          romanceEnabled: settings.romanceEnabled,
          tgStorageEnabled: settings.tgStorageEnabled,
          ytAutoPublish: settings.ytAutoPublish,
          wildAutoPublish: settings.wildAutoPublish,
          quality: settings.quality,
        },
      };
    }
    case "list_top_clips": {
      const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 15);
      const status = typeof args.status === "string" && ["approved", "pending", "rejected"].includes(args.status)
        ? args.status
        : undefined;
      const rows = await db.clip.findMany({
        where: status ? { status } : undefined,
        orderBy: { score: "desc" },
        take: limit,
        select: { id: true, title: true, score: true, status: true, youtubeId: true, audience: true },
      });
      return { clips: rows };
    }
    case "update_studio_setting": {
      const key = String(args.key ?? "");
      if (!SAFE_SETTING_KEYS.has(key)) {
        return { ok: false, error: `Setting '${key}' is not editable via AI commands.` };
      }
      const rawVal = String(args.value ?? "");
      let parsed: unknown = rawVal;
      if (rawVal === "true") parsed = true;
      else if (rawVal === "false") parsed = false;
      else if (["hunterIntervalMin", "hunterMaxShorts", "clipMinDuration", "clipMaxDuration", "maxClips"].includes(key)) {
        const n = Number(rawVal);
        if (!Number.isFinite(n)) return { ok: false, error: `Invalid numeric value for ${key}` };
        parsed = n;
      }
      await saveSettings({ [key]: parsed } as Partial<StudioSettings>);
      return { ok: true, key, value: parsed };
    }
    case "trigger_hunt_now": {
      const busy = await db.huntRun.findFirst({ where: { status: { in: ["running", "processing"] } } });
      if (busy) return { ok: false, error: "A hunt cycle is already running." };
      const { runHuntCycle } = await import("./hunter");
      const settings = await getSettings();
      void runHuntCycle(settings);
      return { ok: true, message: "Hunt cycle started in the background." };
    }
    case "boost_all_clips": {
      const { boostClip } = await import("./boost");
      const clips = await db.clip.findMany({
        where: { status: { in: ["pending", "approved"] }, youtubeId: null },
        select: { id: true },
      });
      let ok = 0;
      for (const c of clips) {
        try {
          await boostClip(c.id, { force: false });
          ok++;
        } catch { /* skip single failure */ }
      }
      return { ok: true, boosted: ok, total: clips.length };
    }
    case "stop_all_background": {
      const report = await killAllBackground();
      return {
        ok: true,
        killedProcesses: report.killedProcesses.length,
        killedJobs: report.killedJobs.length,
        killedVideos: report.killedVideos.length,
        killedHuntRuns: report.killedHuntRuns.length,
      };
    }
    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

/**
 * Full-control Studio AI assistant powered by Gemini Interactions API + tool calling.
 * Used by BOTH the Telegram control bot and the Studio Terminal (/ai or free text).
 */
export async function glmChat(
  prompt: string,
  settings: StudioSettings
): Promise<string | null> {
  if (!settings.aiEnabled) return null;
  const ai = getGeminiClient();
  const model = resolveGeminiModel(settings.glmTextModel);
  const systemInstruction =
    "أنت العقل المتحكم الكامل داخل استوديو GTA 6 Vibes AI Studio. تجيب بالعربية الفصحى أو الدارجة المغربية حسب لغة المستخدم بإيجاز واضح. لديك أدوات فعلية لقراءة حالة الاستوديو، عرض أفضل الكليبات، تعديل الإعدادات الآمنة، تشغيل القنّاص، عمل Boost، أو إيقاف العمليات الخلفية. استعمل الأدوات مباشرة عندما يطلب المستخدم فحص الحالة أو تنفيذ إجراء داخل الاستوديو.";

  const history: Array<Record<string, unknown>> = [
    { type: "user_input", content: [{ type: "text", text: prompt.slice(0, 4000) }] },
  ];

  let latestText = "";
  for (let round = 0; round < 3; round++) {
    const interaction = await ai.interactions.create({
      model,
      input: history as never,
      system_instruction: systemInstruction,
      tools: STUDIO_TOOLS,
      store: false,
    });
    if (interaction.output_text?.trim()) latestText = interaction.output_text.trim();
    const calls = (interaction.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: "function_call" }> => step.type === "function_call"
    );
    if (calls.length === 0) {
      return latestText || null;
    }
    const resultSteps = await Promise.all(
      calls.map(async (call) => {
        let output: Record<string, unknown>;
        try {
          output = await executeStudioTool(call.name, call.arguments);
        } catch (err) {
          output = { ok: false, error: (err as Error).message };
        }
        return {
          type: "function_result" as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(output),
        };
      })
    );
    history.push(...((interaction.steps ?? []) as Array<Record<string, unknown>>), ...resultSteps);
  }
  return latestText || null;
}

/* ── 💗 GTA VI ROMANCE module — romantic-moment detection ─────────────── */

const ROMANCE_EVAL_SYSTEM_PROMPT = `You are a romantic-scene detector for GTA 6 gameplay clips destined for a dedicated "GTA VI Romance" YouTube Shorts channel.
You are shown a SMALL SAMPLE of frames extracted from candidate moments (never the full video).
Rate how romantic / love-focused each moment is from 0 to 100: kisses, hugs, holding hands, flirting, dates, slow dancing, weddings, love story cutscenes, tender conversations, romantic sunsets, couples.
Moments that are pure action/shooting/racing with no romance must score 0-25.`;

export async function evaluateRomanceFrames(
  frames: { index: number; framePath: string }[],
  settings: StudioSettings
): Promise<FrameEvaluation[] | null> {
  if (!settings.aiEnabled || frames.length === 0) return null;
  try {
    const images = frames.map((f) => ({
      dataBase64: fs.readFileSync(f.framePath).toString("base64"),
      mimeType: "image/jpeg",
    }));
    const indexList = frames.map((f) => f.index).join(", ");
    const parsed = await geminiAnalyzeImagesJson<{ evaluations: FrameEvaluation[] }>({
      model: settings.glmVisionModel,
      systemInstruction: ROMANCE_EVAL_SYSTEM_PROMPT,
      prompt: `Rate these ${frames.length} GTA 6 frames (indices: [${indexList}]) for ROMANCE value (love/kiss/date/couple moments), 0-100 each.`,
      images,
      schema: EVAL_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeEvaluations(parsed);
  } catch (err) {
    console.warn("[gemini] romance evaluation unavailable:", (err as Error).message);
    return null;
  }
}

const ROMANCE_METADATA_SYSTEM_PROMPT = `أنت كاتب العناوين والأوصاف لقناة "GTA VI Romance" — قناة متخصصة في اللقطات الرومانسية وقصص الحب في GTA 6.
اكتب كل شيء بالعربية الفصحى الرومانسية الجذابة (بلا دارجة) — العنوان بالفصحى ثم " | " ثم جملة إنجليزية قصيرة، والوصف بالفصحى.
أجب بصيغة JSON فقط:
{"title":"فصحى + | + جملة إنجليزية، حد أقصى 100 حرف، رومانسي","description":"بالعربية الفصحى، حد أقصى 500 حرف","hashtags":["#GTARomance","..."]}
الهاشتاغات: 5-8، يجب دائماً إضافة #GTARomance و #GTAVI، ومواضيعية مثل #Shorts #LoveStory #رومانسية #حب.`;

export async function generateRomanceMetadata(
  clipContext: string,
  settings: StudioSettings
): Promise<ClipMetadata | null> {
  if (!settings.aiEnabled) return null;
  try {
    const lessonsBlock = buildLessonsPromptBlock();
    const parsed = await geminiGenerateJson<Partial<ClipMetadata>>({
      model: settings.glmTextModel,
      systemInstruction: ROMANCE_METADATA_SYSTEM_PROMPT + lessonsBlock,
      prompt: clipContext,
      schema: METADATA_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeMetadata(parsed, ["#GTARomance", "#GTAVI", "#Shorts", "#LoveStory"]);
  } catch (err) {
    console.warn("[gemini] romance metadata unavailable:", (err as Error).message);
    return null;
  }
}

export const FALLBACK_ROMANCE_METADATA: ClipMetadata = {
  title: "لحظة رومانسية لا تُنسى في GTA 6 💗",
  description: "لحظة حب وحنين من قصص GTA 6 الرومانسية — من قناة GTA VI Romance.",
  hashtags: ["#GTARomance", "#GTAVI", "#Shorts", "#LoveStory", "#رومانسية"],
};

/* ── GTA VI TIPS: comparison / glitch / mission / wow-content evaluation ── */

export async function evaluateTipsFrames(
  frames: { index: number; framePath: string }[],
  settings: StudioSettings
): Promise<FrameEvaluation[] | null> {
  if (!settings.aiEnabled || frames.length === 0) return null;
  try {
    const images = frames.map((f) => ({
      dataBase64: fs.readFileSync(f.framePath).toString("base64"),
      mimeType: "image/jpeg",
    }));
    const indexList = frames.map((f) => f.index).join(", ");
    const parsed = await geminiAnalyzeImagesJson<{ evaluations: FrameEvaluation[] }>({
      model: settings.glmVisionModel,
      systemInstruction: "أنت خبير GTA يقيّم قيمة المحتوى التعليمي والترفيهي للشورتس.",
      prompt: `Rate these ${frames.length} GTA 6 frames (indices: [${indexList}]) for TIPS/TUTORIAL value, 0-100 each. High = comparison, glitch/bug, or mission/walkthrough moment. Low = menus, loading screens, static shots.`,
      images,
      schema: EVAL_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeEvaluations(parsed);
  } catch (err) {
    console.warn("[gemini] tips evaluation unavailable:", (err as Error).message);
    return null;
  }
}

const TIPS_METADATA_SYSTEM_PROMPT = `أنت كاتب العناوين والأوصاف لقناة "GTA VI TIPS" — قناة تعليمية-ترفيهية عن GTA 6.
المحتوى: الفروقات بين GTA 6 و GTA 5، الكليتشات والباغات، شروحات المهام، الأسرار والأماكن.
اكتب بالعربية الفصحى الواضحة فقط (بلا دارجة). العنوان بالفصحى ثم " | " ثم جملة إنجليزية قصيرة، والوصف بالفصحى.
أجب بصيغة JSON فقط:
{"title":"فصحى + | + جملة إنجليزية، حد أقصى 60 حرف، فيه رقم أو فائدة","description":"بالعربية الفصحى، حد أقصى 500 حرف","hashtags":["#GTATips","..."]}
الهاشتاغات: 5-8، يجب دائماً إضافة #GTATips و #GTAVI.`;

export async function generateTipsMetadata(
  clipContext: string,
  settings: StudioSettings
): Promise<ClipMetadata | null> {
  if (!settings.aiEnabled) return null;
  try {
    const parsed = await geminiGenerateJson<Partial<ClipMetadata>>({
      model: settings.glmTextModel,
      systemInstruction: TIPS_METADATA_SYSTEM_PROMPT,
      prompt: clipContext,
      schema: METADATA_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeMetadata(parsed, ["#GTATips", "#GTAVI", "#Shorts", "#كليتش"]);
  } catch (err) {
    console.warn("[gemini] tips metadata unavailable:", (err as Error).message);
    return null;
  }
}

export const FALLBACK_TIPS_METADATA: ClipMetadata = {
  title: "كيف تسجل رقماً قياسياً في GTA 6؟ | Record Setting Tips",
  description: "لحظة تعليمية من GTA 6 — فروقات، كليتشات وشروحات المهام — من قناة GTA VI TIPS.",
  hashtags: ["#GTATips", "#GTAVI", "#Shorts", "#GTAVSGTAV", "#كليتش"],
};

/* ── GTA 6 WILD: crazy / epic / funny moments evaluation (channel #4) ── */

export async function evaluateWildFrames(
  frames: { index: number; framePath: string }[],
  settings: StudioSettings
): Promise<FrameEvaluation[] | null> {
  if (!settings.aiEnabled || frames.length === 0) return null;
  try {
    const images = frames.map((f) => ({
      dataBase64: fs.readFileSync(f.framePath).toString("base64"),
      mimeType: "image/jpeg",
    }));
    const indexList = frames.map((f) => f.index).join(", ");
    const parsed = await geminiAnalyzeImagesJson<{ evaluations: FrameEvaluation[] }>({
      model: settings.glmVisionModel,
      systemInstruction: "أنت خبير محتوى فيرال يقيّم قيمة اللحظات المجنونة والمضحكة في الشورتس.",
      prompt: `Rate these ${frames.length} GTA 6 frames (indices: [${indexList}]) for WILD/ENTERTAINMENT value, 0-100 each. High = police chase, explosion, stunt jump, funny physics fail, car crash, glitch chaos. Low = menus, maps, loading screens, calm walking.`,
      images,
      schema: EVAL_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeEvaluations(parsed);
  } catch (err) {
    console.warn("[gemini] wild evaluation unavailable:", (err as Error).message);
    return null;
  }
}

const WILD_METADATA_SYSTEM_PROMPT = `أنت كاتب العناوين والأوصاف لقناة متخصصة في GTA VI فقط (Shorts viral).
المحتوى: اللحظات المضحكة والمجنونة من GTA 6 وGTA Online وGTA RP — فشل مضحك، مهارات خيالية، مطاردات شرطة، لحظات WTF.
كل عنوان ووصف يجب أن يذكر GTA أو السياق (RP، Online، Vice City، Leonida).
اكتب بالعربية الفصحى الجذابة (بلا دارجة إطلاقاً) — العنوان بالفصحى ثم " | " ثم جملة إنجليزية قصيرة.
أجب بصيغة JSON فقط:
{"title":"فصحى + | + جملة إنجليزية، حد أقصى 60 حرف، هوك فضولي","description":"بالعربية الفصحى، حد أقصى 500 حرف","hashtags":["#Shorts","#GTA6","..."]}`;

export async function generateWildMetadata(
  clipContext: string,
  settings: StudioSettings
): Promise<ClipMetadata | null> {
  if (!settings.aiEnabled) return null;
  try {
    const parsed = await geminiGenerateJson<Partial<ClipMetadata>>({
      model: settings.glmTextModel,
      systemInstruction: WILD_METADATA_SYSTEM_PROMPT,
      prompt: clipContext,
      schema: METADATA_SCHEMA,
      thinkingLevel: "low",
    });
    return sanitizeMetadata(parsed, ["#Shorts", "#GTA6", "#GTAVI", "#GTA6Fails", "#GTA6Clips"]);
  } catch (err) {
    console.warn("[gemini] wild metadata unavailable:", (err as Error).message);
    return null;
  }
}

export const FALLBACK_WILD_METADATA: ClipMetadata = {
  title: "لحظة مجنونة من GTA 6 لا تُنسى 💥 | Insane GTA 6 Moment",
  description: "لحظة مذهلة من GTA 6 — فشل مضحك، مهارات خيالية، وحظ لا يُصدق — شورتس كل يوم.",
  hashtags: ["#Shorts", "#GTA6", "#GTAVI", "#GTA6Clips", "#GTA6Fails", "#GamingShorts"],
};
