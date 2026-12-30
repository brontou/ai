import test from "node:test";
import assert from "node:assert/strict";
import { extractTitleFromContent, parseObscuraEvalJson, validateHttpUrl } from "../obscura";

test("validateHttpUrl allows public http/https URLs", () => {
  assert.equal(validateHttpUrl("https://example.com/article?a=1"), "https://example.com/article?a=1");
  assert.equal(validateHttpUrl("  http://developer.chrome.com  "), "http://developer.chrome.com/");
});

test("validateHttpUrl rejects unsafe or non-http URLs", () => {
  assert.equal(validateHttpUrl("file:///etc/passwd"), null);
  assert.equal(validateHttpUrl("javascript:alert(1)"), null);
  assert.equal(validateHttpUrl("http://127.0.0.1:3000/api/stats"), null);
  assert.equal(validateHttpUrl("http://localhost:8080"), null);
  assert.equal(validateHttpUrl("http://169.254.169.254/latest/meta-data"), null);
  assert.equal(validateHttpUrl("not a url"), null);
});

test("extractTitleFromContent handles markdown, html, plain text, and fallback", () => {
  assert.equal(extractTitleFromContent("# GTA 6 Viral Hooks\n\nBody text", "https://example.com"), "GTA 6 Viral Hooks");
  assert.equal(extractTitleFromContent("<title>Shorts Guide</title>", "https://example.com"), "Shorts Guide");
  assert.equal(extractTitleFromContent("First meaningful line here\nsecond line", "https://example.com"), "First meaningful line here");
  assert.equal(extractTitleFromContent("", "https://www.rockstargames.com/VI"), "rockstargames.com");
});

test("parseObscuraEvalJson parses clean and noisy JSON stdout", () => {
  assert.deepEqual(parseObscuraEvalJson<{ a: number }>('{"a": 1}'), { a: 1 });
  assert.deepEqual(parseObscuraEvalJson<Array<{ url: string }>>('info line\n[{"url":"https://x.test"}]\n'), [
    { url: "https://x.test" },
  ]);
  assert.equal(parseObscuraEvalJson("no json here"), null);
});
