import {
  CLEANER_COMPLETION_BONUS,
  CLEANER_POINTS,
  CLEANER_RADIUS,
  CLEANER_SECONDS,
} from './cityCleaner.ts';

export const SHRINKING_BLACK_HOLE = {
  label: 'SHRINKING BLACK HOLE',
  minimumRadius: 0.22,
  shrinkPerSecond: 0.006,
  absorptionRestore: 0.75,
  criticalFraction: 0.28,
} as const;
const UTC_DAY_MS = 86_400_000;
const firstDay = Date.UTC(2026, 11, 9);

// Keep this published order stable. It defines the challenge for each UTC date.
const rotation = [
  {
    modifier: 'shrinking',
    label: 'Shrinking Black Hole',
    description:
      'Collect trash to restore your size as the black hole shrinks.',
    seconds: CLEANER_SECONDS,
    radius: CLEANER_RADIUS,
  },
  {
    modifier: 'rush',
    label: 'Rush Hour',
    description: 'Race to clean the city with a shorter timer.',
    seconds: 45,
    radius: CLEANER_RADIUS,
  },
  {
    modifier: 'small',
    label: 'Small Start',
    description:
      'Start with a smaller black hole and grow by collecting trash.',
    seconds: CLEANER_SECONDS,
    radius: 0.4,
  },
];

export type DailyChallenge = (typeof rotation)[number] & {
  date: string;
  endsAt: number;
};

export const dailyChallengeAt = (timestamp: number): DailyChallenge => {
  const midnight = Math.floor(timestamp / UTC_DAY_MS) * UTC_DAY_MS;
  const day = (midnight - firstDay) / UTC_DAY_MS;
  const index = ((day % rotation.length) + rotation.length) % rotation.length;
  return {
    ...rotation[index]!,
    date: new Date(midnight).toISOString().slice(0, 10),
    endsAt: midnight + UTC_DAY_MS,
  };
};

export type DailyResult = {
  date: string;
  modifier: string;
  bestScore: number;
  latestScore: number;
  completed: boolean;
};

export type DailyOverview = {
  challenge: DailyChallenge;
  serverTime: number;
  result: DailyResult | null;
  resultsAvailable: boolean;
};

export type DailyLeaderboard = {
  date: string;
  top: {
    rank: number;
    username: string;
    bestScore: number;
    you: boolean;
  }[];
  personal: { rank: number; bestScore: number } | null;
  total: number;
};

export type DailyEvidence = {
  duration: number;
  outcome: 'active' | 'victory' | 'defeat';
  scoreBoost: { time: number; x: number; y: number; z: number } | undefined;
  pickups: {
    id: number;
    at: number;
    effectsTime: number;
    x: number;
    y: number;
    z: number;
  }[];
};

export const dailyScore = (
  collected: number,
  completed: boolean,
  boosted = 0
) =>
  (collected + boosted) * CLEANER_POINTS +
  (completed ? CLEANER_COMPLETION_BONUS : 0);

export const recordDailyResult = (
  challenge: DailyChallenge,
  previous: DailyResult | undefined,
  score: number,
  completed: boolean
): DailyResult => ({
  date: challenge.date,
  modifier: challenge.label,
  latestScore: score,
  bestScore: Math.max(previous?.bestScore ?? 0, score),
  completed: completed || previous?.completed === true,
});

export const isDailyResult = (value: unknown): value is DailyResult =>
  typeof value === 'object' &&
  value !== null &&
  'date' in value &&
  typeof value.date === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
  'modifier' in value &&
  typeof value.modifier === 'string' &&
  'bestScore' in value &&
  typeof value.bestScore === 'number' &&
  Number.isSafeInteger(value.bestScore) &&
  'latestScore' in value &&
  typeof value.latestScore === 'number' &&
  Number.isSafeInteger(value.latestScore) &&
  'completed' in value &&
  typeof value.completed === 'boolean';
