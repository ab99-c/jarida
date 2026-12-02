import { useState, useEffect, useCallback } from "react";
import { Share2, Check, Delete, CornerDownLeft, Sparkles } from "lucide-react";
import { getTodayKey, recordGameCompletion } from "@/lib/gamesStorage";

// Curated 5-letter Arabic & Moroccan journalistic/cultural words (normalized without diacritics)
const DAILY_WORDS = [
  "المغرب", "الرباط", "الصحافة", "الاخبار", "القراءة", "الاقتصاد",
  "سياسة", "ثقافة", "رياضة", "جريدة", "صباحي", "هدوءا",
  "قاهرة", "تاريخ", "حكاية", "سفينة", "مدينة", "صحراء",
  "أطلسي", "مراكش", "طنجاوي", "فاسيا", "أكادير", "العلوم",
  "مقالة", "عنوان", "كاتبة", "قارئة", "مكتبة", "أوراق",
  "مناخا", "طاقةا", "أسواق", "أرباح", "تنمية", "مشاريع",
  "ابتكار", "تقنية", "مستقبل", "حوارا", "رسالة", "فكرةا",
  "سلاما", "عدالة", "كرامة", "نهضةا", "ريادة", "مبادئ",
]
  .map((w) =>
    w
      .replace(/[أإآ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .trim()
  )
  .filter((w) => w.length === 5);

const FALLBACK_WORDS = [
  "جريده", "سياسه", "ثقافه", "رياضه", "مدينه", "مقاله",
  "مكتبه", "تنميه", "تقنيه", "رساله", "عداله", "كرامه",
  "رياده", "سفينه", "حكايه", "تاريخ", "صحراء", "عنوان",
  "اوراق", "اسواق", "ارباح", "قاهره", "مراكش", "صباحي",
];

const WORD_POOL = DAILY_WORDS.length >= 12 ? DAILY_WORDS : FALLBACK_WORDS;

const KEYBOARD_ROWS = [
  ["ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح", "ج"],
  ["ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك", "د"],
  ["ئ", "ء", "ؤ", "ر", "ز", "ط", "ظ", "ذ", "و", "ذ"],
].map((row) => Array.from(new Set(row)));

function normalizeArabicLetter(ch: string): string {
  return ch.replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
}

function getDailyWord(dateKey: string): string {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  return WORD_POOL[hash % WORD_POOL.length];
}

type TileState = "correct" | "present" | "absent" | "empty";

function evaluateGuess(guess: string, target: string): TileState[] {
  const result: TileState[] = Array(5).fill("absent");
  const targetChars = target.split("");
  const guessChars = guess.split("");

  // First pass: exact matches
  for (let i = 0; i < 5; i++) {
    if (guessChars[i] === targetChars[i]) {
      result[i] = "correct";
      targetChars[i] = "";
    }
  }
  // Second pass: misplaced letters
  for (let i = 0; i < 5; i++) {
    if (result[i] === "correct") continue;
    const idx = targetChars.indexOf(guessChars[i]);
    if (idx !== -1) {
      result[i] = "present";
      targetChars[idx] = "";
    }
  }
  return result;
}

interface ArabicWordleProps {
  onComplete?: () => void;
}

export default function ArabicWordle({ onComplete }: ArabicWordleProps) {
  const todayKey = getTodayKey();
  const targetWord = getDailyWord(todayKey);
  const storageKey = `jarida_wordle_${todayKey}`;

  const [guesses, setGuesses] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.slice(0, 6);
      }
    } catch {}
    return [];
  });
  const [currentGuess, setCurrentGuess] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);

  const isWon = guesses.includes(targetWord);
  const isLost = !isWon && guesses.length >= 6;
  const isFinished = isWon || isLost;

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(guesses));
    } catch {}
  }, [guesses, storageKey]);

  const submitGuess = useCallback(() => {
    if (isFinished) return;
    if (currentGuess.length < 5) {
      setNotice("الكلمة يجب أن تتكون من 5 أحرف");
      return;
    }
    const normalized = currentGuess.split("").map(normalizeArabicLetter).join("");
    const nextGuesses = [...guesses, normalized];
    setGuesses(nextGuesses);
    setCurrentGuess("");
    setNotice("");

    if (normalized === targetWord) {
      const grid = nextGuesses
        .map((g) =>
          evaluateGuess(g, targetWord)
            .map((st) => (st === "correct" ? "🟩" : st === "present" ? "🟨" : "⬜"))
            .join("")
        )
        .join(" ");
      recordGameCompletion("wordle", `${nextGuesses.length}/6 ${grid.slice(0, 12)}`);
      onComplete?.();
    } else if (nextGuesses.length >= 6) {
      recordGameCompletion("wordle", "X/6");
      onComplete?.();
    }
  }, [currentGuess, guesses, isFinished, onComplete, targetWord]);

  const handleKey = useCallback(
    (key: string) => {
      if (isFinished) return;
      if (key === "BACKSPACE") {
        setCurrentGuess((prev) => prev.slice(0, -1));
        setNotice("");
        return;
      }
      if (key === "ENTER") {
        submitGuess();
        return;
      }
      const norm = normalizeArabicLetter(key);
      if (/^[\u0621-\u064A]$/.test(norm) && currentGuess.length < 5) {
        setCurrentGuess((prev) => prev + norm);
        setNotice("");
      }
    },
    [currentGuess.length, isFinished, submitGuess]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Backspace") handleKey("BACKSPACE");
      else if (e.key === "Enter") handleKey("ENTER");
      else if (e.key.length === 1) handleKey(e.key);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleKey]);

  // Compute keyboard letter statuses
  const letterStatuses: Record<string, TileState> = {};
  for (const g of guesses) {
    const ev = evaluateGuess(g, targetWord);
    g.split("").forEach((ch, idx) => {
      const prev = letterStatuses[ch];
      const next = ev[idx];
      if (prev === "correct") return;
      if (prev === "present" && next === "absent") return;
      letterStatuses[ch] = next;
    });
  }

  const handleShare = async () => {
    const rows = guesses
      .map((g) =>
        evaluateGuess(g, targetWord)
          .map((st) => (st === "correct" ? "🟩" : st === "present" ? "🟨" : "⬜"))
          .join("")
      )
      .join("\n");
    const text = `جريدة الأفق — كلمة اليوم (${todayKey})\nالنتيجة: ${isWon ? `${guesses.length}/6` : "X/6"}\n${rows}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "كلمة اليوم — جريدة الأفق", text });
      } else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, "_blank");
    }
  };

  return (
    <div className="space-y-4" dir="rtl">
      <div className="bg-[#f2e7d3] p-3 rounded-xl border border-[#d8c8a5] flex items-center justify-between text-xs">
        <div>
          <p className="font-bold text-[#382b17]">خمّن الكلمة العربية اليومية (5 أحرف في 6 محاولات)</p>
          <p className="text-[11px] text-[#6d5b3d]">أخضر: في مكانه الصحيح • أصفر: موجود في مكان آخر • التاء المربوطة تُكتب (ه)</p>
        </div>
        <span className="px-2.5 py-1 rounded-lg bg-[#42341d] text-[#f4ebdc] font-bold text-[11px] flex-shrink-0">
          {guesses.length}/6
        </span>
      </div>

      {/* 6x5 RTL Tile Grid */}
      <div className="flex flex-col items-center gap-1.5">
        {Array.from({ length: 6 }).map((_, rowIdx) => {
          const isSubmitted = rowIdx < guesses.length;
          const isCurrent = rowIdx === guesses.length && !isFinished;
          const rowWord = isSubmitted ? guesses[rowIdx] : isCurrent ? currentGuess : "";
          const states = isSubmitted ? evaluateGuess(rowWord, targetWord) : Array<TileState>(5).fill("empty");

          return (
            <div key={rowIdx} className="flex gap-1.5" dir="rtl">
              {Array.from({ length: 5 }).map((__, colIdx) => {
                const ch = rowWord[colIdx] || "";
                const st = states[colIdx];
                const tileClass =
                  st === "correct"
                    ? "bg-[#235c3e] text-white border-[#1b4730]"
                    : st === "present"
                      ? "bg-[#b88628] text-white border-[#966c1d]"
                      : st === "absent"
                        ? "bg-[#6c6458] text-white border-[#575046]"
                        : ch
                          ? "bg-[#fffdf8] text-[#2c2416] border-[#8c7348]"
                          : "bg-[#f6efe2] text-[#2c2416] border-[#d6c49e]";

                return (
                  <div
                    key={colIdx}
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-lg border-2 flex items-center justify-center font-bold text-xl font-serif transition-all ${tileClass}`}
                  >
                    {ch}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {notice && (
        <p className="text-center text-xs font-bold text-[#8c2a1e]">{notice}</p>
      )}

      {isFinished && (
        <div className="bg-[#e8f0ea] border border-[#2e6b5e]/40 rounded-xl p-3 text-center space-y-2">
          <div className="flex items-center justify-center gap-1.5 font-bold text-sm text-[#1e4635]">
            <Sparkles className="w-4 h-4" />
            <span>
              {isWon
                ? `أحسنت! اكتشفت كلمة اليوم في ${guesses.length} محاولات.`
                : `كلمة اليوم كانت: "${targetWord}" — حظاً أوفر في عدد الغد!`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#235c3e] hover:bg-[#1b4730] text-white text-xs font-bold transition cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
            <span>{copied ? "تم نسخ النتيجة!" : "شارك نتيجتك عبر واتساب"}</span>
          </button>
        </div>
      )}

      {/* Compact Arabic On-Screen Keyboard */}
      {!isFinished && (
        <div className="space-y-1.5 pt-1">
          {KEYBOARD_ROWS.map((row, idx) => (
            <div key={idx} className="flex justify-center gap-1 flex-wrap">
              {row.map((letter) => {
                const st = letterStatuses[letter];
                const keyClass =
                  st === "correct"
                    ? "bg-[#235c3e] text-white border-[#1b4730]"
                    : st === "present"
                      ? "bg-[#b88628] text-white border-[#966c1d]"
                      : st === "absent"
                        ? "bg-[#a79e90] text-white border-[#8d8476]"
                        : "bg-[#ede2cc] hover:bg-[#e1d1b0] text-[#2c2416] border-[#cfbd97]";
                return (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => handleKey(letter)}
                    className={`min-w-[28px] sm:min-w-[34px] h-9 rounded-md border font-bold text-sm transition cursor-pointer ${keyClass}`}
                  >
                    {letter}
                  </button>
                );
              })}
            </div>
          ))}
          <div className="flex justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleKey("ENTER")}
              className="px-4 py-2 rounded-lg bg-[#42341d] hover:bg-[#2f2413] text-[#f4ebdc] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CornerDownLeft className="w-3.5 h-3.5" />
              <span>تأكيد</span>
            </button>
            <button
              type="button"
              onClick={() => handleKey("BACKSPACE")}
              className="px-4 py-2 rounded-lg bg-[#e6d7bb] hover:bg-[#d7c39d] text-[#382b17] text-xs font-bold flex items-center gap-1.5 border border-[#c7b187] cursor-pointer"
            >
              <Delete className="w-3.5 h-3.5" />
              <span>مسح</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
