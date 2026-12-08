import { harborIslands } from './harborIslands';
import * as THREE from 'three';
import type { CoastalTree } from './coastalTrees';
import { cloudField } from './coastalSky';
import { headland } from './coastalLandscape';

const shoreline = [
  { from: [-85, 7], to: [32, 7] },
  { from: [32, 7], to: [46, 1] },
  { from: [46, 1], to: [57, -15.5] },
  { from: [57, -15.5], to: [75, -15.5] },
].map(({ from, to }) => ({
  start: new THREE.Vector2(...from),
  end: new THREE.Vector2(...to),
}));

const createBank = (city: THREE.Group) => {
  const points: number[] = [];
  const colors: number[] = [];
  const tint = new THREE.Color();
  const layers = [0x788851, 0x89774e, 0x906951, 0x6c7881, 0x526572];
  const rows = [
    { depth: -0.48, y: 0.33 },
    { depth: 0.27, y: 0.25 },
    { depth: 0.48, y: 0.15 },
    { depth: 0.82, y: 0.035 },
    { depth: 1.4, y: -0.23 },
    { depth: 1.9, y: -0.58 },
  ];
  // Use the same city-space edge as the reflection shader.
  for (const { start, end } of shoreline) {
    const along = end.clone().sub(start);
    const sections = Math.ceil(along.length() / 2.1);
    const outward = new THREE.Vector2(-along.y, along.x).normalize();
    const at = (column: number, row: number) => {
      const profile = rows[row];
      if (!profile) return new THREE.Vector3();
      const center = start.clone().addScaledVector(along, column / sections);
      const grain = Math.sin(center.x * 2.58 + center.y * 1.77);
      center.addScaledVector(
        outward,
        profile.depth + grain * (0.1 + row * 0.034)
      );
      return new THREE.Vector3(center.x, profile.y + grain * 0.065, center.y);
    };
    for (let column = 0; column < sections; column++) {
      for (let row = 0; row < rows.length - 1; row++) {
        const a = at(column, row),
          b = at(column + 1, row);
        const c = at(column, row + 1),
          d = at(column + 1, row + 1);
        tint
          .setHex(layers[row] ?? 0x526572)
          .multiplyScalar(
            0.89 + 0.2 * (0.5 + 0.5 * Math.sin(a.x * 1.15 + a.z))
          );
        for (const point of [a, c, b, b, c, d]) {
          points.push(point.x, point.y, point.z);
          colors.push(tint.r, tint.g, tint.b);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(points, 3)
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const bank = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      side: THREE.DoubleSide,
    })
  );
  bank.receiveShadow = true;
  city.add(bank);
};

const bakeShoreline = (trees: CoastalTree[]) => {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = shoreline.length * 96;
  const context = canvas.getContext('2d');
  if (context) {
    shoreline.forEach(({ start, end }, index) => {
      const span = end.clone().sub(start);
      const length = span.length();
      span.divideScalar(length);
      const shoreY = canvas.height - index * 96;
      const gradient = context.createLinearGradient(0, shoreY - 23, 0, shoreY);
      gradient.addColorStop(0, '#77865000');
      gradient.addColorStop(0.55, '#758353b5');
      gradient.addColorStop(0.72, '#916b50');
      gradient.addColorStop(1, '#566878');
      context.fillStyle = gradient;
      context.fillRect(0, shoreY - 23, canvas.width, 23);
      for (const tree of trees) {
        const relative = new THREE.Vector2(tree.x, tree.z).sub(start);
        const along = relative.dot(span);
        const inland = relative.x * span.y - relative.y * span.x;
        if (along < 0 || along > length || inland < -0.5 || inland > 18)
          continue;
        const x = (along / length) * canvas.width;
        const height = tree.height * 9;
        const half = (tree.width / length) * canvas.width;
        const base = shoreY - 4 - inland * 0.3;
        context.globalAlpha = 0.87 - Math.max(0, inland) * 0.025;
        context.fillStyle = '#755b48';
        context.fillRect(
          x - half * 0.09,
          base - height * 0.79,
          Math.max(1, half * 0.18),
          height * 0.79
        );
        context.fillStyle = `#${tree.color.getHexString()}`;
        context.beginPath();
        context.moveTo(x - half, base - height * 0.79);
        context.lineTo(x - half * 0.62, base - height * 0.97);
        context.lineTo(x + half * 0.1, base - height);
        context.lineTo(x + half * 0.78, base - height * 0.92);
        context.lineTo(x + half, base - height * 0.72);
        context.lineTo(x + half * 0.35, base - height * 0.6);
        context.lineTo(x - half * 0.67, base - height * 0.62);
        context.closePath();
        context.fill();
      }
      context.globalAlpha = 1;
    });
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
};

export const createWaterfront = (
  city: THREE.Group,
  trees: CoastalTree[],
  sun: THREE.Vector3
) => {
  createBank(city);
  const profile = bakeShoreline(trees);
  const uniforms = {
    clock: { value: 0 },
    daylight: { value: 1 },
    detail: { value: 1 },
    sun: { value: sun },
    profile: { value: profile },
    islands: {
      value: harborIslands.map(
        ({ x, z, width, depth }) => new THREE.Vector4(x, z, width, depth)
      ),
    },
    headland: {
      value: new THREE.Vector4(
        headland.x,
        headland.z,
        headland.width,
        headland.depth
      ),
    },
    edges: {
      value: shoreline.map(
        ({ start, end }) => new THREE.Vector4(start.x, start.y, end.x, end.y)
      ),
    },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 waterPoint;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.);
        waterPoint = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec3 waterPoint;
      uniform float clock, daylight, detail;
      uniform vec3 sun;
      uniform sampler2D profile;
      uniform vec4 islands[${harborIslands.length}];
      uniform vec4 edges[${shoreline.length}];
      uniform vec4 headland;
      ${cloudField}
      float cross2(vec2 a, vec2 b) { return a.x*b.y - a.y*b.x; }
      void main() {
        vec2 p = waterPoint.xz;
        vec2 flowA = vec2(1.42, 2.72);
        vec2 flowB = vec2(-3.05, 1.31);
        float a = dot(p, flowA) + clock*1.52 + 1.28*sin(dot(p, vec2(.27,-.18)) + clock*.49);
        float b = dot(p, flowB) + clock*1.08 + .74 * sin(p.y * .11 - clock * .4);
        float ampA = 1.-smoothstep(.3, 2.8, fwidth(a));
        float ampB = 1.-smoothstep(.25, 2.4, fwidth(b));
        float longWave = dot(p,vec2(.34,-.27)) + clock*.63;
        vec2 ripple = flowA*cos(a)*ampA*.019 + flowB*cos(b)*ampB*.008 +
          vec2(.32,-.26)*cos(longWave)*.054;
        if (detail > .5) {
          vec2 fine = vec2(3.8,4.9);
          float capillary = dot(p,fine) - clock*2.48 + .6*cos(a);
          ripple += fine*cos(capillary)*(1.-smoothstep(.25,2.2,fwidth(capillary)))*.0037;
        }
        vec3 normal = normalize(vec3(-ripple.x, 1., -ripple.y));
        vec3 eye = normalize(cameraPosition - waterPoint);
        vec3 reflected = reflect(-eye, normal);
        float grazing = pow(1.-clamp(dot(normal, eye),0.,1.), 3.);
        float distanceToEye = distance(cameraPosition, waterPoint);
        vec3 skyMirror = mix(vec3(.53,.68,.79), vec3(.09,.30,.61), sqrt(max(0.,reflected.y)));
        vec3 lake = mix(vec3(.025,.135,.295), skyMirror, .21 + grazing*.79);
        if (grazing > .045 && reflected.y > 0.) {
          float cloud = smoothstep(.43,.72,cloudDensity(reflected,clock,0.));
          lake = mix(lake, vec3(.72,.80,.86), cloud * (.095 + grazing*.32));
        }
        float glance = max(0.,dot(reflected,normalize(sun)));
        lake += vec3(.79,.88,.92)*(pow(glance,22.)*.065 + pow(glance,125.)*.31)*daylight;

        float shoreDistance = 1000.;
        float nearest = 1000.;
        vec2 lookup = vec2(0.);
        for (int index = 0; index < ${shoreline.length}; index++) {
          vec2 origin = edges[index].xy;
          vec2 edge = edges[index].zw-origin;
          float section = clamp(dot(p-origin,edge)/dot(edge,edge),0.,1.);
          shoreDistance = min(shoreDistance, distance(p,origin+section*edge));
          float denom = cross2(reflected.xz,edge);
          if (abs(denom) > .0001) {
            float t = cross2(origin-p,edge)/denom;
            float u = cross2(origin-p,reflected.xz)/denom;
            float height = reflected.y*t;
            if(t > 0. && t < nearest && u > 0. && u < 1. && height > 0. && height < 10.5) {
              nearest = t;
              lookup = vec2(u, (float(index)+clamp(height / 10.5,.012,.988))/float(${shoreline.length}));
            }
          }
        }
        float edgeTint = (1.-smoothstep(.2,14.,shoreDistance))*(1.-grazing*.4);
        vec3 bank = mix(vec3(.12,.19,.21), vec3(.15,.17,.095), .5 + .27*sin(p.x*.18+p.y*.15));
        lake = mix(lake, bank, edgeTint*.62);
        float wash = .61 + .31 * sin(p.x * .25 + p.y * .31 + clock * 1.13);
        float foam = 1. - smoothstep(.055, .24, abs(shoreDistance - wash));
        float breaks = smoothstep(.12,.76, .5 + .34*sin(p.x*1.72-p.y*.93+clock*.47) + .19*sin(p.x*2.8+p.y*3.));
        lake = mix(lake, vec3(.59,.71,.71), foam * breaks * .34 * daylight);
        if(nearest < 65.) {
          vec4 mirror = texture2D(profile, lookup);
          lake = mix(lake, mirror.rgb * .73, mirror.a * (1.-smoothstep(14.,65.,nearest)) * (.24+grazing*.60));
        }
        for (int island = 0; island < ${harborIslands.length}; island++) {
          vec4 shape = islands[island];
          float edge = length((p - shape.xy) / shape.zw);
          float tint = 1. - smoothstep(1.06,1.46,edge);
          lake = mix(lake, vec3(.17,.24,.17), tint * (.19 + grazing * .24));
          float angle = atan(p.y - shape.y, p.x - shape.x);
          float lip = 1.03 + .10*cos(angle*3.+(float(island)+1.)*1.7) +
            .065*sin(angle*5.) + .014*cos(angle*8.+clock*1.6);
          float surf = 1.-smoothstep(.01,.055,abs(edge-lip));
          lake = mix(lake,vec3(.63,.74,.75),surf*breaks*.24*daylight);
        }
        vec2 basin = (p - headland.xy) / headland.zw;
        float outer = length(basin);
        if (outer < 2.4) {
          float angle = atan(basin.y, basin.x);
          float coast = outer + .043*sin(angle*5.-1.) + .025*cos(angle*9.+.7);
          float shallows = 1.-smoothstep(.94,1.19,coast);
          lake = mix(lake,vec3(.087,.21,.22),shallows*.58);
          float crest = 1.-smoothstep(.004,.016,abs(coast-1.027-.009*sin(angle*23.+clock*1.2)));
          lake = mix(lake,vec3(.67,.79,.79),crest*breaks*.36*daylight);
          // Intersect the reflected ray with a low-cost silhouette of the headland.
          vec2 ray = reflected.xz / headland.zw;
          float r = max(dot(ray,ray),.0000001);
          float along = dot(basin,ray);
          float hit = along*along - r*(dot(basin,basin)-.88);
          if (hit > 0. && along < 0. && reflected.y > 0.) {
            float t = (-along - sqrt(hit)) / r;
            float height = t * reflected.y;
            float slope = .7 + .3*sin(angle*3.6 + reflected.x*4.);
            float mirror = (1.-smoothstep(24.,87.*slope,height)) * smoothstep(0.,2.5,t);
            lake = mix(lake,vec3(.14,.20,.22),mirror*grazing*.6);
          }
        }
        lake += (sin(a)*ampA*.005 + sin(b)*ampB*.003) * (1.-grazing*.5);
        lake = mix(lake, vec3(.61,.71,.82), smoothstep(140.,650.,distanceToEye)*daylight*.92);
        lake *= mix(vec3(.27,.36,.49),vec3(1.),daylight);
        gl_FragColor = vec4(lake,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return {
    material,
    update(time: number, night: number, detail: boolean) {
      uniforms.clock.value = time;
      uniforms.daylight.value = 1 - night;
      uniforms.detail.value = Number(detail);
    },
    dispose() {
      profile.dispose();
    },
  };
};
