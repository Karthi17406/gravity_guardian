import type { MeshStandardMaterial } from 'three';

type Surface = 'asphalt' | 'concrete' | 'facade' | 'terrain';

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
  facade: `
    float finish = detailNoise(surfacePoint.xz * .72 + vec2(surfacePoint.y * 1.1));
    float weather = detailNoise(surfacePoint.xz * .29 + vec2(surfacePoint.y * .16));
    diffuseColor.rgb *= .89 + finish * .1 + weather * .12;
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
      'varying vec3 surfacePoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 surfacePosition = vec4(position, 1.);
        #ifdef USE_INSTANCING
          surfacePosition = instanceMatrix * surfacePosition;
        #endif
        surfacePoint = (modelMatrix * surfacePosition).xyz;`
      );
    shader.fragmentShader =
      `
      varying vec3 surfacePoint;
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
