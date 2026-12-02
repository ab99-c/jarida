import { describe, expect, it } from "vitest";
import { calculateSimilarity, resolveRssImage, sanitizeBriefSummary } from "./rss.js";

describe("RSS Ingestion & Deduplication Service", () => {
  it("detects identical or highly similar news titles", () => {
    const title1 = "المغرب وإسبانيا يتفقان على تعزيز التعاون الأمني المشترك";
    const title2 = "المغرب وإسبانيا يتفقان على تعزيز التعاون الأمني وتنسيق الجهود";
    const title3 = "أسعار الذهب تسجل ارتفاعاً قياسياً في الأسواق العالمية";

    const sim12 = calculateSimilarity(title1, title2);
    const sim13 = calculateSimilarity(title1, title3);

    expect(sim12).toBeGreaterThan(0.4);
    expect(sim13).toBeLessThan(0.2);
  });

  it("strips HTML and caps external RSS content to a brief fair-use summary", () => {
    const html = "<p>خبر عاجل &amp; مهم جداً.</p> " + "تفاصيل إضافية طويلة ".repeat(40);
    const result = sanitizeBriefSummary(html, 120);

    expect(result).not.toContain("<p>");
    expect(result).not.toContain("&amp;");
    expect(result.length).toBeLessThanOrEqual(125);
  });

  it("resolves RSS images across media:thumbnail, inline HTML img, og:image, and category fallback", () => {
    expect(
      resolveRssImage({ mediaThumbnail: { $: { url: "https://cdn.example.com/thumb.jpg" } } }, "دولي")
    ).toBe("https://cdn.example.com/thumb.jpg");

    expect(
      resolveRssImage({ contentEncoded: '<p>نص <img src="https://cdn.example.com/inline.jpg" /></p>' }, "مغرب")
    ).toBe("https://cdn.example.com/inline.jpg");

    expect(resolveRssImage({}, "اقتصاد", "https://cdn.example.com/og.jpg")).toBe(
      "https://cdn.example.com/og.jpg"
    );

    expect(resolveRssImage({}, "رياضة")).toContain("https://");
  });
});
