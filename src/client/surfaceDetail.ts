import type { MeshStandardMaterial } from 'three';

type Surface =
  | 'asphalt'
  | 'concrete'
  | 'facade'
  | 'terrain'
  | 'brick'
  | 'plaster'
  | 'roof'
  | 'fracture';

const surfaceDetail: Record<Surface, string> = {
  asphalt: `
    float tonalVariation = detailNoise(surfacePoint.xz * .18);
    float aggregate = detailNoise(surfacePoint.xz * 31.);
    float grainFade = 1. - smoothstep(.35, 1.2, length(fwidth(surfacePoint.xz * 31.)));
    diffuseColor.rgb *= .88 + tonalVariation * .22 + (aggregate - .5) * .21 * grainFade;
  `,
  concrete: `
    vec2 paving = surfacePoint.xz / 1.48;
    vec2 edge = min(fract(paving), 1. - fract(paving));
    float seam = 1. - smoothstep(.006, .017 + length(fwidth(paving)), min(edge.x, edge.y));
    float variation = detailNoise(surfacePoint.xz * .75);
    diffuseColor.rgb *= .91 + variation * .15 - seam * .13;
  `,
  fracture: `
    vec2 face = surfacePoint.xz + surfacePoint.y * vec2(.41, .76);
    float grain = detailNoise(face * 18.);
    float stone = detailNoise(face * 4.7);
    float weather = detailNoise(face * .68);
    float detail = 1. - smoothstep(.35, 1.1, length(fwidth(face * 18.)));
    diffuseColor.rgb *= .73 + weather * .23 + stone * .19 + (grain - .5) * .38 * detail;
  `,
  facade: `
    float finish = detailNoise(surfacePoint.xz * .72 + vec2(surfacePoint.y * 1.1));
    float weather = detailNoise(surfacePoint.xz * .29 + vec2(surfacePoint.y * .16));
    diffuseColor.rgb *= .89 + finish * .1 + weather * .12;
  `,
  brick: `
    vec2 wall = abs(surfaceFacing.x) > .5 ? materialPoint.zy : materialPoint.xy;
    vec2 courses = wall / vec2(.39, .147);
    courses.x += mod(floor(courses.y), 2.) * .5;
    vec2 edge = min(fract(courses), 1. - fract(courses));
    vec2 filterWidth = fwidth(wall / vec2(.39, .147));
    float jointX = 1. - smoothstep(.022, .04 + filterWidth.x * .55, edge.x);
    float jointY = 1. - smoothstep(.028, .055 + filterWidth.y * .55, edge.y);
    float nearDetail = (1. - smoothstep(.24,.94,max(filterWidth.x,filterWidth.y))) *
                       (1. - abs(surfaceFacing.y));
    float weather = detailNoise(wall * vec2(1.2,.43));
    float mottling = (detailHash(floor(courses)) - .5) * .20;
    float clay = detailNoise(wall * 25.);
    diffuseColor.rgb *= .88 + weather*.19 + (mottling + (clay-.5)*.09)*nearDetail;
    vec3 mortar = mix(diffuseColor.rgb, vec3(.67,.58,.44), .53);
    diffuseColor.rgb = mix(diffuseColor.rgb,mortar,max(jointX,jointY)*nearDetail*.84);
  `,
  plaster: `
    vec2 wall = abs(surfaceFacing.x) > .5 ? materialPoint.zy : materialPoint.xy;
    float lime = detailNoise(wall * 2.1);
    float aging = detailNoise(wall * vec2(2.2,.60));
    float baseWear = (1. - smoothstep(.24,1.18,materialPoint.y)) * .08;
    diffuseColor.rgb *= .91 + lime*.10 + aging*.07 - baseWear;
  `,
  roof: `
    vec2 roof = materialPoint.xz;
    float broad = detailNoise(roof*.50);
    float grit = detailNoise(roof*23.);
    vec2 rolls = roof / vec2(2.1,5.6);
    vec2 edge = min(fract(rolls),1.-fract(rolls));
    float seam = 1. - smoothstep(.009,.022 + fwidth(rolls.x)*.5,edge.x);
    float fade = 1. - smoothstep(.11,.42,fwidth(rolls.x));
    diffuseColor.rgb *= .82 + broad*.26 + (grit-.5)*.12*fade -
      seam*fade*.13*abs(surfaceFacing.y);
  `,
  terrain: `
    float tonalVariation = detailNoise(surfacePoint.xz * .16);
    float blades = detailNoise(surfacePoint.xz * 6.2);
    float bladeFade = 1. - smoothstep(.45, 1.4, length(fwidth(surfacePoint.xz * 6.2)));
    diffuseColor.rgb *= .81 + tonalVariation * .30 + (blades - .5) * .13 * bladeFade;
  `,
};

export const addSurfaceDetail = (
  material: MeshStandardMaterial,
  surface: Surface
) => {
  material.customProgramCacheKey = () => surface;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 surfacePoint, materialPoint, surfaceFacing;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 surfacePosition = vec4(position, 1.);
        #ifdef USE_INSTANCING
          surfacePosition = instanceMatrix * surfacePosition;
        #endif
        materialPoint = surfacePosition.xyz;
        surfaceFacing = normal;
        surfacePoint = (modelMatrix * surfacePosition).xyz;`
      );
    shader.fragmentShader =
      `
      varying vec3 surfacePoint, materialPoint, surfaceFacing;
      float detailHash(vec2 p) {
        vec3 h = fract(vec3(p.xyx) * .1031);
        h += dot(h, h.yzx + 33.33);
        return fract((h.x + h.y) * h.z);
      }
      float detailNoise(vec2 p) {
        vec2 cell = floor(p), t = fract(p);
        t = t*t*(3.-2.*t);
        return mix(mix(detailHash(cell),detailHash(cell+vec2(1.,0.)),t.x),
                   mix(detailHash(cell+vec2(0.,1.)),detailHash(cell+vec2(1.,1.)),t.x),t.y);
      }
    ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n' + surfaceDetail[surface]
      );
  };
  return material;
};
