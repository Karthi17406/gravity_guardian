import type { standardScore } from './standardGame';

export type ScoreBreakdown = ReturnType<typeof standardScore>;

export type JourneyProgress = {
  currentStreak: number;
  longestStreak: number;
  lastCompletedDay: string | null;
  unlockedCheckpoints: number;
  unlockedMilestones: number[];
};

export type PlayerProfile = {
  playerName: string;
  bestScore: number;
  latestScore: number;
  bestGarbageScore: number;
  bestAsteroidScore: number;
  latestGarbageScore: number;
  latestAsteroidScore: number;
  totalGarbageCollected: number;
  totalAsteroidsCaptured: number;
  totalGamesPlayed: number;
  registeredAt: string;
  lastPlayedAt: string | null;
  journey: JourneyProgress;
};

export type PlayerIdentity =
  { kind: 'guest' | 'new' } | { kind: 'registered'; profile: PlayerProfile };

export type ScoreEvent =
  | { kind: 'garbage'; id: number; at: number; x: number; y: number; z: number }
  | { kind: 'asteroid'; id: number; at: number; spawn: number; rescue: number };

export type RunEvidence = {
  outcome: 'active' | 'victory' | 'defeat';
  duration: number;
  rescue: number;
  events: ScoreEvent[];
};

export type LeaderboardRow = {
  rank: number;
  playerName: string;
  score: number;
  you: boolean;
};
export type StandardLeaderboard = {
  top: LeaderboardRow[];
  nearby: LeaderboardRow[];
  rank: number | null;
};
