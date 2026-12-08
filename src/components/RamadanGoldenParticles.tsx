import { useEffect, useRef } from 'react';

interface RamadanGoldenParticlesProps {
  active: boolean;
  className?: string;
}

interface GoldenParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  alphaPhase: number;
  alphaSpeed: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  isStar: boolean;
  spriteIdx: number;
}

const GOLD_PALETTE = [
  '253, 230, 138', // warm champagne gold
  '251, 191, 36',  // luminous amber gold
  '245, 158, 11',  // deep saffron gold
  '254, 243, 199', // soft starlight cream
];

function buildBokehSprites(): HTMLCanvasElement[] {
  const spriteSize = 32;
  const half = spriteSize / 2;
  return GOLD_PALETTE.map((hue) => {
    const off = document.createElement('canvas');
    off.width = spriteSize;
    off.height = spriteSize;
    const octx = off.getContext('2d');
    if (octx) {
      const grad = octx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, `rgba(${hue}, 0.95)`);
      grad.addColorStop(0.45, `rgba(${hue}, 0.4)`);
      grad.addColorStop(1, `rgba(${hue}, 0)`);
      octx.fillStyle = grad;
      octx.beginPath();
      octx.arc(half, half, half, 0, Math.PI * 2);
      octx.fill();
    }
    return off;
  });
}

function buildStarSprite(): HTMLCanvasElement {
  const spriteSize = 32;
  const half = spriteSize / 2;
  const off = document.createElement('canvas');
  off.width = spriteSize;
  off.height = spriteSize;
  const octx = off.getContext('2d');
  if (octx) {
    const glow = octx.createRadialGradient(half, half, 0, half, half, half);
    glow.addColorStop(0, 'rgba(251, 191, 36, 0.5)');
    glow.addColorStop(0.55, 'rgba(251, 191, 36, 0.14)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    octx.fillStyle = glow;
    octx.fillRect(0, 0, spriteSize, spriteSize);

    const r = 10;
    octx.translate(half, half);
    octx.fillStyle = 'rgba(253, 230, 138, 0.92)';
    octx.beginPath();
    octx.moveTo(0, -r);
    octx.quadraticCurveTo(0, 0, r, 0);
    octx.quadraticCurveTo(0, 0, 0, r);
    octx.quadraticCurveTo(0, 0, -r, 0);
    octx.quadraticCurveTo(0, 0, 0, -r);
    octx.closePath();
    octx.fill();
  }
  return off;
}

export default function RamadanGoldenParticles({
  active,
  className = '',
}: RamadanGoldenParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const bokehSprites = buildBokehSprites();
    const starSprite = buildStarSprite();

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const count = width < 640 ? 12 : width < 1024 ? 18 : 22;
    const particles: GoldenParticle[] = Array.from({ length: count }, (_, idx) => {
      const baseRadius = 1.1 + Math.random() * 1.9;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.25,
        vy: -(0.35 + Math.random() * 0.65),
        size: idx % 5 === 0 ? baseRadius * 9 : baseRadius * 6.4,
        alpha: 0.25 + Math.random() * 0.45,
        alphaPhase: Math.random() * Math.PI * 2,
        alphaSpeed: 0.03 + Math.random() * 0.04,
        swayAmp: 0.3 + Math.random() * 0.5,
        swayFreq: 0.02 + Math.random() * 0.03,
        swayPhase: Math.random() * Math.PI * 2,
        isStar: idx % 5 === 0,
        spriteIdx: idx % bokehSprites.length,
      };
    });

    const drawParticle = (p: GoldenParticle, timeStep: number) => {
      const shimmer = reducedMotion
        ? p.alpha * 0.7
        : p.alpha * (0.55 + 0.45 * Math.sin(p.alphaPhase + timeStep * p.alphaSpeed));
      const half = p.size / 2;
      ctx.globalAlpha = Math.max(0.05, Math.min(0.85, shimmer));
      ctx.drawImage(
        p.isStar ? starSprite : bokehSprites[p.spriteIdx],
        p.x - half,
        p.y - half,
        p.size,
        p.size
      );
    };

    if (reducedMotion) {
      ctx.clearRect(0, 0, width, height);
      particles.forEach((p) => drawParticle(p, 0));
      ctx.globalAlpha = 1;
      window.addEventListener('resize', resize);
      return () => window.removeEventListener('resize', resize);
    }

    let rafId = 0;
    let tick = 0;
    let lastDraw = 0;
    const FRAME_INTERVAL = 42; // ~24fps smooth floating
    let paused = document.hidden;

    const frame = (now: number) => {
      if (paused) return;
      rafId = window.requestAnimationFrame(frame);
      if (now - lastDraw < FRAME_INTERVAL) return;
      lastDraw = now;

      tick += 1;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx + Math.sin(tick * p.swayFreq + p.swayPhase) * p.swayAmp;
        p.y += p.vy;

        if (p.y < -20) {
          p.y = height + 20;
          p.x = Math.random() * width;
        }
        if (p.x < -20) p.x = width + 20;
        if (p.x > width + 20) p.x = -20;

        drawParticle(p, tick);
      }
      ctx.globalAlpha = 1;
    };

    const handleVisibility = () => {
      paused = document.hidden;
      if (!paused) {
        lastDraw = 0;
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(frame);
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleVisibility);
    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`fixed inset-0 pointer-events-none z-[12] select-none ${className}`}
    />
  );
}
