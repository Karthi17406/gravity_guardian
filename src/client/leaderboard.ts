import {
  advanceJourney,
  emptyJourney,
  visibleJourney,
} from '../shared/journey.ts';
import type { JourneyProgress } from '../shared/player';

export type ScoreEntry = {
  id: string;
  name: string;
  score: number;
  duration: number;
};

type LocalScore = {
  name: string;
  bestScore: number;
  latestScore: number | null;
  latestRunId: string | null;
};

const SCORE_KEY = 'gravityGuardianScores.v2';
const BEST_KEY = 'gravityGuardianBest.v2';
const SAVE_KEY = 'gravityGuardianLocal.v1';
const LIMIT = 12;

type LocalSave = {
  localPlayerId: string;
  currentPlayer: string;
  scores: ScoreEntry[];
  players: LocalScore[];
  journey: JourneyProgress;
};

const createLocalPlayerId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;

let session: LocalSave = {
  localPlayerId: createLocalPlayerId(),
  currentPlayer: '',
  scores: [],
  players: [],
  journey: emptyJourney(),
};

const nameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();
const validName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name.trim().length > 0 &&
  name.trim().length <= 24;
const validScore = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isScore = (value: unknown): value is ScoreEntry =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  typeof value.id === 'string' &&
  'name' in value &&
  validName(value.name) &&
  'score' in value &&
  validScore(value.score) &&
  'duration' in value &&
  validScore(value.duration);

const isLocalScore = (value: unknown): value is LocalScore =>
  typeof value === 'object' &&
  value !== null &&
  'name' in value &&
  validName(value.name) &&
  'bestScore' in value &&
  validScore(value.bestScore) &&
  'latestScore' in value &&
  (value.latestScore === null || validScore(value.latestScore)) &&
  'latestRunId' in value &&
  (value.latestRunId === null || typeof value.latestRunId === 'string');

const nonnegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const isJourney = (value: unknown): value is JourneyProgress =>
  typeof value === 'object' &&
  value !== null &&
  'currentStreak' in value &&
  nonnegativeInteger(value.currentStreak) &&
  'longestStreak' in value &&
  nonnegativeInteger(value.longestStreak) &&
  'lastCompletedDay' in value &&
  (value.lastCompletedDay === null ||
    (typeof value.lastCompletedDay === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value.lastCompletedDay))) &&
  'unlockedCheckpoints' in value &&
  nonnegativeInteger(value.unlockedCheckpoints) &&
  value.unlockedCheckpoints <= 30 &&
  'unlockedMilestones' in value &&
  Array.isArray(value.unlockedMilestones) &&
  value.unlockedMilestones.every(
    (day: unknown) =>
      typeof day === 'number' && [1, 3, 5, 7, 15, 20, 30].includes(day)
  );

export const rankScores = (scores: readonly ScoreEntry[]) => {
  const unique = new Map<string, ScoreEntry>();
  for (const score of scores) unique.set(score.id, score);
  return [...unique.values()]
    .sort((a, b) => b.score - a.score || a.duration - b.duration)
    .slice(0, LIMIT);
};

const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

const readSave = (): LocalSave => {
  const saved = read(SAVE_KEY);
  if (saved && typeof saved === 'object') {
    return {
      localPlayerId:
        'localPlayerId' in saved && typeof saved.localPlayerId === 'string'
          ? saved.localPlayerId
          : createLocalPlayerId(),
      currentPlayer:
        'currentPlayer' in saved && validName(saved.currentPlayer)
          ? saved.currentPlayer
          : '',
      scores:
        'scores' in saved && Array.isArray(saved.scores)
          ? rankScores(saved.scores.filter(isScore))
          : [],
      players:
        'players' in saved && Array.isArray(saved.players)
          ? saved.players.filter(isLocalScore)
          : [],
      journey:
        'journey' in saved && isJourney(saved.journey)
          ? saved.journey
          : emptyJourney(),
    };
  }

  // Recover the previous browser save, including bests outside the leaderboard.
  const oldScores = read(SCORE_KEY);
  const oldBests = read(BEST_KEY);
  const scores = Array.isArray(oldScores)
    ? rankScores(oldScores.filter(isScore))
    : [];
  const players = new Map<string, LocalScore>();
  const addBest = (name: string, score: number) => {
    const key = nameKey(name);
    const previous = players.get(key);
    players.set(key, {
      name: previous?.name ?? name.trim(),
      bestScore: Math.max(previous?.bestScore ?? 0, score),
      latestScore: null,
      latestRunId: null,
    });
  };
  for (const { name, score } of scores) addBest(name, score);
  if (Array.isArray(oldBests)) {
    for (const entry of oldBests) {
      if (Array.isArray(entry) && validName(entry[0]) && validScore(entry[1]))
        addBest(entry[0], entry[1]);
    }
  }
  return {
    localPlayerId: createLocalPlayerId(),
    currentPlayer:
      players.size === 1 ? (players.values().next().value?.name ?? '') : '',
    scores,
    players: [...players.values()],
    journey: emptyJourney(),
  };
};

let unsaved = false;
const currentSave = () => (unsaved ? session : readSave());
const commit = (save: LocalSave) => {
  session = save;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    unsaved = false;
  } catch {
    // Retain completed runs while this tab remains open if storage is restricted.
    unsaved = true;
  }
};

export const readLocalName = () => currentSave().currentPlayer;
export const readScores = () => currentSave().scores;
export const readLocalJourney = (time = Date.now()) =>
  visibleJourney(currentSave().journey, time);

export const readLocalScore = (name: string) => {
  const key = nameKey(name);
  return currentSave().players.find((player) => nameKey(player.name) === key);
};

export const rememberLocalName = (name: string) => {
  commit({ ...currentSave(), currentPlayer: name.trim() });
};

export const completeLocalMission = (time = Date.now()) => {
  const saved = currentSave();
  const advanced = advanceJourney(saved.journey, time);
  if (advanced.journey !== saved.journey)
    commit({ ...saved, journey: advanced.journey });
  return {
    ...advanced,
    playerId: saved.localPlayerId,
  };
};

export const saveScore = (result: ScoreEntry) => {
  const saved = currentSave();
  const key = nameKey(result.name);
  const previous = saved.players.find((player) => nameKey(player.name) === key);
  if (
    previous?.latestRunId === result.id ||
    saved.scores.some(({ id }) => id === result.id)
  )
    return saved.scores;

  const player: LocalScore = {
    name: result.name,
    bestScore: Math.max(previous?.bestScore ?? 0, result.score),
    latestScore: result.score,
    latestRunId: result.id,
  };
  const scores = rankScores([...saved.scores, result]);
  commit({
    ...saved,
    scores,
    players: [
      ...saved.players.filter((entry) => nameKey(entry.name) !== key),
      player,
    ],
  });
  return scores;
};
