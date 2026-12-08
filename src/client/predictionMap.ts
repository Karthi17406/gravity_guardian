import type { Box3 } from 'three';
import { PLAYER_RING_COLOR, PLAYER_RING_OUTLINE } from './guardianVisual';

type MapPoint = { x: number; z: number };

export const createPredictionMap = (
  canvas: HTMLCanvasElement,
  harbor: Box3,
  district: Box3,
  water: readonly Box3[],
  buildings: readonly Box3[]
) => {
  const context = canvas.getContext('2d');
  if (!context) return () => {};
  const { width, height } = canvas;

  const footprints = (bounds: readonly Box3[]) => {
    const path = new Path2D();
    for (const { min, max } of bounds)
      path.rect(min.x, min.z, max.x - min.x, max.z - min.z);
    return path;
  };
  const layers = [
    { path: footprints([harbor]), color: '#234550' },
    { path: footprints(water), color: '#101f36' },
    { path: footprints([district]), color: '#234550' },
    { path: footprints(buildings), color: '#587183' },
  ];
  const city = harbor.clone().union(district);

  return (
    player: MapPoint,
    impacts: readonly MapPoint[],
    heading: MapPoint,
    debris?: readonly MapPoint[]
  ) => {
    let left = Math.min(city.min.x, player.x);
    let right = Math.max(city.max.x, player.x);
    let top = Math.min(city.min.z, player.z);
    let bottom = Math.max(city.max.z, player.z);
    for (const impact of impacts) {
      left = Math.min(left, impact.x);
      right = Math.max(right, impact.x);
      top = Math.min(top, impact.z);
      bottom = Math.max(bottom, impact.z);
    }
    const scale = Math.min(
      (width - 44) / (right - left),
      (height - 36) / (bottom - top)
    );
    const offsetX = (width - (left + right) * scale) / 2;
    const offsetZ = (height - (top + bottom) * scale) / 2;

    context.resetTransform();
    context.fillStyle = '#101f36';
    context.fillRect(0, 0, width, height);
    context.setTransform(scale, 0, 0, scale, offsetX, offsetZ);
    for (const { path, color } of layers) {
      context.fillStyle = color;
      context.fill(path);
    }
    context.resetTransform();

    if (debris) {
      context.fillStyle = '#89ebc5';
      context.beginPath();
      for (const point of debris) {
        const x = point.x * scale + offsetX;
        const y = point.z * scale + offsetZ;
        context.moveTo(x + 3.5, y);
        context.arc(x, y, 3.5, 0, Math.PI * 2);
      }
      context.fill();
    }

    const x = player.x * scale + offsetX;
    const y = player.z * scale + offsetZ;
    context.save();
    context.translate(x, y);
    context.rotate(Math.atan2(heading.x, -heading.z));
    const cone = context.createRadialGradient(0, 0, 4, 0, 0, 34);
    cone.addColorStop(0, `${PLAYER_RING_COLOR}73`);
    cone.addColorStop(1, `${PLAYER_RING_COLOR}00`);
    context.beginPath();
    context.moveTo(0, 0);
    context.arc(0, 0, 34, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    context.closePath();
    context.fillStyle = cone;
    context.fill();
    context.beginPath();
    context.moveTo(0, -11);
    context.lineTo(8, 8);
    context.lineTo(0, 4);
    context.lineTo(-8, 8);
    context.closePath();
    context.strokeStyle = PLAYER_RING_OUTLINE;
    context.lineWidth = 4;
    context.lineJoin = 'round';
    context.stroke();
    context.fillStyle = PLAYER_RING_COLOR;
    context.fill();
    context.restore();

    for (const impact of impacts) {
      const x = impact.x * scale + offsetX;
      const y = impact.z * scale + offsetZ;
      context.beginPath();
      context.arc(x, y, 12, 0, 2 * Math.PI);
      context.moveTo(x - 17, y);
      context.lineTo(x - 7, y);
      context.moveTo(x + 7, y);
      context.lineTo(x + 17, y);
      context.moveTo(x, y - 17);
      context.lineTo(x, y - 7);
      context.moveTo(x, y + 7);
      context.lineTo(x, y + 17);
      context.strokeStyle = '#151421';
      context.lineWidth = 7;
      context.stroke();
      context.strokeStyle = '#ff7777';
      context.lineWidth = 3;
      context.stroke();
    }
  };
};
