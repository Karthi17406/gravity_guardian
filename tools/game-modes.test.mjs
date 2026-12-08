import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import { createCityDefense } from '../src/client/cityDefense.ts';
import {
  chaosTimeline,
  cleanupPercent,
  modes,
  scoreBonus,
} from '../src/client/gameModes.ts';
import { createMission } from '../src/client/mission.ts';

const frame = 1 / 60;
const createRun = (rules, count = 5, random = () => 0.37) => {
  const sites = Array.from({ length: count }, (_, index) => ({
    name: `Site ${index + 1}`,
    x: (index - 2) * 64,
    z: 0,
    height: 8,
    spillZ: 5,
    root: new Group(),
  }));
  const guardian = new Vector3(700, 0.15, 700);
  let approaches = 0;
  const defense = createCityDefense(
    new Scene(),
    sites,
    undefined,
    undefined,
    undefined,
    () => approaches++,
    undefined,
    undefined,
    { rules, random }
  );
  let time = 0;
  return {
    defense,
    guardian,
    get approaches() {
      return approaches;
    },
    step(clean = false, field = false) {
      time += frame;
      defense.update(
        frame,
        time,
        guardian,
        rules.radius,
        field,
        false,
        () => {},
        true,
        frame,
        clean
      );
      return defense.progress();
    },
  };
};

test('City Cleaner grants mass, never spawns a meteor and ends at 100% cleanup', () => {
  const rules = modes.cleaner;
  const run = createRun(rules, 0);
  const mission = createMission(rules);
  for (let i = 0; i < 600; i++) run.step();
  assert.equal(run.approaches, 0);
  assert.equal(cleanupPercent(1, 63), 98);
  assert.ok(mission.collect(0.08));
  mission.advance(1);
  assert.ok(mission.radius > rules.radius);
  assert.equal(cleanupPercent(0, 63), 100);
  const complete = run.step(true);
  assert.equal(complete.outcome, 'victory');
  assert.equal(complete.score, rules.score.cleanup);
  assert.equal(run.step().score, complete.score);
  const overtime = createRun(rules, 0);
  for (let i = 0; i <= 60 / frame; i++) overtime.step();
  assert.equal(overtime.defense.outcome, 'defeat');
  assert.equal(overtime.approaches, 0);
});

test('Save the Buildings tracks five individual health values and different meteor damage', () => {
  const rules = modes.buildings;
  const run = createRun(rules);
  const health = () => run.defense.buildingHealth().map((site) => site.health);
  assert.deepEqual(health(), [100, 100, 100, 100, 100]);
  assert.equal(createMission(rules).collect(0.08), false);
  for (let i = 0; i < 12 / frame; i++) run.step();
  assert.ok(health().includes(70));
  for (let i = 0; i < 12 / frame; i++) run.step();
  assert.ok(health().some((value) => value === 50 || value === 20));
  for (let i = 0; i <= 36 / frame; i++) run.step();
  const result = run.defense.progress();
  assert.equal(result.outcome, 'victory');
  assert.equal(result.totalBuildings, 5);
  assert.equal(result.cargo, 0);
  assert.equal(
    result.score,
    120 * (5 - result.destroyed) -
      85 * result.destroyed +
      (result.destroyed ? 0 : 500)
  );
});

test('Chaos uses all six events, changes their order and caps simultaneous asteroids', () => {
  const early = chaosTimeline(() => 0);
  const late = chaosTimeline(() => 0.99);
  assert.equal(new Set(early.map(({ event }) => event.title)).size, 6);
  assert.notDeepEqual(
    early.map(({ event }) => event.title),
    late.map(({ event }) => event.title)
  );
  const rules = modes.chaos;
  const run = createRun(rules);
  let event;
  for (let frameIndex = 0; frameIndex < 60 / frame + 1; frameIndex++) {
    const time = frameIndex * frame;
    const next = early.find(({ at }) => time >= at && time < at + 6.4)?.event;
    if (next !== event) {
      event = next;
      run.defense.setChaosEvent(event);
    }
    assert.ok(run.step().incoming <= rules.meteors.capacity);
  }
  assert.ok(run.approaches > 5);
  assert.ok(createMission(rules).collect(0.12));
  assert.notEqual(run.defense.outcome, 'active');
});

test('Meteor Madness escalates with overlapping meteors and resolves at 20 seconds', () => {
  const rules = modes.meteor;
  const run = createRun(rules);
  assert.equal(run.defense.progress().seconds, 20);
  assert.equal(createMission(rules).collect(0.08), false);
  let peak = 0;
  for (let frameIndex = 0; frameIndex < 20 / frame - 1; frameIndex++) {
    peak = Math.max(peak, run.step().incoming);
  }
  assert.equal(run.defense.outcome, 'active');
  run.step();
  const result = run.step();
  assert.ok(peak >= 2 && peak <= rules.meteors.capacity);
  assert.ok(run.approaches >= 6);
  assert.equal(result.outcome, 'victory');
  assert.equal(result.seconds, 0);
  assert.equal(
    scoreBonus(rules.score, 'victory', 20, 5, 0, false) -
      scoreBonus(rules.score, 'victory', 20, 5, 0, true),
    rules.score.undamaged
  );
});

test('a giant Meteor Madness asteroid can be intercepted before it damages a building', () => {
  const rules = {
    ...modes.meteor,
    meteors: { ...modes.meteor.meteors, rank: ['Large'] },
  };
  const run = createRun(rules, 1, () => 0);
  const destination = new Vector3(-128, 7.6, 0);
  const spawn = new Vector3(
    destination.x + Math.sin(2.38) * 24,
    40,
    Math.cos(2.38) * 24
  );
  run.guardian.copy(spawn).lerp(destination, 0.48);
  for (let i = 0; i < 3.4 / frame; i++) run.step(false, true);
  assert.equal(run.defense.progress().intercepted, 1);
  assert.equal(run.defense.progress().score, 300);
  assert.equal(run.defense.buildingHealth()[0].health, 100);
});
