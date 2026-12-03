import * as THREE from 'three';

export const createCityCamera = (
  camera: THREE.PerspectiveCamera,
  player: THREE.Vector3
) => {
  const initialYaw = -0.6;
  const initialPitch = 0.35;
  const initialDistance = 49;
  let yaw = initialYaw;
  let pitch = initialPitch;
  let distance = initialDistance;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let targetDistance = distance;
  const focus = player.clone();
  const mapCenter = new THREE.Vector3(4, 70, -105);
  const desiredFocus = new THREE.Vector3();
  const panOffset = new THREE.Vector3();
  let overview = false;
  const view = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const heading = new THREE.Vector3();
  const arm = new THREE.Ray();
  let sensitivity = 1;

  const update = (delta: number) => {
    const ease = 1 - Math.exp(-9 * delta);
    yaw = THREE.MathUtils.lerp(yaw, targetYaw, ease);
    pitch = THREE.MathUtils.lerp(pitch, targetPitch, ease);
    distance = THREE.MathUtils.lerp(distance, targetDistance, ease);
    desiredFocus.copy(overview ? mapCenter : player).add(panOffset);
    focus.lerp(desiredFocus, ease);
    heading.set(Math.sin(yaw), 0, Math.cos(yaw));
    const minimumOrbit = Math.asin(
      THREE.MathUtils.clamp((1.2 - focus.y) / distance, -0.999, 0.12)
    );
    const orbit = Math.max(minimumOrbit, pitch);
    arm.origin.copy(focus).addScaledVector(up, 1.4);
    arm.direction
      .copy(heading)
      .multiplyScalar(Math.cos(orbit))
      .addScaledVector(up, Math.sin(orbit));
    arm.at(distance, camera.position);
    const lookPitch = pitch - 0.09 * Math.sin(2 * pitch);
    view.copy(camera.position).addScaledVector(heading, -Math.cos(lookPitch));
    view.addScaledVector(up, -Math.sin(lookPitch));
    camera.lookAt(view);
  };

  update(0);
  return {
    update,
    getForward(output: THREE.Vector3) {
      return output.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    },
    setSensitivity(value: number) {
      sensitivity = THREE.MathUtils.clamp(value, 0.5, 2);
    },
    rotate(dx: number, dy: number) {
      const speed = 0.006 * sensitivity;
      targetYaw -= dx * speed;
      targetPitch = THREE.MathUtils.clamp(
        targetPitch + dy * speed,
        -1.565,
        1.565
      );
    },
    zoom(amount: number) {
      targetDistance = THREE.MathUtils.clamp(
        targetDistance * Math.exp(amount * 0.001),
        7,
        700
      );
    },
    pan(dx: number, dy: number) {
      const scale =
        2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const movement = scale / Math.max(1, camera.aspect * 480);
      panOffset.x += (dx * Math.cos(yaw) - dy * Math.sin(yaw)) * movement;
      panOffset.z -= (dx * Math.sin(yaw) + dy * Math.cos(yaw)) * movement;
      panOffset.clampLength(0, 160);
    },
    overview() {
      overview = true;
      panOffset.set(0, 0, 0);
      targetYaw = yaw + Math.atan2(-Math.sin(yaw), Math.cos(yaw));
      targetPitch = 1.47;
      targetDistance = THREE.MathUtils.clamp(415 / camera.aspect, 345, 680);
    },
    reset() {
      overview = false;
      panOffset.set(0, 0, 0);
      targetYaw =
        yaw +
        Math.atan2(Math.sin(initialYaw - yaw), Math.cos(initialYaw - yaw));
      targetPitch = initialPitch;
      targetDistance = initialDistance;
    },
  };
};
