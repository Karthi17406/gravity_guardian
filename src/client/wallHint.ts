import * as THREE from 'three';
import type { createGuardianMotion } from './guardianMotion';

const STORAGE_KEY = 'wallHintSeen';
const STALL_TIME = 0.8;
const DISPLAY_TIME = 4;
const MIN_MOVING_SPEED = 0.75;

let seenInSession = false;

const hasSeenHint = () => {
  try {
    return seenInSession || localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return seenInSession;
  }
};

const arrowKeys = [
  { label: '→', climb: 0, sideways: 1 },
  { label: '←', climb: 0, sideways: -1 },
  { label: '↑', climb: 1, sideways: 0 },
  { label: '↓', climb: -1, sideways: 0 },
];

export const createWallHint = (
  marker: HTMLDivElement,
  motion: ReturnType<typeof createGuardianMotion>,
  position: THREE.Vector3,
  visualOffset: THREE.Vector3,
  camera: THREE.PerspectiveCamera
) => {
  const label = marker.querySelector<HTMLElement>('.wall-hint-key');
  const button = marker.querySelector<HTMLButtonElement>('button');
  const target = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const heading = new THREE.Vector3();
  const start = new THREE.Vector3();
  let seen = hasSeenHint();
  let stalledFor = 0;
  let expiresAt = 0;
  let tapTarget = false;

  const unpaint = () => {
    marker.dataset.visible = 'false';
    if (button) button.tabIndex = -1;
  };
  const hide = () => {
    unpaint();
    expiresAt = 0;
    stalledFor = 0;
  };

  const keyboardTarget = (forward: THREE.Vector3, right: THREE.Vector3) => {
    for (const { label, climb, sideways } of arrowKeys) {
      heading
        .copy(forward)
        .multiplyScalar(climb)
        .addScaledVector(right, sideways);
      if (motion.probeHintStep(target, heading, climb, sideways, right))
        return `Press ${label}`;
    }
    return undefined;
  };

  const render = (isTouch: boolean, keyLabel?: string) => {
    const width = marker.parentElement?.clientWidth ?? 0;
    const height = marker.parentElement?.clientHeight ?? 0;
    camera.updateMatrixWorld();
    origin.copy(position).add(visualOffset).project(camera);
    projected.copy(target).project(camera);
    if ([origin.z, projected.z].some((z) => z < -1 || z > 1)) return false;
    const dx = ((projected.x - origin.x) * width) / 2;
    const dy = ((origin.y - projected.y) * height) / 2;
    const length = Math.hypot(dx, dy);
    if (length < 3) return false;

    const reach = isTouch ? 1 : THREE.MathUtils.clamp(length, 29, 48) / length;
    const x = ((origin.x + 1) * width) / 2 + dx * reach;
    const y = ((1 - origin.y) * height) / 2 + dy * reach;
    if (x < 34 || x > width - 34 || y < 30 || y > height - 34) return false;
    marker.style.setProperty('--hint-x', `${x}px`);
    marker.style.setProperty('--hint-y', `${y}px`);
    marker.style.setProperty('--hint-angle', `${Math.atan2(dy, dx)}rad`);
    if (keyLabel && label?.textContent !== keyLabel && label)
      label.textContent = keyLabel;
    marker.dataset.touch = String(isTouch);
    marker.dataset.visible = 'true';
    if (button) button.tabIndex = isTouch ? 0 : -1;
    return true;
  };

  return {
    hide,
    follow() {
      if (!expiresAt || !tapTarget || marker.dataset.visible !== 'true') return;
      motion.go(target);
      hide();
    },
    update(
      now: number,
      delta: number,
      intent: THREE.Vector3 | undefined,
      climb: number,
      isTouch: boolean,
      forward: THREE.Vector3,
      right: THREE.Vector3
    ) {
      const moving = motion.velocity.lengthSq() > MIN_MOVING_SPEED ** 2;
      if (expiresAt) {
        if (
          now >= expiresAt ||
          moving ||
          position.distanceToSquared(start) > 0.04
        ) {
          hide();
          return;
        }
        const key = tapTarget ? undefined : keyboardTarget(forward, right);
        if ((!tapTarget && !key) || !render(tapTarget, key)) unpaint();
        return;
      }
      if (seen) return;
      if (!intent || moving || !motion.blockedByWall(intent, climb)) {
        stalledFor = 0;
        return;
      }
      stalledFor += delta;
      if (stalledFor < STALL_TIME) return;
      if (hasSeenHint()) {
        seen = true;
        return;
      }
      const key = isTouch ? undefined : keyboardTarget(forward, right);
      if (isTouch ? !motion.findHintGround(target, intent) : !key) return;
      if (!render(isTouch, key)) return;

      tapTarget = isTouch;
      start.copy(position);
      expiresAt = now + DISPLAY_TIME;
      seen = seenInSession = true;
      try {
        localStorage.setItem(STORAGE_KEY, 'true');
      } catch {
        // Reddit can restrict storage. Keep the hint dismissed for this session.
      }
    },
  };
};
