export type DailyGameId = "wordle" | "sudoku" | "completion" | "puzzle";

export interface DailyGamesState {
  currentStreak: number;
  bestStreak: number;
  lastCompletedDate: string | null;
  completedByDate: Record<string, Partial<Record<DailyGameId, string>>>;
}

const STORAGE_KEY = "jarida_daily_games_state_v1";

export function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getYesterdayKey(date = new Date()): string {
  const prev = new Date(date);
  prev.setDate(prev.getDate() - 1);
  return getTodayKey(prev);
}

const EMPTY_STATE: DailyGamesState = {
  currentStreak: 0,
  bestStreak: 0,
  lastCompletedDate: null,
  completedByDate: {},
};

export function loadGamesState(): DailyGamesState {
  if (typeof window === "undefined") return EMPTY_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw);
    return {
      currentStreak: Number(parsed.currentStreak) || 0,
      bestStreak: Number(parsed.bestStreak) || 0,
      lastCompletedDate: typeof parsed.lastCompletedDate === "string" ? parsed.lastCompletedDate : null,
      completedByDate: parsed.completedByDate && typeof parsed.completedByDate === "object" ? parsed.completedByDate : {},
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function recordGameCompletion(gameId: DailyGameId, summaryBadge: string): DailyGamesState {
  const state = loadGamesState();
  const today = getTodayKey();
  const yesterday = getYesterdayKey();

  const todayMap = { ...(state.completedByDate[today] || {}), [gameId]: summaryBadge };
  let currentStreak = state.currentStreak;
  let lastCompletedDate = state.lastCompletedDate;

  if (lastCompletedDate !== today) {
    currentStreak = lastCompletedDate === yesterday ? state.currentStreak + 1 : 1;
    lastCompletedDate = today;
  }

  const nextState: DailyGamesState = {
    currentStreak,
    bestStreak: Math.max(state.bestStreak, currentStreak),
    lastCompletedDate,
    completedByDate: {
      ...state.completedByDate,
      [today]: todayMap,
    },
  };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {}

  return nextState;
}

export function buildDailyShareCard(state: DailyGamesState): string {
  const today = getTodayKey();
  const done = state.completedByDate[today] || {};
  const lines = [
    `جريدة الأفق — استراحة القارئ (${today})`,
    state.currentStreak > 0 ? `سلسلة الأيام المتتالية: ${state.currentStreak} يوم` : "",
    done.wordle ? `كلمة اليوم: ${done.wordle}` : "",
    done.sudoku ? `سودوكو اليوم: ${done.sudoku}` : "",
    done.completion ? `الأمثال المغربية: ${done.completion}` : "",
    done.puzzle ? `بازل الصور: ${done.puzzle}` : "",
    "اقرأ والعب يومياً في جريدة الأفق الهادئة",
  ].filter(Boolean);

  return lines.join("\n");
}
