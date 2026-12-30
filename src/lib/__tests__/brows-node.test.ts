import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hasGta6Category, parseYouTubeSearchHtml, queryTokens } from "../brows-node";

describe("brows-node pure helpers", () => {
  it("detects GTA VI categories across slug and display name", () => {
    assert.equal(hasGta6Category([{ slug: "grand-theft-auto-vi", name: "GTA" }]), true);
    assert.equal(hasGta6Category([{ slug: "gaming", name: "GTA 6 Gameplay" }]), true);
    assert.equal(hasGta6Category([{ slug: "just-chatting", name: "Just Chatting" }]), false);
    assert.equal(hasGta6Category([]), false);
  });

  it("extracts meaningful query tokens", () => {
    assert.deepEqual(queryTokens("gta 6 gameplay"), ["gta", "gameplay"]);
    assert.deepEqual(queryTokens("  vice city  "), ["vice", "city"]);
  });

  it("parses ytInitialData videoRenderer entries cleanly", () => {
    const html = `
      <html><head></head><body>
      <script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"videoRenderer":{"videoId":"dQw4w9WgXcQ","title":{"runs":[{"text":"GTA 6 Wild Police Chase"}]}}},{"videoRenderer":{"videoId":"dQw4w9WgXcQ","title":{"runs":[{"text":"Duplicate"}]}}},{"videoRenderer":{"videoId":"abc123DEF45","title":{"simpleText":"GTA 6 Vice City Details"}}}]}}]}}}}};</script>
      </body></html>
    `;
    const items = parseYouTubeSearchHtml(html, 5);
    assert.equal(items.length, 2);
    assert.equal(items[0].url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    assert.equal(items[0].title, "GTA 6 Wild Police Chase");
    assert.equal(items[1].url, "https://www.youtube.com/watch?v=abc123DEF45");
    assert.equal(items[1].title, "GTA 6 Vice City Details");
  });

  it("falls back to regex parsing when ytInitialData JSON is malformed", () => {
    const html = `{"videoId":"zz99YY88xx7","title":{"runs":[{"text":"GTA 6 Bank Heist Scene"}]}}`;
    const items = parseYouTubeSearchHtml(html, 3);
    assert.equal(items.length, 1);
    assert.equal(items[0].url, "https://www.youtube.com/watch?v=zz99YY88xx7");
    assert.equal(items[0].title, "GTA 6 Bank Heist Scene");
  });
});
