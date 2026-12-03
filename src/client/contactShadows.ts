import * as THREE from 'three';

export const addCityContactShadows = (
  scene: THREE.Scene,
  obstacles: THREE.Box3[]
) => {
  const buildings = obstacles.filter(
    ({ min, max }) =>
      min.y < 0.25 &&
      max.y - min.y > 3 &&
      max.x - min.x > 3 &&
      max.z - min.z > 3
  );
  const geometry = new THREE.PlaneGeometry();
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 coord;
      void main() {
        float distanceFromCenter = max(abs(coord.x), abs(coord.y));
        float coverage = (1. - smoothstep(.52, 1., distanceFromCenter)) * .24;
        gl_FragColor = vec4(.07,.085,.12,coverage);
      }`,
  });
  const batch = new THREE.InstancedMesh(geometry, material, buildings.length);
  const transform = new THREE.Object3D();
  buildings.forEach(({ min, max }, index) => {
    transform.position.set((max.x + min.x) / 2, 0.031, (max.z + min.z) / 2);
    transform.scale.set(max.x - min.x + 4.2, 1, max.z - min.z + 4.2);
    transform.updateMatrix();
    batch.setMatrixAt(index, transform.matrix);
  });
  batch.computeBoundingSphere();
  scene.add(batch);
};
