import { randomUUID } from 'node:crypto';
import type { redis } from '@devvit/web/server';
import type {
  LeaderboardRow,
  PlayerProfile,
  ScoreBreakdown,
  StandardLeaderboard,
} from '../../shared/player';
import { checkStandardResult } from './standardResult';

type Database = Pick<
  typeof redis,
  'get' | 'set' | 'watch' | 'zRange' | 'zRank' | 'zCard' | 'mGet'
>;
type StoredProfile = PlayerProfile & { redditUserId: string };
type Run = { owner: string; issuedAt: number; completed: boolean };
export type RankedMode = 'standard';

const playerKey = (id: string) => `player:${id}`;
const guidanceClaimKey = (id: string) => `player:${id}:guidance-claimed`;
const leaderboardKey = (mode: RankedMode) => `leaderboard:${mode}`;
const runKey = (id: string) => `run:standard:${id}`;
const sessionLifetime = 6 * 60 * 60 * 1000;
const validRunId =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const integerFields = [
  'bestScore',
  'latestScore',
  'bestGarbageScore',
  'bestAsteroidScore',
  'latestGarbageScore',
  'latestAsteroidScore',
  'totalGarbageCollected',
  'totalAsteroidsCaptured',
  'totalGamesPlayed',
] satisfies (keyof PlayerProfile)[];

const publicProfile = ({
  redditUserId: _owner,
  ...profile
}: StoredProfile): PlayerProfile => profile;

const parseProfile = (
  id: string,
  data: string | null | undefined
): StoredProfile | undefined => {
  if (data == null) return;
  const value: unknown = JSON.parse(data);
  if (
    typeof value !== 'object' ||
    !value ||
    !('redditUserId' in value) ||
    value.redditUserId !== id ||
    !('playerName' in value) ||
    typeof value.playerName !== 'string' ||
    !('registeredAt' in value) ||
    typeof value.registeredAt !== 'string' ||
    !('lastPlayedAt' in value) ||
    (value.lastPlayedAt !== null && typeof value.lastPlayedAt !== 'string')
  )
    throw new Error('Invalid stored player profile');
  const fields = new Map(Object.entries(value));
  const counters = integerFields.map((key) => {
    const n: unknown = fields.get(key);
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0)
      throw new Error('Invalid stored player totals');
    return n;
  });
  const [
    bestScore = 0,
    latestScore = 0,
    bestGarbageScore = 0,
    bestAsteroidScore = 0,
    latestGarbageScore = 0,
    latestAsteroidScore = 0,
    totalGarbageCollected = 0,
    totalAsteroidsCaptured = 0,
    totalGamesPlayed = 0,
  ] = counters;
  const savedGuidanceState = fields.get('firstGameplayGuidanceSeen');
  let firstGameplayGuidanceSeen: boolean;
  if (savedGuidanceState === undefined)
    firstGameplayGuidanceSeen =
      totalGamesPlayed > 0 || value.lastPlayedAt !== null;
  else if (typeof savedGuidanceState === 'boolean')
    firstGameplayGuidanceSeen =
      savedGuidanceState || totalGamesPlayed > 0 || value.lastPlayedAt !== null;
  else throw new Error('Invalid stored gameplay guidance state');
  return {
    redditUserId: id,
    playerName: value.playerName,
    registeredAt: value.registeredAt,
    lastPlayedAt: value.lastPlayedAt,
    bestScore,
    latestScore,
    bestGarbageScore,
    bestAsteroidScore,
    latestGarbageScore,
    latestAsteroidScore,
    totalGarbageCollected,
    totalAsteroidsCaptured,
    totalGamesPlayed,
    firstGameplayGuidanceSeen,
  };
};

const parseRun = (value: string | null | undefined): Run | undefined => {
  if (!value) return;
  const run: unknown = JSON.parse(value);
  if (
    !run ||
    typeof run !== 'object' ||
    !('owner' in run) ||
    typeof run.owner !== 'string' ||
    !('issuedAt' in run) ||
    typeof run.issuedAt !== 'number' ||
    !Number.isSafeInteger(run.issuedAt) ||
    !('completed' in run) ||
    typeof run.completed !== 'boolean'
  )
    throw new Error('Invalid stored Standard session');
  return { owner: run.owner, issuedAt: run.issuedAt, completed: run.completed };
};

export class GameDataError extends Error {
  constructor(
    readonly status: 400 | 401 | 404 | 409 | 429 | 503,
    readonly code:
      | 'identity'
      | 'name'
      | 'profile'
      | 'session'
      | 'result'
      | 'duplicate'
      | 'busy'
      | 'rate'
      | 'date',
    message: string
  ) {
    super(message);
  }
}

export const checkedName = (value: unknown) => {
  if (typeof value !== 'string') return;
  const name = value.normalize('NFC').trim();
  if (
    name.length >= 1 &&
    name.length <= 24 &&
    !/[\p{Cc}\p{Bidi_Control}]/u.test(name)
  )
    return name;
};

const tally = (
  profile: StoredProfile,
  score: ScoreBreakdown,
  time: number
): StoredProfile => {
  const record = score.finalScore > profile.bestScore;
  return {
    ...profile,
    latestScore: score.finalScore,
    latestGarbageScore: score.garbageScore,
    latestAsteroidScore: score.asteroidScore,
    bestScore: record ? score.finalScore : profile.bestScore,
    bestGarbageScore: record ? score.garbageScore : profile.bestGarbageScore,
    bestAsteroidScore: record ? score.asteroidScore : profile.bestAsteroidScore,
    totalGarbageCollected:
      profile.totalGarbageCollected + score.garbageCollected,
    totalAsteroidsCaptured:
      profile.totalAsteroidsCaptured + score.asteroidsCaptured,
    totalGamesPlayed: profile.totalGamesPlayed + 1,
    lastPlayedAt: new Date(time).toISOString(),
  };
};

export const createPlayerStore = (db: Database, now = () => Date.now()) => {
  const lookup = async (id: string) =>
    parseProfile(id, await db.get(playerKey(id)));
  const requireProfile = async (id: string) => {
    const profile = await lookup(id);
    if (!profile)
      throw new GameDataError(
        409,
        'profile',
        'Create your player profile first.'
      );
    return profile;
  };

  return {
    async getProfile(id: string) {
      const profile = await lookup(id);
      return profile ? publicProfile(profile) : null;
    },
    async beginFirstGameplayGuidance(id: string) {
      const key = playerKey(id);
      const current = await lookup(id);
      if (!current)
        throw new GameDataError(
          409,
          'profile',
          'Create your player profile first.'
        );
      if (current.firstGameplayGuidanceSeen)
        return { profile: publicProfile(current), showGuidance: false };
      for (let attempt = 0; attempt < 5; attempt++) {
        const transaction = await db.watch(key);
        let stage: 'watching' | 'queued' | 'executed' = 'watching';
        try {
          const stored = await db.get(key);
          const profile = parseProfile(id, stored);
          if (!profile)
            throw new GameDataError(
              409,
              'profile',
              'Create your player profile first.'
            );
          if (profile.firstGameplayGuidanceSeen)
            return { profile: publicProfile(profile), showGuidance: false };

          const updated = { ...profile, firstGameplayGuidanceSeen: true };
          await transaction.multi();
          stage = 'queued';
          await transaction.set(key, JSON.stringify(updated));
          stage = 'executed';
          let result: unknown;
          try {
            result = await transaction.exec();
          } catch (error) {
            if ((await db.get(key)) !== stored) continue;
            throw error;
          }
          if (!Array.isArray(result) || !result.length) continue;
          if (result[0] !== 'OK')
            throw new Error('Invalid Redis guidance transaction response');
          const claim = await db.set(guidanceClaimKey(id), '1', { nx: true });
          if (claim === 'OK')
            return { profile: publicProfile(updated), showGuidance: true };
          if (claim) throw new Error('Invalid Redis guidance claim response');
          return { profile: publicProfile(updated), showGuidance: false };
        } finally {
          if (stage === 'watching') await transaction.unwatch();
          if (stage === 'queued') await transaction.discard();
        }
      }
      throw new GameDataError(503, 'busy', 'Saving is busy. Try again.');
    },
    async register(id: string, name: string) {
      const profile: StoredProfile = {
        redditUserId: id,
        playerName: name,
        bestScore: 0,
        latestScore: 0,
        bestGarbageScore: 0,
        bestAsteroidScore: 0,
        latestGarbageScore: 0,
        latestAsteroidScore: 0,
        totalGarbageCollected: 0,
        totalAsteroidsCaptured: 0,
        totalGamesPlayed: 0,
        firstGameplayGuidanceSeen: false,
        registeredAt: new Date(now()).toISOString(),
        lastPlayedAt: null,
      };
      await db.set(playerKey(id), JSON.stringify(profile), { nx: true });
      return publicProfile(await requireProfile(id));
    },
    async startStandard(id: string) {
      await requireProfile(id);
      const sessionId = randomUUID();
      const issuedAt = now();
      const run: Run = { owner: id, issuedAt, completed: false };
      await db.set(runKey(sessionId), JSON.stringify(run), {
        expiration: new Date(issuedAt + sessionLifetime),
      });
      return { sessionId };
    },
    async submitStandard(id: string, sessionId: string, evidence: unknown) {
      if (!validRunId.test(sessionId))
        throw new GameDataError(404, 'session', 'This mission has expired.');
      const key = runKey(sessionId);
      const profileKey = playerKey(id);
      for (let attempt = 0; attempt < 5; attempt++) {
        const transaction = await db.watch(key, profileKey);
        let stage: 'watching' | 'queued' | 'executed' = 'watching';
        try {
          const [stored, rawProfile] = await db.mGet([key, profileKey]);
          const run = parseRun(stored);
          const at = now();
          if (!run || run.owner !== id || at >= run.issuedAt + sessionLifetime)
            throw new GameDataError(
              404,
              'session',
              'This mission has expired.'
            );
          if (run.completed)
            throw new GameDataError(
              409,
              'duplicate',
              'This mission was already saved.'
            );
          const profile = parseProfile(id, rawProfile);
          if (!profile)
            throw new GameDataError(
              409,
              'profile',
              'Create your player profile first.'
            );
          const score = checkStandardResult(evidence, at - run.issuedAt);
          if (!score)
            throw new GameDataError(
              400,
              'result',
              'This mission result could not be verified.'
            );

          const updated = tally(profile, score, at);
          const record =
            !profile.totalGamesPlayed || updated.bestScore > profile.bestScore;
          await transaction.multi();
          stage = 'queued';
          await transaction.set(profileKey, JSON.stringify(updated));
          await transaction.set(
            key,
            JSON.stringify({ ...run, completed: true }),
            {
              expiration: new Date(run.issuedAt + sessionLifetime),
            }
          );
          if (record)
            await transaction.zAdd(leaderboardKey('standard'), {
              member: id,
              score: updated.bestScore,
            });
          stage = 'executed';
          let result: unknown;
          try {
            result = await transaction.exec();
          } catch (error) {
            // A concurrent write can surface as an RPC error rather than an empty EXEC.
            const [currentRun, currentProfile] = await db.mGet([
              key,
              profileKey,
            ]);
            if (currentRun !== stored || currentProfile !== rawProfile)
              continue;
            throw error;
          }
          if (!Array.isArray(result) || !result.length) continue;
          if (
            result[0] !== 'OK' ||
            result[1] !== 'OK' ||
            (record && typeof result[2] !== 'number')
          )
            throw new Error('Invalid Redis transaction response');
          return {
            score,
            profile: publicProfile(updated),
            previousBest: profile.bestScore,
            personalBest: score.finalScore > profile.bestScore,
          };
        } finally {
          if (stage === 'watching') await transaction.unwatch();
          if (stage === 'queued') await transaction.discard();
        }
      }
      throw new GameDataError(503, 'busy', 'Saving is busy. Try again.');
    },
    async getLeaderboard(
      mode: RankedMode,
      id?: string
    ): Promise<StandardLeaderboard> {
      const key = leaderboardKey(mode);
      // Devvit's ZRANK is ascending. Reverse rank uses the same score and member tie-break as reverse ZRANGE.
      for (let attempt = 0; attempt < 4; attempt++) {
        const [top, ascending, count] = await Promise.all([
          db.zRange(key, 0, 9, { by: 'rank', reverse: true }),
          id ? db.zRank(key, id) : undefined,
          id ? db.zCard(key) : 0,
        ]);
        const rank = ascending === undefined ? null : count - ascending;
        if (rank !== null && rank < 1) continue;
        const start = rank === null ? 0 : Math.max(rank - 3, 0);
        const nearby =
          rank === null
            ? []
            : await db.zRange(key, start, rank + 1, {
                by: 'rank',
                reverse: true,
              });
        if (rank !== null && nearby[rank - 1 - start]?.member !== id) continue;
        const members = [
          ...new Set([...top, ...nearby].map(({ member }) => member)),
        ];
        const names = new Map<string, string>();
        if (members.length) {
          const profiles = await db.mGet(members.map(playerKey));
          members.forEach((member, index) => {
            const profile = parseProfile(member, profiles[index]);
            if (profile) names.set(member, profile.playerName);
          });
        }
        const rows = (results: typeof top, offset: number): LeaderboardRow[] =>
          results.flatMap(({ member, score }, index) => {
            const playerName = names.get(member);
            return playerName
              ? [
                  {
                    rank: offset + index + 1,
                    playerName,
                    score,
                    you: member === id,
                  },
                ]
              : [];
          });
        return { rank, top: rows(top, 0), nearby: rows(nearby, start) };
      }
      throw new GameDataError(503, 'busy', 'Rankings are updating. Try again.');
    },
  };
};
