import * as THREE from 'three';
import { cloudField } from './coastalSky';

// The headland begins east of the flight boundary at x = 220.
export const headland = { x: 332, z: -78, width: 105, depth: 148 };
const springZ = -95;
const mouthZ = 70;
const poolZ = -50;
const smooth = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;
const channelX = 278;
const channelZ = -58;
const channelCos = Math.cos(0.45);
const channelSin = Math.sin(0.45);

const riverCenter = (z: number) =>
  channelX + Math.sin((z + 64) * 0.048) * 5.2 + Math.max(0, z + 18) * 0.16;

const riverWorldX = (x: number, z: number) =>
  channelX + (x - channelX) * channelCos - (z - channelZ) * channelSin;
const riverWorldZ = (x: number, z: number) =>
  channelZ + (x - channelX) * channelSin + (z - channelZ) * channelCos;
const riverLocalZ = (x: number, z: number) =>
  channelZ - (x - channelX) * channelSin + (z - channelZ) * channelCos;
const distanceToRiver = (x: number, z: number, localZ: number) =>
  Math.abs(
    channelX +
      (x - channelX) * channelCos +
      (z - channelZ) * channelSin -
      riverCenter(localZ)
  );

const riverHalfWidth = (z: number) =>
  (3.65 + Math.exp(-((z - poolZ) ** 2) / 78) * 3.05 + smooth(z, 18, 67) * 3.8) *
  (0.42 + 0.58 * smooth(z, springZ, springZ + 4));

const waterHeight = (z: number) => {
  const shelf = 32.6 * (1 - smooth(z, -64, -54));
  return (
    0.53 +
    shelf +
    Math.max(0, -64 - z) * 0.055 -
    smooth(z, -43, 47) * 1.03 -
    smooth(z, 24, 43) * 0.2
  );
};

const peaks = [
  { x: 272, z: -130, h: 69, w: 23, d: 50 },
  { x: 322, z: -173, h: 105, w: 34, d: 31 },
  { x: 357, z: -97, h: 117, w: 43, d: 46 },
  { x: 374, z: -46, h: 64, w: 25, d: 54 },
  { x: 318, z: -39, h: 38, w: 20, d: 38 },
  { x: 253, z: -37, h: 26, w: 16, d: 27 },
];

const terrainHeight = (x: number, z: number) => {
  const px = (x - headland.x) / headland.width;
  const pz = (z - headland.z) / headland.depth;
  const angle = Math.atan2(pz, px);
  const coast =
    Math.hypot(px, pz) +
    Math.sin(angle * 5 - 1) * 0.043 +
    Math.cos(angle * 9 + 0.7) * 0.025;
  const slope = 1 - smooth(coast, 0.59, 1.037);
  const shoulder = 1 - smooth(coast, 0.9, 1.035);
  let elevation = 0;
  const bend = Math.sin(z * 0.089) * 4 + Math.cos(z * 0.16 + x * 0.067) * 2.9;
  for (const peak of peaks) {
    const u = (x - peak.x + bend) / peak.w;
    const v = (z - peak.z - bend) / peak.d;
    elevation +=
      peak.h * Math.exp(-1.15 * (Math.abs(u) ** 1.72 + Math.abs(v) ** 1.64));
  }
  const scree =
    Math.sin(x * 0.34 + z * 0.27) * 1.4 +
    Math.sin(z * 0.62 - x * 0.48) * 0.56 +
    Math.abs(Math.cos(z * 0.14 + Math.sin(x * 0.11) * 2.3)) * 3.6;
  const localZ = riverLocalZ(x, z);
  const distance = distanceToRiver(x, z, localZ);
  const escarpment =
    smooth(localZ, -142, -103) *
    (1 - smooth(localZ, -57, -48)) *
    (1 - smooth(distance, 11, 47));
  const bedrock = -2.6 + shoulder * 4.3 + slope * (elevation + scree);
  const rock = mix(bedrock, Math.max(bedrock, 39.4 + scree * 0.68), escarpment);
  const course =
    smooth(localZ, springZ - 10, springZ + 1) *
    (1 - smooth(localZ, mouthZ - 1, mouthZ + 7));
  const drop = smooth(localZ, -69, -64) * (1 - smooth(localZ, -53, -47));
  const bank = distance - riverHalfWidth(localZ) - drop * 1.6;
  // The banks share the water profile, and descend into the bay at the mouth.
  const shelf = Math.min(rock, waterHeight(localZ) - 0.75 - drop * 7.5);
  return mix(shelf, rock, 1 - course * (1 - smooth(bank, -1.55, 4.25)));
};

const makeTerrain = () => {
  const g = new THREE.PlaneGeometry(216, 308, 96, 140);
  g.rotateX(-Math.PI / 2);
  g.translate(headland.x, 0, headland.z);
  const vertices = g.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      z = vertices.getZ(i);
    vertices.setY(i, terrainHeight(x, z));
  }
  g.computeVertexNormals();
  const normals = g.getAttribute('normal');
  const colors = new Float32Array(vertices.count * 3);
  const stone = new THREE.Color();
  const grass = new THREE.Color(0x536e44);
  const dirt = new THREE.Color(0x8d795d);
  const slate = new THREE.Color(0x62717a);
  const stratified = new THREE.Color(0x9d9784);
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      y = vertices.getY(i),
      z = vertices.getZ(i);
    const incline = 1 - normals.getY(i);
    const strata =
      0.5 + 0.5 * Math.sin(y * 0.91 - x * 0.11 + Math.sin(z * 0.12) * 0.73);
    const mineral = 0.5 + 0.5 * Math.sin(x * 0.18 - z * 0.48);
    const cover =
      (1 - smooth(incline, 0.07, 0.34)) *
      smooth(y, 0.4, 4.5) *
      (1 - smooth(y, 48 + mineral * 17, 98));
    stone
      .copy(slate)
      .lerp(stratified, 0.18 + strata * 0.42)
      .lerp(dirt, (1 - smooth(y, 0.25, 2.9)) * 0.78)
      .lerp(grass, cover * (0.78 + mineral * 0.22))
      .multiplyScalar(0.79 + mineral * 0.17 + strata * 0.15);
    stone.toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.93,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 strataPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nstrataPoint = position;'
      );
    shader.fragmentShader =
      'varying vec3 strataPoint;\n' +
      cloudField +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec3 p = strataPoint;
        vec2 seams = vec2(p.x + p.y*.43,p.z - p.y*.67);
        float erosion = skyNoise(seams*.21);
        float layers = p.y*1.38 - p.x*.19 + erosion*4.8;
        float strata = sin(layers) * (1.-smoothstep(.3,2.5,fwidth(layers)));
        diffuseColor.rgb *= .85 + erosion*.28 + strata*.064;
      `
      );
  };
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'Rocky headland';
  return mesh;
};

const hash = (seed: number) => {
  const value = Math.sin(seed * 62.7 + 18.9) * 43758.5453;
  return value - Math.floor(value);
};

const addScenery = (landscape: THREE.Group) => {
  const transform = new THREE.Object3D();
  const tint = new THREE.Color();
  const rocks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.91, flatShading: true }),
    64
  );
  rocks.name = 'Tidal rocks and cliff boulders';
  for (let index = 0; index < rocks.count; index++) {
    const angle = index * 2.39996;
    const span = 1.005 - hash(index + 120) * 0.12;
    const along = -44 + index * 3.2;
    const bank =
      riverCenter(along) + (index % 2 ? 1 : -1) * (7 + hash(index) * 3);
    const x =
      index < 15
        ? riverWorldX(bank, along)
        : headland.x + Math.cos(angle) * headland.width * span;
    const z =
      index < 15
        ? riverWorldZ(bank, along)
        : headland.z + Math.sin(angle) * headland.depth * span;
    const y = terrainHeight(x, z);
    const scale = 0.75 + hash(index + 63) * 2.2;
    transform.position.set(x, Math.max(-1.25, y) - scale * 0.52, z);
    transform.scale.set(
      scale,
      scale * (0.44 + hash(index + 138) * 0.5),
      scale * 0.73
    );
    transform.rotation.set(hash(index) * 0.38, angle, hash(index + 48) * 0.61);
    transform.updateMatrix();
    rocks.setMatrixAt(index, transform.matrix);
    rocks.setColorAt(
      index,
      tint
        .setHex(index % 3 ? 0x687579 : 0x807b70)
        .multiplyScalar(0.71 + hash(index + 19) * 0.37)
    );
  }
  landscape.add(rocks);

  const trees = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.97, flatShading: true }),
    132
  );
  trees.name = 'Headland pines';
  let count = 0;
  for (let seed = 1; seed < 310 && count < trees.count; seed++) {
    const x = 237 + hash(seed * 3) * 180;
    const z = -203 + hash(seed * 9) * 254;
    const y = terrainHeight(x, z);
    const grade =
      Math.abs(y - terrainHeight(x + 1, z)) +
      Math.abs(y - terrainHeight(x, z + 1));
    const localZ = riverLocalZ(x, z);
    if (
      y < 1.9 ||
      y > 48 ||
      grade > 0.95 ||
      (localZ > springZ &&
        distanceToRiver(x, z, localZ) < riverHalfWidth(localZ) + 3)
    )
      continue;
    const height = 3 + hash(seed * 5) * 5.7;
    const width = height * 0.28;
    transform.rotation.set(
      0.08 * (hash(seed) - 0.5),
      seed * 1.2,
      0.13 * (hash(seed + 18) - 0.5)
    );
    for (let layer = 0; layer < 2; layer++) {
      transform.position.set(x, y + height * (0.34 + layer * 0.31), z);
      transform.scale.set(
        width * (1 - layer * 0.3),
        height * (0.55 - layer * 0.07),
        width * (0.96 - layer * 0.27)
      );
      transform.updateMatrix();
      trees.setMatrixAt(count, transform.matrix);
      trees.setColorAt(
        count++,
        tint
          .setHex(seed % 4 ? 0x3e624a : 0x536f45)
          .multiplyScalar(0.75 + hash(seed + 47) * 0.56 + layer * 0.08)
      );
    }
  }
  trees.count = count;
  landscape.add(trees);
};

const makeRiver = (sun: THREE.Vector3) => {
  const across = 10,
    rows = 165;
  const positions: number[] = [];
  const channel: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  let length = 0;
  for (let row = 0; row <= rows; row++) {
    const z = mix(springZ, mouthZ, row / rows);
    const y = waterHeight(z);
    const x = riverCenter(z);
    const width = riverHalfWidth(z);
    if (row) {
      const descent = waterHeight(z - 1) - y;
      const speed = 1 + smooth(descent, 0.45, 4.3) * 1.85;
      length += Math.hypot(x - riverCenter(z - 1), descent, 1) / speed;
    }
    for (let column = 0; column <= across; column++) {
      const bank = (2 * column) / across - 1;
      // Sink the outermost seam into the bank so its foam has an irregular edge.
      const edge = Math.abs(bank);
      const offset = x + bank * width + edge * Math.sin(z * 0.39) * 0.32;
      positions.push(
        riverWorldX(offset, z),
        y - edge ** 5 * (0.09 + 0.07 * Math.sin(z * 0.66)),
        riverWorldZ(offset, z)
      );
      channel.push(z);
      uv.push(bank, length);
      if (!row || !column) continue;
      const i = row * (across + 1) + column;
      const above = i - across - 1;
      indices.push(above - 1, i - 1, above, above, i - 1, i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute(
    'channel',
    new THREE.Float32BufferAttribute(channel, 1)
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const uniforms = {
    time: { value: 0 },
    daylight: { value: 1 },
    detail: { value: 1 },
    sun: { value: sun },
    haze: { value: new THREE.Color() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute float channel;
      varying float downstream;
      varying vec2 course;
      varying vec3 worldPoint, surfaceNormal;
      void main() {
        course = uv;
        downstream = channel;
        worldPoint = position;
        surfaceNormal = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: `
      uniform float time, daylight, detail;
      uniform vec3 sun, haze;
      varying float downstream;
      varying vec2 course;
      varying vec3 worldPoint, surfaceNormal;
      void main() {
        float fall = smoothstep(-68.,-63.,downstream) * (1.-smoothstep(-54.,-49.,downstream));
        float pool = exp(-abs(downstream + 52.) * .36);
        float rapids = .5 + .5 * cos(course.y * .49 - 2. * sin(course.x * 5.));
        float u = course.x, flow = course.y - time * 3.7;
        float eddy = sin(flow * .48 + u * 11.) * .67;
        float sheets = .73 * sin(u * 18. + eddy + sin(flow * .57) * .68)
                     + .27 * cos(u * 9. - flow * .9);
        float ripple = sin(flow * 2.1 + u * 14. + sin(u * 17.) * 1.3);
        float textureDetail = 1. - smoothstep(.45, 2.5, fwidth(flow * 2.1 + u * 14.));
        if (detail > .5)
          sheets += .34 * cos(u * 43. - flow * 1.6) * textureDetail;
        vec3 n = normalize(surfaceNormal + vec3(sheets * .08, ripple * .06, ripple * .13) * textureDetail);
        vec3 eye = normalize(cameraPosition - worldPoint);
        float glancing = pow(1. - abs(dot(n, eye)), 3.);
        vec3 water = mix(vec3(.027,.123,.137), vec3(.38,.57,.64), .18 + glancing * .69);
        float fineLines = smoothstep(.05,.86,sheets + .18 * ripple * textureDetail);
        float churning = smoothstep(.13,.83,.35 + ripple * .27 + sheets * .34);
        float edge = smoothstep(.74,.96,abs(u) + .065 * sin(flow * .8));
        float veil = .76 + .24 * sin(flow * 1.65 + u * 28.) * cos(flow * .71 - u * 6.);
        float foam = max(fall * (.44 + fineLines * .52) * veil, pool * (.45 + churning * .53));
        foam = max(foam, (edge * .55 + rapids * .16) * churning);
        vec3 froth = mix(vec3(.43,.65,.70), vec3(.92,.97,.96), .25 + fineLines * .75);
        water = mix(water, froth, clamp(foam, 0., 1.));
        vec3 harbor = mix(vec3(.046,.16,.31), vec3(.43,.62,.74), glancing*.78);
        water = mix(water,harbor,smoothstep(9.,41.,downstream) * .86);
        float shine = pow(max(0., dot(reflect(-eye,n),sun)),38.);
        water += vec3(.87,.93,1.) * shine * .14;
        water *= mix(vec3(.19,.31,.46), vec3(1.), daylight);
        water = mix(water, haze, smoothstep(90.,480.,distance(cameraPosition,worldPoint)) * .68);
        gl_FragColor = vec4(water,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Cliff waterfall and river';
  return { mesh, uniforms };
};

const makeSpray = () => {
  const count = 112;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const z = poolZ + (hash(i * 5 + 6) - 0.5) * 5.3;
    const x = riverCenter(z) + (hash(i + 25) - 0.5) * 8;
    positions.set(
      [riverWorldX(x, z), waterHeight(z), riverWorldZ(x, z)],
      i * 3
    );
    seeds.set([hash(i + 81), hash(i + 16), i % 2], i * 3);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 3));
  geometry.computeBoundingSphere();
  if (geometry.boundingSphere) geometry.boundingSphere.radius += 21;
  const uniforms = {
    time: { value: 0 },
    daylight: { value: 1 },
    scale: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float time, scale;
      attribute vec3 seed;
      varying float opacity, mist;
      void main() {
        mist = seed.z;
        float age = fract(seed.x + time * mix(.92, .29, mist));
        float fan = 6.283 * seed.y;
        vec3 p = position;
        p.x += cos(fan) * age * mix(7., 14., mist);
        p.z += (sin(fan) * 3.3 + 4.6) * age;
        p.y += mix(age * (1. - age) * (8. + seed.y * 14.), age * (4. + seed.y * 6.), mist);
        vec4 view = modelViewMatrix * vec4(p,1.);
        gl_PointSize = clamp(scale * mix(.13 + seed.y * .22, 2. + age * 5.5, mist) / max(1.,-view.z), 1., 80.);
        opacity = smoothstep(0.,.12,age) * (1.-smoothstep(.18,1.,age)) * mix(.67,.28,mist);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform float daylight;
      varying float opacity, mist;
      void main() {
        vec2 uv = gl_PointCoord * 2. - 1.;
        float edge = 1. - smoothstep(.08,1.,length(uv));
        vec3 color = mix(vec3(.34,.49,.65), vec3(.86,.95,.98), daylight);
        gl_FragColor = vec4(color, pow(edge, mix(1., 2., mist)) * opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Waterfall spray and mist';
  return { points, uniforms, count };
};

export const createCoastalLandscape = (
  scene: THREE.Scene,
  sun: THREE.Vector3,
  haze: THREE.Color
) => {
  const group = new THREE.Group();
  group.name = 'Harbor headland';
  scene.add(group);
  group.add(makeTerrain());
  addScenery(group);
  const river = makeRiver(sun);
  const spray = makeSpray();
  const poolX = riverWorldX(riverCenter(poolZ), poolZ);
  const poolDepth = riverWorldZ(riverCenter(poolZ), poolZ);
  group.add(river.mesh, spray.points);
  river.uniforms.haze.value = haze;
  return {
    update(
      time: number,
      night: number,
      detail: boolean,
      screenHeight: number,
      camera: THREE.Camera
    ) {
      river.uniforms.time.value = spray.uniforms.time.value = time;
      river.uniforms.daylight.value = spray.uniforms.daylight.value = 1 - night;
      river.uniforms.detail.value = Number(detail);
      spray.uniforms.scale.value = screenHeight * 1.08;
      spray.points.geometry.setDrawRange(0, detail ? spray.count : 38);
      spray.points.visible =
        Math.hypot(camera.position.x - poolX, camera.position.z - poolDepth) <
        340;
    },
    dispose() {
      spray.points.geometry.dispose();
      spray.points.material.dispose();
    },
  };
};
