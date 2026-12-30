import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLessonsPromptBlock,
  durationPackagingGuidance,
  getTitleRules,
  invalidateLessonsCache,
  parseDurationFromContext,
} from "../lessons";

test("parseDurationFromContext extracts seconds cleanly", () => {
  assert.equal(parseDurationFromContext('Clip from GTA 6 gameplay "x", 178s long, starting at 0s.'), 178);
  assert.equal(parseDurationFromContext("short 32.5s long test"), 32.5);
  assert.equal(parseDurationFromContext("no duration here"), undefined);
});

test("durationPackagingGuidance differentiates short vs 1-3 minute Shorts", () => {
  const longHint = durationPackagingGuidance(178);
  const shortHint = durationPackagingGuidance(35);
  assert.ok(longHint && longHint.includes("178"));
  assert.ok(longHint && longHint.includes("طويل"));
  assert.ok(shortHint && shortHint.includes("35"));
  assert.ok(shortHint && shortHint.includes("سريع"));
  assert.equal(durationPackagingGuidance(undefined), null);
});

test("getTitleRules loads playbooks and buildLessonsPromptBlock injects duration guidance", () => {
  invalidateLessonsCache();
  const rules = getTitleRules(true);
  assert.ok(rules.count > 0);
  assert.ok(rules.playbooksLoaded.includes("monetization-long-shorts"));
  assert.ok(rules.playbooksLoaded.includes("captions-safe-zones-pacing"));
  const block = buildLessonsPromptBlock({ force: true, durationSec: 178 });
  assert.ok(block.includes("SEO:"));
  assert.ok(block.includes("178"));
});
