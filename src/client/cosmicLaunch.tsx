import { useEffect, useRef } from 'react';

type Atmosphere = 'sky' | 'orbit' | 'portal';

const rings = [
  { tilt: -0.46, radius: 78, depth: 0.34, color: '#ae74ff', speed: 1.1 },
  { tilt: 0.27, radius: 68, depth: 0.46, color: '#55daff', speed: -0.7 },
  { tilt: -0.72, radius: 54, depth: 0.41, color: '#ff83d3', speed: 1.45 },
];

export const CosmicCanvas = ({
  kind,
  fast = false,
}: {
  kind: Atmosphere;
  fast?: boolean;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const touch = matchMedia('(pointer: coarse)');
    const shell = canvas.closest<HTMLElement>('.launch-environment');
    const seeds = Array.from({ length: 218 }, (_, index) => {
      const noise = (factor: number) => {
        const number = Math.sin((index + 1) * factor) * 43758.5453;
        return number - Math.floor(number);
      };
      return [
        noise(12.9898),
        noise(78.233),
        noise(39.3468),
        noise(19.182),
      ] as const;
    });
    let width = 1;
    let height = 1;
    let frame = 0;
    let elapsed = 0;
    let previous = 0;
    let x = 0;
    let y = 0;
    let targetX = 0;
    let targetY = 0;

    const draw = (time: number) => {
      const delta = previous ? Math.min(0.05, (time - previous) / 1000) : 0;
      previous = time;
      if (!motion.matches) elapsed += delta * (fast ? 2.8 : 1);
      ctx.clearRect(0, 0, width, height);

      if (kind === 'orbit') {
        const scale = Math.min(width, height) / 194;
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(scale, scale);
        for (const [index, ring] of rings.entries()) {
          ctx.save();
          ctx.rotate(ring.tilt + Math.sin(elapsed * 0.45 + index) * 0.065);
          ctx.strokeStyle = ring.color;
          ctx.shadowColor = ring.color;
          ctx.shadowBlur = 14;
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(
            0,
            0,
            ring.radius,
            ring.radius * ring.depth,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.globalAlpha = 0.92;
          ctx.lineWidth = 3;
          const phase = elapsed * ring.speed + index * 2;
          ctx.beginPath();
          ctx.ellipse(
            0,
            0,
            ring.radius,
            ring.radius * ring.depth,
            0,
            phase,
            phase + 1.9
          );
          ctx.stroke();
          ctx.restore();
        }
        const halo = ctx.createRadialGradient(0, 0, 24, 0, 0, 69);
        halo.addColorStop(0, '#a67afb60');
        halo.addColorStop(0.45, '#794dee22');
        halo.addColorStop(1, '#392daa00');
        ctx.fillStyle = halo;
        ctx.fillRect(-70, -70, 140, 140);
        for (let index = 0; index < (touch.matches ? 20 : 36); index++) {
          const [a, b, c, d] = seeds[index]!;
          const ring = rings[index % rings.length]!;
          const progress = (b + elapsed * (0.13 + 0.08 * c)) % 1;
          const debris = index % 9 === 0;
          const angle = a * Math.PI * 2 + elapsed * ring.speed + progress * 6;
          const radius = debris ? ring.radius + 8 : 81 - progress * 57;
          ctx.save();
          ctx.rotate(ring.tilt);
          const px = Math.cos(angle) * radius;
          const py = Math.sin(angle) * radius * ring.depth;
          ctx.strokeStyle = ring.color;
          ctx.globalAlpha = debris ? 0.9 : (1 - progress) * 0.84;
          ctx.lineWidth = debris ? 2.6 : 0.9 + d;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(
            Math.cos(angle - 0.11) * (radius + 2),
            Math.sin(angle - 0.11) * radius * ring.depth
          );
          ctx.stroke();
          if (!debris && progress > 0.88 && index % 5 === 0) {
            ctx.globalAlpha = (1 - progress) * 4;
            ctx.fillStyle = ring.color;
            ctx.shadowColor = ring.color;
            ctx.shadowBlur = 11;
            ctx.beginPath();
            ctx.arc(px * 1.25, py * 1.25, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        ctx.fillStyle = '#030410';
        ctx.shadowColor = '#b29bff';
        ctx.shadowBlur = 13 + 3 * Math.sin(elapsed * 2);
        ctx.beginPath();
        ctx.arc(0, 0, 23, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        x += (targetX - x) * 0.075;
        y += (targetY - y) * 0.075;
        shell?.style.setProperty('--drift-x', `${x}px`);
        shell?.style.setProperty('--drift-y', `${y}px`);
        const portal = kind === 'portal';
        const count = portal ? 106 : touch.matches ? 88 : seeds.length;
        for (let index = 0; index < count; index++) {
          const [a, b, c, d] = seeds[index]!;
          ctx.globalAlpha =
            (0.16 + c * 0.62) *
            (0.76 + Math.sin(elapsed * (1 + d) + index) * 0.22);
          ctx.fillStyle = index % 3 === 0 ? '#a5dfff' : '#f5dcff';
          if (portal) {
            const reach = Math.hypot(width, height) * 0.63;
            const stream = 0.34 * elapsed + 0.9 * Math.max(0, elapsed - 0.42);
            const t = (b + stream) % 1;
            const angle = a * Math.PI * 2 + t * 0.25;
            const radius = (1 - t) * reach;
            const trail = (10 + 58 * c) * Math.min(1, elapsed + 0.08);
            ctx.strokeStyle = index % 3 ? '#74eaff' : '#be7aff';
            ctx.lineWidth = 0.6 + d * 1.3;
            ctx.beginPath();
            ctx.moveTo(
              width / 2 + Math.cos(angle) * radius,
              height / 2 + Math.sin(angle) * radius
            );
            ctx.lineTo(
              width / 2 + Math.cos(angle) * (radius + trail),
              height / 2 + Math.sin(angle) * (radius + trail)
            );
            ctx.stroke();
          } else {
            const px =
              (a * width + elapsed * (0.65 + d) + x * c + width) % width;
            const py = b * height + y * c;
            const size = c < 0.95 ? 0.45 + c * 0.9 : 2 + d * 2;
            ctx.save();
            ctx.translate(px, py);
            if (c >= 0.95) ctx.rotate(a + elapsed * 0.12);
            ctx.fillRect(0, 0, size, size * (c >= 0.95 ? 0.65 : 1));
            ctx.restore();
          }
        }
        ctx.globalAlpha = 1;
        if (!portal && !motion.matches) {
          const meteor = (elapsed + 5) % 12;
          if (meteor < 0.9) {
            const px = width * (0.8 - meteor * 0.47);
            const py = height * (0.08 + meteor * 0.31);
            const trail = ctx.createLinearGradient(px, py, px + 75, py - 24);
            trail.addColorStop(0, '#d5f8ff');
            trail.addColorStop(1, '#b67aff00');
            ctx.strokeStyle = trail;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + 75, py - 24);
            ctx.stroke();
          }
        }
      }
      if (!document.hidden && !motion.matches)
        frame = requestAnimationFrame(draw);
    };

    const reset = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      if (!document.hidden) draw(performance.now());
    };
    const resize = () => {
      width = Math.max(1, canvas.clientWidth);
      height = Math.max(1, canvas.clientHeight);
      const ratio = Math.min(devicePixelRatio || 1, touch.matches ? 1.35 : 1.6);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      reset();
    };
    const point = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || motion.matches) return;
      targetX = (event.clientX / innerWidth - 0.5) * 27;
      targetY = (event.clientY / innerHeight - 0.5) * 19;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    if (kind === 'sky')
      window.addEventListener('pointermove', point, { passive: true });
    document.addEventListener('visibilitychange', reset);
    motion.addEventListener('change', reset);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointermove', point);
      document.removeEventListener('visibilitychange', reset);
      motion.removeEventListener('change', reset);
    };
  }, [fast, kind]);

  return (
    <canvas
      className={`cosmic-canvas cosmic-${kind}`}
      ref={canvasRef}
      aria-hidden="true"
    />
  );
};

export const LaunchEnvironment = () => (
  <div className="launch-environment" aria-hidden="true">
    <div className="launch-art" />
    <div className="launch-planet" />
    <div className="launch-haze" />
    <div className="launch-rocks" />
    <CosmicCanvas kind="sky" />
  </div>
);

export const LaunchPortal = ({ revealing }: { revealing: boolean }) => (
  <div className="launch-portal" data-revealing={revealing}>
    <CosmicCanvas kind="portal" />
    <div className="portal-orbit" aria-hidden="true">
      <CosmicCanvas kind="orbit" fast />
    </div>
    <p role="status">Entering Harbor District…</p>
  </div>
);
