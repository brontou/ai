/**
 * Lessons bridge — يربط بنك الدروس (data/learning/notes.json) وملفات المهارة
 * (skills/<name>/SKILL.md) بمولّد العناوين والأوصاف والهاشتاقات في Gemini.
 *
 * يحوّل أفضل القواعد لبلوك مضغوط يراعي مدة الكليب (30–50s مقابل 60–180s)
 * ويدعم إبطال الكاش فور تحديث الملاحظات. إذا غابت الملفات يرجع "" بسلاسة.
 */
import fs from "fs";
import path from "path";

const NOTES_FILE = path.join(process.cwd(), "data", "learning", "notes.json");
const SKILLS_DIR = path.join(process.cwd(), "skills");

export interface TitleRules {
  rules: string[];
  seoRules: string[];
  pacingRules: string[];
  golden: string[];
  playbooksLoaded: string[];
  count: number;
}

const TITLE_TOPICS = new Set([
  "hooks-titles",
  "copywriting",
  "packaging",
  "retention",
  "storytelling",
  "gta6-mena-seo",
]);
const MONETIZATION_TOPICS = new Set(["monetization-long-shorts", "algorithm", "audio-captions-pacing"]);

const CURATED_PLAYBOOK_RULES: Array<{ slug: string; bucket: "seo" | "pacing"; rule: string }> = [
  {
    slug: "gta6-shorts-seo",
    bucket: "seo",
    rule: "ابدأ العنوان بكلمة GTA 6 أو خطّاف فضولي واضح تحت 70-100 حرف، واستعمل 3-5 هاشتاقات مركّزة (#Shorts #GTA6 #GTAVI + وسوم عربية/إنجليزية ذات صلة بلا حشو عشوائي).",
  },
  {
    slug: "arabic-gaming-audience",
    bucket: "seo",
    rule: "اجمع بين العربية الفصحى الجذابة ووسوم إنجليزية عالمية مع الشرطة السفلية في الوسوم العربية (#العاب_فيديو #قيم_بلاي #جيمنج #قراند6).",
  },
  {
    slug: "monetization-long-shorts",
    bucket: "pacing",
    rule: "اختم الوصف بدعوة تفاعل طبيعية (CTA) تدعو للاشتراك أو طرح سؤال للتعليق أو متابعة الفيديوهات المرتبطة لتعزيز النمو وتحويل المشاهدات لمشتركين.",
  },
  {
    slug: "youtube-shorts-viral-hooks",
    bucket: "pacing",
    rule: "اربط العنوان والوصف بلحظة الذروة مباشرة (نتيجة أولاً / فجوة فضول) بلا مقدمات مملة أو وعود كاذبة ترفع نسبة التمرير (Swipe-Away).",
  },
  {
    slug: "captions-safe-zones-pacing",
    bucket: "pacing",
    rule: "اجعل الجمل قصيرة وحماسية (3-5 كلمات في الهوك) ومناسبة للقراءة السريعة على الموبايل في الوضع الصامت.",
  },
];

let cache: { at: number; value: TitleRules } | null = null;
const TTL_MS = 10 * 60 * 1000;

export function invalidateLessonsCache(): void {
  cache = null;
}

function loadNotes(): Array<{ topic: string; lesson: string; howToApply: string; quality: number }> {
  try {
    const raw = fs.readFileSync(NOTES_FILE, "utf8");
    const parsed = JSON.parse(raw) as { notes?: Array<{ topic: string; lesson: string; howToApply: string; quality: number }> };
    return Array.isArray(parsed.notes) ? parsed.notes : [];
  } catch {
    return [];
  }
}

function existingPlaybookSlugs(): Set<string> {
  const out = new Set<string>();
  try {
    for (const entry of fs.readdirSync(SKILLS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (fs.existsSync(path.join(SKILLS_DIR, entry.name, "SKILL.md"))) {
        out.add(entry.name);
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

export function getTitleRules(force = false): TitleRules {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.value;

  const notes = loadNotes();
  const availablePlaybooks = existingPlaybookSlugs();
  const seen = new Set<string>();
  const rules: string[] = [];

  for (const n of notes.filter((n) => TITLE_TOPICS.has(n.topic)).sort((a, b) => b.quality - a.quality)) {
    const key = n.lesson.slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    if (rules.length >= 6) break;
    rules.push(n.lesson.slice(0, 140));
  }

  const golden: string[] = [];
  for (const n of notes
    .filter((n) => n.quality >= 5 && !TITLE_TOPICS.has(n.topic))
    .sort((a, b) => (MONETIZATION_TOPICS.has(b.topic) ? 1 : 0) - (MONETIZATION_TOPICS.has(a.topic) ? 1 : 0) || b.quality - a.quality)) {
    const key = n.lesson.slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    if (golden.length >= 3) break;
    golden.push(n.lesson.slice(0, 140));
  }

  const seoRules: string[] = [];
  const pacingRules: string[] = [];
  const playbooksLoaded: string[] = [];
  for (const pr of CURATED_PLAYBOOK_RULES) {
    if (!availablePlaybooks.has(pr.slug)) continue;
    if (!playbooksLoaded.includes(pr.slug)) playbooksLoaded.push(pr.slug);
    if (pr.bucket === "seo") seoRules.push(pr.rule);
    else pacingRules.push(pr.rule);
  }

  const value: TitleRules = {
    rules,
    seoRules,
    pacingRules,
    golden,
    playbooksLoaded,
    count: rules.length + seoRules.length + pacingRules.length + golden.length,
  };
  cache = { at: Date.now(), value };
  return value;
}

/** Determine duration-specific packaging advice (pure helper for unit tests). */
export function durationPackagingGuidance(durationSec?: number): string | null {
  if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0) return null;
  if (durationSec >= 60) {
    return `هذا الشورت طويل (${Math.round(durationSec)} ثانية، نمط القصة/الأكشن حتى 3 دقائق): اجعل العنوان والوصف يَعِدان برحلة تصاعدية أو كشف مثير في النهاية لإبقاء المشاهد حتى آخر ثانية.`;
  }
  return `هذا الشورت سريع (${Math.round(durationSec)} ثانية): ركّز على ضربة فضول فورية وحماسية مناسبة لإعادة المشاهدة (Loop) وتقليل التمرير.`;
}

/** Extract clip length in seconds from free-form context like "178s long". */
export function parseDurationFromContext(context: string): number | undefined {
  const m = context.match(/\b(\d{1,3}(?:\.\d+)?)\s*s\s+long\b/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Block جاهز للحقن في system prompt — فارغ إذا ما كاينش دروس أو playbooks. */
export function buildLessonsPromptBlock(opts?: boolean | { force?: boolean; durationSec?: number }): string {
  const force = typeof opts === "boolean" ? opts : Boolean(opts?.force);
  const durationSec = typeof opts === "object" ? opts?.durationSec : undefined;
  const { rules, seoRules, pacingRules, golden, count } = getTitleRules(force);
  const durHint = durationPackagingGuidance(durationSec);
  if (!count && !durHint) return "";
  const lines = [
    "",
    "── قواعد متراكمة من محرك التعلم وملفات SKILL.md — طبّقها في كل عنوان ووصف وهاشتاق: ──",
    ...rules.map((r, i) => `${i + 1}. ${r}`),
    ...seoRules.map((r) => `• SEO: ${r}`),
    ...pacingRules.map((r) => `• الإيقاع والنمو: ${r}`),
    ...golden.map((r) => `★ ${r}`),
    ...(durHint ? [`• المدة: ${durHint}`] : []),
    "────────",
  ];
  return lines.join("\n");
}
