import { Hono, type HonoRequest } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { context, redis } from '@devvit/web/server';
import { createDailyStore } from '../game/dailyStore';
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
