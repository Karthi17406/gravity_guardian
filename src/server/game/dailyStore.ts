import { randomUUID } from 'node:crypto';
import type { redis } from '@devvit/web/server';
import { roadDebris, SCORE_BOOST } from '../../shared/cityCleaner';
import {
  dailyChallengeAt,
  dailyScore,
  isDailyResult,
  recordDailyResult,
  SHRINKING_BLACK_HOLE,
  type DailyChallenge,
  type DailyLeaderboard,
  type DailyOverview,
  type DailyResult,
} from '../../shared/dailyChallenge';
import { STANDARD_START } from '../../shared/standardGame';
import { GameDataError } from './playerStore';

type Database = Pick<
  typeof redis,
  'get' | 'set' | 'watch' | 'hGet' | 'hGetAll' | 'zScore'
>;
const resultKey = (owner: string) => `daily:results:${owner}`;
const rankingKey = (date: string) => `leaderboard:daily:${date}`;
const startLimitKey = (owner: string) => `daily:start-limit:${owner}`;
const runKey = (id: string) => `run:daily:${id}`;
const lifetime = 6 * 60 * 60 * 1000;
const startCooldown = 1000;
const validSession =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const layout = roadDebris();

const parseResult = (stored?: string): DailyResult | undefined => {
  if (stored === undefined) return;
  const result: unknown = JSON.parse(stored);
  if (!isDailyResult(result)) throw new Error('Invalid saved daily result.');
  return result;
};

const parseRun = (stored?: string) => {
  if (stored === undefined) return;
  const run: unknown = JSON.parse(stored);
  if (
    !run ||
    typeof run !== 'object' ||
    !('owner' in run) ||
    typeof run.owner !== 'string' ||
    !('startedAt' in run) ||
    typeof run.startedAt !== 'number' ||
    !Number.isSafeInteger(run.startedAt) ||
    !('saved' in run) ||
    typeof run.saved !== 'boolean'
  )
    throw new Error('Invalid saved daily session.');
  return { owner: run.owner, startedAt: run.startedAt, saved: run.saved };
};

const inRange = (
  value: unknown,
  minimum: number,
  maximum: number
): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= minimum &&
  value <= maximum;

// The server scores bounded client evidence. These checks do not replay the
// physics, prove the route was played, or verify each frame of shrinking.
const checkResult = (
  value: unknown,
  challenge: DailyChallenge,
  elapsed: number
) => {
  const limit = challenge.seconds * 1000;
  if (
    !value ||
    typeof value !== 'object' ||
    !('duration' in value) ||
    !inRange(value.duration, 750, Math.min(limit, elapsed + 1000)) ||
    !Number.isSafeInteger(value.duration) ||
    !('outcome' in value) ||
    (value.outcome !== 'victory' && value.outcome !== 'defeat') ||
    !('pickups' in value) ||
    !Array.isArray(value.pickups) ||
    value.pickups.length > layout.length
  )
    return;

  const completed = value.outcome === 'victory';
  if (completed !== (value.pickups.length === layout.length)) return;
  // Shrinking can end a run just before the 50-second mark. Other defeats require the timer.
  const earliestDefeat =
    challenge.modifier === 'shrinking'
      ? ((challenge.radius - SHRINKING_BLACK_HOLE.minimumRadius) /
          SHRINKING_BLACK_HOLE.shrinkPerSecond) *
          1000 -
        500
      : limit - 1;
  if (!completed && value.duration < earliestDefeat) return;
  const scoreBoost = 'scoreBoost' in value ? value.scoreBoost : undefined;
  let boostedFrom = Infinity;
  if (scoreBoost !== undefined) {
    if (
      !scoreBoost ||
      typeof scoreBoost !== 'object' ||
      !('time' in scoreBoost) ||
      !inRange(scoreBoost.time, 0, value.duration / 1000 + 0.11) ||
      !('x' in scoreBoost) ||
      !inRange(scoreBoost.x, SCORE_BOOST.x - 18, SCORE_BOOST.x + 18) ||
      !('y' in scoreBoost) ||
      !inRange(scoreBoost.y, 0, 3.15) ||
      !('z' in scoreBoost) ||
      !inRange(scoreBoost.z, SCORE_BOOST.z - 18, SCORE_BOOST.z + 18) ||
      Math.hypot(scoreBoost.x - SCORE_BOOST.x, scoreBoost.z - SCORE_BOOST.z) >
        18
    )
      return;
    boostedFrom = scoreBoost.time;
  }
  const ids = new Set();
  let boosted = 0;
  let lastEffectsTime = 0;
  let previous = { ...STANDARD_START, at: 0 };
  for (const pickup of value.pickups) {
    if (
      !pickup ||
      typeof pickup !== 'object' ||
      !inRange(pickup.id, 0, layout.length - 1) ||
      !Number.isSafeInteger(pickup.id) ||
      ids.has(pickup.id) ||
      !inRange(pickup.at, Math.max(750, previous.at), value.duration) ||
      !inRange(pickup.effectsTime, lastEffectsTime, pickup.at / 1000 + 0.11) ||
      !inRange(pickup.x, -220, 220) ||
      !inRange(pickup.y, 0, 16) ||
      !inRange(pickup.z, -310, 45)
    )
      return;
    const item = layout[pickup.id];
    if (
      !item ||
      Math.hypot(pickup.x - item.x, pickup.y - 0.55, pickup.z - item.z) > 12 ||
      Math.hypot(pickup.x - previous.x, pickup.z - previous.z) >
        31 * ((pickup.at - previous.at) / 1000 + 0.9)
    )
      return;
    ids.add(pickup.id);
    lastEffectsTime = pickup.effectsTime;
    if (
      lastEffectsTime >= boostedFrom &&
      lastEffectsTime < boostedFrom + SCORE_BOOST.seconds
    )
      boosted++;
    previous = { x: pickup.x, z: pickup.z, at: pickup.at };
  }
  return { score: dailyScore(ids.size, completed, boosted), completed };
};

export const createDailyStore = (db: Database, now = () => Date.now()) => ({
  async today(owner?: string): Promise<DailyOverview> {
    const serverTime = now();
    const challenge = dailyChallengeAt(serverTime);
    try {
      const result = owner
        ? parseResult(await db.hGet(resultKey(owner), challenge.date))
        : undefined;
      return {
        challenge,
        serverTime,
        result: result ?? null,
        resultsAvailable: true,
      };
    } catch {
      // Today's challenge comes from the clock even if scores cannot be read.
      return { challenge, serverTime, result: null, resultsAvailable: false };
    }
  },
  async history(owner: string) {
    const results = await db.hGetAll(resultKey(owner));
    return Object.values(results)
      .flatMap((stored) => parseResult(stored) ?? [])
      .sort((a, b) => b.date.localeCompare(a.date));
  },
  async leaderboard(
    resolveUsername: (id: string) => Promise<string | undefined>,
    owner?: string,
    date = dailyChallengeAt(now()).date
  ): Promise<DailyLeaderboard> {
    const key = rankingKey(date);
    for (let attempt = 0; attempt < 5; attempt++) {
      const transaction = await db.watch(key);
      let stage: 'watching' | 'queued' | 'executed' = 'watching';
      try {
        await transaction.multi();
        stage = 'queued';
        // Redis reverse order sorts ties by descending lexicographic member ID.
        // Subtracting ascending ZRANK from the size gives that same order.
        await transaction.zRange(key, 0, 9, { by: 'rank', reverse: true });
        await transaction.zCard(key);
        if (owner) {
          await transaction.zRank(key, owner);
          await transaction.zScore(key, owner);
        }
        stage = 'executed';
        let reply: unknown;
        try {
          reply = await transaction.exec();
        } catch {
          // Devvit may report a WATCH conflict as an RPC error.
          continue;
        }
        if (!Array.isArray(reply) || !reply.length) continue;
        const [range, total, ascendingRank, bestScore]: unknown[] = reply;
        if (
          !range ||
          typeof range !== 'object' ||
          !('members' in range) ||
          !Array.isArray(range.members) ||
          typeof total !== 'number'
        )
          throw new Error('Invalid daily ranking transaction response.');
        const top = await Promise.all(
          range.members.map(async (entry: unknown, index) => {
            if (
              !entry ||
              typeof entry !== 'object' ||
              !('member' in entry) ||
              typeof entry.member !== 'string' ||
              !('score' in entry) ||
              typeof entry.score !== 'number'
            )
              throw new Error('Invalid daily ranking entry.');
            const id = entry.member;
            const username = await resolveUsername(id).catch(() => undefined);
            return {
              rank: index + 1,
              username: username || 'Player',
              bestScore: entry.score,
              you: id === owner,
            };
          })
        );
        return {
          date,
          top,
          personal:
            owner &&
            typeof ascendingRank === 'number' &&
            ascendingRank >= 0 &&
            ascendingRank < total &&
            typeof bestScore === 'number'
              ? { rank: total - ascendingRank, bestScore }
              : null,
          total,
        };
      } finally {
        if (stage === 'watching') await transaction.unwatch();
        if (stage === 'queued') await transaction.discard();
      }
    }
    throw new GameDataError(503, 'busy', 'Rankings are updating. Try again.');
  },
  async start(owner: string) {
    const startedAt = now();
    const allowed = await db.set(startLimitKey(owner), '1', {
      nx: true,
      expiration: new Date(startedAt + startCooldown),
    });
    if (!allowed)
      throw new GameDataError(
        429,
        'rate',
        'Wait a moment before starting another daily run.'
      );
    const challenge = dailyChallengeAt(startedAt);
    const sessionId = randomUUID();
    await db.set(
      runKey(sessionId),
      JSON.stringify({ owner, startedAt, saved: false }),
      {
        expiration: new Date(startedAt + lifetime),
      }
    );
    return { challenge, sessionId };
  },
  async finish(owner: string, sessionId: string, evidence: unknown) {
    const expired = () =>
      new GameDataError(404, 'session', 'This daily run has expired.');
    if (!validSession.test(sessionId)) throw expired();
    const key = runKey(sessionId);
    const results = resultKey(owner);
    for (let attempt = 0; attempt < 5; attempt++) {
      const transaction = await db.watch(key, results);
      let stage: 'watching' | 'queued' | 'executed' = 'watching';
      try {
        const stored = await db.get(key);
        const run = parseRun(stored);
        const elapsed = now() - (run?.startedAt ?? 0);
        if (!run || run.owner !== owner || elapsed < 0 || elapsed >= lifetime)
          throw expired();
        const challenge = dailyChallengeAt(run.startedAt);
        const previousRaw = await db.hGet(results, challenge.date);
        const previous = parseResult(previousRaw);
        if (run.saved && previous) return previous;
        const verified = checkResult(evidence, challenge, elapsed);
        if (!verified)
          throw new GameDataError(
            400,
            'result',
            'This daily result could not be verified.'
          );
        const result = recordDailyResult(
          challenge,
          previous,
          verified.score,
          verified.completed
        );
        const ranking = rankingKey(challenge.date);
        // Older personal records enter the ranking on the next verified finish
        // for that date. The personal hash is watched by every same-player save.
        const rankedBest = await db.zScore(ranking, owner);
        const updateRanking =
          typeof rankedBest !== 'number' || result.bestScore > rankedBest;
        await transaction.multi();
        stage = 'queued';
        await transaction.hSet(results, {
          [challenge.date]: JSON.stringify(result),
        });
        await transaction.set(key, JSON.stringify({ ...run, saved: true }), {
          expiration: new Date(run.startedAt + lifetime),
        });
        if (updateRanking)
          await transaction.zAdd(ranking, {
            member: owner,
            score: result.bestScore,
          });
        stage = 'executed';
        let reply: unknown;
        try {
          reply = await transaction.exec();
        } catch (error) {
          const [latestRun, latestResult] = await Promise.all([
            db.get(key),
            db.hGet(results, challenge.date),
          ]);
          if (latestRun !== stored || latestResult !== previousRaw) continue;
          throw error;
        }
        if (!Array.isArray(reply) || !reply.length) continue;
        if (
          typeof reply[0] !== 'number' ||
          reply[1] !== 'OK' ||
          (updateRanking && typeof reply[2] !== 'number')
        )
          throw new Error('Invalid daily score transaction response.');
        return result;
      } finally {
        if (stage === 'watching') await transaction.unwatch();
        if (stage === 'queued') await transaction.discard();
      }
    }
    throw new GameDataError(503, 'busy', 'Saving is busy. Try again.');
  },
});
