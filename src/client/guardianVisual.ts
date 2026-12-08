import * as THREE from 'three';

const MODEL_RADIUS = 0.9;
const SURFACE_CLEARANCE = 0.008;
const RIM_RADIUS = 0.91;
const RIM_TUBE = 0.073;
const RIM_OUTLINE_WIDTH = 0.016;
export const PLAYER_RING_COLOR = '#d6a9ff';
export const PLAYER_RING_OUTLINE = '#1b1031';
const AXES = ['x', 'y', 'z'] satisfies (keyof THREE.Vector3)[];

export const positionGuardianVisual = (
  target: THREE.Vector3,
  center: THREE.Vector3,
  normal: THREE.Vector3,
  radius: number,
  support: THREE.Box3,
  buildings: readonly THREE.Box3[],
  surfaceParts: ReadonlyMap<THREE.Box3, readonly THREE.Box3[]>
) => {
  const axis = normal.x ? 'x' : normal.z ? 'z' : 'y';
  const sign = normal[axis];
  const ringRadius =
    ((RIM_RADIUS + RIM_TUBE + RIM_OUTLINE_WIDTH) * radius) / MODEL_RADIUS;
  support.clampPoint(center, target);

  // Keep the ring clear of any trim inside its footprint, including roof caps.
  const face = (box: THREE.Box3) =>
    sign * (sign > 0 ? box.max[axis] : box.min[axis]);
  const overlapsRing = (box: THREE.Box3) => {
    let distanceSquared = 0;
    for (const tangent of AXES) {
      if (tangent === axis) continue;
      const distance = Math.max(
        box.min[tangent] - target[tangent],
        target[tangent] - box.max[tangent],
        0
      );
      distanceSquared += distance ** 2;
    }
    return distanceSquared <= ringRadius ** 2;
  };

  let boundary = -Infinity;
  for (const part of surfaceParts.get(support) ?? [support]) {
    if (overlapsRing(part)) boundary = Math.max(boundary, face(part));
  }
  if (!Number.isFinite(boundary)) boundary = face(support);

  // An adjoining hull can project across the same ring near a corner or setback.
  const exterior = Math.max(boundary, center[axis] * sign);
  for (const building of buildings) {
    if (building === support || !overlapsRing(building)) continue;
    for (const part of surfaceParts.get(building) ?? [building]) {
      const back = sign * (sign > 0 ? part.min[axis] : part.max[axis]);
      if (back <= exterior && face(part) > boundary && overlapsRing(part)) {
        boundary = Math.max(boundary, Math.min(face(part), exterior));
      }
    }
  }
  target[axis] = sign * (boundary + SURFACE_CLEARANCE);
  return target;
};

export const createGuardianVisual = (hole: THREE.Group) => {
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.88, 28, 14),
    new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 viewNormal, viewDirection;
        void main() {
          vec4 viewPoint = modelViewMatrix * vec4(position, 1.);
          viewDirection = -viewPoint.xyz;
          viewNormal = normalMatrix * normal;
          gl_Position = projectionMatrix * viewPoint;
        }`,
      fragmentShader: `
        varying vec3 viewNormal, viewDirection;
        void main() {
          float edge = pow(1. - max(0., dot(normalize(viewNormal), normalize(viewDirection))), 4.);
          gl_FragColor = vec4(vec3(.003,.001,.008) + edge * vec3(.095,.021,.21), 1.);
          #include <colorspace_fragment>
        }`,
    })
  );
  hole.add(core);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(RIM_RADIUS, RIM_TUBE, 8, 64),
    new THREE.MeshBasicMaterial({ color: PLAYER_RING_COLOR, toneMapped: false })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.12;
  hole.add(rim);

  const rimOutline = new THREE.Mesh(
    new THREE.TorusGeometry(RIM_RADIUS, RIM_TUBE + RIM_OUTLINE_WIDTH, 8, 64),
    new THREE.MeshBasicMaterial({
      color: PLAYER_RING_OUTLINE,
      toneMapped: false,
    })
  );
  rimOutline.rotation.copy(rim.rotation);
  rimOutline.position.y = rim.position.y - 0.022;
  hole.add(rimOutline);

  // Show the guardian's outline through foreground geometry while leaving the scenery opaque.
  const locator = new THREE.Mesh(
    new THREE.TorusGeometry(1.13, 0.065, 5, 40),
    new THREE.MeshBasicMaterial({
      color: 0xe0afff,
      transparent: true,
      opacity: 0.64,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
      toneMapped: false,
    })
  );
  locator.rotation.x = Math.PI / 2;
  locator.position.y = 0.14;
  locator.renderOrder = 8;
  hole.add(locator);

  const uniforms = {
    time: { value: 0 },
    power: { value: 0 },
    surge: { value: 0 },
    contact: { value: 0 },
    motion: { value: 0 },
  };
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 7),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec2 p;
        void main() {
          p = (uv * 2. - 1.) * 3.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 p;
        uniform float time, power, surge, contact, motion;
        void main() {
          float r = length(p);
          float a = atan(p.y, p.x);
          float spiral = 0.5 + 0.5 * sin(a * 3. - r * 10. + time * 4.3);
          float accent = 0.5 + 0.5 * cos(a * 2. + time * 2.6);
          float outside = smoothstep(.88,.98,r);
          float hot = exp(-abs(r - .98) * 16.);
          float haze = exp(-max(r - .94,0.) * 2.8) * outside;
          float filaments = pow(spiral, 5.) * haze * (.18 + .20 * power);
          float wave = exp(-abs(r - (2.95 - 1.9 * surge)) * 13.) * surge * .66;
          vec3 light = mix(vec3(.42,.13,1.), vec3(.10,.63,1.), accent);
          // Keep the reflection close to the facade and streak it in the climbing direction.
          float reflected = exp(-abs(r - 1.14) * 4.6) * outside * contact;
          float stream = pow(.5 + .5 * sin(p.y * 12. + time * 8.), 8.) * motion;
          vec3 wallLight = mix(light, vec3(.37,.77,1.), contact * .35);
          gl_FragColor = vec4(wallLight, hot * .79 + haze * (.22 + .34 * power)
            + filaments + wave + reflected * (.19 + stream * .34));
        }`,
    })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.135;
  hole.add(halo);

  const embers = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
    28
  );
  embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  embers.frustumCulled = false;
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < 28; i++) {
    embers.setColorAt(
      i,
      tint.setHex(i % 3 === 0 ? 0x75dbff : i % 3 === 1 ? 0xc594ff : 0x8258ee)
    );
  }
  hole.add(embers);
  let shape = 0.26;
  let surge = 0;

  return {
    burst(strength: number) {
      surge = Math.max(surge, strength);
    },
    update(
      delta: number,
      time: number,
      radius: number,
      intensity: number,
      flying: boolean,
      detailed: boolean,
      attached = false,
      speed = 0,
      onSurface = attached
    ) {
      hole.scale.setScalar(radius / MODEL_RADIUS);
      shape = THREE.MathUtils.lerp(
        shape,
        flying ? 0.88 : 0.3,
        1 - Math.exp(-12 * delta)
      );
      core.scale.y = shape;
      const coreHeight = flying ? 0.14 : 0.22;
      core.position.y = onSurface
        ? Math.max(coreHeight, 0.88 * shape)
        : coreHeight;
      surge = Math.max(0, surge - delta * 1.95);
      uniforms.time.value = time;
      uniforms.surge.value = surge;
      const contactEase = 1 - Math.exp(-11 * delta);
      uniforms.contact.value = THREE.MathUtils.lerp(
        uniforms.contact.value,
        Number(attached),
        contactEase
      );
      uniforms.motion.value = THREE.MathUtils.lerp(
        uniforms.motion.value,
        Math.min(1, speed / 11),
        contactEase
      );
      uniforms.power.value = Math.min(1.65, intensity * 0.85 + radius * 0.26);
      rim.material.color
        .set(PLAYER_RING_COLOR)
        .offsetHSL(0, 0, 0.025 * Math.cos(time * 2.1) + surge * 0.075);
      embers.count = detailed ? 28 : 13;
      for (let index = 0; index < embers.count; index++) {
        const angle = index * 2.4 + time * (1.4 + (index % 5) * 0.16);
        const orbit = 1.02 + (index % 9) * 0.108;
        const twinkle = 0.7 + 0.3 * Math.sin(time * 4 + index);
        dummy.position.set(
          Math.cos(angle) * orbit,
          0.16 + (index % 4) * 0.07 + Math.sin(angle * 2) * 0.055,
          Math.sin(angle) * orbit
        );
        dummy.rotation.set(angle, 2 * angle, angle * 0.5);
        dummy.scale.setScalar(
          (0.033 + (index % 4) * 0.014) * twinkle * (1 + surge * 0.5)
        );
        dummy.updateMatrix();
        embers.setMatrixAt(index, dummy.matrix);
      }
      embers.instanceMatrix.needsUpdate = true;
    },
  };
};
