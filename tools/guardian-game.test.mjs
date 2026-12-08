import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Box3,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Ray,
  Scene,
  Vector3,
} from 'three';
import {
  createGuardianVisual,
  positionGuardianVisual,
} from '../src/client/guardianVisual.ts';
import { createGuardianMotion } from '../src/client/guardianMotion.ts';
import { rankScores } from '../src/client/leaderboard.ts';
import { createCityCamera } from '../src/client/cityCamera.ts';
import {
  ASTEROID_SIZE_WARNING,
  createCityDefense,
} from '../src/client/cityDefense.ts';

const frame = 1 / 60;
const roof = new Box3(new Vector3(-4, 0, -4), new Vector3(4, 15, 4));
const up = new Vector3(0, 1, 0);

test('a road click routes around a solid building and reaches the exact destination', () => {
  const position = new Vector3(-12, 0.15, 0);
  const motion = createGuardianMotion(
    position,
    (x, z) => Math.abs(x) < 30 && Math.abs(z) < 30,
    [],
    [roof]
  );
  const aim = new Vector3();
  const idle = new Vector3();
  const target = motion.pick(
    new Ray(new Vector3(13, 20, 2), new Vector3(0, -1, 0)),
    aim
  );
  assert.ok(target);
  assert.deepEqual(target.toArray(), [13, 0.15, 2]);
  motion.go(target);
  for (let i = 0; i < 180; i++) {
    const previous = position.clone();
    motion.update(frame, idle);
    assert.ok(!roof.containsPoint(position));
    assert.ok(previous.distanceTo(position) < 1);
    assert.equal(position.y, 0.15);
  }
  assert.deepEqual(position.toArray(), [13, 0.15, 2]);
  assert.equal(
    motion.pick(new Ray(new Vector3(13, 20, 2), up), aim),
    undefined
  );
  assert.equal(
    motion.pick(new Ray(new Vector3(100, 20, 2), new Vector3(0, -1, 0)), aim),
    undefined
  );
});

test('road clicks stay on land and reach the destination over a connector', () => {
  const position = new Vector3(-8, 0.15, 0);
  const supports = (x, z) =>
    Math.abs(x) < 30 &&
    Math.abs(z) < 30 &&
    (Math.abs(x) > 3 || Math.abs(z - 8) < 2);
  const motion = createGuardianMotion(position, supports, [
    new Vector3(-4, 0.15, 8),
    new Vector3(4, 0.15, 8),
  ]);
  motion.go(new Vector3(8, 0.15, 0));
  for (let i = 0; i < 350; i++) {
    motion.update(frame, new Vector3());
    assert.ok(supports(position.x, position.z));
  }
  assert.deepEqual(position.toArray(), [8, 0.15, 0]);
});

test('camera can rotate into the sky independently of movement', () => {
  const position = new Vector3(-15, 0.15, 0);
  const camera = new PerspectiveCamera(49, 1.5, 0.25, 1500);
  const controls = createCityCamera(camera, position);
  controls.rotate(0, -500);
  for (let i = 0; i < 120; i++) controls.update(frame);
  assert.ok(camera.getWorldDirection(new Vector3()).dot(up) > 0.99);
  assert.deepEqual(position.toArray(), [-15, 0.15, 0]);
});

const site = (x = 0, z = 0) => ({
  name: 'Test tower',
  x,
  z,
  height: 10,
  spillZ: 5,
  root: new Group(),
});

const match = (sites, onAbsorb) => {
  const scene = new Scene();
  const defense = createCityDefense(
    scene,
    sites,
    undefined,
    undefined,
    onAbsorb
  );
  const guardian = new Vector3(200, 0.15, 200);
  let time = 0;
  const tick = (seconds, field = false, beforeFrame = () => {}) => {
    for (let i = 0; i < Math.round(seconds / frame); i++) {
      time += frame;
      beforeFrame();
      defense.update(frame, time, guardian, 0.9, field, false, () => {});
    }
  };
  return { defense, guardian, tick };
};

test('manual flight intersects an incoming meteor and earns points', () => {
  const { defense, guardian, tick } = match([site()]);
  guardian.set(Math.sin(2.38) * 44, 40, Math.cos(2.38) * 44);
  const motion = createGuardianMotion(guardian);
  tick(5.2);
  assert.equal(defense.progress().incoming, 1);
  const idle = new Vector3();
  const climb = new Vector3(0, 1, 0);
  tick(1.2, true, () => motion.update(frame, climb));
  assert.equal(motion.mode, 'Flight');
  tick(3, true, () => motion.update(frame, idle));
  assert.equal(defense.progress().intercepted, 1);
  assert.equal(defense.progress().saved, 1);
  assert.equal(defense.progress().score, 300);
});

test('city health can reach zero and freeze the final result', () => {
  const { defense, tick } = match([site()]);
  tick(50);
  assert.equal(defense.progress().outcome, 'defeat');
  assert.equal(defense.progress().protection, 0);
  assert.equal(defense.progress().destroyed, 1);
  const result = defense.progress();
  tick(20);
  assert.deepEqual(defense.progress(), result);
});

test('later waves can overlap and a surviving city wins when time runs out', () => {
  const sites = Array.from({ length: 20 }, (_, i) => site(i * 32, 0));
  const { defense, tick } = match(sites);
  let peak = 0;
  tick(181, false, () => {
    peak = Math.max(peak, defense.progress().incoming);
  });
  assert.ok(peak >= 2);
  assert.equal(defense.progress().seconds, 0);
  assert.equal(defense.progress().outcome, 'victory');
  assert.ok(defense.progress().protection > 0);
});

test('pollution cleanup and nearby salvage repair still work after an impact', () => {
  const growth = [];
  const { defense, guardian, tick } = match(
    [site(), site(50, 0)],
    (amount, source) => growth.push({ amount, source })
  );
  tick(25);
  assert.equal(defense.progress().protection, 75);
  assert.equal(defense.progress().disaster, 'Spill cleanup');
  guardian.set(0, 60, 5);
  tick(0.1);
  assert.equal(
    defense.progress().cargo,
    0,
    'Flying overhead cannot collect ground pollution'
  );
  assert.equal(growth.length, 0);
  guardian.set(0, 0.15, 5);
  tick(0.1);
  assert.equal(defense.progress().cargo, 1);
  assert.deepEqual(growth, [{ amount: 0.16, source: 'pollution' }]);
  tick(1.5, true);
  assert.equal(defense.progress().protection, 100);
  assert.equal(defense.progress().destroyed, 0);
  assert.equal(defense.progress().cargo, 0);
});

test('four directions and normalized diagonals move continuously and stop on release', () => {
  const travel = (x, z, step) => {
    const position = new Vector3(-12, 0.15, 0);
    const motion = createGuardianMotion(position);
    const start = position.clone();
    const input = new Vector3(x, 0, z);
    for (let elapsed = 0; elapsed < 1 - step / 2; elapsed += step) {
      motion.update(step, input);
      assert.equal(position.y, 0.15);
    }
    const stopped = position.clone();
    motion.update(step, new Vector3());
    assert.deepEqual(position.toArray(), stopped.toArray());
    assert.equal(motion.velocity.lengthSq(), 0);
    return position.sub(start);
  };
  const straight = travel(1, 0, frame);
  assert.ok(straight.x > 24);
  assert.ok(travel(-1, 0, frame).x < -24);
  assert.ok(travel(0, -1, frame).z < -24);
  assert.ok(travel(0, 1, frame).z > 24);
  const diagonal = travel(1, -1, frame);
  assert.ok(diagonal.x > 0 && diagonal.z < 0);
  assert.ok(Math.abs(diagonal.length() - straight.length()) < 0.0001);
  assert.ok(
    Math.abs(travel(1, 0, 1 / 30).length() - straight.length()) < 0.0001
  );
});

test('altitude is explicit, and a ground click lands smoothly', () => {
  const position = new Vector3(0, 0.15, 0);
  const motion = createGuardianMotion(position);
  for (let i = 0; i < 25; i++) motion.update(frame, new Vector3(0, 1, 0));
  assert.equal(motion.mode, 'Flight');
  assert.ok(position.y > 3);
  for (let i = 0; i < 90; i++) motion.update(frame, new Vector3(0, -1, 0));
  assert.equal(position.y, 0.15);
  assert.equal(motion.mode, 'Ground');
  for (let i = 0; i < 25; i++) motion.update(frame, new Vector3(0, 1, 0));
  motion.go(new Vector3(4, 18, 4));
  for (let i = 0; i < 200; i++) motion.update(frame, new Vector3());
  assert.equal(motion.mode, 'Ground');
  assert.deepEqual(position.toArray(), [4, 0.15, 4]);
});

test('camera makes a full orbit, tilts overhead and zooms without moving the guardian', () => {
  const guardian = new Vector3(-18, 0.15, 0);
  const camera = new PerspectiveCamera(49, 1.5, 0.25, 1500);
  const controls = createCityCamera(camera, guardian);
  const settle = () => {
    for (let i = 0; i < 180; i++) controls.update(frame);
  };
  const start = camera.position.clone();
  controls.setSensitivity(2);
  for (let quarter = 1; quarter <= 4; quarter++) {
    controls.rotate(Math.PI / (2 * 0.012), 0);
    settle();
    if (quarter === 2) assert.ok(camera.position.distanceTo(start) > 80);
  }
  assert.ok(camera.position.distanceTo(start) < 0.001);
  controls.zoom(-500);
  settle();
  assert.ok(camera.position.distanceTo(guardian) < 35);
  controls.zoom(500);
  settle();
  assert.ok(camera.position.distanceTo(start) < 0.001);
  controls.rotate(0, 300);
  settle();
  assert.ok(camera.getWorldDirection(new Vector3()).dot(up) < -0.99);
  const still = camera.position.clone();
  settle();
  assert.ok(camera.position.distanceTo(still) < 0.001);
  assert.deepEqual(guardian.toArray(), [-18, 0.15, 0]);
});

test('cleanup ends at 60 seconds and rescue resumes growth after a five-second warning', async () => {
  const { createMission, START_RADIUS } =
    await import('../src/client/mission.ts');
  const game = createMission();
  assert.equal(game.seconds, 60);
  assert.equal(game.collect(0.35), true);
  game.advance(0.05);
  assert.ok(game.radius > START_RADIUS && game.radius < START_RADIUS + 0.35);
  game.advance(59.94, 0.05);
  assert.equal(game.phase, 'CLEANING');
  assert.equal(game.seconds, 1);
  const achieved = game.radius;
  game.advance(0.01001, 0.01);
  assert.equal(game.phase, 'WARNING');
  assert.equal(game.seconds, 5);
  assert.equal(game.collect(1), false);
  assert.equal(game.radius, achieved);
  game.advance(5);
  assert.equal(game.phase, 'RESCUE');
  assert.equal(game.collect(1), false);
  game.advance(0.6);
  const beforeAsteroid = game.radius;
  game.absorb(0.4);
  game.advance(0.45);
  assert.ok(game.radius > beforeAsteroid + 0.3);
  game.finish('victory');
  assert.equal(game.phase, 'VICTORY');
  const replay = createMission();
  assert.equal(replay.radius, START_RADIUS);
  replay.advance(65);
  assert.equal(replay.phase, 'RESCUE');
  replay.finish('defeat');
  assert.equal(replay.phase, 'GAME_OVER');
});

test('meteors wait for rescue and successful absorption grows the guardian', async () => {
  const { createMission } = await import('../src/client/mission.ts');
  const play = (grown) => {
    const scene = new Scene();
    const game = createMission();
    const defense = createCityDefense(
      scene,
      [site(), site(75, 0)],
      () => {},
      0,
      (growth) => game.absorb(growth)
    );
    if (grown) game.collect(1);
    game.advance(1);
    const warnings = [];
    const guardian = new Vector3(300, 0, 300);
    const run = (time, rescuing) => {
      if (rescuing) game.advance(frame);
      defense.update(
        frame,
        time,
        guardian,
        game.radius,
        false,
        false,
        (message) => {
          if (message === ASTEROID_SIZE_WARNING) warnings.push(message);
        },
        rescuing
      );
    };
    for (let i = 0; i < 2100; i++) run(i * frame, false);
    assert.equal(defense.progress().incoming, 0);
    assert.equal(defense.progress().seconds, 180);
    game.advance(64);
    // Reach the second meteor just after it spawns. This wave is medium.
    for (let i = 0; i < 1265; i++) run(i * frame, true);
    assert.equal(defense.progress().incoming, 1);
    assert.ok(!scene.children.some((object) => object.type === 'Line'));
    assert.equal(warnings.length, 0);
    const angle = 2 * 2.38;
    guardian.set(75 + Math.sin(angle) * 72, 113, Math.cos(angle) * 72);
    const before = game.radius;
    for (let i = 0; i < 100; i++) run(21.1 + i * frame, true);
    assert.equal(game.radius > before + 0.15, grown);
    assert.equal(warnings.length, grown ? 0 : 1);
    assert.equal(defense.progress().incoming, grown ? 0 : 1);
    assert.equal(defense.progress().score, grown ? 300 : 0);
    return defense.progress().intercepted;
  };
  assert.equal(play(false), 0);
  assert.equal(play(true), 1);
});

test('the visual guardian scales physically and its orbit particles animate in both quality modes', () => {
  const guardian = new Group();
  const visual = createGuardianVisual(guardian);
  const particles = guardian.children.find(
    (object) => object instanceof InstancedMesh
  );
  assert.ok(particles);
  const first = new Matrix4();
  const later = new Matrix4();
  visual.update(frame, 0, 0.52, 0, false, true);
  particles.getMatrixAt(0, first);
  assert.equal(particles.count, 28);
  const tinyScale = guardian.scale.x;
  visual.burst(1);
  visual.update(frame, 0.6, 0.9, 0, false, false);
  particles.getMatrixAt(0, later);
  assert.equal(particles.count, 13);
  assert.ok(!later.equals(first));
  assert.ok(guardian.scale.x > tinyScale);
});

test('the camera keeps its distance through buildings, flight and vertical orbit', () => {
  const guardian = new Vector3(-18, 0.15, 0);
  const camera = new PerspectiveCamera(49, 1.5, 0.25, 1500);
  const orbit = createCityCamera(camera, guardian);
  const settle = () => {
    for (let i = 0; i < 220; i++) orbit.update(frame);
  };
  const cameraDistance = () =>
    camera.position.distanceTo(guardian.clone().add(new Vector3(0, 1.4, 0)));
  const initial = cameraDistance();
  const initialHeading = orbit.getForward(new Vector3());
  for (const position of [
    new Vector3(0, 0.15, 0),
    new Vector3(45, 24, -48),
    new Vector3(-65, 0.15, -130),
  ]) {
    guardian.copy(position);
    settle();
    assert.ok(Math.abs(cameraDistance() - initial) < 0.001);
  }
  orbit.rotate(0, -500);
  settle();
  assert.ok(Math.abs(cameraDistance() - initial) < 0.001);
  assert.ok(orbit.getForward(new Vector3()).distanceTo(initialHeading) < 0.001);
});

test('a real building hit starts expanding smoke and an impact wave', () => {
  const scene = new Scene();
  const defense = createCityDefense(scene, [site()], () => {}, 0);
  const player = new Vector3(250, 0, 250);
  let time = 0;
  const advance = () => {
    time += frame;
    defense.update(frame, time, player, 0.52, false, true, () => {});
  };
  advance();
  const [predicted] = defense.predictedImpacts(player, 0.52, false, frame);
  assert.ok(predicted);
  while (time <= 22 && defense.progress().damagedBuildings === 0) advance();
  assert.equal(defense.progress().damagedBuildings, 1);
  const smoke = scene.getObjectByName('Meteor smoke');
  assert.ok(smoke instanceof InstancedMesh && smoke.count >= 10);
  const wave = scene.children.find(
    (object) => object.name === 'Impact wave' && object.visible
  );
  assert.ok(wave);
  assert.ok(
    Math.hypot(wave.position.x - predicted.x, wave.position.z - predicted.z) <
      1e-7
  );
  const initialExtent = wave.scale.x;
  const fire = scene.getObjectByName('Meteor impact fire');
  assert.ok(fire?.visible);
  const contactHeight = fire.position.y;
  advance();
  assert.ok(wave.scale.x > initialExtent);
  for (let i = 0; i < 48; i++) advance();
  assert.equal(wave.visible, false);
  assert.ok(fire.visible && fire.position.y < contactHeight);
  for (let i = 0; i < 155; i++) advance();
  assert.equal(fire.visible, false);
});

test('the plasma plume keeps its flight history as gravity bends the meteor into a capture', () => {
  const scene = new Scene();
  const defense = createCityDefense(scene, [site()], undefined, 0);
  const guardian = new Vector3(200, 0, 200);
  let time = 0;
  const tick = (count, gravity = false) => {
    for (let i = 0; i < count; i++) {
      time += frame;
      defense.update(frame, time, guardian, 1, gravity, true, () => {});
    }
  };
  tick(180);
  const asteroid = scene.getObjectByName('Asteroid');
  const plume = scene.getObjectByName('Asteroid plasma trail');
  const distortion = scene.getObjectByName('Meteor capture distortion');
  assert.ok(asteroid?.visible && plume instanceof Mesh && plume.visible);
  const straightPath = asteroid.position.clone();
  guardian.copy(straightPath).add(new Vector3(7, -3, 3));
  tick(17, true);
  const positions = plume.geometry.getAttribute('position');
  const history = new Vector3().fromBufferAttribute(positions, 14);
  assert.ok(new Vector3().fromBufferAttribute(positions, 0).distanceTo(asteroid.position) < 1e-4);
  assert.ok(history.distanceTo(straightPath) < 2);
  for (let i = 0; i < 100 && !distortion?.visible; i++) tick(1, true);
  assert.ok(distortion?.visible);
  guardian.x += 0.75;
  tick(1, true);
  assert.deepEqual(distortion.position.toArray(), guardian.toArray());
  tick(55, true);
  assert.equal(defense.progress().intercepted, 1);
  assert.equal(asteroid.visible, false);
  assert.ok(plume.visible);
  tick(50);
  assert.equal(plume.visible, false);
  assert.equal(distortion.visible, false);
});

test('Up attaches to a solid exterior, climbs, crests and walks off a roof', () => {
  const position = new Vector3(-12, 0.15, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  const forward = new Vector3(1, 0, 0);
  const tick = (n, input, climb = 0, sideways = 0) => {
    for (let i = 0; i < n; i++) {
      motion.update(frame, input, climb, sideways);
      assert.ok(!roof.containsPoint(position));
    }
  };
  tick(32, forward, 1);
  assert.equal(motion.mode, 'Wall');
  assert.ok(position.y > 0.5 && position.x < roof.min.x);
  assert.deepEqual(motion.normal.toArray(), [-1, 0, 0]);
  const peak = position.y;
  tick(8, forward.clone().negate(), -1);
  assert.ok(position.y < peak);
  for (let i = 0; i < 160 && motion.mode !== 'Roof'; i++) tick(1, forward, 1);
  for (let i = 0; i < 24 && position.x <= roof.min.x; i++) tick(1, forward, 1);
  assert.equal(motion.mode, 'Roof');
  assert.deepEqual(motion.normal.toArray(), [0, 1, 0]);
  assert.ok(position.y > roof.max.y);
  assert.ok(position.x > roof.min.x);
  tick(170, forward, 1);
  assert.equal(motion.mode, 'Ground');
  assert.ok(position.x > roof.max.x);
});

test('sideways motion follows the wall around a corner and a ground click detaches', () => {
  const position = new Vector3(-4.37, 0.15, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  const forward = new Vector3(1, 0, 0);
  for (let i = 0; i < 35; i++) motion.update(frame, forward, 1);
  assert.equal(motion.mode, 'Wall');
  for (let i = 0; i < 35; i++) {
    motion.update(frame, new Vector3(0, 0, 1), 0, 1);
    assert.ok(!roof.containsPoint(position));
  }
  assert.deepEqual(motion.normal.toArray(), [0, 0, 1]);
  motion.go(new Vector3(-9, 0.15, 8));
  for (let i = 0; i < 180; i++) {
    motion.update(frame, new Vector3());
    assert.ok(!roof.containsPoint(position));
  }
  assert.equal(motion.mode, 'Ground');
  assert.deepEqual(position.toArray(), [-9, 0.15, 8]);
});

test('an airborne approach attaches without tunneling during a large frame', () => {
  const position = new Vector3(-6, 0.15, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  motion.update(0.2, new Vector3(0, 1, 0));
  motion.update(0.2, new Vector3(1, 0, 0));
  assert.equal(motion.mode, 'Wall');
  assert.ok(position.x < roof.min.x);
});

test('all four exterior faces attach automatically high on multiple buildings', () => {
  const towers = [
    new Box3(new Vector3(-4, 0, -5), new Vector3(4, 42, 5)),
    new Box3(new Vector3(20, 0, -9), new Vector3(30, 65, 6)),
  ];
  for (const tower of towers) {
    for (const [x, z] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const position = tower.getCenter(new Vector3());
      position.y = tower.max.y - 0.04;
      position.x += x * ((tower.max.x - tower.min.x) / 2 + 0.49);
      position.z += z * ((tower.max.z - tower.min.z) / 2 + 0.49);
      const motion = createGuardianMotion(position, () => true, [], towers);
      motion.update(frame, new Vector3());
      assert.equal(motion.mode, 'Wall');
      assert.deepEqual(motion.normal.toArray(), [x, 0, z]);
      const start = position.y;
      motion.update(0.2, new Vector3(0, 0, 1), -1);
      assert.ok(position.y < start);
      assert.ok(!towers.some((box) => box.containsPoint(position)));
    }
  }
});

test('Up transfers from a rooftop to a taller setback and an overhanging facade', () => {
  const forward = new Vector3(1, 0, 0);
  const base = new Box3(new Vector3(-5, 0, -5), new Vector3(5, 16, 5));
  for (const front of [-3, -6.5]) {
    const upper = new Box3(new Vector3(front, 16, -3), new Vector3(3, 40, 3));
    const position = new Vector3(-8, 0.15, 0);
    const motion = createGuardianMotion(
      position,
      () => true,
      [],
      [base, upper]
    );
    for (let i = 0; i < 400 && position.y < 32; i++) {
      motion.update(frame, forward, 1);
      assert.ok(
        !base.containsPoint(position) && !upper.containsPoint(position)
      );
    }
    assert.ok(
      position.y >= 32,
      `upper front at ${front}, got ${position.toArray()}`
    );
    assert.equal(motion.mode, 'Wall');
    assert.ok(position.x < front);
  }
});

test('sideways ground contact latches onto the next building after descending', () => {
  const other = roof.clone().translate(new Vector3(-13, 0, 0));
  const position = new Vector3(-7, 0.15, 0);
  const forward = new Vector3(1, 0, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof, other]);
  for (let i = 0; i < 24; i++) motion.update(frame, forward, 0, 1);
  assert.equal(motion.mode, 'Wall');
  for (let i = 0; i < 12; i++) motion.update(frame, forward, 1);
  const backward = forward.clone().negate();
  for (let i = 0; i < 60 && motion.normal.x !== 1; i++)
    motion.update(frame, backward, -1);
  assert.equal(motion.mode, 'Wall');
  assert.deepEqual(motion.normal.toArray(), [1, 0, 0]);
  assert.ok(!other.containsPoint(position));
});

test('roof descent wraps onto the wall and returns to the street', () => {
  const building = new Box3(new Vector3(-3, 0, -4), new Vector3(3, 6, 4));
  const position = new Vector3(-5, 0.15, 0);
  const motion = createGuardianMotion(position, () => true, [], [building]);
  const forward = new Vector3(1, 0, 0);
  for (let i = 0; i < 180 && position.x < -2; i++) {
    motion.update(frame, forward, 1);
    assert.ok(!building.containsPoint(position));
  }
  assert.equal(motion.mode, 'Roof');
  const backward = forward.clone().negate();
  for (let i = 0; i < 60 && motion.mode === 'Roof'; i++) {
    motion.update(frame, backward, -1);
    assert.ok(!building.containsPoint(position));
  }
  assert.equal(motion.mode, 'Wall');
  assert.deepEqual(motion.normal.toArray(), [-1, 0, 0]);
  for (let i = 0; i < 90 && motion.mode === 'Wall'; i++) {
    motion.update(frame, backward, -1);
    assert.ok(!building.containsPoint(position));
  }
  assert.equal(motion.mode, 'Ground');
});

test('fast diagonal approaches stay outside a thin facade during growth', () => {
  const facade = new Box3(new Vector3(0, 0, -10), new Vector3(0.04, 60, 10));
  for (const delta of [1 / 120, 1 / 30, 0.45]) {
    const position = new Vector3(-6, 47, -4);
    const motion = createGuardianMotion(position, () => true, [], [facade]);
    const diagonal = new Vector3(1, 0, 0.3);
    motion.update(0, new Vector3(0, 1, 0));
    for (let i = 0; i < Math.ceil(0.9 / delta); i++) {
      motion.update(delta, diagonal, 1, 1, 0.55 + i * delta);
      assert.ok(position.x < facade.min.x);
    }
    assert.equal(motion.mode, 'Wall');
    assert.deepEqual(motion.normal.toArray(), [-1, 0, 0]);
    assert.ok(position.y > 47);
  }
});

test('holding right into a wall preserves body clearance as the guardian grows', () => {
  const position = new Vector3(-8, 0.15, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  const right = new Vector3(1, 0, 0);
  const radius = 1.4;
  for (let i = 0; i < 60; i++) {
    motion.update(frame, right, 0, 1, radius, right);
    assert.ok(roof.distanceToPoint(position) >= radius);
    assert.equal(position.z, 0);
  }
  assert.equal(motion.mode, 'Wall');
  motion.update(frame, right, 0, 1, radius + 0.2, right);
  assert.equal(motion.mode, 'Wall');
  assert.ok(roof.distanceToPoint(position) >= radius + 0.2);
});

test('wall arrows follow camera right and keep its direction around a corner', () => {
  const position = new Vector3(-4.7, 2, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  motion.update(frame, new Vector3());
  const cameraRight = new Vector3(1, 0, 1).normalize();
  const before = position.clone();
  motion.update(0.2, cameraRight, 0, 1, 0.55, cameraRight);
  assert.ok(position.z > before.z);
  const right = position.clone();
  motion.update(0.2, cameraRight.clone().negate(), 0, -1, 0.55, cameraRight);
  assert.ok(position.z < right.z);

  const reversed = cameraRight.clone().negate();
  const beforeOrbit = position.clone();
  motion.update(0.2, reversed, 0, 1, 0.55, reversed);
  assert.ok(position.z < beforeOrbit.z);

  for (let i = 0; i < 65; i++) {
    const prior = position.clone();
    motion.update(frame, cameraRight, 0, 1, 0.55, cameraRight);
    assert.ok(position.clone().sub(prior).dot(cameraRight) >= -1e-8);
    assert.ok(roof.distanceToPoint(position) >= 0.55);
  }
  assert.deepEqual(motion.normal.toArray(), [0, 0, 1]);
  assert.ok(position.x > roof.min.x);
});

test('a rising roof resolves the guardian body before the next movement frame', () => {
  const repair = new Box3(new Vector3(-4, 0, -4), new Vector3(4, 3, 4));
  const position = new Vector3(0, 3.8, 0);
  const motion = createGuardianMotion(position, () => true, [], [repair]);
  repair.max.y = 4.1;
  motion.reconcileBounds(0.55);
  assert.ok(position.y >= repair.max.y + 0.55);
  assert.equal(position.x, 0);
  assert.equal(position.z, 0);
});

test('right releases roof support and gravity continues after key release', () => {
  for (const [height, width, delta] of [
    [6, 5, 1 / 120],
    [31, 16, 0.05],
  ]) {
    const building = new Box3(
      new Vector3(-width / 2, 0, -4),
      new Vector3(width / 2, height, 4)
    );
    const position = new Vector3(0, height + 4, 0);
    const motion = createGuardianMotion(position, () => true, [], [building]);
    const right = new Vector3(1, 0, 0);
    const idle = new Vector3();
    motion.update(0, new Vector3(0, 1, 0));
    for (let i = 0; i < 120 && motion.mode !== 'Roof'; i++)
      motion.update(delta, new Vector3(0, -1, 0));
    assert.equal(motion.mode, 'Roof');
    for (let i = 0; i < 120 && motion.mode === 'Roof'; i++) {
      motion.update(delta, right, 0, 1, 0.55, right);
      assert.ok(building.distanceToPoint(position) >= 0.55);
    }
    assert.equal(motion.mode, 'Flight');
    assert.ok(position.x > building.max.x);
    const edgeHeight = position.y;
    motion.update(delta, idle);
    assert.ok(position.y < edgeHeight);
    for (let i = 0; i < Math.ceil(3 / delta) && motion.mode !== 'Ground'; i++) {
      motion.update(delta, idle);
      assert.ok(building.distanceToPoint(position) >= 0.55);
    }
    assert.equal(motion.mode, 'Ground');
  }
});

test('a steered asteroid prediction uses the same world point as the actual impact', () => {
  const scene = new Scene();
  const defense = createCityDefense(scene, [site()], () => {}, 0);
  const guardian = new Vector3(300, 0, 300);
  let time = 0;
  const tick = (held) => {
    time += frame;
    defense.update(frame, time, guardian, 0.52, held, false, () => {});
  };
  tick(false);
  const [original] = defense.predictedImpacts(guardian, 0.52, false, frame);
  assert.ok(original);
  const asteroid = scene.getObjectByName('Asteroid');
  assert.ok(asteroid?.visible);
  while (time < 15) tick(false);
  guardian.copy(asteroid.position).add(new Vector3(7, 0, 0));
  for (let i = 0; i < 12; i++) tick(true);
  guardian.set(300, 0, 300);
  const [shifted] = defense.predictedImpacts(guardian, 0.52, false, frame);
  assert.ok(shifted);
  assert.ok(Math.hypot(original.x - shifted.x, original.z - shifted.z) > 0.5);
  while (time < 24 && asteroid.visible) tick(false);
  assert.equal(asteroid.visible, false);
  assert.ok(
    Math.hypot(
      asteroid.position.x - shifted.x,
      asteroid.position.z - shifted.z
    ) < 1e-7
  );
  assert.deepEqual(defense.predictedImpacts(guardian, 0.52, false, frame), []);
});

test('wall graphics touch each facade while the collision center retains clearance', () => {
  const facade = new Box3(
    new Vector3(-3.75, 0, -3.75),
    new Vector3(3.75, 14.75, 3.75)
  );
  const trim = new Box3(new Vector3(-1, 3, 3.75), new Vector3(1, 5, 4.15));
  const parts = new Map([[roof, [facade, trim]]]);
  const rendered = new Vector3();

  for (const [x, z] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    const position = new Vector3(4.7 * x, 4, 4.7 * z);
    const motion = createGuardianMotion(position, () => true, [], [roof]);
    motion.update(frame, new Vector3());
    assert.equal(motion.mode, 'Wall');
    assert.equal(motion.surface, roof);
    assert.deepEqual(motion.normal.toArray(), [x, 0, z]);
    const physicsPosition = position.clone();
    positionGuardianVisual(
      rendered,
      position,
      motion.normal,
      0.55,
      motion.surface,
      [roof],
      parts
    );
    const wallPosition = z === 1 ? 4.15 : 3.75;
    assert.ok(
      Math.abs(rendered.dot(motion.normal) - wallPosition - 0.008) < 1e-8
    );
    assert.equal(rendered.y, position.y);
    assert.deepEqual(position.toArray(), physicsPosition.toArray());
    assert.ok(roof.distanceToPoint(position) > 0.55);
  }
});

test('wall visuals share the convex corner and leave the rooftop exterior intact', () => {
  const wall = new Box3(new Vector3(-4, 0, -4), new Vector3(4, 15, 4));
  const model = new Group();
  const visual = createGuardianVisual(model);
  const position = new Vector3(-4.7, 6, 0);
  const motion = createGuardianMotion(position, () => true, [], [wall]);
  const right = new Vector3(1, 0, 1).normalize();
  const rendered = new Vector3();
  const parts = new Map();
  motion.update(frame, new Vector3());
  for (let i = 0; i < 75 && !motion.normal.z; i++) {
    motion.update(frame, right, 0, 1, 0.55, right);
    positionGuardianVisual(
      rendered,
      position,
      motion.normal,
      0.55,
      wall,
      [wall],
      parts
    );
    assert.ok(wall.distanceToPoint(rendered) >= 0.007);
  }
  assert.deepEqual(motion.normal.toArray(), [0, 0, 1]);
  assert.ok(Math.abs(rendered.x - wall.min.x) < 0.001);
  assert.ok(rendered.z > wall.max.z);

  const forward = new Vector3(0, 0, -1);
  for (let i = 0; i < 180 && motion.mode === 'Wall'; i++) {
    motion.update(frame, forward, 1);
    assert.ok(wall.distanceToPoint(position) >= 0.55);
  }
  assert.equal(motion.mode, 'Roof');
  positionGuardianVisual(
    rendered,
    position,
    motion.normal,
    0.55,
    wall,
    [wall],
    parts
  );
  assert.ok(Math.abs(rendered.y - 15.008) < 1e-8);

  // A just-landed visual can still be round from flight. Its back stays outside.
  visual.update(0.25, 0, 0.55, 0, true, true);
  visual.update(frame, 0, 0.55, 0, false, true, false, 0, true);
  const [core] = model.children;
  assert.ok(core.position.y >= 0.88 * core.scale.y);
});

test('the occlusion outline does not hold the solid rim away from a wall above a lower roof', () => {
  const lowRoof = new Box3(new Vector3(-2, 0, 3), new Vector3(2, 5.4, 7));
  const center = new Vector3(0, 6, 4.61);
  const contact = positionGuardianVisual(
    new Vector3(),
    center,
    new Vector3(0, 0, 1),
    0.52,
    roof,
    [roof, lowRoof],
    new Map()
  );
  assert.ok(Math.abs(contact.z - 4.008) < 1e-8);
});

test('one held sideways command crosses an edge-on corner without losing a step', () => {
  const position = new Vector3(-4.7, 4, 3.2);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  const right = new Vector3(0, 0, 1);
  const idle = new Vector3();
  motion.update(frame, idle);
  assert.deepEqual(motion.normal.toArray(), [-1, 0, 0]);
  for (let i = 0; i < 40; i++) {
    const prior = position.clone();
    motion.update(frame, right, 0, 1, 0.55, right);
    assert.ok(prior.distanceTo(position) > 0.01, `stalled at frame ${i}`);
    assert.ok(roof.distanceToPoint(position) >= 0.55);
    assert.equal(motion.mode, 'Wall');
  }
  assert.deepEqual(motion.normal.toArray(), [0, 0, 1]);
  const stopped = position.clone();
  motion.update(frame, idle);
  assert.ok(position.distanceTo(stopped) < 1e-8);
  motion.update(0.12, right.clone().negate(), 0, -1, 0.55, right);
  assert.ok(position.x < stopped.x);
});

test('held sideways motion slides across a seam between coplanar walls', () => {
  const adjoining = roof.clone().translate(new Vector3(0, 0, 8));
  const position = new Vector3(-4.7, 4, 2);
  const motion = createGuardianMotion(
    position,
    () => true,
    [],
    [roof, adjoining]
  );
  const right = new Vector3(0, 0, 1);
  motion.update(frame, new Vector3());
  for (let i = 0; i < 40; i++) {
    const prior = position.z;
    motion.update(frame, right, 0, 1, 0.55, right);
    assert.ok(position.z > prior);
    assert.deepEqual(motion.normal.toArray(), [-1, 0, 0]);
    assert.ok(
      [roof, adjoining].every((box) => box.distanceToPoint(position) >= 0.55)
    );
  }
  assert.equal(motion.surface, adjoining);
  assert.ok(position.z > adjoining.min.z + 2);
});

test('held down transfers from a tall wall to a lower rooftop and keeps moving', () => {
  const lower = new Box3(new Vector3(-9, 0, -3), new Vector3(-4, 6, 3));
  const position = new Vector3(-4.7, 10, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof, lower]);
  const back = new Vector3(-1, 0, 0);
  motion.update(frame, new Vector3());
  let crossedRoof = false;
  for (let i = 0; i < 150 && motion.mode !== 'Ground'; i++) {
    motion.update(frame, back, -1);
    if (motion.mode === 'Roof' && motion.surface === lower) crossedRoof = true;
    assert.ok(
      [roof, lower].every((box) => box.distanceToPoint(position) >= 0.55)
    );
  }
  assert.ok(crossedRoof);
  assert.equal(motion.mode, 'Ground');
  assert.ok(position.x < lower.min.x);
});

test('diagonal input keeps climbing until the guardian has crossed the roof lip', () => {
  const position = new Vector3(-4.7, 14, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  const right = new Vector3(0, 0, 1);
  const diagonal = new Vector3(1, 0, 1);
  motion.update(frame, new Vector3());
  for (let i = 0; i < 30 && position.x <= roof.min.x; i++) {
    motion.update(frame, diagonal, 1, 1, 0.55, right);
    assert.ok(roof.distanceToPoint(position) >= 0.55);
    assert.ok(motion.mode === 'Wall' || motion.mode === 'Roof');
  }
  assert.equal(motion.mode, 'Roof');
  assert.ok(position.x > roof.min.x);
});

test('wall hint probes find a valid key and a clear ground destination near a corner', () => {
  const position = new Vector3(-4.7, 0.15, 3.9);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  const right = new Vector3(1, 0, 0);
  const target = new Vector3();
  motion.update(frame, new Vector3());
  assert.equal(motion.mode, 'Wall');
  assert.ok(motion.blockedByWall(right, 0));
  assert.ok(!motion.probeHintStep(target, right, 0, 1, right));
  assert.ok(motion.probeHintStep(target, right.clone().negate(), 0, -1, right));
  assert.ok(target.x < position.x);
  assert.ok(motion.findHintGround(target, right));
  assert.ok(!roof.containsPoint(target));
  assert.ok(!motion.blockedByWall(new Vector3(), 0));
});

test('surface clicks route safely to the selected rooftop and facade', () => {
  const position = new Vector3(-10, 0.15, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof]);
  const roofRay = new Ray(new Vector3(0, 35, 0), new Vector3(0, -1, 0));
  assert.ok(motion.goToSurface(roofRay, 100));
  for (let i = 0; i < 360 && motion.mode !== 'Roof'; i++) {
    motion.update(frame, new Vector3());
    assert.ok(!roof.containsPoint(position));
  }
  assert.equal(motion.mode, 'Roof');
  assert.equal(motion.surface, roof);
  assert.ok(position.y > roof.max.y);
  const wallRay = new Ray(new Vector3(-30, 6, 0), new Vector3(1, 0, 0));
  assert.ok(motion.goToSurface(wallRay, 100));
  for (let i = 0; i < 360 && motion.mode !== 'Wall'; i++) {
    motion.update(frame, new Vector3());
    assert.ok(!roof.containsPoint(position));
  }
  assert.deepEqual(motion.normal.toArray(), [-1, 0, 0]);
  assert.ok(Math.abs(position.y - 6) < 1e-6);
});

test('live approach grace increases forecast time and boost scoring uses the actual reward', () => {
  const guardian = new Vector3(300, 0, 300);
  const regular = createCityDefense(new Scene(), [site()], undefined, 0);
  const extended = createCityDefense(
    new Scene(),
    [site()],
    undefined,
    0,
    undefined,
    undefined,
    undefined,
    6
  );
  for (const game of [regular, extended]) {
    game.update(frame, frame, guardian, 0.52, false, false, () => {});
    game.setBoosts(1.35, 2);
    assert.equal(game.collect(guardian), 100);
    game.setBoosts(1, 1);
    assert.equal(game.collect(guardian), 50);
    assert.equal(game.progress().score, 150);
  }
  const [earlier] = regular.predictedImpacts(guardian, 0.52, false, frame);
  const [later] = extended.predictedImpacts(guardian, 0.52, false, frame);
  assert.ok(later.seconds > earlier.seconds + 5);
});

test('local leaderboard ranks scores and deduplicates a repeated result', () => {
  const alpha = { id: 'one', name: 'Nova', score: 90, duration: 75 };
  const bravo = { id: 'two', name: 'Lyra', score: 180, duration: 86 };
  assert.deepEqual(rankScores([alpha, bravo, alpha]), [bravo, alpha]);
});

test('surface click selects rooftop equipment over the parent building hull', () => {
  const cap = new Box3(new Vector3(-3, 14, -3), new Vector3(3, 17, 3));
  const position = new Vector3(-10, 0.15, 0);
  const motion = createGuardianMotion(position, () => true, [], [roof, cap]);
  const surfaces = new Map([[roof, [roof, cap]]]);
  assert.ok(
    motion.goToSurface(
      new Ray(new Vector3(0, 35, 0), new Vector3(0, -1, 0)),
      100,
      surfaces
    )
  );
  for (let i = 0; i < 360 && motion.mode !== 'Roof'; i++) {
    motion.update(frame, new Vector3());
    assert.ok(!roof.containsPoint(position) && !cap.containsPoint(position));
  }
  assert.equal(motion.surface, cap);
  assert.ok(position.y > 17);
});

test('rooftop routes find a collision-safe takeoff below an overhang', () => {
  const overhang = new Box3(new Vector3(-6, 5, -3), new Vector3(-3, 6, 3));
  const target = new Box3(new Vector3(3, 0, -4), new Vector3(9, 12, 4));
  const position = new Vector3(-4, 0.15, 0);
  const motion = createGuardianMotion(
    position,
    () => true,
    [],
    [overhang, target]
  );
  assert.ok(
    motion.goToSurface(
      new Ray(new Vector3(6, 25, 0), new Vector3(0, -1, 0)),
      100
    )
  );
  for (let i = 0; i < 500 && motion.mode !== 'Roof'; i++) {
    motion.update(frame, new Vector3());
    assert.ok(
      !overhang.containsPoint(position) && !target.containsPoint(position)
    );
  }
  assert.equal(motion.surface, target);
});
