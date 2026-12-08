import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Box3,
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Scene,
  Vector3,
} from 'three';
import {
  createBuildingDestruction,
  splitStructureBounds,
} from '../src/client/buildingDestruction.ts';
import { createCityDefense } from '../src/client/cityDefense.ts';
import { createGuardianMotion } from '../src/client/guardianMotion.ts';

const makeSite = (scene, name = 'Tower', x = 0) => {
  const root = new Group();
  root.position.x = x;
  const masonry = new MeshStandardMaterial({ color: 0xaaaa99 });
  const shell = new Mesh(new BoxGeometry(8, 12, 10), masonry);
  shell.position.y = 6;
  const windows = new InstancedMesh(
    new BoxGeometry(1, 1.2, 0.1),
    new MeshStandardMaterial({ color: 0x304559 }),
    2
  );
  windows.setMatrixAt(0, new Matrix4().makeTranslation(0, 9.45, 5.1));
  windows.setMatrixAt(1, new Matrix4().makeTranslation(0, 2, 5.1));
  root.add(shell, windows);
  scene.add(root);
  return {
    site: {
      root,
      name,
      x,
      z: 0,
      height: 12,
      spillZ: 6.2,
      structure: { width: 8, depth: 10 },
    },
    shell,
    windows,
  };
};

test('progressive fractures cut original façades and window instances and persist after debris settles', () => {
  const scene = new Scene();
  const { site, shell, windows } = makeSite(scene);
  const next = makeSite(scene, 'Neighbor', 14);
  const intactGeometry = shell.geometry;
  const intactWindows = [...windows.instanceMatrix.array];
  const descent = new Vector3(0, -24, 0);
  const destruction = createBuildingDestruction(scene);
  const impact = new Vector3(0.7, 12.8, 4.3);

  destruction.hit(site, impact, descent, 'Small', false, true);
  const first = destruction.section(site.root).tiles.map((tile) => tile.height);
  assert.ok(first.filter(Number.isFinite).length < 12);
  assert.notEqual(shell.geometry, intactGeometry);
  assert.deepEqual([...windows.instanceMatrix.array], intactWindows);

  destruction.hit(site, impact, descent, 'Medium', false, false);
  const second = destruction
    .section(site.root)
    .tiles.map((tile) => tile.height);
  assert.ok(
    second.filter(Number.isFinite).length > first.filter(Number.isFinite).length
  );
  assert.ok(second.every((height, index) => height <= first[index]));
  const matrix = new Matrix4();
  windows.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[13], -5000);
  windows.getMatrixAt(1, matrix);
  assert.equal(matrix.elements[13], 2);
  assert.equal(site.root.scale.y, 1);

  destruction.hit(site, impact, descent, 'Large', true, false);
  const profile = destruction.section(site.root);
  const ruin = scene.getObjectByName('Tower fracture');
  assert.ok(
    ruin.getObjectByName('Exposed steel') &&
      ruin.getObjectByName('Settled rubble')
  );
  assert.ok(Math.min(...profile.tiles.map(({ height }) => height)) < 4);
  assert.equal(destruction.section(next.site.root), undefined);
  const hull = new Box3(new Vector3(-4, 0, -5), new Vector3(4, 12, 5));
  const fragments = splitStructureBounds(hull, profile.tiles).filter(
    (part) => !part.isEmpty()
  );
  assert.ok(fragments.some((part) => part.max.y < 5));

  destruction.update(0.05);
  const debris = scene.children.filter((object) =>
    object.name.startsWith('Impact debris')
  );
  assert.ok(debris.reduce((count, mesh) => count + mesh.count, 0) > 0);
  for (let i = 0; i < 360; i++) destruction.update(1 / 60);
  assert.ok(debris.every((mesh) => mesh.count === 0));
  assert.equal(scene.getObjectByName('Tower fracture'), ruin);
  assert.notEqual(shell.geometry, intactGeometry);

  destruction.repair(site.root);
  assert.equal(scene.getObjectByName('Tower fracture'), undefined);
  assert.equal(shell.geometry, intactGeometry);
  assert.deepEqual([...windows.instanceMatrix.array], intactWindows);
  destruction.dispose();
  assert.ok(debris.every((mesh) => !mesh.parent));
});

test('the damage state starts at a confirmed impact and existing salvage restores the original site', () => {
  const scene = new Scene();
  const { site, shell } = makeSite(scene);
  const other = makeSite(scene, 'Neighbor', 50);
  const intact = shell.geometry;
  const defense = createCityDefense(scene, [site, other.site], undefined, 0);
  const player = new Vector3(260, 0.15, 260);
  const delta = 1 / 60;
  let clock = 0;
  const tick = (seconds, field = false) => {
    for (let i = 0; i < seconds / delta; i++) {
      clock += delta;
      defense.update(delta, clock, player, 0.9, field, false, () => {});
    }
  };

  tick(12);
  assert.equal(defense.structureDamage(site.root), undefined);
  assert.equal(shell.geometry, intact);
  tick(13);
  assert.equal(defense.progress().damagedBuildings, 1);
  assert.equal(defense.progress().score, 0);
  assert.notEqual(shell.geometry, intact);
  player.set(0, 0.15, site.spillZ);
  tick(0.15);
  assert.equal(defense.progress().cargo, 1);
  tick(1.5, true);
  assert.equal(defense.progress().protection, 100);
  assert.equal(defense.progress().score, 225);
  assert.equal(shell.geometry, intact);
  assert.equal(defense.structureDamage(site.root), undefined);
  defense.disposeDestruction();
});

test('a fractured roof drops the guardian onto the remaining structure without ghost collisions', () => {
  const initial = new Box3(new Vector3(-4, 0, -5), new Vector3(4, 12, 5));
  const box = initial.clone();
  const hulls = [box];
  const player = new Vector3(0, 0.15, 8);
  const control = createGuardianMotion(player, () => true, [], hulls);
  const ray = new Vector3(0, 1, 0);
  const idle = new Vector3();
  for (let i = 0; i < 38; i++) control.update(1 / 60, ray);
  for (let i = 0; i < 22; i++) control.update(1 / 60, new Vector3(0, 0, -1));
  control.go(new Vector3(0, 12.1, 0));
  // Attach directly from flight with a held descent input.
  player.set(0, 12.9, 0);
  for (let i = 0; i < 8; i++) control.update(1 / 60, ray.clone().negate());
  assert.equal(control.mode, 'Roof');

  const lower = initial.clone();
  lower.max.y = 4.5;
  box.makeEmpty();
  hulls.push(lower);
  control.reconcileBounds(0.55);
  assert.equal(control.mode, 'Flight');
  for (let i = 0; i < 120; i++) control.update(1 / 60, idle);
  assert.equal(control.mode, 'Roof');
  assert.equal(control.surface, lower);
  assert.ok(player.y > lower.max.y && player.y < lower.max.y + 1);
});
