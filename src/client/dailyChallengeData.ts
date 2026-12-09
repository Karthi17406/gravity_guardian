import { useEffect, useState } from 'react';
import {
  dailyChallengeAt,
  isDailyResult,
  recordDailyResult,
  type DailyChallenge,
  type DailyOverview,
  type DailyResult,
} from '../shared/dailyChallenge';
import { loadDaily, redditGame } from './playerData';

const localOverview = (clock = Date.now()): DailyOverview => ({
  challenge: dailyChallengeAt(clock),
  serverTime: clock,
  result: null,
  resultsAvailable: !redditGame,
});

export const useDailySchedule = () => {
  const [view, setView] = useState(() => localOverview());
  useEffect(() => {
    let timer: number | undefined;
    let request: AbortController | undefined;
    let offset = 0;
    const refresh = async () => {
      request?.abort();
      window.clearTimeout(timer);
      const active = new AbortController();
      request = active;
      const start = Date.now();
      let next = localOverview(start + offset);
      if (redditGame) {
        try {
          next = await loadDaily(
            AbortSignal.any([active.signal, AbortSignal.timeout(7000)])
          );
          offset = next.serverTime - (start + Date.now()) / 2;
        } catch {
          next = localOverview(Date.now() + offset);
        }
      }
      if (active.signal.aborted) return;
      setView(next);
      const untilMidnight = next.challenge.endsAt - Date.now() - offset;
      timer = window.setTimeout(refresh, Math.max(250, untilMidnight + 25));
    };
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    void refresh();
    return () => {
      request?.abort();
      window.clearTimeout(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return {
    view,
    updateResult(result: DailyResult) {
      setView((current) =>
        current.challenge.date === result.date
          ? { ...current, result, resultsAvailable: true }
          : current
      );
    },
  };
};

const fallback = new Map<string, DailyResult[]>();
const localKey = (playerId: string) => `gravityGuardianDaily.v1:${playerId}`;

export const readLocalDailyHistory = (playerId: string): DailyResult[] => {
  const key = localKey(playerId);
  if (fallback.has(key)) return fallback.get(key) ?? [];
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(stored)
      ? stored
          .filter(isDailyResult)
          .sort((a, b) => b.date.localeCompare(a.date))
      : [];
  } catch {
    return [];
  }
};

export const saveLocalDaily = (
  playerId: string,
  challenge: DailyChallenge,
  score: number,
  completed: boolean
) => {
  const current = readLocalDailyHistory(playerId);
  const result = recordDailyResult(
    challenge,
    current.find(({ date }) => date === challenge.date),
    score,
    completed
  );
  const next = [
    result,
    ...current.filter(({ date }) => date !== challenge.date),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const key = localKey(playerId);
  try {
    localStorage.setItem(key, JSON.stringify(next));
    fallback.delete(key);
  } catch {
    fallback.set(key, next);
  }
  return result;
};
