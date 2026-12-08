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
  playerId: string;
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

const isLocalScore = (
  value: unknown
): value is Omit<LocalScore, 'playerId'> & { playerId?: string } =>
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

const normalizeLocalScore = (value: unknown): LocalScore | undefined => {
  if (!isLocalScore(value)) return;
  return {
    ...value,
    playerId:
      typeof value.playerId === 'string' && value.playerId.length > 0
        ? value.playerId
        : createLocalPlayerId(),
  };
};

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
    const currentPlayer =
      'currentPlayer' in saved && validName(saved.currentPlayer)
        ? saved.currentPlayer
        : '';
    const scores =
      'scores' in saved && Array.isArray(saved.scores)
        ? rankScores(saved.scores.filter(isScore))
        : [];
    const players =
      'players' in saved && Array.isArray(saved.players)
        ? saved.players
            .map(normalizeLocalScore)
            .filter((entry): entry is LocalScore => entry !== undefined)
        : [];
    return {
      localPlayerId:
        'localPlayerId' in saved && typeof saved.localPlayerId === 'string'
          ? saved.localPlayerId
          : createLocalPlayerId(),
      currentPlayer,
      scores,
      players,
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
      playerId: previous?.playerId ?? createLocalPlayerId(),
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
  const currentPlayer =
    players.size === 1 ? (players.values().next().value?.name ?? '') : '';
  return {
    localPlayerId: createLocalPlayerId(),
    currentPlayer,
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
export const readLocalPersonalBest = (name = '') => {
  const saved = currentSave();
  const playerName = name.trim() || saved.currentPlayer;
  const player = saved.players.find(
    (entry) => nameKey(entry.name) === nameKey(playerName)
  );
  return {
    playerId: player?.playerId ?? saved.localPlayerId,
    playerName: player?.name ?? playerName,
    bestScore: player?.bestScore ?? 0,
    hasPlayed:
      player !== undefined &&
      (player.bestScore > 0 || player.latestScore !== null),
  };
};

export const readLocalPersonalBestById = (playerId: string) => {
  const player = currentSave().players.find(
    (entry) => entry.playerId === playerId
  );
  if (!player) return undefined;
  return {
    playerId: player.playerId,
    playerName: player.name,
    bestScore: player.bestScore,
    hasPlayed: player.bestScore > 0 || player.latestScore !== null,
  };
};

export const readLocalScore = (name: string) => {
  const key = nameKey(name);
  return currentSave().players.find((player) => nameKey(player.name) === key);
};

export const rememberLocalName = (name: string) => {
  const saved = currentSave();
  const previous = saved.players.find(
    (player) => nameKey(player.name) === nameKey(name)
  );
  const player =
    previous ??
    {
      playerId: createLocalPlayerId(),
      name: name.trim(),
      bestScore: 0,
      latestScore: null,
      latestRunId: null,
    };
  const players = previous
    ? saved.players
    : [...saved.players, player];
  commit({
    ...saved,
    currentPlayer: name.trim(),
    players,
  });
  return player.playerId;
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

export const saveScore = (result: ScoreEntry, playerId: string) => {
  const saved = currentSave();
  const previous = saved.players.find(
    (player) => player.playerId === playerId
  );
  if (!previous) throw new Error('Local player identity is unavailable.');
  if (
    previous?.latestRunId === result.id ||
    saved.scores.some(({ id }) => id === result.id)
  )
    return saved.scores;

  const player: LocalScore = {
    playerId: previous?.playerId ?? createLocalPlayerId(),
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
      ...saved.players.filter((entry) => entry.playerId !== playerId),
      player,
    ],
  });
  return scores;
};
