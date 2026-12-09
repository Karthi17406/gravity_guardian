import * as THREE from 'three';
import { SCORE_BOOST } from '../shared/cityCleaner';

export type ImpactForecast = { x: number; z: number; seconds: number };
type Boost = 'Mass boost' | 'Energy boost' | 'Magnet boost' | 'Score ×2';

const boosts: { label: Boost; color: number; duration: number }[] = [
  { label: 'Mass boost', color: 0xb58aff, duration: 12 },
  { label: 'Energy boost', color: 0x65dfef, duration: 0 },
  { label: 'Magnet boost', color: 0xffb96a, duration: 15 },
  { label: 'Score ×2', color: 0x8cf4ac, duration: SCORE_BOOST.seconds },
];

export const createCityEffects = (
  scene: THREE.Scene,
  positions: readonly THREE.Vector3[],
  forecastCount = 3,
  standardScoring = false
) => {
  const pickupGeometry = [
    new THREE.OctahedronGeometry(0.65),
    new THREE.SphereGeometry(0.54, 12, 8),
    new THREE.TorusGeometry(0.48, 0.14, 7, 14),
    new THREE.TetrahedronGeometry(0.72),
  ];
  const pickups = positions.map((position, index) => {
    const configured = boosts[index % boosts.length]!;
    const boost =
      standardScoring && configured.label === 'Score ×2'
        ? boosts[1]!
        : configured;
    const mesh = new THREE.Mesh(
      pickupGeometry[index % pickupGeometry.length],
      new THREE.MeshStandardMaterial({
        color: boost.color,
        emissive: boost.color,
        emissiveIntensity: 1.25,
        roughness: 0.43,
      })
    );
    mesh.name = boost.label;
    mesh.position.copy(position);
    scene.add(mesh);
    return { boost, mesh, position, collected: -1 };
  });
  const expiry = new Map<Boost, number>();
  const ringGeometry = new THREE.RingGeometry(7.4, 7.85, 48);
  const marks = Array.from({ length: forecastCount }, () => {
    const mark = new THREE.Mesh(
      ringGeometry,
      new THREE.MeshBasicMaterial({
        color: 0xffab62,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        toneMapped: false,
      })
    );
    mark.name = 'Predicted impact';
    mark.rotation.x = -Math.PI / 2;
    mark.visible = false;
    scene.add(mark);
    return mark;
  });
  if (!forecastCount) ringGeometry.dispose();
  const textures = new Map<string, THREE.CanvasTexture>();
  const popups = Array.from({ length: 8 }, () => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const start = new THREE.Vector3();
    sprite.name = 'Score popup';
    sprite.visible = false;
    scene.add(sprite);
    return { sprite, start, born: -1 };
  });
  let popupIndex = 0;
  const toward = new THREE.Vector3();

  return {
    collect(
      player: THREE.Vector3,
      time: number,
      onCollect: (label: Boost) => void
    ) {
      for (const { mesh, position, collected } of pickups) {
        mesh.visible = collected < 0 || time - collected < 0.36;
        if (collected >= 0) {
          if (!mesh.visible) continue;
          const t = (time - collected) / 0.36;
          toward.copy(player).sub(mesh.position);
          mesh.position.addScaledVector(toward, Math.min(1, t * 0.4));
          mesh.scale.setScalar(1 - t);
          continue;
        }
        mesh.position.y = position.y + Math.sin(time * 2.6 + position.x) * 0.25;
        mesh.rotation.set(time * 0.7, time * 1.35, time * 0.45);
      }
      for (const pickup of pickups) {
        if (
          pickup.collected >= 0 ||
          pickup.mesh.position.distanceToSquared(player) > 4
        )
          continue;
        pickup.collected = time;
        if (pickup.boost.duration)
          expiry.set(pickup.boost.label, time + pickup.boost.duration);
        onCollect(pickup.boost.label);
      }
    },
    remaining(label: Boost, time: number) {
      return Math.max(0, (expiry.get(label) ?? 0) - time);
    },
    active(time: number) {
      return [...expiry].flatMap(([label, end]) =>
        end > time ? [{ label, seconds: Math.ceil(end - time) }] : []
      );
    },
    score(point: THREE.Vector3, amount: number, time: number) {
      const label = `+${amount}`;
      let texture = textures.get(label);
      if (!texture) {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 64;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.font = 'bold 38px system-ui';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.lineWidth = 6;
        context.strokeStyle = '#1a1230';
        context.fillStyle = '#d9b6ff';
        context.strokeText(label, 64, 32, 114);
        context.fillText(label, 64, 32, 114);
        texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        textures.set(label, texture);
      }
      const popup = popups[popupIndex]!;
      popupIndex = (popupIndex + 1) % popups.length;
      popup.sprite.material.map = texture;
      popup.sprite.material.needsUpdate = true;
      popup.start.copy(point);
      popup.born = time;
    },
    update(time: number, forecasts: readonly ImpactForecast[]) {
      marks.forEach((mark, index) => {
        const forecast = forecasts[index];
        mark.visible = !!forecast;
        if (!forecast) return;
        mark.position.set(forecast.x, 0.066, forecast.z);
        const imminent = forecast.seconds <= 5;
        mark.material.color.setHex(imminent ? 0xff4955 : 0xffbb64);
        mark.material.opacity =
          0.74 + Math.sin(time * (imminent ? 12 : 4)) * 0.23;
        mark.scale.setScalar(1 + Math.sin(time * 4) * (imminent ? 0.08 : 0.03));
      });
      for (const { sprite, start, born } of popups) {
        const age = time - born;
        sprite.visible = born >= 0 && age < 1.25;
        if (!sprite.visible) continue;
        sprite.position.copy(start);
        sprite.position.y += 1.7 + age * 3.1;
        sprite.material.opacity = 1 - age * 0.8;
        sprite.scale.set(4, 2, 1);
      }
    },
    dispose() {
      for (const { sprite } of popups) sprite.material.dispose();
      for (const texture of textures.values()) texture.dispose();
    },
  };
};
