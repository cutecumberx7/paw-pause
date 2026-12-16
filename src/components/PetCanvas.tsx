import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { PetProfile } from "../core/petLibrary";
import type { PomodoroPhase } from "../core/pomodoroEngine";

const spriteImageCache = new Map<string, HTMLImageElement>();

interface HeartParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  color: string;
}

interface PetCanvasProps {
  pet: PetProfile;
  phase: PomodoroPhase;
  escalationLevel: number;
  size: number;
  /** Use giant takeover pose (e.g. orange cat pressing pink paws on screen glass). */
  useTakeoverSprite?: boolean;
  happy?: boolean;
  draggable?: boolean;
  showGroundShadow?: boolean;
  onPetClick?: () => void;
  onPetRub?: (distancePx: number) => void;
  onDragStart?: () => void;
}

/**
 * 60FPS interactive desktop pet sprite renderer.
 * Renders studio-grade transparent PNG sprites (both builtin illustrations & user AI cutouts)
 * with spring squash-and-stretch, cursor tilt, buildup shake, happy glow, and heart particles.
 */
export function PetCanvas({
  pet,
  phase,
  escalationLevel,
  size,
  useTakeoverSprite = false,
  happy = false,
  draggable = false,
  showGroundShadow = true,
  onPetClick,
  onPetRub,
  onDragStart,
}: PetCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spriteImgRef = useRef<HTMLImageElement | null>(null);
  const pointerDownRef = useRef<{
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);
  const lastRubPosRef = useRef<{ x: number; y: number } | null>(null);

  const spriteSrc =
    useTakeoverSprite && pet.takeoverImageUrl
      ? pet.takeoverImageUrl
      : pet.imageDataUrl ?? "";

  const stateRef = useRef({
    pet,
    phase,
    escalationLevel,
    size,
    happy,
    showGroundShadow,
    bounceVelocity: 0,
    bounceOffset: 0,
    lookX: 0,
    lookY: 0,
    targetLookX: 0,
    targetLookY: 0,
    happyPulse: 0,
    hearts: [] as HeartParticle[],
  });

  stateRef.current.pet = pet;
  stateRef.current.phase = phase;
  stateRef.current.escalationLevel = escalationLevel;
  stateRef.current.size = size;
  stateRef.current.happy = happy;
  stateRef.current.showGroundShadow = showGroundShadow;

  // Load current sprite (builtin PNG or custom AI-cutout DataURL) with instant memory cache
  useEffect(() => {
    if (!spriteSrc) {
      spriteImgRef.current = null;
      return;
    }
    const cached = spriteImageCache.get(spriteSrc);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      spriteImgRef.current = cached;
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      spriteImageCache.set(spriteSrc, img);
      if (!cancelled) spriteImgRef.current = img;
    };
    img.src = spriteSrc;
    return () => {
      cancelled = true;
    };
  }, [spriteSrc]);

  const spawnHearts = (x: number, y: number, count = 3) => {
    const colors = ["#fb7185", "#f43f5e", "#f59e0b", "#fda4af"];
    for (let i = 0; i < count; i++) {
      stateRef.current.hearts.push({
        x: x + (Math.random() - 0.5) * 32,
        y: y + (Math.random() - 0.5) * 18,
        vx: (Math.random() - 0.5) * 28,
        vy: -46 - Math.random() * 34,
        life: 1,
        size: 8 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }
    if (stateRef.current.hearts.length > 40) {
      stateRef.current.hearts.splice(0, stateRef.current.hearts.length - 40);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastNow = performance.now();
    const startTime = lastNow;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const elapsed = (now - startTime) / 1000;
      const st = stateRef.current;
      const logicalSize = st.size;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetPx = Math.round(logicalSize * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, logicalSize, logicalSize);

      // Smooth cursor lean interpolation
      st.lookX += (st.targetLookX - st.lookX) * Math.min(1, dt * 7);
      st.lookY += (st.targetLookY - st.lookY) * Math.min(1, dt * 7);

      // Click spring bounce decay
      st.bounceOffset += st.bounceVelocity;
      st.bounceVelocity *= 0.82;
      st.bounceOffset *= 0.8;
      st.happyPulse = Math.max(0, st.happyPulse - dt * 1.3);

      const cx = logicalSize / 2;
      const cy = logicalSize * 0.51;

      let scaleX = 1;
      let scaleY = 1;
      let shakeX = 0;
      let shakeY = 0;
      let tilt = st.lookX * 0.04;
      let floatY = 0;

      if (st.phase === "idle" || st.phase === "stealth_pause") {
        const breathe = Math.sin(elapsed * 2.1) * 0.026;
        scaleX = 1 + breathe;
        scaleY = 1 - breathe;
        floatY = Math.sin(elapsed * 2.1) * 2;
      } else if (st.phase === "focus") {
        const rhythm = Math.sin(elapsed * 5.2) * 0.022;
        scaleX = 1 + rhythm;
        scaleY = 1 - rhythm;
        tilt += Math.sin(elapsed * 2.6) * 0.025;
      } else if (st.phase === "warn") {
        const pulse = Math.sin(elapsed * 18) * 0.045;
        scaleX = 1.04 + pulse;
        scaleY = 1.04 - pulse;
        shakeX = Math.sin(elapsed * 48) * 4;
        shakeY = Math.cos(elapsed * 42) * 3;
      } else if (st.phase === "break") {
        const power = 1 + st.escalationLevel * 0.04;
        const breathe = Math.sin(elapsed * 3.6) * 0.025;
        scaleX = power + breathe;
        scaleY = power - breathe;
        tilt += Math.sin(elapsed * 2.2) * 0.022;
      } else if (st.phase === "snooze") {
        const loom = Math.sin(elapsed * 3.2) * 0.025;
        scaleX = 1.05 + loom;
        scaleY = 1.05 - loom;
      }

      const squash = st.bounceOffset;
      scaleX += squash * 0.012;
      scaleY -= squash * 0.012;

      if (st.showGroundShadow) {
        ctx.save();
        ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
        ctx.beginPath();
        ctx.ellipse(
          cx,
          logicalSize * 0.91,
          logicalSize * 0.28 * scaleX,
          logicalSize * 0.048,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(
        cx + shakeX,
        cy + shakeY + floatY - Math.abs(squash) * 1.1
      );
      ctx.rotate(tilt);
      ctx.scale(scaleX, scaleY);

      const isHappyNow = st.happy || st.happyPulse > 0.15;
      const img = spriteImgRef.current;

      if (img && img.complete && img.naturalWidth > 0) {
        const maxBox = logicalSize * 0.88;
        const ratio = Math.min(maxBox / img.naturalWidth, maxBox / img.naturalHeight);
        const drawW = img.naturalWidth * ratio;
        const drawH = img.naturalHeight * ratio;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        if (isHappyNow) {
          ctx.shadowColor = "rgba(251, 113, 133, 0.5)";
          ctx.shadowBlur = 22;
        } else {
          ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 6;
        }

        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        // Minimal warm placeholder while PNG loads (first ~16ms)
        ctx.fillStyle = st.pet.accentColor;
        ctx.beginPath();
        ctx.arc(0, 0, logicalSize * 0.24, 0, Math.PI * 2);
        ctx.fill();
      }

      if (st.phase === "warn") {
        drawAlertBadge(ctx, logicalSize * 0.3, -logicalSize * 0.32, elapsed);
      }

      ctx.restore();

      // Floating heart particles
      for (let i = st.hearts.length - 1; i >= 0; i--) {
        const p = st.hearts[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy *= 0.98;
        p.life -= dt * 1.15;
        if (p.life <= 0) {
          st.hearts.splice(i, 1);
          continue;
        }
        drawHeart(ctx, p.x, p.y, p.size * (0.7 + p.life * 0.4), p.color, p.life);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    pointerDownRef.current = { x: e.clientX, y: e.clientY, dragging: false };
    lastRubPosRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    stateRef.current.targetLookX = Math.max(-1, Math.min(1, nx));
    stateRef.current.targetLookY = Math.max(-1, Math.min(1, ny));

    if (onPetRub) {
      if (lastRubPosRef.current) {
        const dist = Math.hypot(
          e.clientX - lastRubPosRef.current.x,
          e.clientY - lastRubPosRef.current.y
        );
        if (dist > 3) {
          onPetRub(dist);
          stateRef.current.happyPulse = 0.9;
          if (Math.random() < 0.32) {
            spawnHearts(e.clientX - rect.left, e.clientY - rect.top, 1);
          }
        }
      }
      lastRubPosRef.current = { x: e.clientX, y: e.clientY };
    }

    if (draggable && pointerDownRef.current && !pointerDownRef.current.dragging) {
      const moved = Math.hypot(
        e.clientX - pointerDownRef.current.x,
        e.clientY - pointerDownRef.current.y
      );
      if (moved > 5) {
        pointerDownRef.current.dragging = true;
        onDragStart?.();
      }
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const down = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!down || down.dragging) return;

    const rect = e.currentTarget.getBoundingClientRect();
    stateRef.current.bounceVelocity = 11;
    stateRef.current.happyPulse = 1;
    spawnHearts(e.clientX - rect.left, e.clientY - rect.top - 10, 3);
    onPetClick?.();
  };

  const handlePointerLeave = () => {
    pointerDownRef.current = null;
    lastRubPosRef.current = null;
    stateRef.current.targetLookX = 0;
    stateRef.current.targetLookY = 0;
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        cursor: draggable ? "grab" : "pointer",
        display: "block",
        touchAction: "none",
      }}
      aria-label={`桌宠 ${pet.name}`}
    />
  );
}

function drawHeart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  color: string,
  alpha: number
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s, -s * 0.35, -s * 0.55, -s * 1.05, 0, -s * 0.35);
  ctx.bezierCurveTo(s * 0.55, -s * 1.05, s, -s * 0.35, 0, s * 0.35);
  ctx.fill();
  ctx.restore();
}

function drawAlertBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number
): void {
  const pop = 1 + Math.sin(t * 16) * 0.14;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.fillStyle = "#ef4444";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 18px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("!", 0, 1);
  ctx.restore();
}
