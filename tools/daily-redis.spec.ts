import { context, redis, runWithContext } from '@devvit/web/server';
import { createDevvitTest } from '@devvit/test/server/vitest';
import { expect, vi } from 'vitest';
import { player } from '../src/server/routes/player';
import { roadDebris } from '../src/shared/cityCleaner';

const test = createDevvitTest();
const get = (path: string) => player.request(path);
const post = (path: string, body: object = {}) =>
  player.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const otherPost = (work: () => Promise<Response>) =>
  runWithContext({ ...context, postId: 't3_second' }, work);

test('players share UTC rotation, runs stay pinned to their start date, and old results stay accessible across posts', async ({
  userId,
}) => {
  let now = Date.parse('2026-12-09T23:59:30Z');
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  await post('/profile', { name: 'Nova' });
  const first = await (await get('/daily')).json();
  const guest = await runWithContext({ ...context, userId: undefined }, () =>
    get('/daily')
  );
  expect((await guest.json()).challenge).toEqual(first.challenge);
  const another = await runWithContext(
    { ...context, userId: 't2_another' },
    () => get('/daily')
  );
  expect((await another.json()).challenge).toEqual(first.challenge);
  expect(
    (await (await otherPost(() => get('/daily'))).json()).challenge
  ).toEqual(first.challenge);

  const run = await (await post('/daily/start')).json();
  expect(run.challenge).toEqual(first.challenge);
  now += 60_000;
  const today = await (await get('/daily')).json();
  expect(today.challenge).toMatchObject({
    date: '2026-12-10',
    modifier: 'rush',
  });
  expect(today.result).toBeNull();

  let at = 950;
  let previous = { x: -18, z: 0 };
  const pickups = roadDebris().map(({ id, x, z }) => {
    at += Math.ceil((Math.hypot(x - previous.x, z - previous.z) / 27) * 1000);
    previous = { x, z };
    return { id, at, effectsTime: at / 1000, x, z, y: 0.15 };
  });
  const evidence = {
    duration: at,
    outcome: 'victory',
    pickups,
    date: '2026-12-10',
    score: 99999,
  };
  const forged = await runWithContext({ ...context, userId: 't2_other' }, () =>
    post('/daily/finish', { sessionId: run.sessionId, result: evidence })
  );
  expect(forged.status).toBe(404);
  const finish = await otherPost(() =>
    post('/daily/finish', { sessionId: run.sessionId, result: evidence })
  );
  expect(finish.status).toBe(200);
  const result = await finish.json();
  expect(result).toMatchObject({
    date: '2026-12-09',
    bestScore: 4400,
    latestScore: 4400,
    completed: true,
  });
  expect(
    await (
      await post('/daily/finish', {
        sessionId: run.sessionId,
        result: evidence,
      })
    ).json()
  ).toEqual(result);
  expect(await (await otherPost(() => get('/daily/history'))).json()).toEqual([
    result,
  ]);
  expect((await (await get('/daily')).json()).result).toBeNull();
  expect(await redis.zCard('leaderboard:standard')).toBe(0);
  expect(await (await get('/daily/leaderboard')).json()).toEqual({
    date: '2026-12-10',
    top: [],
    personal: null,
    total: 0,
  });
  const previousBoard = await (
    await get('/daily/leaderboard/2026-12-09')
  ).json();
  expect(previousBoard.personal).toEqual({ rank: 1, bestScore: 4400 });
  expect(previousBoard.total).toBe(1);
  expect(await redis.zScore('leaderboard:daily:2026-12-09', userId)).toBe(4400);
  expect((await get('/daily/leaderboard/2026-02-30')).status).toBe(404);
  expect(
    await redis.hGet(`daily:results:${userId}`, '2026-12-10')
  ).toBeUndefined();
});

test('the current date shows a player’s saved attempt without leaking it to other accounts', async () => {
  let now = Date.parse('2026-12-11T12:00:00Z');
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  await post('/profile', { name: 'Nova' });
  const run = await (await post('/daily/start')).json();
  expect(run.challenge.modifier).toBe('small');
  now += 60_000;
  const pickup = {
    id: 15,
    x: -62.9,
    z: -48,
    y: 0.15,
    at: 4800,
    effectsTime: 4.8,
  };
  const finish = await post('/daily/finish', {
    sessionId: run.sessionId,
    result: {
      duration: 60000,
      outcome: 'defeat',
      scoreBoost: { time: 3, x: -28, z: -48, y: 0.15 },
      pickups: [pickup],
    },
  });
  expect(finish.status).toBe(200);
  const current = await (await otherPost(() => get('/daily'))).json();
  expect(current.result).toMatchObject({
    completed: false,
    bestScore: 100,
    date: '2026-12-11',
  });
  const other = await runWithContext({ ...context, userId: 't2_other' }, () =>
    get('/daily')
  );
  expect((await other.json()).result).toBeNull();
});

const rankingDate = '2026-12-11';
const rankingKey = `leaderboard:daily:${rankingDate}`;
const rankings = '/daily/leaderboard';
const rankedEvidence = (count: number) => ({
  duration: 60000,
  outcome: 'defeat',
  score: 999999,
  username: 'untrusted_name',
  pickups: roadDebris()
    .slice(0, count)
    .map(({ id, x, z }, index) => ({
      id,
      x,
      z,
      y: 0.15,
      at: 1000 * (index + 1),
      effectsTime: index + 1,
    })),
});

test('verified replays only move the best up and concurrent finishes preserve one entry', async ({
  userId,
}) => {
  let now = Date.parse(`${rankingDate}T12:00:00Z`);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  await post('/profile', { name: 'Custom profile' });
  const start = async () => {
    const response = await post('/daily/start');
    expect(response.status).toBe(200);
    now += 60000;
    return (await response.json()).sessionId;
  };
  const finish = (sessionId: string, count: number) =>
    post('/daily/finish', { sessionId, result: rankedEvidence(count) });
  const first = await start();
  const invalid = rankedEvidence(1);
  invalid.pickups[0]!.x = 219;
  expect(
    (await post('/daily/finish', { sessionId: first, result: invalid })).status
  ).toBe(400);
  expect(await redis.zCard(rankingKey)).toBe(0);
  expect(await (await finish(first, 1)).json()).toMatchObject({
    bestScore: 50,
  });
  expect(await (await finish(first, 4)).json()).toMatchObject({
    bestScore: 50,
  });
  expect(await (await finish(await start(), 3)).json()).toMatchObject({
    bestScore: 150,
    latestScore: 150,
  });
  expect(await (await finish(await start(), 1)).json()).toMatchObject({
    bestScore: 150,
    latestScore: 50,
  });
  const lower = await start();
  const higher = await start();
  const submissions = await Promise.all([finish(lower, 2), finish(higher, 4)]);
  expect(submissions.map(({ status }) => status)).toEqual([200, 200]);
  expect(await redis.zScore(rankingKey, userId)).toBe(200);
  expect(await redis.zCard(rankingKey)).toBe(1);
  expect(await (await get(rankings)).json()).toMatchObject({
    personal: { rank: 1, bestScore: 200 },
  });
  expect(await (await get('/daily/history')).json()).toMatchObject([
    { date: rankingDate, bestScore: 200 },
  ]);
  expect(await redis.zCard('leaderboard:standard')).toBe(0);
});

test('public Top 10 uses trusted usernames, tie order, and private viewer rank', async ({
  userId,
  username,
  mocks,
}) => {
  let now = Date.parse(`${rankingDate}T12:00:00Z`);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const asPlayer = (id: string | undefined, work: () => Promise<Response>) =>
    runWithContext({ ...context, userId: id }, work);
  const other = 't2_zzz';
  mocks.reddit.users.addUser({ id: other, name: 'TrustedRival' });
  for (const id of [userId, other]) {
    await asPlayer(id, () =>
      post('/profile', { name: 'User-chosen display name' })
    );
    const run = await (await asPlayer(id, () => post('/daily/start'))).json();
    now += 60000;
    const finish = await asPlayer(id, () =>
      post('/daily/finish', {
        sessionId: run.sessionId,
        result: rankedEvidence(1),
      })
    );
    expect(finish.status).toBe(200);
  }
  const tiedIds = [userId, other].sort().reverse();
  const tiedNames = tiedIds.map((id) =>
    id === userId ? username : 'TrustedRival'
  );
  const tied = await (await get(rankings)).json();
  expect(tied.top).toEqual(
    tiedNames.map((username, index) => ({
      rank: index + 1,
      username,
      bestScore: 50,
      you: tiedIds[index] === userId,
    }))
  );
  expect(tied.personal).toEqual({
    rank: tiedIds.indexOf(userId) + 1,
    bestScore: 50,
  });

  await redis.zAdd(
    rankingKey,
    ...Array.from({ length: 10 }, (_, index) => ({
      member: `t2_seed${index}`,
      score: 200 + index,
    }))
  );
  const guest = await (await asPlayer(undefined, () => get(rankings))).json();
  expect(guest.total).toBe(12);
  expect(guest.top).toHaveLength(10);
  expect(guest.top[0]).toEqual({
    rank: 1,
    username: 'Player',
    bestScore: 209,
    you: false,
  });
  expect(guest.personal).toBeNull();
  expect(JSON.stringify(guest)).not.toContain('t2_');
  const personal = await (await get(rankings)).json();
  expect(personal.personal).toEqual({
    rank: 11 + tiedIds.indexOf(userId),
    bestScore: 50,
  });
  expect(personal.top.every(({ you }: { you: boolean }) => !you)).toBe(true);
  const unranked = await (
    await asPlayer('t2_unranked', () => get(rankings))
  ).json();
  expect(unranked.personal).toBeNull();
});

test('older daily records join the board on a verified replay without losing history', async ({
  userId,
}) => {
  let now = Date.parse(`${rankingDate}T12:00:00Z`);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  await post('/profile', { name: 'Returning player' });
  await redis.hSet(`daily:results:${userId}`, {
    [rankingDate]: JSON.stringify({
      date: rankingDate,
      modifier: 'Small Start',
      bestScore: 900,
      latestScore: 850,
      completed: true,
    }),
    '2026-12-10': JSON.stringify({
      date: '2026-12-10',
      modifier: 'Rush Hour',
      bestScore: 600,
      latestScore: 600,
      completed: false,
    }),
  });
  expect(await (await get(rankings)).json()).toMatchObject({
    personal: null,
    total: 0,
  });
  const run = await (await post('/daily/start')).json();
  expect((await post('/daily/start')).status).toBe(429);
  now += 60000;
  const response = await post('/daily/finish', {
    sessionId: run.sessionId,
    result: rankedEvidence(0),
  });
  expect(await response.json()).toMatchObject({
    bestScore: 900,
    latestScore: 0,
    completed: true,
  });
  expect(await redis.zScore(rankingKey, userId)).toBe(900);
  expect(await (await get('/daily/history')).json()).toMatchObject([
    { date: rankingDate, bestScore: 900 },
    { date: '2026-12-10', bestScore: 600 },
  ]);
});

test('a verified zero-point first finish still counts as a ranked player', async ({
  userId,
}) => {
  let now = Date.parse(`${rankingDate}T12:00:00Z`);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  await post('/profile', { name: 'Pilot' });
  const run = await (await post('/daily/start')).json();
  now += 60000;
  const finish = await post('/daily/finish', {
    sessionId: run.sessionId,
    result: rankedEvidence(0),
  });
  expect(finish.status).toBe(200);
  expect(await redis.zScore(rankingKey, userId)).toBe(0);
  expect(await (await get(rankings)).json()).toMatchObject({
    total: 1,
    personal: { rank: 1, bestScore: 0 },
  });
});
