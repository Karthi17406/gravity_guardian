import { CLEANER_POINTS } from '../shared/cityCleaner.ts';
import {
  RESCUE_SECONDS,
  STANDARD_POINTS,
  standardAsteroidInterval,
  standardAsteroidSize,
} from '../shared/standardGame.ts';
import * as THREE from 'three';
import { createBuildingDestruction } from './buildingDestruction.ts';
import { createMeteorEffects, heatMeteorSurface } from './meteorEffects.ts';
import { scoreBonus, type ChaosEvent, type ExtraMode } from './gameModes.ts';
import type { DefenseSite } from './metropolis';

export type DefenseProgress = {
  protection: number;
  saved: number;
  score: number;
  energy: number;
  seconds: number;
  disaster: string;
  cargo: number;
  intercepted: number;
  totalBuildings: number;
  damagedBuildings: number;
  destroyed: number;
  incoming: number;
  outcome: 'active' | 'victory' | 'defeat';
};

export type DefenseMessage = (message: string, kind?: 'size-warning') => void;

export const ASTEROID_SIZE_WARNING =
  'Asteroid too large. Clear toxic spills to gain mass.';

const IMPACT_HEIGHT = 1.1;
const BUILDING_HIT_RADIUS = 6.5;
const METEOR_LIFETIME = 24;
const SPILL_GROWTH = 0.16;

const attractionRange = (radius: number, pulling: boolean) =>
  (pulling ? 23 : 8) + radius * 7;

// Use the same time of contact for a live movement step and a projected flight.
const findImpact = (
  position: THREE.Vector3,
  velocity: THREE.Vector3,
  horizon: number,
  sites: readonly DefenseSite[],
  roofScales: ReadonlyMap<DefenseSite, number>
) => {
  if (horizon < 0) return undefined;
  const groundTime =
    position.y <= IMPACT_HEIGHT
      ? 0
      : velocity.y < 0
        ? (IMPACT_HEIGHT - position.y) / velocity.y
        : Infinity;
  let time = groundTime <= horizon ? groundTime : Infinity;
  let site: DefenseSite | undefined;
  const horizontalSpeed = velocity.x ** 2 + velocity.z ** 2;
  for (const candidate of sites) {
    const roof =
      candidate.height * (roofScales.get(candidate) ?? candidate.root.scale.y) +
      0.8;
    const x = position.x - candidate.x;
    const z = position.z - candidate.z;
    const offset = x ** 2 + z ** 2 - BUILDING_HIT_RADIUS ** 2;
    let enter = 0;
    let exit = Math.min(time, horizon);
    if (horizontalSpeed > 0) {
      const projection = x * velocity.x + z * velocity.z;
      const discriminant = projection ** 2 - horizontalSpeed * offset;
      if (discriminant < 0) continue;
      const span = Math.sqrt(discriminant);
      enter = Math.max(enter, (-projection - span) / horizontalSpeed);
      exit = Math.min(exit, (-projection + span) / horizontalSpeed);
    } else if (offset > 0) continue;

    if (velocity.y < 0)
      enter = Math.max(enter, (roof - position.y) / velocity.y);
    else if (velocity.y > 0)
      exit = Math.min(exit, (roof - position.y) / velocity.y);
    else if (position.y > roof) continue;

    if (enter > exit || (site && enter === time)) continue;
    time = enter;
    site = candidate;
  }
  return Number.isFinite(time) ? { time, site } : undefined;
};

export const createCityDefense = (
  scene: THREE.Scene,
  sites: DefenseSite[],
  onImpact: (
    destroyed: boolean,
    point: THREE.Vector3,
    magnitude: number
  ) => void = () => {},
  firstMeteorDelay = 5,
  onAbsorb: (
    growth: number,
    source: 'asteroid' | 'pollution',
    capture?: { id: number; spawn: number; rescue: number }
  ) => void = () => {},
  onApproach = () => {},
  onDeflect = () => {},
  approachGrace = 0,
  {
    rules,
    random = Math.random,
    standardScoring = false,
  }: {
    rules?: ExtraMode;
    random?: () => number;
    standardScoring?: boolean;
  } = {}
) => {
  const duration = rules?.seconds ?? RESCUE_SECONDS;
  const meteorRules = rules?.meteors;
  const allowSalvage = rules?.salvage ?? true;
  const slots = rules ? (meteorRules?.capacity ?? 0) : 3;
  let event: ChaosEvent | undefined;
  let damageTaken = false;
  const meteorLifetime = METEOR_LIFETIME + approachGrace;
  let magnetScale = 1;
  let scoreMultiplier = 1;
  let elapsed = 0;
  let nextMeteor = meteorRules?.first ?? firstMeteorDelay;
  let wave = 0;
  let score = 0;
  let energy = 100;
  let cargo = 0;
  let intercepted = 0;
  let incoming = 0;
  let outcome: DefenseProgress['outcome'] = 'active';
  let pulse = 0;
  let nextSizeWarning = 0;
  let impactSettlesAt = 0;
  const safe = new Set<DefenseSite>();
  const damaged = new Map<DefenseSite, number>();
  // Keep the established ballistic target and forecast as the physical facade fractures.
  const roofScales = new Map<DefenseSite, number>();
  const destruction = createBuildingDestruction(scene);
  const sizes = {
    Small: {
      scale: 0.83,
      travel: 20,
      capture: 1.15,
      requiredRadius: 0.65,
      growth: 0.26,
      absorption: 0.85,
      color: 0xff8a43,
    },
    Medium: {
      scale: 1.12,
      travel: 18,
      capture: 1.5,
      requiredRadius: 0.88,
      growth: 0.4,
      absorption: 1.1,
      color: 0xffbc54,
    },
    Large: {
      scale: 1.48,
      travel: 16,
      capture: 1.9,
      requiredRadius: 1.35,
      growth: 0.57,
      absorption: 1.4,
      color: 0xf9645b,
    },
  };
  const spillGeometry = new THREE.IcosahedronGeometry(0.7, 1);
  const toxicMaterial = new THREE.MeshStandardMaterial({
    color: 0x82c64d,
    emissive: 0x51a628,
    emissiveIntensity: 0.95,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  });
  const activeSpills = new Set<DefenseSite>();
  const aftermath = new Map(
    (allowSalvage ? sites : []).map((site) => {
      const spill = new THREE.Group();
      spill.position.set(site.x, 0.5, site.spillZ);
      spill.visible = false;
      for (let index = 0; index < 5; index += 1) {
        const angle = index * 2.4;
        const puff = new THREE.Mesh(spillGeometry, toxicMaterial);
        puff.position.set(
          Math.sin(angle) * 0.58,
          (index % 3) * 0.19,
          Math.cos(angle) * 0.58
        );
        puff.scale.setScalar(0.34 + index * 0.12);
        spill.add(puff);
      }
      scene.add(spill);
      return [site, spill];
    })
  );
  if (!aftermath.size) {
    spillGeometry.dispose();
    toxicMaterial.dispose();
  }
  const rock = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.45, 6),
    new THREE.MeshStandardMaterial({
      color: 0x4a4041,
      vertexColors: true,
      flatShading: true,
      emissive: 0xdc4b1b,
      emissiveIntensity: 0.48,
      roughness: 0.96,
    })
  );
  const vertices = rock.geometry.getAttribute('position');
  const colors = new Float32Array(vertices.count * 3);
  const stone = new THREE.Color();
  const pits = [
    new THREE.Vector3(1, 0.4, 0.25).normalize(),
    new THREE.Vector3(-0.35, 0.65, 0.8).normalize(),
    new THREE.Vector3(0.05, -0.75, -1).normalize(),
  ];
  for (let index = 0; index < vertices.count; index += 1) {
    const x = vertices.getX(index),
      y = vertices.getY(index),
      z = vertices.getZ(index);
    const length = Math.hypot(x, y, z);
    let crater = 0;
    for (const pit of pits) {
      const distance = 1 - (x * pit.x + y * pit.y + z * pit.z) / length;
      crater +=
        0.21 * Math.exp(-distance * 37) -
        0.045 * Math.exp(-((distance - 0.065) ** 2) * 170);
    }
    const grain = Math.sin(x * 15 + y * 8) * Math.cos(z * 15 - x * 6);
    const variation =
      1 + 0.12 * Math.sin(x * 4 + y * 6 + z * 3) + 0.046 * grain - crater;
    vertices.setXYZ(
      index,
      x * variation * 1.13,
      y * variation * 0.86,
      z * variation
    );
    stone
      .setRGB(0.74 + grain * 0.18, 0.71 + grain * 0.16, 0.68 + grain * 0.14)
      .multiplyScalar(1 - Math.max(0, crater) * 1.8);
    stone.toArray(colors, index * 3);
  }
  rock.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  rock.geometry.computeVertexNormals();
  const effects = createMeteorEffects(scene, slots);
  type Meteor = {
    id: number;
    spawn: number;
    body: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshStandardMaterial>;
    plume: ReturnType<typeof createMeteorEffects>['plumes'][number];
    velocity: THREE.Vector3;
    start: THREE.Vector3;
    target: DefenseSite | undefined;
    age: number;
    absorbing: number;
    influenced: boolean;
    tooSmall: boolean;
    captureRejected: boolean;
    trail: number;
    size: keyof typeof sizes;
  };
  const meteors = effects.plumes.map((plume): Meteor => {
    const body = new THREE.Mesh(rock.geometry, rock.material.clone());
    body.name = 'Asteroid';
    body.visible = false;
    heatMeteorSurface(body.material);
    scene.add(body);
    return {
      body,
      plume,
      velocity: new THREE.Vector3(),
      start: new THREE.Vector3(),
      id: 0,
      spawn: 0,
      target: undefined,
      age: 0,
      absorbing: 0,
      influenced: false,
      tooSmall: false,
      captureRejected: false,
      trail: 0,
      size: 'Small',
    };
  });
  rock.material.dispose();
  if (!slots) rock.geometry.dispose();
  const previous = new THREE.Vector3();
  const movement = new THREE.Line3();
  const closest = new THREE.Vector3();

  const particleLimit = 160;
  const particles = Array.from({ length: particleLimit }, () => ({
    point: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    life: 0,
    maxLife: 0,
    color: 0,
    size: 0,
  }));
  const sparks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
    particleLimit
  );
  sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparks.frustumCulled = false;
  sparks.count = 0;
  scene.add(sparks);
  const smokePool = Array.from({ length: 48 }, () => ({
    point: new THREE.Vector3(),
    drift: new THREE.Vector3(),
    life: 0,
    duration: 0,
    size: 0,
    tint: 0x514653,
  }));
  const smokeMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    }),
    smokePool.length
  );
  const smokeOpacity = new THREE.InstancedBufferAttribute(
    new Float32Array(smokePool.length),
    1
  ).setUsage(THREE.DynamicDrawUsage);
  smokeMesh.geometry.setAttribute('smokeOpacity', smokeOpacity);
  smokeMesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float smokeOpacity; varying vec2 smokePoint; varying float density;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
        mvPosition.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * mvPosition;
        smokePoint = position.xy;
        density = smokeOpacity;
      `
      );
    shader.fragmentShader =
      'varying vec2 smokePoint; varying float density;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec2 p = smokePoint;
        float billow = sin(p.x * 12. + p.y * 6. + density * 9.)
                     * cos(p.y * 11. - p.x * 7.);
        float fringe = 1. - smoothstep(.15, .97, length(p) + billow * .14);
        diffuseColor.a *= density * fringe * (.76 + .24 * billow);
      `
      );
  };
  smokeMesh.name = 'Meteor smoke';
  smokeMesh.renderOrder = 1;
  smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeMesh.frustumCulled = false;
  smokeMesh.count = 0;
  scene.add(smokeMesh);
  let smokeIndex = 0;
  const puff = (
    point: THREE.Vector3,
    radius: number,
    duration: number,
    speed: number,
    tint = 0x514653
  ) => {
    const smoke = smokePool[smokeIndex];
    if (!smoke) return;
    smokeIndex = (smokeIndex + 1) % smokePool.length;
    smoke.point.copy(point);
    smoke.drift
      .set(Math.random() - 0.5, 0.6 + Math.random() * 0.6, Math.random() - 0.5)
      .multiplyScalar(speed);
    smoke.life = smoke.duration = duration;
    smoke.size = radius;
    smoke.tint = tint;
  };
  const waveGeometry = new THREE.RingGeometry(0.73, 1, 56, 3);
  const impactWaves = Array.from({ length: 3 }, () => {
    const mesh = new THREE.Mesh(
      waveGeometry,
      new THREE.MeshBasicMaterial({
        color: 0xff9e56,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    mesh.material.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec2 wavePoint;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nwavePoint = position.xy;'
        );
      shader.fragmentShader =
        'varying vec2 wavePoint;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float distance = length(wavePoint);
          float leadingEdge = exp(-abs(distance - .94) * 22.);
          float wash = smoothstep(.74, .94, distance) * (1. - smoothstep(.96, 1., distance));
          float streak = .79 + .21 * sin(atan(wavePoint.y, wavePoint.x) * 23. + distance * 40.);
          diffuseColor.a *= streak * (leadingEdge * .64 + wash * .36) * (1. - smoothstep(.985, 1., distance));
          `
        );
    };
    mesh.name = 'Impact wave';
    mesh.visible = false;
    mesh.rotation.x = -Math.PI / 2;
    scene.add(mesh);
    return { mesh, life: 0, magnitude: 1 };
  });
  let waveIndex = 0;
  const transform = new THREE.Object3D();
  const color = new THREE.Color();
  const pull = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const impact = new THREE.Vector3();
  const resourceStart = new THREE.Vector3();
  const resourceEnd = new THREE.Vector3();
  const resource = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.56),
    new THREE.MeshStandardMaterial({
      color: 0x7af7d0,
      emissive: 0x48efbb,
      emissiveIntensity: 2,
    })
  );
  resource.visible = false;
  scene.add(resource);

  let repairing: DefenseSite | undefined;
  let repairTime = 0;
  let particleIndex = 0;

  const emit = (
    point: THREE.Vector3,
    count: number,
    hue: number,
    speed: number,
    size: number,
    life: number,
    inheritVelocity?: THREE.Vector3
  ) => {
    for (let index = 0; index < count; index += 1) {
      const particle = particles[particleIndex]!;
      particleIndex = (particleIndex + 1) % particleLimit;
      particle.point.copy(point);
      particle.velocity
        .set(Math.random() - 0.5, Math.random() * 0.75, Math.random() - 0.5)
        .multiplyScalar(speed);
      if (inheritVelocity)
        particle.velocity.addScaledVector(inheritVelocity, 0.64);
      particle.life = life * (0.4 + Math.random() * 0.6);
      particle.maxLife = particle.life;
      particle.color = hue;
      particle.size = size * (0.4 + Math.random() * 0.65);
    }
  };

  const steerMeteor = (
    position: THREE.Vector3,
    velocity: THREE.Vector3,
    hole: THREE.Vector3,
    radius: number,
    scale: number,
    pulling: boolean,
    delta: number
  ) => {
    pull.copy(hole).sub(position);
    const distance = pull.length();
    const range = attractionRange(radius, pulling) * magnetScale;
    if (distance >= range) return false;
    const proximity = 1 - distance / range;
    const acceleration =
      (((pulling ? 19 : 10) + 48 * proximity ** 2) * (0.7 + radius * 0.4)) /
      scale;
    velocity.addScaledVector(
      pull.normalize(),
      delta * acceleration * (event?.gravity ?? 1)
    );
    velocity.multiplyScalar(1 - delta * proximity * 0.7);
    return true;
  };

  const updateEnergy = (available: number, held: boolean, delta: number) =>
    THREE.MathUtils.clamp(
      available + delta * (held ? (available > 0.5 ? -19 : 0) : 12),
      0,
      100
    );
  const forecastPosition = new THREE.Vector3();
  const forecastVelocity = new THREE.Vector3();

  const predictImpact = (
    meteor: Meteor,
    hole: THREE.Vector3,
    radius: number,
    gravity: boolean,
    delta: number
  ) => {
    forecastPosition.copy(meteor.body.position);
    forecastVelocity.copy(meteor.velocity);
    let lifetime = meteorLifetime - meteor.age;
    let forecastSeconds = 0;
    let charge = energy;
    while (lifetime > 0) {
      let step = Math.min(delta, lifetime);
      const pulling = gravity && charge > 0.5;
      steerMeteor(
        forecastPosition,
        forecastVelocity,
        hole,
        radius,
        sizes[meteor.size].scale,
        pulling,
        step
      );
      const range = attractionRange(radius, pulling) * magnetScale;
      // If the flight cannot enter the current field again, sweep the rest at once.
      pull.copy(hole).sub(forecastPosition);
      const speedSquared = forecastVelocity.lengthSq();
      const approachTime = speedSquared
        ? THREE.MathUtils.clamp(
            pull.dot(forecastVelocity) / speedSquared,
            0,
            lifetime
          )
        : 0;
      if (
        pull.addScaledVector(forecastVelocity, -approachTime).lengthSq() >=
        range ** 2
      )
        step = lifetime;

      const hit = findImpact(
        forecastPosition,
        forecastVelocity,
        step,
        sites,
        roofScales
      );
      if (hit)
        return {
          x: forecastPosition.x + forecastVelocity.x * hit.time,
          z: forecastPosition.z + forecastVelocity.z * hit.time,
          seconds: forecastSeconds + hit.time,
        };

      charge = updateEnergy(charge, gravity, step);
      forecastPosition.addScaledVector(forecastVelocity, step);
      lifetime -= step;
      forecastSeconds += step;
    }
    return undefined;
  };

  const flashImpact = (
    point: THREE.Vector3,
    time: number,
    scale: number,
    ignition: boolean,
    settleHeight = point.y
  ) => {
    effects.impact(point, time, scale, settleHeight, ignition);
    impactSettlesAt = time + 5.65;
    const blast = impactWaves[waveIndex];
    if (blast) {
      waveIndex = (waveIndex + 1) % impactWaves.length;
      blast.mesh.position.copy(point);
      blast.mesh.position.y += 0.35;
      blast.mesh.visible = true;
      blast.life = 0.72;
      blast.magnitude = scale;
      blast.mesh.material.color.setHex(ignition ? 0xffae74 : 0xe5ceac);
    }
  };

  const endMeteor = (
    meteor: Meteor,
    hit: DefenseSite | undefined,
    absorbed: boolean,
    time: number,
    onMessage: DefenseMessage,
    detail: boolean
  ) => {
    const target = meteor.target;
    if (!target) return;
    if (hit) {
      const damage = Math.min(
        2,
        (damaged.get(hit) ?? 0) +
          (meteorRules
            ? { Small: 0.6, Medium: 1, Large: 1.7 }[meteor.size]
            : meteor.size === 'Large'
              ? 2
              : 1)
      );
      damaged.set(hit, damage);
      damageTaken = true;
      const severity = sizes[meteor.size].scale;
      const ignition = meteor.size === 'Large';
      roofScales.set(hit, roofScales.get(hit) ?? hit.root.scale.y);
      const contact = destruction.hit(
        hit,
        meteor.body.position,
        meteor.velocity,
        meteor.size,
        damage === 2,
        detail
      );
      onImpact(damage === 2, contact.point, severity);
      flashImpact(contact.point, time, severity * 2.3, ignition, contact.floor);
      for (let i = 0; i < (detail ? 16 : 10); i++) {
        origin.copy(contact.point);
        const angle = i * 2.4;
        origin.x += Math.cos(angle) * (i % 4) * 0.68 * severity;
        origin.z += Math.sin(angle) * (i % 4) * 0.68 * severity;
        if (i >= 10) origin.y = Math.max(0.7, contact.floor);
        puff(
          origin,
          (1.4 + i * 0.11) * severity,
          2.4 + i * 0.19,
          2.1 + severity,
          i % 4 === 0 ? 0x655d59 : 0xa19383
        );
      }
      safe.delete(hit);
      if (allowSalvage) activeSpills.add(hit);
      emit(contact.point, detail ? 24 : 12, 0xbcb0a0, 18, 0.44, 1.6);
      if (ignition) emit(contact.point, 24, 0xff8a43, 19, 0.36, 1.45);
      onMessage(
        `${hit.name} ${damage === 2 ? 'destroyed' : 'damaged'}.${allowSalvage ? ' Repair with salvage.' : ''}`
      );
    } else if (meteor.influenced) {
      const rewarded = absorbed || !meteor.captureRejected;
      if (rewarded) {
        if (!damaged.has(target)) safe.add(target);
        score += standardScoring
          ? absorbed
            ? STANDARD_POINTS.asteroid
            : 0
          : (absorbed ? 300 : 200) * scoreMultiplier;
        onMessage(
          absorbed
            ? 'Asteroid absorbed. Mass increased.'
            : `Asteroid deflected. ${target.name} secured.`
        );
      }
      if (absorbed) {
        onAbsorb(sizes[meteor.size].growth, 'asteroid', {
          id: meteor.id,
          spawn: meteor.spawn,
          rescue: Math.round(elapsed * 1000),
        });
        emit(meteor.body.position, 40, 0x77d8ff, 25, 0.38, 1.5);
        intercepted += 1;
        if (allowSalvage) cargo = Math.min(5, cargo + 1);
      } else onDeflect();
      pulse = 1;
      emit(meteor.body.position, 26, 0xad79ff, 18, 0.3, 1.1);
    }
    meteor.target = undefined;
    meteor.body.visible = false;
    meteor.plume.finish(time);
  };

  const finish = (result: 'victory' | 'defeat') => {
    if (outcome !== 'active') return;
    outcome = result;
    if (!rules) return;
    const destroyed = sites.filter((site) => damaged.get(site) === 2).length;
    score = Math.max(
      0,
      score +
        scoreBonus(
          rules.score,
          result,
          elapsed,
          sites.length,
          destroyed,
          damageTaken
        )
    );
  };

  const spawnMeteor = (meteor: Meteor, target: DefenseSite, time: number) => {
    meteor.target = target;
    wave += 1;
    meteor.id = wave;
    meteor.spawn = Math.round(elapsed * 1000);
    meteor.size = meteorRules
      ? (event?.size ?? meteorRules.rank[(wave - 1) % meteorRules.rank.length]!)
      : standardAsteroidSize(wave);
    meteor.age = meteor.absorbing = meteor.trail = 0;
    meteor.influenced = false;
    meteor.tooSmall = meteor.captureRejected = false;
    const angle = meteorRules ? wave * 2.38 + random() * 1.55 : wave * 2.38;
    const approach = meteorRules ? 24 + random() * 24 : 48 + (wave % 4) * 12;
    meteor.body.position.set(
      target.x + Math.sin(angle) * approach,
      target.height + (meteorRules ? 32 + random() * 27 : 75 + (wave % 3) * 14),
      target.z + Math.cos(angle) * approach
    );
    impact.set(
      target.x,
      target.height * (roofScales.get(target) ?? target.root.scale.y) - 0.4,
      target.z
    );
    const travel = meteorRules
      ? (THREE.MathUtils.lerp(...meteorRules.travel, random()) /
          (event?.speed ?? 1)) *
        (1 - (elapsed / duration) * 0.19)
      : sizes[meteor.size].travel + approachGrace - Math.min(4, elapsed / 45);
    meteor.velocity
      .copy(impact)
      .sub(meteor.body.position)
      .multiplyScalar(1 / travel);
    meteor.body.scale.setScalar(sizes[meteor.size].scale);
    meteor.body.material.emissive.setHex(sizes[meteor.size].color);
    meteor.body.visible = true;
    meteor.plume.reset(meteor.body.position, time);
    onApproach();
  };

  const updateVisuals = (delta: number, time: number, detail: boolean) => {
    let active = 0;
    for (const particle of particles) {
      if (particle.life <= 0) continue;
      particle.life -= delta;
      particle.point.addScaledVector(particle.velocity, delta);
      particle.velocity.y -= delta * 4;
      transform.position.copy(particle.point);
      transform.scale.setScalar(
        particle.size * Math.max(0, particle.life / particle.maxLife)
      );
      transform.updateMatrix();
      sparks.setMatrixAt(active, transform.matrix);
      sparks.setColorAt(active, color.setHex(particle.color));
      active += 1;
    }
    sparks.count = active;
    if (active) {
      sparks.instanceMatrix.needsUpdate = true;
      if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
    }
    let visibleSmoke = 0;
    for (const smoke of smokePool) {
      if (smoke.life <= 0) continue;
      smoke.life = Math.max(0, smoke.life - delta);
      smoke.point.addScaledVector(smoke.drift, delta);
      const age = 1 - smoke.life / smoke.duration;
      smokeOpacity.setX(
        visibleSmoke,
        (0.42 + 0.58 * Math.min(1, age * 6)) * (1 - age)
      );
      transform.position.copy(smoke.point);
      transform.scale.setScalar(
        smoke.size * (0.65 + age * 1.65) * (1 - age ** 5)
      );
      transform.updateMatrix();
      smokeMesh.setMatrixAt(visibleSmoke, transform.matrix);
      smokeMesh.setColorAt(visibleSmoke++, color.setHex(smoke.tint));
    }
    smokeMesh.count = visibleSmoke;
    if (visibleSmoke) {
      smokeMesh.instanceMatrix.needsUpdate = smokeOpacity.needsUpdate = true;
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
    }
    for (const blast of impactWaves) {
      if (blast.life <= 0) continue;
      blast.life = Math.max(0, blast.life - delta);
      blast.mesh.visible = blast.life > 0;
      blast.mesh.material.opacity = (blast.life / 0.72) ** 2 * 0.77;
      blast.mesh.scale.setScalar(
        1.1 + blast.magnitude * 9 * (1 - blast.life / 0.72)
      );
    }
    destruction.update(delta);
    effects.update(time, detail);
  };

  return {
    meteorPresence: effects.lightAndAudio,
    rescueTime: () => Math.round(elapsed * 1000),
    updateVisuals,
    impactSettling: (time: number) => time < impactSettlesAt,
    buildingHealth() {
      return sites.map((site) => ({
        name: site.name,
        health: Math.round(100 - (damaged.get(site) ?? 0) * 50),
      }));
    },
    structureDamage: destruction.section,
    disposeDestruction: destruction.dispose,
    setChaosEvent(active: ChaosEvent | undefined) {
      event = active;
      if (active?.interval) nextMeteor = Math.min(nextMeteor, elapsed + 0.25);
    },
    predictedImpacts(
      hole: THREE.Vector3,
      radius: number,
      gravity: boolean,
      delta: number
    ) {
      if (outcome !== 'active') return [];
      const step = THREE.MathUtils.clamp(delta, 1 / 60, 0.05);
      return meteors.flatMap((meteor) => {
        if (!meteor.target || meteor.absorbing) return [];
        const point = predictImpact(meteor, hole, radius, gravity, step);
        return point ? [point] : [];
      });
    },
    get outcome() {
      return outcome;
    },
    guidanceMeteorPosition(from: THREE.Vector3) {
      let nearest: Meteor | undefined;
      let nearestDistance = Infinity;
      for (const meteor of meteors) {
        if (!meteor.body.visible || !meteor.target || meteor.absorbing) continue;
        const distance = from.distanceToSquared(meteor.body.position);
        if (distance >= nearestDistance) continue;
        nearest = meteor;
        nearestDistance = distance;
      }
      return nearest?.body.position;
    },
    finish,
    movementEffect(
      point: THREE.Vector3,
      contact: boolean,
      transition: boolean
    ) {
      emit(
        point,
        transition ? 18 : 2,
        contact ? 0x478fff : 0xb974ff,
        transition ? 12 : 3,
        0.19,
        0.55
      );
    },
    setBoosts(magnet: number, multiplier: number) {
      magnetScale = magnet;
      scoreMultiplier = multiplier;
    },
    restoreEnergy(amount: number) {
      energy = Math.min(100, energy + amount);
      pulse = 1;
    },
    collect(point: THREE.Vector3) {
      const awarded = standardScoring
        ? STANDARD_POINTS.garbage
        : CLEANER_POINTS * scoreMultiplier;
      score += awarded;
      if (allowSalvage) cargo = Math.min(5, cargo + 1);
      energy = Math.min(100, energy + 16);
      emit(point, 14, 0xcd97ff, 10, 0.19, 0.65);
      pulse = 1;
      return awarded;
    },
    update(
      delta: number,
      time: number,
      hole: THREE.Vector3,
      radius: number,
      gravity: boolean,
      detail: boolean,
      onMessage: DefenseMessage,
      rescuing = true,
      clockDelta = delta,
      cleanupComplete = false
    ) {
      if (outcome !== 'active') return 0;
      if (rescuing || rules)
        elapsed = Math.min(duration, elapsed + (rules ? clockDelta : delta));
      pulse = Math.max(0, pulse - delta * 1.55);
      const pulling = gravity && energy > 0.5;
      energy = updateEnergy(energy, gravity, delta);

      const activeCount = meteors.filter((meteor) => meteor.target).length;
      const capacity = rules ? slots : elapsed < 54 ? 1 : elapsed < 118 ? 2 : 3;
      if (
        rescuing &&
        elapsed >= nextMeteor &&
        elapsed < duration - (meteorRules?.travel[0] ?? 12) &&
        activeCount < capacity
      ) {
        const burst = Math.min(event?.burst ?? 1, capacity - activeCount);
        for (let index = 0; index < burst; index++) {
          const meteor = meteors.find((entry) => !entry.target);
          const candidates = sites.filter(
            (site) => !meteors.some((entry) => entry.target === site)
          );
          const standing = candidates.filter((site) => damaged.get(site) !== 2);
          const targets = standing.length ? standing : candidates;
          const target =
            targets[
              meteorRules
                ? Math.floor(random() * targets.length)
                : wave % targets.length
            ];
          if (!meteor || !target) break;
          spawnMeteor(meteor, target, time);
          nextMeteor =
            elapsed +
            (meteorRules
              ? THREE.MathUtils.lerp(
                  ...meteorRules.interval,
                  elapsed / duration
                ) * (event?.interval ?? 1)
              : standardAsteroidInterval(elapsed));
        }
      }

      let showSizeWarning = false;
      for (const meteor of meteors) {
        const { target, body, velocity, plume } = meteor;
        const size = sizes[meteor.size];
        if (!target) continue;
        meteor.age += delta;
        body.rotation.x += delta * (0.82 + sizes[meteor.size].scale * 0.35);
        body.rotation.y += delta * 0.64;
        body.rotation.z += delta * 0.77;
        if (meteor.absorbing > 0) {
          meteor.absorbing += delta;
          const progress = Math.min(
            1,
            meteor.absorbing / sizes[meteor.size].absorption
          );
          body.position.lerpVectors(meteor.start, hole, progress);
          const arc = Math.sin(progress * Math.PI) * (1.2 + radius);
          body.position.x += Math.cos(progress * 17) * arc;
          body.position.z += Math.sin(progress * 17) * arc;
          body.scale.setScalar(size.scale * (1 - progress));
          body.material.emissive.setHex(0x8f73ff);
          body.material.emissiveIntensity = 1.4 + progress;
          plume.move(body.position, time, size.scale, 0.95, 1);
          plume.capture(hole, time, radius, progress);
          pulse = 1;
          meteor.trail += delta;
          if (meteor.trail > 0.065) {
            meteor.trail = 0;
            emit(body.position, detail ? 3 : 1, 0x9bdcff, 5, 0.24, 0.4);
          }
          if (progress === 1)
            endMeteor(meteor, undefined, true, time, onMessage, detail);
          continue;
        }

        const influenced = steerMeteor(
          body.position,
          velocity,
          hole,
          radius,
          size.scale,
          pulling,
          delta
        );
        if (influenced) {
          meteor.influenced = true;
          pulse = Math.max(pulse, 0.8);
        }
        previous.copy(body.position);
        const remainingLife = Math.max(
          0,
          meteorLifetime - (meteor.age - delta)
        );
        const travelTime = Math.min(delta, remainingLife);
        const contact = findImpact(
          previous,
          velocity,
          travelTime,
          sites,
          roofScales
        );
        body.position.addScaledVector(velocity, contact?.time ?? travelTime);
        const approach =
          1 -
          THREE.MathUtils.smoothstep(body.position.y - target.height, 8, 105);
        const heat = 0.76 + approach * 0.24 + Math.sin(time * 18) * 0.055;
        body.material.emissiveIntensity = heat * (0.86 + approach * 0.75);
        plume.move(
          body.position,
          time,
          size.scale,
          heat,
          influenced && pulling ? 0.63 : 0
        );
        meteor.trail += delta;
        if (meteor.trail >= (detail ? 0.045 : 0.11)) {
          meteor.trail = 0;
          origin.copy(body.position).addScaledVector(velocity, -0.09);
          emit(
            origin,
            detail ? 4 : 2,
            influenced && pulling ? 0xb890ff : sizes[meteor.size].color,
            3.6,
            0.28 * size.scale,
            0.92,
            velocity
          );
          puff(origin, 0.45 * size.scale, detail ? 1.55 : 0.95, 1.2);
          if (detail) emit(origin, 2, 0xffda8a, 2.5, 0.15, 0.6, velocity);
        }

        if (previous.equals(body.position)) closest.copy(previous);
        else
          movement
            .set(previous, body.position)
            .closestPointToPoint(hole, true, closest);
        const captureDistance = radius + size.capture;
        if (closest.distanceToSquared(hole) < captureDistance ** 2) {
          if (radius >= size.requiredRadius) {
            meteor.influenced = true;
            meteor.absorbing = 0.001;
            meteor.start.copy(body.position);
            emit(body.position, 16, 0x76a7ff, 12, 0.27, 0.55);
            continue;
          }
          if (!meteor.tooSmall && time >= nextSizeWarning) {
            showSizeWarning = true;
            nextSizeWarning = time + 2.8;
          }
          meteor.tooSmall = meteor.captureRejected = true;
        } else if (
          body.position.distanceToSquared(hole) >
          (captureDistance + 0.4) ** 2
        ) {
          meteor.tooSmall = false;
        }

        if (contact || meteor.age >= meteorLifetime) {
          if (contact && !contact.site) {
            onImpact(false, body.position, size.scale * 0.64);
            flashImpact(
              body.position,
              time,
              size.scale * 1.9,
              meteor.size === 'Large'
            );
            for (let i = 0; i < 5; i++)
              puff(body.position, 0.9 + i * 0.19, 1.7, 1.9);
            emit(body.position, 12, 0xcba182, 9, 0.38, 1);
          }
          endMeteor(meteor, contact?.site, false, time, onMessage, detail);
        }
      }

      if (allowSalvage && pulling && !repairing && cargo > 0) {
        for (const site of damaged.keys()) {
          if (
            Math.hypot(
              site.x - hole.x,
              hole.y - site.height * 0.5,
              site.z - hole.z
            ) > 27
          )
            continue;
          repairing = site;
          cargo -= 1;
          resourceStart.copy(hole);
          resourceEnd.set(site.x, site.height * 0.5, site.z);
          resource.visible = true;
          repairTime = 0;
          break;
        }
      }
      if (repairing) {
        repairTime = Math.min(1, repairTime + delta * 0.76);
        resource.position.lerpVectors(resourceStart, resourceEnd, repairTime);
        resource.position.y += Math.sin(Math.PI * repairTime) * 5 + 0.5;
        resource.rotation.y += delta * 7;
        if (repairTime === 1) {
          damaged.delete(repairing);
          destruction.repair(repairing.root);
          safe.add(repairing);
          if (!standardScoring) score += 150 * scoreMultiplier;
          emit(resource.position, 22, 0x68efcb, 12, 0.26, 1);
          onMessage(`${repairing.name} restored.`);
          repairing = undefined;
          resource.visible = false;
        }
      }
      for (const site of sites) {
        const spill = aftermath.get(site);
        if (spill) spill.visible = activeSpills.has(site);
        if (spill?.visible) {
          spill.rotation.y = time * 1.4;
          spill.position.y = 0.55 + Math.sin(time * 3) * 0.14;
          if (
            Math.hypot(hole.x - site.x, hole.y - 0.55, hole.z - site.spillZ) <
            radius + 1
          ) {
            activeSpills.delete(site);
            spill.visible = false;
            if (!standardScoring) score += 75 * scoreMultiplier;
            cargo = Math.min(5, cargo + 1);
            energy = Math.min(100, energy + 18);
            emit(spill.position, 16, 0x9ae576, 6, 0.22, 0.8);
            pulse = 1;
            onAbsorb(SPILL_GROWTH, 'pollution');
            onMessage('Toxic spill cleared. Mass increased.');
          }
        }
        const damage = damaged.get(site) ?? 0;
        const wanted = rules
          ? THREE.MathUtils.lerp(1, 0.24, damage / 2)
          : damage === 2
            ? 0.24
            : damage === 1
              ? 0.65
              : 1;
        const targetScale = roofScales.get(site);
        if (targetScale !== undefined) {
          const scale = THREE.MathUtils.lerp(
            targetScale,
            wanted,
            1 - Math.exp(-delta * 5)
          );
          if (wanted === 1 && scale > 0.9999) roofScales.delete(site);
          else roofScales.set(site, scale);
        }
      }

      if (
        pulling &&
        detail &&
        Math.floor(time * 38) !== Math.floor((time - delta) * 38)
      ) {
        origin.copy(hole).addScalar(0.05);
        origin.x += Math.cos(time * 12) * radius * 1.7;
        origin.z += Math.sin(time * 12) * radius * 1.7;
        emit(origin, 2, 0xbe89ff, 2, 0.13, 0.56);
      }
      updateVisuals(delta, time, detail);
      incoming = meteors.filter(
        (meteor) => meteor.target && !meteor.absorbing
      ).length;
      if (showSizeWarning) onMessage(ASTEROID_SIZE_WARNING, 'size-warning');
      if (cleanupComplete) finish('victory');
      else if (sites.length && sites.every((site) => damaged.get(site) === 2))
        finish('defeat');
      else if (elapsed >= duration)
        finish(rules?.debris === 'city' ? 'defeat' : 'victory');
      return pulling ? 1 : pulse;
    },
    progress(): DefenseProgress {
      let destroyed = 0;
      let damagedBuildings = 0;
      for (const damage of damaged.values()) {
        if (damage === 2) destroyed += 1;
        else damagedBuildings += 1;
      }
      return {
        protection: sites.length
          ? Math.round(
              (100 *
                (rules
                  ? sites.reduce(
                      (health, site) =>
                        health + 1 - (damaged.get(site) ?? 0) / 2,
                      0
                    )
                  : sites.length - destroyed - 0.5 * damagedBuildings)) /
                sites.length
            )
          : 100,
        saved: safe.size,
        totalBuildings: sites.length,
        damagedBuildings,
        destroyed,
        intercepted,
        incoming,
        outcome,
        score,
        energy: Math.round(energy),
        seconds: Math.max(0, Math.ceil(duration - elapsed)),
        disaster:
          !incoming && activeSpills.size
            ? 'Spill cleanup'
            : elapsed >= duration
              ? 'Threat cleared'
              : 'City Defense',
        cargo,
      };
    },
  };
};
