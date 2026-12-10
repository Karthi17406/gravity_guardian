import { Hono, type HonoRequest } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { context, reddit, redis } from '@devvit/web/server';
import { createDailyStore } from '../game/dailyStore';
import { dailyChallengeAt } from '../../shared/dailyChallenge';
import type { PlayerIdentity } from '../../shared/player';
import {
  checkedName,
  createPlayerStore,
  GameDataError,
} from '../game/playerStore';

export const player = new Hono();
const store = createPlayerStore(redis);
const daily = createDailyStore(redis);
const readBody = (request: HonoRequest) =>
  request.json<unknown>().catch(() => {
    throw new GameDataError(400, 'result', 'Invalid request.');
  });
const signedIn = () => {
  const id = context.userId;
  if (!id)
    throw new GameDataError(
      401,
      'identity',
      'Sign in to Reddit to save your scores.'
    );
  return id;
};

player.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  await next();
});
player.use('*', bodyLimit({ maxSize: 32 * 1024 }));
player.onError((error, c) => {
  if (error instanceof GameDataError)
    return c.json({ code: error.code, message: error.message }, error.status);
  console.error('Gravity Guardian persistence request failed.', error.name);
  return c.json(
    {
      code: 'unavailable',
      message: 'Saving is unavailable. You can still play.',
    },
    503
  );
});

player.get('/profile', async (c) => {
  const id = context.userId;
  if (!id) return c.json<PlayerIdentity>({ kind: 'guest' });
  const profile = await store.getProfile(id);
  return c.json<PlayerIdentity>(
    profile ? { kind: 'registered', profile } : { kind: 'new' }
  );
});

player.post('/profile', async (c) => {
  const id = signedIn();
  const input = await readBody(c.req);
  const name =
    input && typeof input === 'object' && 'name' in input
      ? checkedName(input.name)
      : undefined;
  if (!name)
    throw new GameDataError(
      400,
      'name',
      'Enter a display name between 1 and 24 characters.'
    );
  return c.json(await store.register(id, name));
});

player.post('/profile/guidance/start', async (c) =>
  c.json(await store.beginFirstGameplayGuidance(signedIn()))
);

player.post('/standard/start', async (c) =>
  c.json(await store.startStandard(signedIn()))
);

player.post('/standard/finish', async (c) => {
  const id = signedIn();
  const input = await readBody(c.req);
  if (
    !input ||
    typeof input !== 'object' ||
    !('sessionId' in input) ||
    typeof input.sessionId !== 'string' ||
    !('result' in input)
  )
    throw new GameDataError(400, 'result', 'The mission result is missing.');
  return c.json(await store.submitStandard(id, input.sessionId, input.result));
});

player.get('/standard/leaderboard', async (c) =>
  c.json(await store.getLeaderboard('standard', context.userId))
);

player.get('/daily', async (c) => c.json(await daily.today(context.userId)));

const isRedditUserId = (id: string): id is `t2_${string}` =>
  /^t2_[a-z0-9]+$/i.test(id);
const resolveUsername = async (id: string) =>
  isRedditUserId(id) ? (await reddit.getUserById(id))?.username : undefined;

player.get('/daily/leaderboard', async (c) =>
  c.json(await daily.leaderboard(resolveUsername, context.userId))
);

// A result saved after midnight can still show the rankings for its run date.
player.get('/daily/leaderboard/:date', async (c) => {
  const date = c.req.param('date');
  const timestamp = Date.parse(date);
  const today = dailyChallengeAt(Date.now()).date;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== date ||
    date > today
  )
    throw new GameDataError(404, 'date', 'Daily ranking date is unavailable.');
  return c.json(await daily.leaderboard(resolveUsername, context.userId, date));
});

player.get('/daily/history', async (c) =>
  c.json(await daily.history(signedIn()))
);

player.post('/daily/start', async (c) => {
  const id = signedIn();
  if (!(await store.getProfile(id)))
    throw new GameDataError(
      409,
      'profile',
      'Create your player profile first.'
    );
  return c.json(await daily.start(id));
});

player.post('/daily/finish', async (c) => {
  const id = signedIn();
  const input = await readBody(c.req);
  if (
    !input ||
    typeof input !== 'object' ||
    !('sessionId' in input) ||
    typeof input.sessionId !== 'string' ||
    !('result' in input)
  )
    throw new GameDataError(400, 'result', 'The daily result is missing.');
  return c.json(await daily.finish(id, input.sessionId, input.result));
});
