import * as THREE from 'three';

const TRAIL_SAMPLES = 65;
const TRAIL_AGE = 3.2;
const SAMPLE_INTERVAL = TRAIL_AGE / (TRAIL_SAMPLES - 1);
const IMPACT_DURATION = 3.2;

const trailVertex = `
  attribute vec3 tangent;
  attribute vec3 trailData;
  uniform float radius;
  varying vec3 plume;
  void main() {
    plume = trailData;
    vec4 center = modelViewMatrix * vec4(position, 1.);
    vec3 axis = mat3(modelViewMatrix) * tangent;
    vec3 across = cross(axis, -center.xyz);
    across = length(across) > .001 ? normalize(across) : vec3(1., 0., 0.);
    float age = trailData.x;
    float width = radius * (.72 + .94 * sin(age * 2.6)) * (1. - .42 * age);
    center.xyz += across * trailData.y * width;
    gl_Position = projectionMatrix * center;
  }
`;

const trailFragment = `
  uniform float time;
  uniform float heat;
  varying vec3 plume;
  void main() {
    float age = plume.x;
    float side = plume.y;
    float warp = sin(age * 31. - time * 8.) * .12
               + sin(age * 71. - time * 13. + side * 4.) * .065;
    float band = abs(side + warp * (.25 + age));
    float envelope = 1. - smoothstep(.48, 1., age);
    float strands = .76 + .24 * sin(age * 87. - time * 15. + side * 8.)
                              * cos(age * 46. - time * 9. - side * 10.);
    float halo = (1. - smoothstep(.19, .99, band)) * .69;
    float core = (1. - smoothstep(.015, mix(.68, .23, age), band)) * strands;
    vec3 fire = mix(vec3(1., .22, .012), vec3(.55, .008, .002), age);
    vec3 hot = mix(vec3(1., .96, .67), vec3(1., .15, .012), smoothstep(0., .68, age));
    vec3 warm = mix(fire, hot, core);
    vec3 gravity = mix(vec3(.31, .045, .92), vec3(.58, .9, 1.), core);
    float edge = 1. - smoothstep(.72, 1., abs(side));
    gl_FragColor = vec4(mix(warm, gravity, plume.z),
      min(1., halo + core * .88) * envelope * heat * edge);
    #include <colorspace_fragment>
  }
`;

const billboardVertex = `
  varying vec2 pixel;
  void main() {
    pixel = position.xy;
    vec4 center = modelViewMatrix * vec4(0., 0., 0., 1.);
    center.xy += position.xy * vec2(length(modelViewMatrix[0].xyz), length(modelViewMatrix[1].xyz));
    gl_Position = projectionMatrix * center;
  }
`;

const glowFragment = `
  uniform float time;
  uniform float age;
  uniform float opacity;
  uniform float kind;
  uniform float ignition;
  varying vec2 pixel;
  void main() {
    float r = length(pixel);
    float angle = atan(pixel.y, pixel.x + .00001);
    vec3 tint;
    float glow;
    if (kind > 1.5) {
      float sway = sin(angle * 5. + time * 11.) * .055;
      float ring = .64 - age * .39;
      float arc = .4 + .6 * pow(.5 + .5 * sin(angle * 3. + time * 15. - r * 13.), 2.);
      glow = exp(-abs(r - ring + sway) * 17.) * arc
           + exp(-abs(r - ring * .71 - sway) * 24.) * .43
           + exp(-r * r * 6.) * age * .34;
      tint = mix(vec3(.29, .025, 1.), vec3(.56, .86, 1.), arc * age);
    } else if (kind > .5) {
      float turbulence = sin(pixel.x * 19. + time * 9.)
                       * cos(pixel.y * 16. - time * 13. + sin(pixel.x * 31.) * 2.);
      vec2 flame = vec2(pixel.x * 1.6, (pixel.y + .23) * .86);
      float fire = ignition * (1. - smoothstep(.01, .67, length(flame) + turbulence * .15));
      float flash = exp(-r * r * 6.) * exp(-age * 22.);
      glow = fire * (1. - smoothstep(.1, 1., age)) * .62 + flash;
      tint = mix(vec3(1., .06, .003), vec3(1., .85, .46), min(1., flash + fire * fire));
    } else {
      float flicker = .91 + .09 * sin(angle * 7. + time * 19.);
      glow = exp(-r * r * 3.7) * flicker * .56;
      tint = mix(vec3(1., .19, .014), vec3(1., .73, .29), exp(-r * r * 9.));
    }
    gl_FragColor = vec4(tint, glow * opacity * (1. - smoothstep(.72, 1., r)));
    #include <colorspace_fragment>
  }
`;

const createGlow = (
  scene: THREE.Scene,
  geometry: THREE.PlaneGeometry,
  name: string,
  kind: number
) => {
  const uniforms = {
    time: { value: 0 },
    age: { value: 0 },
    opacity: { value: 1 },
    kind: { value: kind },
    ignition: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: billboardVertex,
      fragmentShader: glowFragment,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  mesh.name = name;
  mesh.visible = false;
  scene.add(mesh);
  return { mesh, uniforms };
};

export const heatMeteorSurface = (material: THREE.MeshStandardMaterial) => {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 stonePoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        stonePoint = position;
      `
      );
    shader.fragmentShader =
      'varying vec3 stonePoint;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        vec3 p = stonePoint;
        float plates = sin(p.x * 9. + sin(p.z * 8.) * 1.9)
                     + sin(p.y * 11. - p.z * 10. + cos(p.x * 7.) * 1.5);
        float breaks = sin(p.x * 19. - p.z * 15.) * sin(p.y * 22. + p.z * 13.);
        float fissure = 1. - smoothstep(.038, .27, abs(plates + breaks * .24));
        float ember = smoothstep(-.35, .85, breaks + sin(p.x * 3. + p.y * 5.));
        float exposed = fissure * ember;
        totalEmissiveRadiance *= exposed * 1.4 + .035;
        totalEmissiveRadiance += vec3(1., .41, .047) * pow(exposed, 3.) * .91;
      `
      );
  };
};

const createPlume = (scene: THREE.Scene, quad: THREE.PlaneGeometry) => {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(
    new Float32Array((TRAIL_SAMPLES + 1) * 6),
    3
  );
  const tangents = positions.clone();
  const trailData = positions.clone();
  geometry.setAttribute('position', positions.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('tangent', tangents.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute(
    'trailData',
    trailData.setUsage(THREE.DynamicDrawUsage)
  );
  const triangles: number[] = [];
  for (let i = 0; i < TRAIL_SAMPLES * 2; i += 2)
    triangles.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  geometry.setIndex(triangles);
  const uniforms = {
    radius: { value: 1 },
    time: { value: 0 },
    heat: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: trailVertex,
      fragmentShader: trailFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    })
  );
  mesh.name = 'Asteroid plasma trail';
  mesh.renderOrder = 2;
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const halo = createGlow(scene, quad, 'Asteroid heat halo', 0);
  const distortion = createGlow(scene, quad, 'Meteor capture distortion', 2);
  const samples = Array.from({ length: TRAIL_SAMPLES }, () => ({
    point: new THREE.Vector3(),
    time: 0,
    gravity: 0,
  }));
  const head = new THREE.Vector3();
  const direction = new THREE.Vector3();
  let count = 0;
  let cursor = 0;
  let gravityColor = 0;
  let finished = Infinity;
  let lastSample = -Infinity;

  return {
    head,
    get active() {
      return halo.mesh.visible;
    },
    reset(point: THREE.Vector3, time: number) {
      head.copy(point);
      lastSample = time - SAMPLE_INTERVAL;
      finished = Infinity;
      gravityColor = cursor = count = 0;
      mesh.visible = distortion.mesh.visible = false;
    },
    move(
      point: THREE.Vector3,
      time: number,
      scale: number,
      heat: number,
      gravity: number
    ) {
      head.copy(point);
      gravityColor = THREE.MathUtils.lerp(gravityColor, gravity, 0.15);
      uniforms.radius.value = scale * 1.85;
      uniforms.heat.value = heat;
      if (time - lastSample >= SAMPLE_INTERVAL - 1e-6) {
        const sample = samples[cursor]!;
        sample.point.copy(point);
        sample.time = time;
        sample.gravity = gravityColor;
        cursor = (cursor + 1) % TRAIL_SAMPLES;
        count = Math.min(count + 1, TRAIL_SAMPLES);
        lastSample = time;
      }
      halo.mesh.visible = gravity < 0.95;
      halo.mesh.position.copy(point);
      halo.mesh.scale.setScalar(scale * 3.5);
      halo.uniforms.opacity.value = heat * (1 - gravityColor);
    },
    capture(
      point: THREE.Vector3,
      time: number,
      radius: number,
      progress: number
    ) {
      distortion.mesh.visible = true;
      distortion.mesh.position.copy(point);
      distortion.mesh.scale.setScalar(2.4 + radius * 2.6);
      distortion.uniforms.time.value = time;
      distortion.uniforms.age.value = progress;
      distortion.uniforms.opacity.value = 0.5 + progress * 0.43;
    },
    finish(time: number) {
      finished = time;
      halo.mesh.visible = false;
    },
    update(time: number, detail: boolean) {
      if (!count) return;
      const lingering = time - finished;
      if (lingering > 0 && distortion.mesh.visible) {
        distortion.uniforms.opacity.value = Math.max(0, 1 - lingering / 0.4);
        distortion.mesh.visible = distortion.uniforms.opacity.value > 0;
      }
      if (lingering >= 0.75) {
        mesh.visible = false;
        count = 0;
        return;
      }
      const stride = detail ? 1 : 2;
      const newest = (cursor + TRAIL_SAMPLES - 1) % TRAIL_SAMPLES;
      const first = time - lastSample < 1e-6 ? 1 : 0;
      let written = 0;
      let previous = head;
      for (let i = -1; i < count; i = i < 0 ? first : i + stride) {
        const sample = samples[(newest + TRAIL_SAMPLES - i) % TRAIL_SAMPLES]!;
        const point = i < 0 ? head : sample.point;
        const age =
          i < 0 ? Math.max(0, lingering) : (time - sample.time) / TRAIL_AGE;
        const older =
          samples[
            (newest +
              TRAIL_SAMPLES -
              Math.min(Math.max(0, i + stride), count - 1)) %
              TRAIL_SAMPLES
          ]!;
        const axis = direction.subVectors(
          written === 0 ? point : previous,
          older.point
        );
        if (axis.lengthSq() < 1e-9 && written) axis.subVectors(previous, point);
        axis.normalize();
        for (let side = -1; side <= 1; side += 2) {
          positions.setXYZ(written, point.x, point.y, point.z);
          tangents.setXYZ(written, axis.x, axis.y, axis.z);
          trailData.setXYZ(
            written++,
            Math.min(1, age),
            side,
            i < 0 ? gravityColor : sample.gravity
          );
        }
        previous = point;
        if (age >= 1) break;
      }
      mesh.visible = written >= 4;
      geometry.setDrawRange(0, Math.max(0, written / 2 - 1) * 6);
      positions.needsUpdate =
        tangents.needsUpdate =
        trailData.needsUpdate =
          true;
      uniforms.time.value = halo.uniforms.time.value = time;
      if (lingering >= 0)
        uniforms.heat.value = Math.min(
          uniforms.heat.value,
          1 - lingering / 0.75
        );
    },
  };
};

export const createMeteorEffects = (scene: THREE.Scene, slots: number) => {
  const quad = new THREE.PlaneGeometry(2, 2);
  const plumes = Array.from({ length: slots }, () => createPlume(scene, quad));
  type Burst = ReturnType<typeof createGlow> & {
    time: number;
    size: number;
    contactHeight: number;
    settleHeight: number;
  };
  const bursts = Array.from({ length: slots }, (): Burst => ({
    ...createGlow(scene, quad, 'Meteor impact fire', 1),
    time: -Infinity,
    size: 0,
    contactHeight: 0,
    settleHeight: 0,
  }));
  // Keep a single light in the scene so flight and impact don't change material light counts.
  const light = new THREE.PointLight(0xff7a36, 0, 26, 2);
  light.name = 'Meteor event light';
  if (slots) scene.add(light);
  else quad.dispose();
  let nextBurst = 0;

  return {
    plumes,
    impact(
      point: THREE.Vector3,
      time: number,
      size: number,
      settleHeight: number,
      ignition: boolean
    ) {
      const burst = bursts[nextBurst];
      if (!burst) return;
      nextBurst = (nextBurst + 1) % bursts.length;
      burst.mesh.position.copy(point);
      burst.mesh.position.y += 0.65;
      burst.mesh.visible = true;
      burst.time = time;
      burst.size = size;
      burst.contactHeight = point.y;
      burst.settleHeight = settleHeight;
      burst.uniforms.ignition.value = Number(ignition);
    },
    update(time: number, detail: boolean) {
      for (const plume of plumes) plume.update(time, detail);
      for (const burst of bursts) {
        const age = (time - burst.time) / IMPACT_DURATION;
        burst.mesh.visible = age < 1;
        if (!burst.mesh.visible) continue;
        const settling = THREE.MathUtils.smoothstep(age, 0.04, 0.2);
        burst.mesh.position.y =
          THREE.MathUtils.lerp(
            burst.contactHeight,
            burst.settleHeight,
            settling
          ) + 0.65;
        burst.mesh.scale.setScalar(
          burst.size * (2.4 + 2.7 * Math.sin(age * Math.PI * 0.65))
        );
        burst.uniforms.age.value = age;
        burst.uniforms.time.value = time;
      }
    },
    lightAndAudio(listener: THREE.Vector3, time: number, detail: boolean) {
      let flight = 0;
      let source: THREE.Vector3 | undefined;
      let energy = 0;
      let priority = 0;
      for (const plume of plumes) {
        if (!plume.active) continue;
        const distance = listener.distanceTo(plume.head);
        const closeness = Math.max(0, 1 - distance / 120);
        flight = Math.max(flight, closeness);
        const rank = closeness * 0.45;
        if (rank <= priority) continue;
        priority = rank;
        source = plume.head;
        energy = 390;
      }
      for (const burst of bursts) {
        if (!burst.mesh.visible) continue;
        const age = time - burst.time;
        const intensity =
          0.75 * Math.exp(-age * 8) + 0.22 * (1 - age / IMPACT_DURATION);
        const rank =
          intensity *
          Math.max(0, 1 - listener.distanceTo(burst.mesh.position) / 150);
        if (rank <= priority) continue;
        priority = rank;
        source = burst.mesh.position;
        energy = intensity * 1600;
      }
      if (source && detail) light.position.copy(source);
      light.intensity = source && detail ? energy : 0;
      return flight;
    },
  };
};
