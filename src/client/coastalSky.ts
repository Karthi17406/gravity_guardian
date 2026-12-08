export const cloudField = `
  float skyHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float skyNoise(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(skyHash(cell), skyHash(cell + vec2(1.,0.)), f.x),
               mix(skyHash(cell + vec2(0.,1.)), skyHash(cell + vec2(1.,1.)), f.x), f.y);
  }

  float cloudDensity(vec3 ray, float time, float detail) {
    vec2 wind = vec2(.014, -.006) * time;
    vec2 p = ray.xz / (.19 + max(0., ray.y)) * vec2(3.7, 4.6) + wind;
    float n = skyNoise(p) * .65 + skyNoise(p * 2.09 + 8.) * .35;
    if (detail > .5) {
      n = n * .79 + skyNoise(p * 4.08 - 11.) * .15 +
          skyNoise(p * 8.16 + 4.) * .06;
    }
    return n;
  }
`;
