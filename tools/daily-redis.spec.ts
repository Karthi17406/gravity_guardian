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
