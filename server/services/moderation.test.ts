import { describe, expect, it } from "vitest";
import { moderateComment, parseModerationVerdict } from "./gemini.js";

describe("AI Comment Moderation", () => {
  it("allows explicitly approved verdicts", () => {
    const result = parseModerationVerdict("مقبول");
    expect(result.isAllowed).toBe(true);
    expect(result.category).toBe("allowed");
  });

  it("blocks abusive, off-topic, and spam verdicts with clear categories", () => {
    const abusive = parseModerationVerdict("مرفوض_مسيء");
    expect(abusive.isAllowed).toBe(false);
    expect(abusive.category).toBe("abusive");

    const offTopic = parseModerationVerdict("مرفوض_خارج_الموضوع");
    expect(offTopic.isAllowed).toBe(false);
    expect(offTopic.category).toBe("off_topic");

    const spam = parseModerationVerdict("مرفوض_سبام");
    expect(spam.isAllowed).toBe(false);
    expect(spam.category).toBe("spam");
  });

  it("fails closed when AI is unavailable or returns an ambiguous answer", () => {
    const unavailable = parseModerationVerdict(null);
    expect(unavailable.isAllowed).toBe(false);
    expect(unavailable.category).toBe("unavailable");

    const ambiguous = parseModerationVerdict("غير متأكد");
    expect(ambiguous.isAllowed).toBe(false);
    expect(ambiguous.category).toBe("unavailable");
  });

  it("instantly rejects links in comment content or author name and repeated gibberish", async () => {
    const linkComment = await moderateComment("زوروا موقعي https://spam.example.com");
    expect(linkComment.isAllowed).toBe(false);
    expect(linkComment.category).toBe("spam");

    const linkAuthor = await moderateComment("خبر جيد ومفيد", {
      authorName: "promo.com",
    });
    expect(linkAuthor.isAllowed).toBe(false);
    expect(linkAuthor.category).toBe("spam");

    const gibberish = await moderateComment("هههههههههههههههههه");
    expect(gibberish.isAllowed).toBe(false);
    expect(gibberish.category).toBe("spam");
  });
});
