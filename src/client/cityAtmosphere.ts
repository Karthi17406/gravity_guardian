import type { MissionPhase } from './mission';
import type { Lighting } from './gameModes';
import * as THREE from 'three';
import { cloudField } from './coastalSky';

export const createCityAtmosphere = (
  scene: THREE.Scene,
  fog: THREE.Fog,
  lighting?: Lighting
) => {
  const ambient = new THREE.HemisphereLight(0xd4e6ff, 0x606973, 2);
  const sun = new THREE.DirectionalLight(0xffe0ba, 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -45;
  sun.shadow.camera.right = 45;
  sun.shadow.camera.top = 45;
  sun.shadow.camera.bottom = -45;
  sun.shadow.camera.far = 175;
  sun.shadow.bias = -0.00035;
  sun.shadow.radius = 2.2;
  sun.shadow.normalBias = 0.055;
  scene.add(ambient, sun, sun.target);

  const solar = new THREE.Vector3();
  const modeTint = lighting && new THREE.Color(lighting.tint);
  const skyUniforms = {
    time: { value: 0 },
    solar: { value: solar },
    day: { value: 1 },
    clouds: { value: 1 },
    tint: { value: modeTint ?? new THREE.Color(0xffffff) },
    tintStrength: { value: lighting?.amount ?? 0 },
  };
  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform float time, day, clouds, tintStrength;
      uniform vec3 solar, tint;
      ${cloudField}
      void main() {
        vec3 d = normalize(direction);
        float y = max(d.y, 0.);
        float twilight = exp(-abs(solar.y)*7.);
        vec3 low = mix(vec3(.024,.042,.091), vec3(.70,.80,.84), day);
        low = mix(low, vec3(1.,.32,.16), twilight*.66);
        vec3 high = mix(vec3(.004,.009,.035), vec3(.049,.238,.60), day);
        vec3 c = mix(low, high, pow(y,.46));
        float sunglow = max(dot(d,solar),0.);
        c += vec3(1.,.49,.18) * (pow(sunglow,38.)*.42 + smoothstep(.9992,.99965,sunglow)*3.) * smoothstep(-.08,.02,solar.y);
        float moon = smoothstep(.9986,.99945,dot(d,-solar)) * (1.-day);
        c += vec3(.67,.79,1.) * moon * 2.;
        if (d.y > 0.) {
          vec2 stars = vec2(atan(d.z,d.x), acos(d.y)) * 147.;
          float spark = 1.-smoothstep(.03,.21,length(fract(stars)-.5));
          c += vec3(.72,.8,1.) * step(.977,skyHash(floor(stars))) * spark * (1.-day) * smoothstep(.04,.28,y);
        }
        if (d.y > .015) {
          float n = cloudDensity(d,time,clouds);
          float density = smoothstep(.43,.72,n)*smoothstep(.02,.34,y);
          float litSide = smoothstep(.2,.75, n + sunglow*.15);
          vec3 cloud = mix(vec3(.05,.072,.14), mix(vec3(.45,.55,.67), vec3(1.08,1.04,.98), litSide), day);
          cloud += vec3(.43,.12,.045)*twilight*sunglow;
          c = mix(c, cloud, density*.92);
        }
        c = mix(c, c * tint + tint * .045, tintStrength);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1000, 36, 20),
    skyMaterial
  );
  dome.frustumCulled = false;
  dome.renderOrder = -100;
  scene.add(dome);

  const waterClock = { value: 0 };
  const addWaterMotion = (material: THREE.MeshPhysicalMaterial) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.waveTime = waterClock;
      shader.vertexShader =
        'varying vec3 waterPoint;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nwaterPoint = (modelMatrix * vec4(position, 1.)).xyz;'
        );
      shader.fragmentShader =
        'uniform float waveTime; varying vec3 waterPoint;\n' +
        shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        float bend = sin(waterPoint.x*.14 - waterPoint.z*.34 + waveTime*.63);
        float broad = dot(waterPoint.xz, vec2(1.05, 1.9)) + waveTime*1.6 + 2.*bend;
        float narrow = dot(waterPoint.xz, vec2(2.4, -3.2)) - waveTime*1.4;
        float ripple = sin(broad)*(1.-smoothstep(.16,1.55,fwidth(broad)));
        ripple += .34*sin(narrow)*(1.-smoothstep(.16,1.55,fwidth(narrow)));
        diffuseColor.rgb *= .98 + ripple*.034;
        roughnessFactor = clamp(roughnessFactor + ripple*.027, .20, .48);
      `
        );
    };
  };

  const birds = new THREE.Group();
  birds.name = 'Harbor birds';
  const flyers: THREE.Group[] = [];
  const wingMaterial = new THREE.MeshStandardMaterial({ color: 0x26374d });
  const wingGeometry = new THREE.BoxGeometry(0.85, 0.06, 0.24);
  const birdBody = new THREE.SphereGeometry(0.18, 7, 5);
  for (let index = 0; index < 7; index += 1) {
    const bird = new THREE.Group();
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      const wing = new THREE.Mesh(wingGeometry, wingMaterial);
      wing.position.x = side * 0.43;
      pivot.add(wing);
      bird.add(pivot);
    }
    const body = new THREE.Mesh(birdBody, wingMaterial);
    body.scale.set(0.7, 0.72, 2.2);
    bird.add(body);
    birds.add(bird);
    flyers.push(bird);
  }
  const aircraft = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({
    color: 0xdbe6e7,
    metalness: 0.3,
  });
  const airframe: [number, number, number, number, number][] = [
    [1.2, 1.1, 7, 0, 0],
    [8, 0.15, 1.3, 0, 0.35],
    [3, 0.16, 0.85, 0.2, 2.6],
    [0.22, 0.95, 0.96, 0.72, 2.65],
  ];
  for (const [w, h, d, y, z] of airframe) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint);
    part.position.set(0, y, z);
    aircraft.add(part);
  }
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff4b63 })
  );
  beacon.position.set(0, 0.7, 0.5);
  aircraft.add(beacon);
  scene.add(birds, aircraft);

  const daylightFog = new THREE.Color(0xb4c7d1);
  const nightFog = new THREE.Color(0x283854);
  const sunsetFog = new THREE.Color(0xcf8677);
  const white = new THREE.Color(0xfff2d8);
  const alertRed = new THREE.Color(0xff503b);
  const orange = new THREE.Color(0xff9660);
  if (lighting && modeTint) ambient.color.lerp(modeTint, lighting.amount * 0.5);

  return {
    addWaterMotion,
    sunDirection: solar,
    dispose() {
      sun.shadow.dispose();
    },
    update(
      time: number,
      camera: THREE.Camera,
      player: THREE.Vector3,
      detail: boolean,
      missionPhase: MissionPhase = 'CLEANING'
    ) {
      const solarTime =
        missionPhase === 'CLEANING'
          ? time * 0.18
          : 10.8 + Math.max(0, time - 60) * 0.6;
      const phase =
        ((solarTime + (lighting?.solarOffset ?? 0)) * Math.PI * 2) / 210 + 0.77;
      solar.set(Math.cos(phase) * 0.82, Math.sin(phase), -0.49).normalize();
      const day = THREE.MathUtils.smoothstep(solar.y, -0.15, 0.34);
      const dusk = Math.exp(-Math.abs(solar.y) * 11);
      skyUniforms.time.value = time;
      skyUniforms.day.value = day;
      skyUniforms.clouds.value = Number(detail);
      dome.position.copy(camera.position);
      fog.color
        .copy(nightFog)
        .lerp(daylightFog, day)
        .lerp(sunsetFog, dusk * 0.58);
      ambient.intensity = 0.78 + day * 1.24;
      sun.target.position.copy(player);
      sun.position.copy(player).addScaledVector(solar, 88);
      sun.position.y = Math.max(13, sun.position.y);
      sun.intensity = THREE.MathUtils.smoothstep(solar.y, -0.06, 0.46) * 2.48;
      sun.color.copy(white).lerp(orange, dusk);
      if (missionPhase === 'RESCUE') {
        const storm = THREE.MathUtils.smoothstep(time, 65, 78);
        sun.color.lerp(alertRed, storm * 0.26);
        fog.color.lerp(sunsetFog, storm * 0.28);
      }
      if (missionPhase === 'WARNING') {
        const signal = 0.26 + 0.14 * Math.sin(time * 5);
        sun.color.lerp(alertRed, signal);
        fog.color.lerp(alertRed, signal * 0.42);
      }
      if (lighting && modeTint) {
        sun.color.lerp(modeTint, lighting.amount);
        fog.color.lerp(modeTint, lighting.amount * 0.32);
      }
      sun.castShadow = detail && sun.intensity > 0.15;
      waterClock.value = time;
      birds.visible = detail;
      if (detail)
        flyers.forEach((bird, index) => {
          const phase = index * 0.86;
          const rate = 0.058 + index * 0.004;
          const angle =
            time * rate + phase + Math.sin(time * 0.22 + phase) * 0.1;
          const stride = rate + 0.022 * Math.cos(time * 0.22 + phase);
          const height = angle * 2.5 + phase;
          const dx = -61 * Math.sin(angle);
          const dz = 42 * Math.cos(angle) + 8 * Math.cos(2 * angle);
          bird.position.set(
            13 + 61 * Math.cos(angle),
            23 + index * 2.5 + 2.2 * Math.sin(height),
            -25 + 42 * Math.sin(angle) + 4 * Math.sin(2 * angle)
          );
          bird.rotation.set(
            -Math.atan2(
              5.5 * Math.cos(height) * stride,
              Math.hypot(dx, dz) * stride
            ),
            Math.atan2(dx, dz),
            -0.23 + 0.14 * Math.sin(angle),
            'YXZ'
          );
          const flap = Math.sin(time * (8 + index * 0.47) + phase);
          const effort =
            0.22 + 0.78 * Math.max(0, Math.sin(time * 0.56 + phase));
          for (let side = 0; side < 2; side++) {
            const wing = bird.children[side];
            if (wing)
              wing.rotation.z =
                (side === 0 ? -1 : 1) * (0.17 + flap * effort * 0.65);
          }
        });
      const orbit = time * 0.045;
      aircraft.position.set(
        183 * Math.cos(orbit),
        85,
        -126 + 145 * Math.sin(orbit)
      );
      aircraft.rotation.y = Math.PI - orbit;
      aircraft.rotation.z = 0.13;
      beacon.visible = time % 1.2 < 0.16;
      return 1 - day;
    },
  };
};
