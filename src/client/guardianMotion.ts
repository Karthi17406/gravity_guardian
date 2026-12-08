import * as THREE from 'three';

export type MovementMode = 'Ground' | 'Wall' | 'Roof' | 'Flight';

const HOVER_HEIGHT = 0.15;
const FLIGHT_CEILING = 230;
const ACCELERATION = 14;
const FALL_ACCELERATION = 24;
const TERMINAL_FALL_SPEED = 36;
const MAX_MOVEMENT_STEP = 1 / 60;
// Enclose the animated core (0.88 radius plus its 0.14 flight offset)
// and the solid ring at the visual model's 0.9-unit reference scale.
export const GUARDIAN_BODY_RADIUS_SCALE = 1.02 / 0.9;
const AXES = ['x', 'y', 'z'] satisfies (keyof THREE.Vector3)[];

export const createGuardianMotion = (
  position: THREE.Vector3,
  supportsGround = (_x: number, _z: number) => true,
  groundConnections: readonly THREE.Vector3[] = [],
  buildingHulls: readonly THREE.Box3[] = []
) => {
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.035);
  const velocity = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const step = new THREE.Vector3();
  const destination = new THREE.Vector3();
  let route: THREE.Vector3[] = [];
  let destinationSurface: THREE.Box3 | undefined;
  const destinationNormal = new THREE.Vector3();
  const surfaceNormal = new THREE.Vector3();
  const surfaceHit = new THREE.Vector3();
  let mode: MovementMode = 'Ground';
  let speed = 0;
  let support: THREE.Box3 | undefined;
  let detachedFrom: THREE.Box3 | undefined;
  let ledge: THREE.Box3 | undefined;
  let cornerTangent = 0;
  let cresting = false;
  let falling = false;
  let fallSpeed = 0;
  let pendingGroundClick = false;
  let gap = 0.32;
  const boxes = buildingHulls.map(() => new THREE.Box3());
  const normal = new THREE.Vector3(0, 1, 0);
  const crest = new THREE.Vector3();
  const attachment = new THREE.Vector3();
  const attachNormal = new THREE.Vector3();
  const probe = new THREE.Vector3();
  const hitNormal = new THREE.Vector3();
  const travel = new THREE.Vector3();
  const remaining = new THREE.Vector3();
  const sweepDelta = new THREE.Vector3();
  const separation = new THREE.Vector3();
  const roofStart = new THREE.Vector3();
  const sweptBounds = new THREE.Box3();
  const padding = 0.02;

  const refreshBounds = (radius: number) => {
    gap = radius * GUARDIAN_BODY_RADIUS_SCALE;
    for (const [index, world] of buildingHulls.entries()) {
      const box = boxes[index] ?? (boxes[index] = new THREE.Box3());
      box.copy(world).expandByScalar(gap);
    }
  };
  refreshBounds(0.55);

  const faceNormal = (
    box: THREE.Box3,
    point: THREE.Vector3,
    output: THREE.Vector3
  ) => {
    let best = Infinity;
    output.set(0, 1, 0);
    for (const axis of AXES) {
      for (const sign of [-1, 1]) {
        const distance = Math.abs(
          point[axis] - (sign < 0 ? box.min[axis] : box.max[axis])
        );
        if (distance >= best) continue;
        best = distance;
        output.set(0, 0, 0);
        output[axis] = sign;
      }
    }
  };

  // Intersect the open interior so a surface or corner can be followed tangentially.
  const firstHit = (from: THREE.Vector3, to: THREE.Vector3) => {
    sweepDelta.subVectors(to, from);
    const length = sweepDelta.length();
    if (!length) return undefined;
    sweptBounds.min.copy(from).min(to);
    sweptBounds.max.copy(from).max(to);
    let nearest = 1;
    let blocker: THREE.Box3 | undefined;
    for (const bounds of boxes) {
      if (bounds.isEmpty() || !sweptBounds.intersectsBox(bounds)) continue;
      let enter = -Infinity;
      let exit = Infinity;
      let entryAxis: (typeof AXES)[number] = 'x';
      for (const axis of AXES) {
        const component = sweepDelta[axis];
        if (!component) {
          if (
            from[axis] <= bounds.min[axis] ||
            from[axis] >= bounds.max[axis]
          ) {
            exit = -Infinity;
            break;
          }
          continue;
        }
        const a = (bounds.min[axis] - from[axis]) / component;
        const b = (bounds.max[axis] - from[axis]) / component;
        const near = Math.min(a, b);
        if (near > enter) {
          enter = near;
          entryAxis = axis;
        }
        exit = Math.min(exit, Math.max(a, b));
      }
      if (exit <= Math.max(0, enter) || enter >= nearest) continue;
      nearest = Math.max(0, enter);
      blocker = bounds;
      hitNormal.set(0, 0, 0);
      hitNormal[entryAxis] = -Math.sign(sweepDelta[entryAxis]);
    }
    return blocker ? { box: blocker, distance: nearest * length } : undefined;
  };

  const resetSurface = (next: MovementMode) => {
    mode = next;
    support = undefined;
    cresting = false;
    ledge = undefined;
    cornerTangent = 0;
    normal.set(0, 1, 0);
  };
  const lockToWall = (box: THREE.Box3) => {
    if (box === detachedFrom) return false;
    attachNormal.copy(hitNormal);
    const axis = attachNormal.x ? 'x' : 'z';
    attachment.copy(position);
    attachment[axis] =
      attachNormal[axis] < 0
        ? box.min[axis] - padding
        : box.max[axis] + padding;
    if (firstHit(position, attachment)) {
      hitNormal.copy(attachNormal);
      return false;
    }
    resetSurface('Wall');
    support = box;
    falling = false;
    normal.copy(attachNormal);
    position.copy(attachment);
    return true;
  };
  const nearestWall = () => {
    let nearest = 0.23;
    let wall: THREE.Box3 | undefined;
    for (const box of boxes) {
      if (
        box === detachedFrom ||
        position.y < box.min.y ||
        position.y > box.max.y
      )
        continue;
      box.clampPoint(position, probe);
      const distance = position.distanceTo(probe);
      if (distance >= nearest) continue;
      faceNormal(box, probe, hitNormal);
      if (hitNormal.y) continue;
      nearest = distance;
      wall = box;
      travel.copy(hitNormal);
    }
    if (wall) hitNormal.copy(travel);
    return wall;
  };

  const moveSafely = (
    deltaPosition: THREE.Vector3,
    attach: boolean,
    slide: boolean
  ) => {
    remaining.copy(deltaPosition);
    for (let pass = 0; pass < (slide ? 3 : 1); pass++) {
      travel.copy(position).add(remaining);
      if (mode === 'Ground' && pass > 0 && !isGroundRoute(position, travel))
        return false;
      const contact = firstHit(position, travel);
      if (!contact) {
        position.copy(travel);
        return true;
      }
      const length = remaining.length();
      const fraction = Math.max(0, contact.distance - padding) / length;
      position.addScaledVector(remaining, fraction);
      if (!hitNormal.y && attach && lockToWall(contact.box)) return false;
      if (attach && mode === 'Wall' && hitNormal.y < 0 && remaining.y > 0) {
        ledge = contact.box;
      }
      if (
        hitNormal.y > 0 &&
        remaining.y < 0 &&
        (mode === 'Flight' || mode === 'Wall')
      ) {
        resetSurface('Roof');
        support = contact.box;
        falling = false;
      }
      if (!slide) return false;
      remaining.multiplyScalar(1 - fraction);
      remaining.addScaledVector(hitNormal, -remaining.dot(hitNormal));
      if (remaining.lengthSq() < 0.000001) return false;
    }
    return false;
  };

  const dropFromRoof = (roof: THREE.Box3, delta: number) => {
    detachedFrom = roof;
    resetSurface('Flight');
    falling = true;
    fallSpeed = 0;
    const floor = supportsGround(position.x, position.z) ? HOVER_HEIGHT : 0.6;
    step.set(
      0,
      Math.min(0, Math.max(floor - position.y, fallDistance(delta))),
      0
    );
    moveSafely(step, false, true);
  };

  const fallDistance = (delta: number) => {
    const accelerateFor = Math.min(
      delta,
      (TERMINAL_FALL_SPEED - fallSpeed) / FALL_ACCELERATION
    );
    const prior = fallSpeed;
    fallSpeed += FALL_ACCELERATION * accelerateFor;
    return -(
      (prior + fallSpeed) * 0.5 * accelerateFor +
      fallSpeed * (delta - accelerateFor)
    );
  };

  const hasRoofUnderfoot = (roof: THREE.Box3) =>
    position.x > roof.min.x &&
    position.x < roof.max.x &&
    position.z > roof.min.z &&
    position.z < roof.max.z;

  const checkRoofLanding = () => {
    if (mode === 'Roof' && support && !hasRoofUnderfoot(support))
      dropFromRoof(support, 0);
  };

  const isGroundRoute = (from: THREE.Vector3, to: THREE.Vector3) => {
    const segments = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.8);
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      if (
        !supportsGround(
          THREE.MathUtils.lerp(from.x, to.x, t),
          THREE.MathUtils.lerp(from.z, to.z, t)
        )
      )
        return false;
    }
    return true;
  };

  const canWalk = (from: THREE.Vector3, to: THREE.Vector3) =>
    !firstHit(from, to) && isGroundRoute(from, to);

  const hintProbe = new THREE.Vector3();
  const hintGround = new THREE.Vector3();

  // Include nearby exterior corners only when a click needs a detour.
  const findGroundRoute = () => {
    const corridor = new THREE.Box3()
      .setFromPoints([position, destination])
      .expandByScalar(14);
    const corners = boxes.flatMap((box) => {
      if (
        box.min.y >= HOVER_HEIGHT ||
        box.max.y <= HOVER_HEIGHT ||
        !box.intersectsBox(corridor)
      )
        return [];
      return [box.min.x - 0.14, box.max.x + 0.14]
        .flatMap((x) =>
          [box.min.z - 0.14, box.max.z + 0.14].map(
            (z) => new THREE.Vector3(x, HOVER_HEIGHT, z)
          )
        )
        .filter(
          (point) =>
            supportsGround(point.x, point.z) &&
            !boxes.some((other) => other.containsPoint(point))
        );
    });
    const nodes = [position, ...groundConnections, ...corners, destination];
    const distances = nodes.map(() => Infinity);
    const previous = nodes.map(() => -1);
    const visited = new Set<number>();
    const end = nodes.length - 1;
    distances[0] = 0;
    for (let i = 0; i < nodes.length; i++) {
      let nearest = Infinity;
      let index = -1;
      distances.forEach((distance, candidate) => {
        if (!visited.has(candidate) && distance < nearest) {
          nearest = distance;
          index = candidate;
        }
      });
      const start = nodes[index];
      if (!start || index === end) break;
      visited.add(index);
      nodes.forEach((target, candidate) => {
        if (visited.has(candidate)) return;
        const cost = nearest + start.distanceTo(target);
        if (
          cost >= (distances[candidate] ?? Infinity) ||
          !canWalk(start, target)
        )
          return;
        distances[candidate] = cost;
        previous[candidate] = index;
      });
    }

    const points: THREE.Vector3[] = [];
    for (let index = end; index > 0;) {
      const point = nodes[index];
      const parent = previous[index];
      if (!point || parent === undefined || parent < 0) return [];
      points.unshift(point);
      index = parent;
    }
    return points;
  };

  const planGroundClick = () => {
    route = canWalk(position, destination) ? [destination] : findGroundRoute();
  };

  const planAirClick = () => {
    if (!firstHit(position, destination)) {
      route = [destination];
      return;
    }
    const minX = Math.min(position.x, destination.x);
    const maxX = Math.max(position.x, destination.x);
    const minZ = Math.min(position.z, destination.z);
    const maxZ = Math.max(position.z, destination.z);
    let height = Math.max(position.y, destination.y);
    for (const box of boxes) {
      if (
        box.max.x < minX ||
        box.min.x > maxX ||
        box.max.z < minZ ||
        box.min.z > maxZ
      )
        continue;
      height = Math.max(height, box.max.y + 1);
    }
    const rise = position.clone().setY(height);
    const approach = destination.clone().setY(height);
    const obstruction = firstHit(position, rise);
    if (firstHit(approach, destination)) return;
    if (!obstruction && !firstHit(rise, approach)) {
      route = [rise, approach, destination];
      return;
    }
    if (!obstruction) return;
    // Move out from under an overhang before beginning the climb.
    const box = obstruction.box;
    const exits = [
      position.clone().setX(box.min.x - padding),
      position.clone().setX(box.max.x + padding),
      position.clone().setZ(box.min.z - padding),
      position.clone().setZ(box.max.z + padding),
    ].sort(
      (a, b) => a.distanceToSquared(position) - b.distanceToSquared(position)
    );
    for (const exit of exits) {
      const climb = exit.clone().setY(height);
      if (
        firstHit(position, exit) ||
        firstHit(exit, climb) ||
        firstHit(climb, approach)
      )
        continue;
      route = [exit, climb, approach, destination];
      return;
    }
  };

  const move = (delta: number, wantedSpeed: number) => {
    const prior = speed;
    const ease = 1 - Math.exp(-delta * ACCELERATION);
    speed += (wantedSpeed - speed) * ease;
    return wantedSpeed * delta + ((prior - wantedSpeed) * ease) / ACCELERATION;
  };

  const reconcileBounds = (radius: number) => {
    refreshBounds(radius);
    if (support?.isEmpty()) {
      resetSurface(position.y <= HOVER_HEIGHT ? 'Ground' : 'Flight');
      falling = mode === 'Flight';
      fallSpeed = 0;
      route = [];
    }
    // Structural damage and repairs can change colliders between movement frames.
    // Find the closest exterior plane that clears every solid.
    if (boxes.some((box) => box.containsPoint(position))) {
      let distance = Infinity;
      let keepsSupport = false;
      for (const box of boxes) {
        for (const axis of AXES) {
          for (const boundary of [
            box.min[axis] - padding,
            box.max[axis] + padding,
          ]) {
            const offset = Math.abs(boundary - position[axis]);
            const retainsFace =
              box === support &&
              normal[axis] === Math.sign(boundary - position[axis]);
            if (
              (axis === 'y' && boundary < HOVER_HEIGHT) ||
              (retainsFace === keepsSupport && offset >= distance) ||
              (!retainsFace && keepsSupport)
            )
              continue;
            probe.copy(position);
            probe[axis] = boundary;
            if (boxes.some((solid) => solid.containsPoint(probe))) continue;
            distance = offset;
            separation.copy(probe);
            keepsSupport = retainsFace;
          }
        }
      }
      if (Number.isFinite(distance)) {
        position.copy(separation);
        if (!keepsSupport) {
          resetSurface(position.y <= HOVER_HEIGHT ? 'Ground' : 'Flight');
          falling = mode === 'Flight';
          fallSpeed = 0;
        }
        route = [];
      }
    }
  };

  const advance = (
    delta: number,
    input: THREE.Vector3,
    climb: number,
    sideways: number,
    cameraRight?: THREE.Vector3
  ) => {
    const waypoint = route[0];
    if (waypoint) {
      direction.subVectors(waypoint, position);
      const distance = direction.length();
      step
        .copy(direction)
        .setLength(
          Math.min(
            distance,
            move(
              delta,
              waypoint === destination ? Math.min(52, distance * 9) : 52
            )
          )
        );
      if (!moveSafely(step, false, false)) {
        route = [];
        if (destinationSurface) {
          destinationSurface = undefined;
          falling = true;
          fallSpeed = 0;
        }
      } else if (
        position.distanceToSquared(waypoint) < 1e-12 &&
        !firstHit(position, waypoint)
      ) {
        position.copy(waypoint);
        if (waypoint === destination) {
          resetSurface(
            destinationSurface
              ? destinationNormal.y
                ? 'Roof'
                : 'Wall'
              : 'Ground'
          );
          support = destinationSurface;
          if (support) normal.copy(destinationNormal);
          destinationSurface = undefined;
        }
        route.shift();
      }
      return;
    }

    if (input.y > 0 && mode !== 'Flight') {
      detachedFrom = support;
      resetSurface('Flight');
      falling = false;
    }
    if (detachedFrom && detachedFrom.distanceToPoint(position) > 0.35)
      detachedFrom = undefined;
    if (
      (mode === 'Ground' ||
        (mode === 'Flight' && (!falling || (!detachedFrom && !fallSpeed)))) &&
      !input.y
    ) {
      const wall = nearestWall();
      if (wall && input.dot(hitNormal) <= 0) lockToWall(wall);
    }

    if (mode === 'Wall' && support) {
      const box = support;
      const fixed = normal.x ? 'x' : 'z';
      const cross = normal.x ? 'z' : 'x';
      const facing = normal[fixed];
      const projected = cameraRight
        ? cameraRight[cross] * sideways
        : input[cross];
      // A held key can round an edge-on face using the direction it entered.
      const horizontal =
        Math.abs(projected) > 0.001
          ? Math.sign(projected)
          : sideways * cornerTangent;
      const vertical = pendingGroundClick ? -1 : climb;
      const rate =
        input.lengthSq() || pendingGroundClick
          ? move(delta, 11) / Math.max(1, Math.hypot(vertical, sideways))
          : 0;
      if (!rate) speed = 0;
      if (
        ledge &&
        (vertical < 0 ||
          position[cross] < ledge.min[cross] ||
          position[cross] > ledge.max[cross])
      )
        ledge = undefined;
      if (ledge && vertical > 0 && !(sideways && horizontal)) {
        const outside =
          normal[fixed] < 0
            ? ledge.min[fixed] - padding
            : ledge.max[fixed] + padding;
        step.set(0, 0, 0);
        step[fixed] = THREE.MathUtils.clamp(
          outside - position[fixed],
          -rate,
          rate
        );
        const moved = moveSafely(step, false, false);
        if (moved && Math.abs(position[fixed] - outside) < 0.001) {
          support = ledge;
          ledge = undefined;
        }
        return;
      }
      const bottom = Math.max(HOVER_HEIGHT, box.min.y - padding);
      const targetHeight = Math.min(
        box.max.y + padding,
        Math.max(bottom, position.y + vertical * rate)
      );
      const outward = cameraRight
        ? sideways * cameraRight[fixed] * normal[fixed]
        : 0;
      if (!vertical && outward > 0 && Math.abs(horizontal) < 0.001) {
        detachedFrom = box;
        falling = position.y > HOVER_HEIGHT + 0.001;
        fallSpeed = 0;
        resetSurface(falling ? 'Flight' : 'Ground');
        step.copy(input).multiplyScalar(rate);
        moveSafely(step, false, true);
        return;
      }
      const lateral = sideways ? horizontal * rate : 0;
      const boundary = THREE.MathUtils.clamp(
        position[cross] + lateral,
        box.min[cross] - padding,
        box.max[cross] + padding
      );
      step.set(0, targetHeight - position.y, 0);
      step[fixed] =
        (normal[fixed] < 0
          ? box.min[fixed] - padding
          : box.max[fixed] + padding) - position[fixed];
      step[cross] = boundary - position[cross];
      moveSafely(step, true, true);
      if (support !== box || normal[fixed] !== facing) {
        return;
      }
      if (climb > 0 && position.y >= box.max.y + padding - 0.001) {
        crest.copy(position).addScaledVector(normal, -(gap + 0.55));
        const inset = Math.min(0.55, (box.max[cross] - box.min[cross]) / 2);
        crest[cross] = THREE.MathUtils.clamp(
          crest[cross],
          box.min[cross] + inset,
          box.max[cross] - inset
        );
        cresting = true;
        mode = 'Roof';
        normal.set(0, 1, 0);
      } else if (
        vertical < 0 &&
        position.y <= bottom + 0.001 &&
        (bottom > HOVER_HEIGHT || pendingGroundClick || input.dot(normal) >= 0)
      ) {
        detachedFrom = box;
        falling = bottom > HOVER_HEIGHT + 0.001;
        fallSpeed = 0;
        resetSurface(falling ? 'Flight' : 'Ground');
        if (pendingGroundClick && !falling) {
          pendingGroundClick = false;
          planGroundClick();
        }
      } else if (lateral && Math.abs(position[cross] - boundary) < 0.001) {
        const side = Math.sign(lateral);
        const edge =
          side < 0 ? box.min[cross] - padding : box.max[cross] + padding;
        if (Math.abs(position[cross] - edge) < 0.001) {
          const face = normal[fixed] < 0 ? 'min' : 'max';
          const forwardEdge = side < 0 ? 'min' : 'max';
          const next = boxes.find(
            (candidate) =>
              candidate !== box &&
              position.y >= candidate.min.y &&
              position.y <= candidate.max.y &&
              Math.abs(candidate[face][fixed] - box[face][fixed]) < padding &&
              candidate.min[cross] < position[cross] &&
              candidate.max[cross] > position[cross] &&
              side * (candidate[forwardEdge][cross] - box[forwardEdge][cross]) >
                0
          );
          const unused = Math.max(0, Math.abs(lateral) - Math.abs(step[cross]));
          if (next) {
            support = next;
            ledge = undefined;
            step.set(0, 0, 0);
            step[cross] = side * unused;
            moveSafely(step, true, true);
          } else {
            const around = -normal[fixed];
            const nextTangent = cameraRight
              ? cameraRight[fixed] * sideways * around
              : 0;
            if (nextTangent >= -0.001) {
              normal.set(0, 0, 0);
              normal[cross] = side;
              cornerTangent = around * sideways;
              step.set(0, 0, 0);
              step[fixed] = around * unused;
              moveSafely(step, true, true);
            } else if (!vertical) {
              // At the visible silhouette, continue out into free space if
              // following the next wall would reverse the player's command.
              detachedFrom = box;
              falling = position.y > HOVER_HEIGHT + 0.001;
              fallSpeed = 0;
              resetSurface(falling ? 'Flight' : 'Ground');
              step.copy(input).multiplyScalar(unused);
              step.y = 0;
              moveSafely(step, false, true);
            }
          }
        }
      }
      return;
    }

    if (!input.lengthSq() && !falling) speed = 0;
    if (!input.lengthSq() && !falling && mode !== 'Roof') {
      return;
    }

    direction.copy(input).clampLength(0, 1);
    step.copy(direction).multiplyScalar(input.lengthSq() ? move(delta, 28) : 0);
    if (mode === 'Roof' && support) {
      const roof = support;
      if (climb <= 0 || (sideways && hasRoofUnderfoot(roof))) cresting = false;
      if (cresting) {
        step.subVectors(crest, position);
        step.y = 0;
        step.clampLength(0, 10 * delta);
      }

      roofStart.copy(position);
      // Settle the height before sliding laterally so the horizontal sweep
      // does not cut back through the roof it just landed on.
      const roofHeight = roof.max.y + padding;
      direction.set(0, Math.max(0, roofHeight - position.y), 0);
      moveSafely(direction, false, false);
      step.y = 0;
      // A downward command can wrap over the first roof edge it reaches.
      // Stop at that corner before switching to the vertical face.
      let descentAxis: 'x' | 'z' | undefined;
      let edgeFraction = 1;
      if (climb < 0) {
        for (const axis of ['x', 'z'] satisfies (keyof THREE.Vector3)[]) {
          if (!step[axis]) continue;
          const edge =
            step[axis] < 0
              ? roof.min[axis] - padding
              : roof.max[axis] + padding;
          const fraction = (edge - position[axis]) / step[axis];
          if (fraction >= 0 && fraction <= edgeFraction) {
            edgeFraction = fraction;
            descentAxis = axis;
          }
        }
      }
      if (descentAxis) {
        step.x *= edgeFraction;
        step.z *= edgeFraction;
      }
      const moved = moveSafely(step, true, true);
      if (!moved) cresting = false;
      if (support === roof && !hasRoofUnderfoot(roof)) {
        const nextRoof = boxes.find(
          (candidate) =>
            candidate !== roof &&
            Math.abs(candidate.max.y + padding - position.y) <= padding &&
            hasRoofUnderfoot(candidate)
        );
        if (nextRoof) {
          support = nextRoof;
          cresting = false;
          return;
        }
      }
      if (moved && descentAxis && support === roof) {
        hitNormal.set(0, 0, 0);
        hitNormal[descentAxis] =
          position[descentAxis] < roof.min[descentAxis] ? -1 : 1;
        if (lockToWall(roof)) {
          return;
        }
      }
      if (support !== roof) {
        return;
      }
      if (cresting && position.distanceToSquared(crest) < 0.004)
        cresting = false;
      if (!cresting && !hasRoofUnderfoot(roof)) {
        let supportedFraction = 1;
        for (const axis of ['x', 'z'] satisfies (keyof THREE.Vector3)[]) {
          const edge =
            position[axis] <= roof.min[axis] ? roof.min[axis] : roof.max[axis];
          if (
            position[axis] > roof.min[axis] &&
            position[axis] < roof.max[axis]
          )
            continue;
          const travel = position[axis] - roofStart[axis];
          const fraction = travel ? (edge - roofStart[axis]) / travel : 0;
          supportedFraction = Math.min(
            supportedFraction,
            THREE.MathUtils.clamp(fraction, 0, 1)
          );
        }
        dropFromRoof(roof, delta * (1 - supportedFraction));
      } else if (position.y - roofHeight > 0.08) {
        dropFromRoof(roof, delta);
      }
      return;
    }

    if (mode === 'Ground') {
      if (!isGroundRoute(position, direction.copy(position).add(step))) {
        direction.copy(position);
        direction.x += step.x;
        if (!isGroundRoute(position, direction)) step.x = 0;
        direction.copy(position);
        direction.x += step.x;
        direction.z += step.z;
        if (!isGroundRoute(position, direction)) step.z = 0;
      }
      step.y = HOVER_HEIGHT - position.y;
      moveSafely(step, true, true);
    } else {
      if (input.y) falling = false;
      if (falling) step.y += fallDistance(delta);
      if (Math.abs(position.x + step.x) > 220) step.x = 0;
      if (position.z + step.z < -310 || position.z + step.z > 45) step.z = 0;
      const supported = supportsGround(
        position.x + step.x,
        position.z + step.z
      );
      const height = THREE.MathUtils.clamp(
        position.y + step.y,
        supported ? HOVER_HEIGHT : 0.6,
        FLIGHT_CEILING
      );
      step.y = height - position.y;
      moveSafely(step, !falling || !!(step.x || step.z), true);
      checkRoofLanding();
      if (
        mode === 'Flight' &&
        supported &&
        position.y <= HOVER_HEIGHT + 0.001
      ) {
        falling = false;
        resetSurface('Ground');
        if (pendingGroundClick) {
          pendingGroundClick = false;
          planGroundClick();
        }
      }
    }
  };

  return {
    velocity,
    reconcileBounds,
    normal,
    get mode() {
      return mode;
    },
    get surface() {
      return support ? buildingHulls[boxes.indexOf(support)] : undefined;
    },
    pickHintWall(ray: THREE.Ray, target: THREE.Vector3) {
      ray.at(600, hintProbe);
      const contact = firstHit(ray.origin, hintProbe);
      if (!contact || contact.box.distanceToPoint(position) > 0.8)
        return undefined;
      return contact.box.getCenter(target);
    },
    blockedByWall(intent: THREE.Vector3, climb: number) {
      if (!intent.lengthSq()) return false;
      hintProbe.copy(intent).setLength(0.8).add(position);
      if (firstHit(position, hintProbe) && !hitNormal.y) return true;
      if (mode !== 'Wall' || !climb) return false;
      hintProbe.copy(position).setY(position.y + climb * 0.8);
      return !!firstHit(position, hintProbe);
    },
    probeHintStep(
      target: THREE.Vector3,
      heading: THREE.Vector3,
      climb: number,
      sideways: number,
      cameraRight: THREE.Vector3
    ) {
      target.copy(position).addScaledVector(heading, 3);
      if (mode === 'Wall' && support) {
        const cross = normal.x ? 'z' : 'x';
        const projected = cameraRight[cross] * sideways;
        const tangent =
          Math.abs(projected) > 0.001
            ? Math.sign(projected)
            : sideways * cornerTangent;
        if (climb || tangent || heading.dot(normal) <= 0) {
          target.copy(position);
          target.y = THREE.MathUtils.clamp(
            position.y + climb * 3,
            Math.max(HOVER_HEIGHT, support.min.y - padding),
            support.max.y + padding
          );
          target[cross] = THREE.MathUtils.clamp(
            position[cross] + tangent * 3,
            support.min[cross] - padding,
            support.max[cross] + padding
          );
        }
      }
      return (
        target.distanceToSquared(position) >= 0.25 &&
        !firstHit(position, target) &&
        (target.y > HOVER_HEIGHT + 0.01 || canWalk(position, target))
      );
    },
    findHintGround(target: THREE.Vector3, intent: THREE.Vector3) {
      hintGround.copy(position).setY(HOVER_HEIGHT);
      if (mode !== 'Ground' && mode !== 'Wall') return false;
      if (
        !supportsGround(hintGround.x, hintGround.z) ||
        firstHit(position, hintGround)
      )
        return false;
      // Try the open side first, then sweep along either side of the corner.
      const angle = Math.atan2(-intent.z, -intent.x);
      for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
        const heading = angle + (turn * Math.PI) / 4;
        target.set(
          hintGround.x + 5 * Math.cos(heading),
          HOVER_HEIGHT,
          hintGround.z + 5 * Math.sin(heading)
        );
        if (supportsGround(target.x, target.z) && canWalk(hintGround, target))
          return true;
      }
      return false;
    },
    pick(pointer: THREE.Ray, target: THREE.Vector3) {
      if (pointer.direction.y >= 0 || !pointer.intersectPlane(ground, target))
        return undefined;
      if (!supportsGround(target.x, target.z)) return undefined;
      target.y = HOVER_HEIGHT;
      return target;
    },
    stop() {
      pendingGroundClick = false;
      route = [];
      destinationSurface = undefined;
      speed = 0;
      velocity.set(0, 0, 0);
    },
    go(target: THREE.Vector3) {
      if (!supportsGround(target.x, target.z)) return;
      destination.set(target.x, HOVER_HEIGHT, target.z);
      if (boxes.some((box) => box.containsPoint(destination))) return;
      route = [];
      destinationSurface = undefined;
      if (mode === 'Wall') pendingGroundClick = true;
      else if (mode === 'Ground') planGroundClick();
      else {
        planAirClick();
        if (route.length) {
          falling = false;
          resetSurface('Flight');
        }
      }
    },
    goToSurface(
      ray: THREE.Ray,
      maximumDistance: number,
      surfaces?: ReadonlyMap<THREE.Box3, readonly THREE.Box3[]>
    ) {
      let nearest = maximumDistance;
      let supportDistance = Infinity;
      let index = -1;
      let selected: THREE.Box3 | undefined;
      for (const [i, hull] of buildingHulls.entries()) {
        if (!ray.intersectBox(hull, surfaceHit)) continue;
        for (const part of surfaces?.get(hull) ?? [hull]) {
          if (!ray.intersectBox(part, surfaceHit)) continue;
          const distance = surfaceHit.distanceTo(ray.origin);
          const hullDistance = hull.distanceToPoint(surfaceHit);
          if (
            distance > nearest + 1e-6 ||
            (Math.abs(distance - nearest) <= 1e-6 &&
              hullDistance >= supportDistance)
          )
            continue;
          nearest = distance;
          supportDistance = hullDistance;
          index = i;
          selected = part;
          hintProbe.copy(surfaceHit);
        }
      }
      const shell = boxes[index];
      if (!selected || !shell) return false;
      faceNormal(selected, hintProbe, surfaceNormal);
      if (surfaceNormal.y < 0) return true;
      // Put the destination on the collision-safe side of the selected face.
      const axis = surfaceNormal.x ? 'x' : surfaceNormal.z ? 'z' : 'y';

      hintProbe[axis] =
        surfaceNormal[axis] > 0
          ? shell.max[axis] + padding
          : shell.min[axis] - padding;
      if (boxes.some((box) => box.containsPoint(hintProbe))) return true;
      destination.copy(hintProbe);
      destinationNormal.copy(surfaceNormal);
      pendingGroundClick = false;
      route = [];
      planAirClick();
      if (route.length) {
        destinationSurface = shell;
        resetSurface('Flight');
        falling = false;
      }
      return true;
    },
    update(
      delta: number,
      input: THREE.Vector3,
      climb = 0,
      sideways = 0,
      radius = 0.55,
      cameraRight?: THREE.Vector3
    ) {
      reconcileBounds(radius);
      velocity.copy(position);
      if (input.lengthSq()) {
        pendingGroundClick = false;
        route = [];
        destinationSurface = undefined;
      }
      const steps = Math.max(1, Math.ceil(delta / MAX_MOVEMENT_STEP));
      for (let i = 0; i < steps; i++) {
        advance(delta / steps, input, climb, sideways, cameraRight);
      }
      velocity.subVectors(position, velocity);
      if (delta > 0) velocity.divideScalar(delta);
    },
  };
};
