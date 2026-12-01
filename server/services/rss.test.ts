import { describe, expect, it } from "vitest";
import { calculateSimilarity, sanitizeBriefSummary } from "./rss.js";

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
});
