/**
 * Unified Google Gemini API Service for Jarida Live
 * Handles article summarization, video metadata generation, bulletin scripts, and comment moderation.
 */

const FALLBACK_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
];

async function callGemini(prompt: string, systemInstruction?: string): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn("[Gemini] GEMINI_API_KEY is not set.");
    return null;
  }

  for (const model of FALLBACK_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const payload: any = {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      };
      if (systemInstruction) {
        payload.systemInstruction = {
          parts: [{ text: systemInstruction }],
        };
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (response.ok) {
        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text;
      } else {
        const errText = await response.text();
        console.warn(`[Gemini] Model ${model} returned ${response.status}: ${errText.slice(0, 140)}`);
      }
    } catch (err: any) {
      console.warn(`[Gemini] Attempt with ${model} failed:`, err.message);
    }
  }

  return null;
}

/**
 * Summarizes an article in 2-3 clear Modern Standard Arabic journalistic sentences without repeating title verbatim.
 */
export async function summarizeArticle(title: string, fullText: string): Promise<string | null> {
  const prompt = `العنوان: "${title}"
نص المقال الكامل:
${fullText.slice(0, 3500)}

المطلوب:
Summarize this article in 2–3 clear, journalistic Modern Standard Arabic sentences. Do NOT repeat the headline verbatim. Output only the summary.`;

  return callGemini(prompt, "أنت محرر صحفي محترف في جريدة الأفق، تكتب بلغة عربية فصحى صحفية بليغة وموجزة.");
}

/**
 * Generates a clean 1-2 sentence Arabic caption and assigns a category for video news.
 */
export async function generateVideoCaption(
  title: string,
  rawDescription?: string,
): Promise<{ caption: string; category: string }> {
  const prompt = `عنوان الفيديو: "${title}"
الوصف: "${(rawDescription || "").slice(0, 800)}"

المطلوب:
1. صياغة تعليق صحفي موجز باللغة العربية الفصحى من جملة إلى جملتين حول محتوى الفيديو.
2. تصنيف الفيديو في واحدة من الفئات التالية فقط: "مغرب", "اقتصاد", "دولي", "رياضة", "طقس", "ثقافة", "فيديو".

أخرج النتيجة بصيغة JSON فقط:
{"caption": "...", "category": "..."}`;

  const res = await callGemini(prompt);
  if (res) {
    try {
      const cleaned = res.replace(/```json/gi, "").replace(/```/g, "").trim();
      const parsed = JSON.parse(cleaned);
      if (parsed.caption) {
        return {
          caption: parsed.caption.trim(),
          category: parsed.category || "فيديو",
        };
      }
    } catch {
      // Fallback if not valid JSON
      return {
        caption: res.replace(/^{.*"caption":\s*"|"}$/g, "").slice(0, 250).trim(),
        category: "فيديو",
      };
    }
  }

  return {
    caption: title,
    category: "فيديو",
  };
}

/**
 * Generates a 30-45 second spoken Arabic news bulletin script from top headlines.
 */
export async function generateDailyBulletinScript(
  headlines: Array<{ title: string; summary: string }>,
): Promise<string> {
  const itemsText = headlines
    .slice(0, 4)
    .map((h, i) => `${i + 1}. ${h.title}: ${h.summary}`)
    .join("\n");

  const prompt = `إليك أهم العناوين الصادرة اليوم في جريدة الأفق:
${itemsText}

اكتب نص موجز إخباري سريع وممتع باللغة العربية الفصحى مناسب للإلقاء الصوتي في فيديو مدته 30 إلى 45 ثانية.
ابدأ بـ "أهلاً بكم في شاشة الأفق، إليكم أبرز أنباء اليوم..."، ثم اعرض الأخبار بسلاسة مع ربط صحفي ذكي، واختم بـ "تابعوا المزيد عبر موقعنا، إلى اللقاء".
اكتب النص الجاهز للقراءة فوراً وبدون أي مقدمات أو علامات إخراجية.`;

  const script = await callGemini(prompt);
  return (
    script ||
    `أهلاً بكم في شاشة الأفق، إليكم أبرز أنباء اليوم: ${headlines
      .slice(0, 3)
      .map((h) => h.title)
      .join(". ")}. تابعوا المزيد عبر موقعنا، إلى اللقاء.`
  );
}

export interface CommentModerationContext {
  authorName?: string;
  articleTitle?: string;
  articleSummary?: string;
}

export interface CommentModerationResult {
  isAllowed: boolean;
  reason?: string;
  category?: "allowed" | "abusive" | "off_topic" | "spam" | "unavailable";
}

/**
 * Parses the AI moderation verdict with strict fail-closed behavior.
 */
export function parseModerationVerdict(verdict: string | null): CommentModerationResult {
  if (!verdict) {
    return {
      isAllowed: false,
      category: "unavailable",
      reason: "تعذّر التحقق الآلي من التعليق حالياً. يُرجى المحاولة مجدداً بعد قليل.",
    };
  }

  const normalized = verdict.trim();
  if (normalized.includes("مرفوض_مسيء")) {
    return {
      isAllowed: false,
      category: "abusive",
      reason: "التعليق يتعارض مع ميثاق النشر الصحفي الهادئ في جريدة الأفق.",
    };
  }
  if (normalized.includes("مرفوض_خارج_الموضوع")) {
    return {
      isAllowed: false,
      category: "off_topic",
      reason: "يُرجى إبقاء التعليق في صلب موضوع الخبر.",
    };
  }
  if (normalized.includes("مرفوض_سبام")) {
    return {
      isAllowed: false,
      category: "spam",
      reason: "المحتوى الترويجي أو المكرر غير مسموح به في التعليقات.",
    };
  }
  if (normalized.includes("مرفوض")) {
    return {
      isAllowed: false,
      category: "abusive",
      reason: "التعليق يتعارض مع ميثاق النشر الصحفي.",
    };
  }
  if (normalized === "مقبول" || normalized.startsWith("مقبول")) {
    return { isAllowed: true, category: "allowed" };
  }

  // Fail-closed on ambiguous AI output
  return {
    isAllowed: false,
    category: "unavailable",
    reason: "لم يتمكن النظام من التحقق من ملاءمة التعليق. يُرجى إعادة صياغته بوضوح.",
  };
}

/**
 * Moderates reader comments for spam, profanity (including Arabic dialects & Arabizi),
 * off-topic chatter, and abusive author names. Fails closed when AI is unavailable.
 */
export async function moderateComment(
  content: string,
  context?: CommentModerationContext,
): Promise<CommentModerationResult> {
  const trimmed = content.trim();
  const author = (context?.authorName || "").trim();

  // Fast rule-based checks (links, scripts, phone-spam, gibberish)
  const spamPattern = /(http|https|www\.|\.com|\.net|\.org|\.ru|\.xyz|t\.me|wa\.me|<script|eval\()/i;
  if (trimmed.length < 2 || spamPattern.test(trimmed) || spamPattern.test(author)) {
    return {
      isAllowed: false,
      category: "spam",
      reason: "الروابط والمحتوى الترويجي غير مسموح به في التعليقات.",
    };
  }

  if (/(.)\1{7,}/.test(trimmed)) {
    return {
      isAllowed: false,
      category: "spam",
      reason: "يُرجى كتابة تعليق هادف ومفهوم بعيداً عن التكرار العشوائي.",
    };
  }

  const articleContextBlock = context?.articleTitle
    ? `عنوان الخبر: "${context.articleTitle}"\nملخص الخبر: "${(context.articleSummary || "").slice(0, 300)}"\n`
    : "";

  const authorBlock = author ? `اسم المعلّق: "${author}"\n` : "";

  const prompt = `${articleContextBlock}${authorBlock}التعليق: "${trimmed}"

أنت مشرف صارم في جريدة إخبارية عربية هادئة ومحترمة. قيّم اسم المعلّق والتعليق وفق القواعد التالية:
1. "مرفوض_مسيء": إذا كان هناك سباب أو شتائم أو إهانة شخصية أو سخرية جارحة أو تحريض على الكراهية أو ألفاظ نابية بأي لغة أو لهجة (الفصحى، الدارجة المغربية، اللهجات العربية، الفرنسية، الإنجليزية، أو العرنسية بالأرقام مثل 3 و 7 و 9، أو رموز مبطّنة) سواء في التعليق أو في اسم المعلّق.
2. "مرفوض_خارج_الموضوع": إذا كان عنوان الخبر موجوداً وكان التعليق خارجاً تماماً عن موضوع الخبر (دردشة عشوائية، تفاهة، تشتيت، أو حديث في شأن لا علاقة له بالخبر). اسمح بالتعليقات المحترمة التي تناقش الخبر أو تعبّر عن رأي موجز مرتبط به.
3. "مرفوض_سبام": إذا كان إعلاناً أو ترويجاً أو سباماً أو طلب متابعة.
4. "مقبول": فقط إذا كان محترماً، خالياً من الإساءة، ومرتبطاً بموضوع الخبر.

أجب بكلمة واحدة فقط من الخيارات الأربعة:
مقبول
مرفوض_مسيء
مرفوض_خارج_الموضوع
مرفوض_سبام`;

  const verdict = await callGemini(
    prompt,
    "أنت نظام مراقبة تعليقات صحفية صارم. أجب بكلمة التصنيف الواحدة فقط بدون أي شرح إضافي.",
  );

  return parseModerationVerdict(verdict);
}
