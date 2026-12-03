import * as THREE from 'three';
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
  'TOO SMALL! Eat more trash to grow your black hole!';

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
  sites: readonly DefenseSite[]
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
    const roof = candidate.height * candidate.root.scale.y + 0.8;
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
  onImpact: (destroyed: boolean) => void = () => {},
  firstMeteorDelay = 5,
  onAbsorb: (
    growth: number,
    source: 'asteroid' | 'pollution'
  ) => void = () => {},
  onApproach = () => {},
  onDeflect = () => {}
) => {
  const duration = 180;
  let elapsed = 0;
  let nextMeteor = firstMeteorDelay;
  let wave = 0;
  let score = 0;
  let energy = 100;
  let cargo = 0;
  let intercepted = 0;
  let incoming = 0;
  let outcome: DefenseProgress['outcome'] = 'active';
  let pulse = 0;
  let nextSizeWarning = 0;
  const safe = new Set<DefenseSite>();
  const damaged = new Map<DefenseSite, number>();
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
  const rubbleGeometry = new THREE.DodecahedronGeometry(1, 0);
  const rubbleMaterial = new THREE.MeshStandardMaterial({
    color: 0x72656e,
    roughness: 0.98,
  });
  const activeSpills = new Set<DefenseSite>();
  const aftermath = new Map(
    sites.map((site) => {
      const spill = new THREE.Group();
      spill.position.set(site.x, 0.5, site.spillZ);
      spill.visible = false;
      const rubble = new THREE.Group();
      rubble.position.set(site.x, 0, site.z);
      rubble.visible = false;
      for (let index = 0; index < 5; index += 1) {
        const angle = index * 2.4;
        const chunk = new THREE.Mesh(rubbleGeometry, rubbleMaterial);
        chunk.position.set(Math.sin(angle) * 5.6, 0.38, Math.cos(angle) * 5.6);
        chunk.scale.set(0.8, 0.46 + 0.1 * index, 1.15);
        chunk.rotation.set(index * 0.53, angle, index * 0.24);
        rubble.add(chunk);
        const puff = new THREE.Mesh(spillGeometry, toxicMaterial);
        puff.position.set(
          Math.sin(angle) * 0.58,
          (index % 3) * 0.19,
          Math.cos(angle) * 0.58
        );
        puff.scale.setScalar(0.34 + index * 0.12);
        spill.add(puff);
      }
      scene.add(spill, rubble);
      return [site, { spill, rubble }];
    })
  );
  const rock = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.45, 1),
    new THREE.MeshStandardMaterial({
      color: 0x423246,
      emissive: 0xdc4b1b,
      emissiveIntensity: 1.18,
      roughness: 0.96,
    })
  );
  const vertices = rock.geometry.getAttribute('position');
  for (let index = 0; index < vertices.count; index += 1) {
    const x = vertices.getX(index),
      y = vertices.getY(index),
      z = vertices.getZ(index);
    const variation = 1 + Math.sin(x * 9 + y * 15 + z * 4) * 0.14;
    vertices.setXYZ(index, x * variation, y * variation, z * variation);
  }
  rock.geometry.computeVertexNormals();
  type Meteor = {
    body: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshStandardMaterial>;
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
  const meteors = Array.from({ length: 3 }, (): Meteor => {
    const body = new THREE.Mesh(rock.geometry, rock.material.clone());
    body.name = 'Asteroid';
    body.visible = false;
    scene.add(body);
    return {
      body,
      velocity: new THREE.Vector3(),
      start: new THREE.Vector3(),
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
  }));
  const smokeMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: 0x817783,
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
    }),
    smokePool.length
  );
  smokeMesh.name = 'Meteor smoke';
  smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeMesh.frustumCulled = false;
  smokeMesh.count = 0;
  scene.add(smokeMesh);
  let smokeIndex = 0;
  const puff = (
    point: THREE.Vector3,
    radius: number,
    duration: number,
    speed: number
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
  };
  const waveGeometry = new THREE.RingGeometry(0.86, 1, 40);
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
    mesh.name = 'Impact wave';
    mesh.visible = false;
    mesh.rotation.x = -Math.PI / 2;
    scene.add(mesh);
    return { mesh, life: 0 };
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
    life: number
  ) => {
    for (let index = 0; index < count; index += 1) {
      const particle = particles[particleIndex]!;
      particleIndex = (particleIndex + 1) % particleLimit;
      particle.point.copy(point);
      particle.velocity
        .set(Math.random() - 0.5, Math.random() * 0.75, Math.random() - 0.5)
        .multiplyScalar(speed);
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
    const range = attractionRange(radius, pulling);
    if (distance >= range) return false;
    const proximity = 1 - distance / range;
    const acceleration =
      (((pulling ? 19 : 10) + 48 * proximity ** 2) * (0.7 + radius * 0.4)) /
      scale;
    velocity.addScaledVector(pull.normalize(), delta * acceleration);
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
    let lifetime = METEOR_LIFETIME - meteor.age;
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
      const range = attractionRange(radius, pulling);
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

      const hit = findImpact(forecastPosition, forecastVelocity, step, sites);
      if (hit)
        return {
          x: forecastPosition.x + forecastVelocity.x * hit.time,
          z: forecastPosition.z + forecastVelocity.z * hit.time,
        };

      charge = updateEnergy(charge, gravity, step);
      forecastPosition.addScaledVector(forecastVelocity, step);
      lifetime -= step;
    }
    return undefined;
  };

  const endMeteor = (
    meteor: Meteor,
    hit: DefenseSite | undefined,
    absorbed: boolean,
    onMessage: DefenseMessage
  ) => {
    const target = meteor.target;
    if (!target) return;
    if (hit) {
      const damage = Math.min(
        2,
        (damaged.get(hit) ?? 0) + (meteor.size === 'Large' ? 2 : 1)
      );
      damaged.set(hit, damage);
      onImpact(damage === 2);
      const blast = impactWaves[waveIndex];
      if (blast) {
        waveIndex = (waveIndex + 1) % impactWaves.length;
        blast.mesh.position.copy(meteor.body.position);
        blast.mesh.position.y += 0.35;
        blast.mesh.visible = true;
        blast.life = 0.72;
      }
      for (let i = 0; i < 10; i++)
        puff(meteor.body.position, 1.4 + i * 0.13, 2.3 + i * 0.1, 2.6);
      safe.delete(hit);
      activeSpills.add(hit);
      emit(meteor.body.position, 38, 0xff7c56, 24, 0.5, 1.3);
      emit(meteor.body.position, 25, 0xc2a49b, 14, 0.85, 1.9);
      emit(meteor.body.position, 18, 0xffbc46, 15, 0.6, 0.85);
      onMessage(
        `${hit.name} ${damage === 2 ? 'destroyed' : 'damaged'} · deliver salvage to repair`
      );
    } else if (meteor.influenced) {
      const rewarded = absorbed || !meteor.captureRejected;
      if (rewarded) {
        if (!damaged.has(target)) safe.add(target);
        score += absorbed ? 300 : 200;
        onMessage(
          absorbed
            ? 'Meteor absorbed · salvage recovered'
            : `${target.name} protected`
        );
      }
      if (absorbed) {
        onAbsorb(sizes[meteor.size].growth, 'asteroid');
        emit(meteor.body.position, 40, 0x77d8ff, 25, 0.38, 1.5);
        intercepted += 1;
        cargo = Math.min(5, cargo + 1);
      } else onDeflect();
      pulse = 1;
      emit(meteor.body.position, 26, 0xad79ff, 18, 0.3, 1.1);
    }
    meteor.target = undefined;
    meteor.body.visible = false;
  };

  return {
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
    collect(point: THREE.Vector3) {
      score += 50;
      cargo = Math.min(5, cargo + 1);
      energy = Math.min(100, energy + 16);
      emit(point, 14, 0xcd97ff, 10, 0.19, 0.65);
      pulse = 1;
    },
    update(
      delta: number,
      time: number,
      hole: THREE.Vector3,
      radius: number,
      gravity: boolean,
      detail: boolean,
      onMessage: DefenseMessage,
      rescuing = true
    ) {
      if (outcome !== 'active') return 0;
      if (rescuing) elapsed = Math.min(duration, elapsed + delta);
      pulse = Math.max(0, pulse - delta * 1.55);
      const pulling = gravity && energy > 0.5;
      energy = updateEnergy(energy, gravity, delta);

      const activeCount = meteors.filter((meteor) => meteor.target).length;
      const capacity = elapsed < 54 ? 1 : elapsed < 118 ? 2 : 3;
      if (
        rescuing &&
        elapsed >= nextMeteor &&
        elapsed < duration - 12 &&
        activeCount < capacity
      ) {
        const meteor = meteors.find((entry) => !entry.target);
        const candidates = sites.filter(
          (site) => !meteors.some((entry) => entry.target === site)
        );
        const standing = candidates.filter((site) => damaged.get(site) !== 2);
        const targets = standing.length ? standing : candidates;
        const target = targets[wave % targets.length];
        if (meteor && target) {
          meteor.target = target;
          wave += 1;
          meteor.size =
            wave % 4 === 0 ? 'Large' : wave % 2 === 0 ? 'Medium' : 'Small';
          meteor.age = meteor.absorbing = meteor.trail = 0;
          meteor.influenced = false;
          meteor.tooSmall = meteor.captureRejected = false;
          const angle = wave * 2.38;
          const approach = 48 + (wave % 4) * 12;
          meteor.body.position.set(
            target.x + Math.sin(angle) * approach,
            target.height + 75 + (wave % 3) * 14,
            target.z + Math.cos(angle) * approach
          );
          impact.set(
            target.x,
            target.height * target.root.scale.y - 0.4,
            target.z
          );
          const travel = sizes[meteor.size].travel - Math.min(4, elapsed / 45);
          meteor.velocity
            .copy(impact)
            .sub(meteor.body.position)
            .multiplyScalar(1 / travel);
          meteor.body.scale.setScalar(sizes[meteor.size].scale);
          meteor.body.material.emissive.setHex(sizes[meteor.size].color);
          meteor.body.visible = true;
          onApproach();
          nextMeteor =
            elapsed + (capacity === 1 ? 21 : capacity === 2 ? 12 : 8);
        }
      }

      let showSizeWarning = false;
      for (const meteor of meteors) {
        const { target, body, velocity } = meteor;
        if (!target) continue;
        meteor.age += delta;
        body.rotation.x += delta * 2.2;
        body.rotation.z += delta * 1.5;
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
          body.scale.setScalar(sizes[meteor.size].scale * (1 - progress));
          pulse = 1;
          meteor.trail += delta;
          if (meteor.trail > 0.065) {
            meteor.trail = 0;
            emit(body.position, detail ? 3 : 1, 0x9bdcff, 5, 0.24, 0.4);
          }
          if (progress === 1) endMeteor(meteor, undefined, true, onMessage);
          continue;
        }

        const size = sizes[meteor.size];
        if (
          steerMeteor(
            body.position,
            velocity,
            hole,
            radius,
            size.scale,
            pulling,
            delta
          )
        ) {
          meteor.influenced = true;
          pulse = Math.max(pulse, 0.8);
        }
        previous.copy(body.position);
        const remainingLife = Math.max(
          0,
          METEOR_LIFETIME - (meteor.age - delta)
        );
        const travelTime = Math.min(delta, remainingLife);
        const contact = findImpact(previous, velocity, travelTime, sites);
        body.position.addScaledVector(velocity, contact?.time ?? travelTime);
        meteor.trail += delta;
        if (meteor.trail >= (detail ? 0.035 : 0.085)) {
          meteor.trail = 0;
          emit(
            body.position,
            3,
            meteor.influenced ? 0x9d72ff : sizes[meteor.size].color,
            4,
            0.55,
            0.65
          );
          if (detail) {
            origin.copy(body.position).addScaledVector(velocity, -0.08);
            puff(origin, 0.34 * size.scale, 0.82, 0.95);
          }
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

        if (contact || meteor.age >= METEOR_LIFETIME) {
          if (contact && !contact.site) {
            onImpact(false);
            emit(body.position, 12, 0xcba182, 9, 0.38, 1);
          }
          endMeteor(meteor, contact?.site, false, onMessage);
        }
      }

      if (pulling && !repairing && cargo > 0) {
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
          safe.add(repairing);
          score += 150;
          emit(resource.position, 22, 0x68efcb, 12, 0.26, 1);
          onMessage(`${repairing.name} repaired`);
          repairing = undefined;
          resource.visible = false;
        }
      }
      for (const site of sites) {
        const effects = aftermath.get(site)!;
        effects.rubble.visible = damaged.has(site);
        effects.spill.visible = activeSpills.has(site);
        if (effects.spill.visible) {
          effects.spill.rotation.y = time * 1.4;
          effects.spill.position.y = 0.55 + Math.sin(time * 3) * 0.14;
          if (
            Math.hypot(hole.x - site.x, hole.y - 0.55, hole.z - site.spillZ) <
            radius + 1
          ) {
            activeSpills.delete(site);
            effects.spill.visible = false;
            score += 75;
            cargo = Math.min(5, cargo + 1);
            energy = Math.min(100, energy + 18);
            emit(effects.spill.position, 16, 0x9ae576, 6, 0.22, 0.8);
            pulse = 1;
            onAbsorb(SPILL_GROWTH, 'pollution');
            onMessage('Toxic spill cleared · growth and salvage recovered');
          }
        }
        const damage = damaged.get(site) ?? 0;
        const wanted = damage === 2 ? 0.24 : damage === 1 ? 0.65 : 1;
        site.root.scale.y = THREE.MathUtils.lerp(
          site.root.scale.y,
          wanted,
          1 - Math.exp(-delta * 5)
        );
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
        transform.position.copy(smoke.point);
        transform.scale.setScalar(
          smoke.size * (0.65 + age * 1.65) * (1 - age ** 5)
        );
        transform.updateMatrix();
        smokeMesh.setMatrixAt(visibleSmoke++, transform.matrix);
      }
      smokeMesh.count = visibleSmoke;
      if (visibleSmoke) smokeMesh.instanceMatrix.needsUpdate = true;
      for (const blast of impactWaves) {
        if (blast.life <= 0) continue;
        blast.life = Math.max(0, blast.life - delta);
        blast.mesh.visible = blast.life > 0;
        blast.mesh.material.opacity = (blast.life / 0.72) ** 2 * 0.77;
        blast.mesh.scale.setScalar(1.1 + 23 * (1 - blast.life / 0.72));
      }
      incoming = meteors.filter(
        (meteor) => meteor.target && !meteor.absorbing
      ).length;
      if (showSizeWarning) onMessage(ASTEROID_SIZE_WARNING, 'size-warning');
      if (sites.length && sites.every((site) => damaged.get(site) === 2))
        outcome = 'defeat';
      else if (elapsed >= duration) outcome = 'victory';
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
              (100 * (sites.length - destroyed - 0.5 * damagedBuildings)) /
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
            ? 'Impact contamination'
            : elapsed >= duration
              ? 'Meteor shower cleared'
              : 'Meteor shower',
        cargo,
      };
    },
  };
};
