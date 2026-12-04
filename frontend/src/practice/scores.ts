const key = 'syntax-and-stakes.practice-scores';
let fallback: Record<string, number> = {};

export function practiceScores(): Record<string, number> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!data || typeof data !== 'object') return fallback;
    return Object.fromEntries(Object.entries(data).filter(([, value]) => Number.isSafeInteger(value) && value >= 0));
  } catch {
    return fallback;
  }
}

export function recordPracticeScore(game: string, chips: number) {
  const scores = practiceScores();
  if (chips <= (scores[game] ?? -1)) return;
  fallback = { ...scores, [game]: chips };
  try {
    localStorage.setItem(key, JSON.stringify(fallback));
  } catch {
    // The leaderboard remains available for the current session.
  }
}
