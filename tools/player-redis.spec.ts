import { context, redis, runWithContext } from '@devvit/web/server';
import { createDevvitTest } from '@devvit/test/server/vitest';
import { expect, vi } from 'vitest';
import { player } from '../src/server/routes/player';
import { createPlayerStore } from '../src/server/game/playerStore';
import { checkStandardResult } from '../src/server/game/standardResult';
import { standardDebris } from '../src/shared/standardGame';
import type { RunEvidence } from '../src/shared/player';

const test = createDevvitTest();
const asUser = (
  userId: string | undefined,
  postId: string,
  work: () => Promise<Response>
) => runWithContext({ ...context, userId, postId }, work);
const get = (path: string) => player.request(path);
const post = (path: string, data: object = {}) =>
  player.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

const standard = (garbage: number, captured = false): RunEvidence => ({
  outcome: 'victory',
  duration: 245010,
  rescue: 180000,
  events: [
    ...standardDebris.slice(0, garbage).map(({ id, x, z }, index) => ({
      kind: 'garbage' as const,
      id,
      at: 1000 + index * 1600,
      x,
      z,
      y: 0.15,
    })),
    ...(captured
      ? [
          {
            kind: 'asteroid' as const,
            id: 1,
            at: 71000,
            spawn: 15,
            rescue: 5000,
          },
        ]
      : []),
  ],
});

test('trusted Reddit identity registers once and works across posts in one installation', async ({
  userId,
}) => {
  const fresh = await asUser(userId, 't3_first', () => get('/profile'));
  expect(await fresh.json()).toEqual({ kind: 'new' });
  const created = await asUser(userId, 't3_first', () =>
    post('/profile', { name: '  Harbor Pilot  ', redditUserId: 't2_other' })
  );
  expect(await created.json()).toMatchObject({
    playerName: 'Harbor Pilot',
    bestScore: 0,
  });
  const stored = await redis.get(`player:${userId}`);
  expect(JSON.parse(stored ?? '{}')).toMatchObject({
    redditUserId: userId,
    totalGamesPlayed: 0,
  });
  const reopened = await asUser(userId, 't3_second', () => get('/profile'));
  const identity = await reopened.json();
  expect(identity).toMatchObject({
    kind: 'registered',
    profile: { playerName: 'Harbor Pilot' },
  });
  expect(identity.profile).not.toHaveProperty('redditUserId');
  const unchanged = await post('/profile', { name: 'Second name' });
  expect(await unchanged.json()).toMatchObject({ playerName: 'Harbor Pilot' });
  const sameName = await asUser('t2_another', 't3_second', () =>
    post('/profile', { name: 'Harbor Pilot' })
  );
  expect(sameName.status).toBe(200);
  expect(await redis.get('player:t2_another')).not.toEqual(stored);
  expect(
    (await asUser(undefined, 't3_second', () => get('/profile'))).status
  ).toBe(200);
  expect(
    await (await asUser(undefined, 't3_second', () => get('/profile'))).json()
  ).toEqual({ kind: 'guest' });
  expect(
    (await asUser(undefined, 't3_second', () => post('/standard/start'))).status
  ).toBe(401);
  expect((await post('/profile', { name: 'a\nb' })).status).toBe(400);
});

test('server calculates points, checks run ownership and updates best and latest separately', async ({
  userId,
}) => {
  let clock = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  await post('/profile', { name: 'Pilot' });
  const first = await (await post('/standard/start')).json();
  const rejected = await post('/standard/finish', {
    ...first,
    result: standard(3, true),
  });
  expect(rejected.status).toBe(400);
  clock += 246000;
  expect(
    (
      await asUser('t2_other', 't3_second', () =>
        post('/standard/finish', { ...first, result: standard(3, true) })
      )
    ).status
  ).toBe(404);
  const accepted = await post('/standard/finish', {
    ...first,
    result: { ...standard(3, true), finalScore: 99999 },
  });
  expect(accepted.status).toBe(200);
  expect(await accepted.json()).toMatchObject({
    score: { garbageScore: 30, asteroidScore: 50, finalScore: 80 },
    previousBest: 0,
    personalBest: true,
    profile: {
      bestScore: 80,
      latestScore: 80,
      bestGarbageScore: 30,
      bestAsteroidScore: 50,
      totalGamesPlayed: 1,
    },
  });
  const replayed = await post('/standard/finish', {
    ...first,
    result: standard(3, true),
  });
  expect(replayed.status).toBe(409);
  expect(await replayed.json()).toMatchObject({ code: 'duplicate' });

  const second = await (await post('/standard/start')).json();
  clock += 246000;
  const lower = await post('/standard/finish', {
    ...second,
    result: standard(2),
  });
  expect(await lower.json()).toMatchObject({
    previousBest: 80,
    personalBest: false,
    profile: {
      bestScore: 80,
      latestScore: 20,
      bestGarbageScore: 30,
      bestAsteroidScore: 50,
      latestGarbageScore: 20,
      latestAsteroidScore: 0,
      totalGarbageCollected: 5,
      totalAsteroidsCaptured: 1,
      totalGamesPlayed: 2,
    },
  });
  const matchedRun = await (await post('/standard/start')).json();
  clock += 246000;
  expect(
    await (
      await post('/standard/finish', {
        ...matchedRun,
        result: standard(3, true),
      })
    ).json()
  ).toMatchObject({
    previousBest: 80,
    personalBest: false,
    profile: { bestScore: 80, latestScore: 80 },
  });
  expect(await (await get('/profile')).json()).toMatchObject({
    kind: 'registered',
    profile: { bestScore: 80, playerName: 'Pilot' },
  });
  expect(await redis.zScore('leaderboard:standard', userId)).toBe(80);
  expect(await redis.zCard('leaderboard:standard')).toBe(1);
});

test('personal bests are isolated by Reddit user ID even when display names match', async ({
  userId,
}) => {
  let clock = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const otherUserId = 't2_personal_best_other';
  const store = createPlayerStore(redis);
  await store.register(userId, 'Same Name');
  await store.register(otherUserId, 'Same Name');
  const { sessionId } = await store.startStandard(userId);
  clock += 246000;
  await store.submitStandard(userId, sessionId, standard(3, true));

  expect((await store.getProfile(userId))?.bestScore).toBe(80);
  expect((await store.getProfile(otherUserId))?.bestScore).toBe(0);
});

test('daily progress is idempotent and preserves checkpoint unlocks after a missed day', async ({
  userId,
}) => {
  let clock = Date.UTC(2026, 0, 1, 12);
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const store = createPlayerStore(redis);
  await store.register(userId, 'Trailblazer');

  const complete = async () => {
    const { sessionId } = await store.startStandard(userId);
    clock += 246000;
    return store.submitStandard(userId, sessionId, standard(1));
  };

  const first = await complete();
  expect(first.profile.journey).toMatchObject({
    currentStreak: 1,
    longestStreak: 1,
    unlockedCheckpoints: 1,
    unlockedMilestones: [1],
  });
  const sameDay = await complete();
  expect(sameDay.profile.journey.currentStreak).toBe(1);

  clock = Date.UTC(2026, 0, 2, 12);
  const secondDay = await complete();
  expect(secondDay.profile.journey).toMatchObject({
    currentStreak: 2,
    longestStreak: 2,
    unlockedCheckpoints: 2,
  });

  clock = Date.UTC(2026, 0, 4, 12);
  const afterBreak = await complete();
  expect(afterBreak.profile.journey).toMatchObject({
    currentStreak: 1,
    longestStreak: 2,
    unlockedCheckpoints: 2,
    unlockedMilestones: [1],
  });
  expect(afterBreak.profile.bestScore).toBe(first.profile.bestScore);

  clock = Date.UTC(2026, 0, 6, 12);
  expect((await store.getProfile(userId))?.journey).toMatchObject({
    currentStreak: 0,
    longestStreak: 2,
    unlockedCheckpoints: 2,
    unlockedMilestones: [1],
  });
});

test('simultaneous valid missions can only add one checkpoint for the same day', async ({
  userId,
}) => {
  let clock = Date.UTC(2026, 0, 1, 12);
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const store = createPlayerStore(redis);
  await store.register(userId, 'Trailblazer');
  const runs = await Promise.all([
    store.startStandard(userId),
    store.startStandard(userId),
  ]);
  const results = await Promise.all(
    runs.map(async ({ sessionId }) => {
      clock += 246000;
      return store.submitStandard(userId, sessionId, standard(1));
    })
  );
  expect(results.map(({ profile }) => profile.journey.currentStreak)).toEqual([
    1, 1,
  ]);
  expect((await store.getProfile(userId))?.journey).toMatchObject({
    currentStreak: 1,
    longestStreak: 1,
    unlockedCheckpoints: 1,
    unlockedMilestones: [1],
  });
});

test('the real sorted-set API returns top ten, deterministic ties and rank beyond the top ten', async ({
  userId,
}) => {
  let clock = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const store = createPlayerStore(redis);
  for (let i = 0; i < 14; i++) {
    const id = i === 0 ? userId : `t2_test${i.toString().padStart(2, '0')}`;
    await store.register(id, i > 11 ? 'Same Name' : `Pilot ${i}`);
    const { sessionId } = await store.startStandard(id);
    clock += 246000;
    await store.submitStandard(
      id,
      sessionId,
      standard(i < 12 ? i : 12, i !== 0)
    );
  }
  const result = await (await get('/standard/leaderboard')).json();
  expect(result.top).toHaveLength(10);
  expect(result.top.slice(0, 2)).toEqual([
    { rank: 1, playerName: 'Same Name', score: 170, you: false },
    { rank: 2, playerName: 'Same Name', score: 170, you: false },
  ]);
  expect(result.rank).toBe(14);
  expect(result.nearby.map((row: { rank: number }) => row.rank)).toEqual([
    12, 13, 14,
  ]);
  expect(result.nearby.at(-1)).toMatchObject({ rank: 14, score: 0, you: true });
  expect(JSON.stringify(result)).not.toContain('redditUserId');
  expect(await redis.zCard('leaderboard:meteor')).toBe(0);
});

test('a Redis watch conflict retries the whole write and a failure is safe to surface', async ({
  userId,
}) => {
  let clock = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const store = createPlayerStore(redis);
  await store.register(userId, 'Nova');
  const { sessionId } = await store.startStandard(userId);
  clock += 246000;
  const watch = redis.watch.bind(redis);
  const watched = vi
    .spyOn(redis, 'watch')
    .mockImplementationOnce(async (...keys) => {
      const transaction = await watch(...keys);
      vi.spyOn(transaction, 'exec').mockImplementationOnce(async () => {
        await transaction.discard();
        return []; // The SDK mock queues writes but does not simulate a real WATCH conflict.
      });
      return transaction;
    });
  expect(
    (await store.submitStandard(userId, sessionId, standard(1))).profile
      .totalGamesPlayed
  ).toBe(1);
  expect(watched).toHaveBeenCalledTimes(2);
  vi.spyOn(redis, 'get').mockRejectedValueOnce(
    new Error('private Redis diagnostic')
  );
  const failure = await get('/profile');
  expect(failure.status).toBe(503);
  expect(await failure.text()).not.toContain('private Redis diagnostic');
  expect((await get('/profile')).status).toBe(200);
});

test('rejects fabricated pickups, repeat events, impossible time, and premature defeat', () => {
  const result = standard(2, true);
  expect(checkStandardResult(result, 246000)?.finalScore).toBe(70);
  expect(
    checkStandardResult(
      { ...result, events: [result.events[0], ...result.events] },
      246000
    )
  ).toBeUndefined();
  expect(
    checkStandardResult(
      {
        ...result,
        events: [{ kind: 'garbage', id: 4, at: 2000, x: -18, y: 0.15, z: 0 }],
      },
      246000
    )
  ).toBeUndefined();
  expect(
    checkStandardResult(
      {
        ...result,
        events: [
          { kind: 'asteroid', id: 14, at: 71000, spawn: 0, rescue: 5000 },
        ],
      },
      246000
    )
  ).toBeUndefined();
  expect(
    checkStandardResult({ ...result, outcome: 'defeat', rescue: 5000 }, 246000)
  ).toBeUndefined();
  expect(checkStandardResult(result, 150000)).toBeUndefined();
});
