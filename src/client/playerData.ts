import { useEffect, useState } from 'react';
import type {
  DailyChallenge,
  DailyEvidence,
  DailyLeaderboard,
  DailyOverview,
  DailyResult,
} from '../shared/dailyChallenge';
import type {
  PlayerIdentity,
  PlayerProfile,
  RunEvidence,
  ScoreBreakdown,
  StandardLeaderboard,
} from '../shared/player';

export type PlayerState =
  PlayerIdentity | { kind: 'loading' | 'offline' | 'standalone' };

export const redditGame =
  document.getElementById('root')?.hasAttribute('data-reddit-game') ?? false;

export class PlayerRequestError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const request = async <T>(
  path: string,
  body?: object,
  signal = AbortSignal.timeout(7000),
  keepalive = false
): Promise<T> => {
  const response = await fetch(`/api/gravity${path}`, {
    signal,
    keepalive,
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) {
    const error: unknown = await response.json().catch(() => null);
    throw new PlayerRequestError(
      error &&
        typeof error === 'object' &&
        'code' in error &&
        typeof error.code === 'string'
        ? error.code
        : 'unavailable',
      error &&
        typeof error === 'object' &&
        'message' in error &&
        typeof error.message === 'string'
        ? error.message
        : 'Saving is unavailable. You can still play.'
    );
  }
  return response.json();
};

export const profileRequest = (signal?: AbortSignal) =>
  request<PlayerIdentity>('/profile', undefined, signal);
export const registerPlayer = (name: string) =>
  request<PlayerProfile>('/profile', { name });
export const beginFirstGameplayGuidance = () =>
  request<{ profile: PlayerProfile; showGuidance: boolean }>(
    '/profile/guidance/start',
    {}
  );
export const startStandard = () =>
  request<{ sessionId: string }>('/standard/start', {});
export const saveStandard = (sessionId: string, result: RunEvidence) =>
  request<{
    profile: PlayerProfile;
    score: ScoreBreakdown;
    previousBest: number;
    personalBest: boolean;
  }>(
    '/standard/finish',
    { sessionId, result },
    undefined,
    true
  );
export const loadLeaderboard = () =>
  request<StandardLeaderboard>('/standard/leaderboard');
export const loadDaily = (signal?: AbortSignal) =>
  request<DailyOverview>('/daily', undefined, signal);
export const loadDailyLeaderboard = (signal: AbortSignal, date?: string) =>
  request<DailyLeaderboard>(
    date ? `/daily/leaderboard/${encodeURIComponent(date)}` : '/daily/leaderboard',
    undefined,
    signal
  );
export const loadDailyHistory = () => request<DailyResult[]>('/daily/history');
export const startDaily = () =>
  request<{ challenge: DailyChallenge; sessionId: string }>('/daily/start', {});
export const saveDaily = (sessionId: string, result: DailyEvidence) =>
  request<DailyResult>('/daily/finish', { sessionId, result }, undefined, true);
export const signInToReddit = () =>
  void import('@devvit/web/client').then(({ showLoginPrompt }) =>
    showLoginPrompt()
  );

export const usePlayerData = () => {
  const [player, setPlayer] = useState<PlayerState>({
    kind: redditGame ? 'loading' : 'standalone',
  });
  useEffect(() => {
    if (!redditGame) return;
    const controller = new AbortController();
    void profileRequest(
      AbortSignal.any([controller.signal, AbortSignal.timeout(7000)])
    )
      .then((identity) => {
        if (!controller.signal.aborted) setPlayer(identity);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPlayer({ kind: 'offline' });
      });
    return () => controller.abort();
  }, []);
  return { player, setPlayer };
};
