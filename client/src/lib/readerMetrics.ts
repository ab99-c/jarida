/**
 * Privacy-safe, zero-PII first-party reader engagement tracker.
 * Measures daily visits, reading minutes, and returning-day streak in localStorage.
 */

export interface ReaderEngagementSummary {
  totalDaysActive: number;
  currentReadingStreak: number;
  todaySecondsRead: number;
  todayArticlesOpened: number;
  lastActiveDate: string | null;
}

const KEY = "jarida_reader_engagement_v1";

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function yesterdayKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function getReaderEngagement(): ReaderEngagementSummary {
  if (typeof window === "undefined") {
    return {
      totalDaysActive: 0,
      currentReadingStreak: 0,
      todaySecondsRead: 0,
      todayArticlesOpened: 0,
      lastActiveDate: null,
    };
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) {
      return {
        totalDaysActive: 0,
        currentReadingStreak: 0,
        todaySecondsRead: 0,
        todayArticlesOpened: 0,
        lastActiveDate: null,
      };
    }
    return JSON.parse(raw);
  } catch {
    return {
      totalDaysActive: 0,
      currentReadingStreak: 0,
      todaySecondsRead: 0,
      todayArticlesOpened: 0,
      lastActiveDate: null,
    };
  }
}

export function recordReadingPulse(deltaSeconds = 15, articleOpened = false): ReaderEngagementSummary {
  const cur = getReaderEngagement();
  const today = todayKey();
  const yesterday = yesterdayKey();

  const isNewDay = cur.lastActiveDate !== today;
  const next: ReaderEngagementSummary = {
    totalDaysActive: isNewDay ? cur.totalDaysActive + 1 : cur.totalDaysActive,
    currentReadingStreak: isNewDay
      ? cur.lastActiveDate === yesterday
        ? cur.currentReadingStreak + 1
        : 1
      : Math.max(1, cur.currentReadingStreak),
    todaySecondsRead: (isNewDay ? 0 : cur.todaySecondsRead) + Math.max(0, deltaSeconds),
    todayArticlesOpened: (isNewDay ? 0 : cur.todayArticlesOpened) + (articleOpened ? 1 : 0),
    lastActiveDate: today,
  };

  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}

  return next;
}
