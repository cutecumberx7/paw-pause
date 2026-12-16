import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { BuiltinPetKind, PetProfile } from "../core/petLibrary";
import type { PomodoroPhase } from "../core/pomodoroEngine";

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
  happy?: boolean;
  draggable?: boolean;
  onPetClick?: () => void;
  onPetRub?: (distancePx: number) => void;
  onDragStart?: () => void;
}

/**
 * 60FPS interactive desktop pet renderer.
 * - Eyes & head tilt smoothly follow cursor
 * - Layered animated tail, paws, blush, focus headband/tapping, warning buildup
 * - Floating heart particles on patting/rubbing
 * - Clean drag-threshold detection so dragging never swallows click/pat events
 */
export function PetCanvas({
  pet,
  phase,
  escalationLevel,
  size,
  happy = false,
  draggable = false,
  onPetClick,
  onPetRub,
  onDragStart,
}: PetCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const customImageRef = useRef<HTMLImageElement | null>(null);
  const pointerDownRef = useRef<{
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);
  const lastRubPosRef = useRef<{ x: number; y: number } | null>(null);

  const stateRef = useRef({
    pet,
    phase,
    escalationLevel,
    size,
    happy,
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

  useEffect(() => {
    if (pet.source !== "custom" || !pet.imageDataUrl) {
      customImageRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      customImageRef.current = img;
    };
    img.src = pet.imageDataUrl;
  }, [pet.source, pet.imageDataUrl]);

  const spawnHearts = (x: number, y: number, count = 3) => {
    const colors = ["#fb7185", "#f43f5e", "#f59e0b", "#f472b6"];
    for (let i = 0; i < count; i++) {
      stateRef.current.hearts.push({
        x: x + (Math.random() - 0.5) * 28,
        y: y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 26,
        vy: -42 - Math.random() * 34,
        life: 1,
        size: 7 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }
    if (stateRef.current.hearts.length > 36) {
      stateRef.current.hearts.splice(0, stateRef.current.hearts.length - 36);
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

      // Smooth gaze interpolation
      st.lookX += (st.targetLookX - st.lookX) * Math.min(1, dt * 8);
      st.lookY += (st.targetLookY - st.lookY) * Math.min(1, dt * 8);

      // Decay click bounce & happy glow
      st.bounceOffset += st.bounceVelocity;
      st.bounceVelocity *= 0.82;
      st.bounceOffset *= 0.8;
      st.happyPulse = Math.max(0, st.happyPulse - dt * 1.4);

      const cx = logicalSize / 2;
      const cy = logicalSize * 0.52;

      let scaleX = 1;
      let scaleY = 1;
      let shakeX = 0;
      let shakeY = 0;
      let tilt = st.lookX * 0.045;
      let floatY = 0;

      if (st.phase === "idle" || st.phase === "stealth_pause") {
        const breathe = Math.sin(elapsed * 2.1) * 0.03;
        scaleX = 1 + breathe;
        scaleY = 1 - breathe;
        floatY = Math.sin(elapsed * 2.1) * 2;
      } else if (st.phase === "focus") {
        const tap = Math.sin(elapsed * 6.4) * 0.02;
        scaleX = 1 + tap;
        scaleY = 1 - tap;
        tilt += Math.sin(elapsed * 3.2) * 0.025;
      } else if (st.phase === "warn") {
        const pulse = Math.sin(elapsed * 18) * 0.05;
        scaleX = 1.05 + pulse;
        scaleY = 1.05 - pulse;
        shakeX = Math.sin(elapsed * 46) * 4;
        shakeY = Math.cos(elapsed * 40) * 3;
      } else if (st.phase === "break") {
        const power = 1 + st.escalationLevel * 0.05;
        const bounce = Math.sin(elapsed * 5.2) * 0.045;
        scaleX = power + bounce;
        scaleY = power - bounce;
        tilt += Math.sin(elapsed * 3.4) * 0.045;
      } else if (st.phase === "snooze") {
        const loom = Math.sin(elapsed * 3.2) * 0.025;
        scaleX = 1.06 + loom;
        scaleY = 1.06 - loom;
      }

      const squash = st.bounceOffset;
      scaleX += squash * 0.011;
      scaleY -= squash * 0.011;

      // Ground shadow anchored beneath pet
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
      ctx.beginPath();
      ctx.ellipse(
        cx,
        logicalSize * 0.89,
        logicalSize * 0.29 * scaleX,
        logicalSize * 0.055,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      // Main pet transform
      ctx.save();
      ctx.translate(
        cx + shakeX,
        cy + shakeY + floatY - Math.abs(squash) * 1.2
      );
      ctx.rotate(tilt);
      ctx.scale(scaleX, scaleY);

      const isHappyNow = st.happy || st.happyPulse > 0.15;

      if (st.pet.source === "custom" && customImageRef.current) {
        drawCustomPet(
          ctx,
          customImageRef.current,
          logicalSize * 0.82,
          isHappyNow
        );
      } else {
        drawBuiltinCharacter(
          ctx,
          st.pet.builtinKind ?? "orange-cat",
          logicalSize * 0.34,
          elapsed,
          st.phase,
          st.lookX,
          st.lookY,
          isHappyNow
        );
      }

      if (st.phase === "warn") {
        drawAlertBadge(ctx, logicalSize * 0.3, -logicalSize * 0.3, elapsed);
      } else if (st.phase === "idle") {
        drawIdleSpark(ctx, logicalSize * 0.32, -logicalSize * 0.28, elapsed);
      }
      ctx.restore();

      // Update & draw floating heart particles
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

    // Petting / rubbing detection during takeover unlock
    if (onPetRub) {
      if (lastRubPosRef.current) {
        const dx = e.clientX - lastRubPosRef.current.x;
        const dy = e.clientY - lastRubPosRef.current.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 3) {
          onPetRub(dist);
          stateRef.current.happyPulse = 0.85;
          if (Math.random() < 0.28) {
            spawnHearts(e.clientX - rect.left, e.clientY - rect.top, 1);
          }
        }
      }
      lastRubPosRef.current = { x: e.clientX, y: e.clientY };
    }

    // Smooth drag threshold so normal clicks never trigger window drag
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

function drawCustomPet(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  maxBox: number,
  isHappy: boolean
): void {
  const ratio = Math.min(maxBox / img.width, maxBox / img.height);
  const drawW = img.width * ratio;
  const drawH = img.height * ratio;

  ctx.save();
  if (isHappy) {
    ctx.shadowColor = "rgba(251, 113, 133, 0.45)";
    ctx.shadowBlur = 18;
  } else {
    ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 6;
  }
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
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

function drawIdleSpark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number
): void {
  const drift = (t * 0.45) % 1;
  ctx.save();
  ctx.globalAlpha = Math.sin(drift * Math.PI) * 0.65;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 13px sans-serif";
  ctx.fillText("z", x + drift * 8, y - drift * 18);
  ctx.restore();
}

function drawBuiltinCharacter(
  ctx: CanvasRenderingContext2D,
  kind: BuiltinPetKind,
  r: number,
  t: number,
  phase: PomodoroPhase,
  lookX: number,
  lookY: number,
  happy: boolean
): void {
  const blinking = Math.sin(t * 1.65) > 0.965 && phase !== "break" && !happy;
  const angry = !happy && (phase === "warn" || phase === "snooze" || phase === "break");
  const pawTap = phase === "focus" ? Math.sin(t * 12) * r * 0.08 : 0;

  if (kind === "orange-cat") {
    // Wagging curved tail behind body
    ctx.save();
    ctx.strokeStyle = "#d97706";
    ctx.lineWidth = r * 0.22;
    ctx.lineCap = "round";
    const wag = Math.sin(t * (phase === "focus" ? 5 : 2.6)) * r * 0.25;
    ctx.beginPath();
    ctx.moveTo(r * 0.65, r * 0.55);
    ctx.quadraticCurveTo(r * 1.15, r * 0.25 + wag, r * 0.98, -r * 0.2 + wag);
    ctx.stroke();
    ctx.restore();

    // Cute pear-shaped chubby sitting body
    const bodyGrad = ctx.createRadialGradient(-r * 0.2, -r * 0.1, r * 0.1, 0, r * 0.2, r * 1.15);
    bodyGrad.addColorStop(0, "#fcd34d");
    bodyGrad.addColorStop(1, "#f59e0b");
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = Math.max(2, r * 0.055);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.32, r * 0.86, r * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cream belly patch
    ctx.fillStyle = "#fef3c7";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.45, r * 0.52, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ears (with gentle twitch)
    const earTwitch = Math.sin(t * 3.1) > 0.94 ? 0.12 : 0;
    drawTriangleEar(ctx, -r * 0.48, -r * 0.52, r * 0.42, -0.25 - earTwitch, "#f59e0b", "#fda4af", "#b45309");
    drawTriangleEar(ctx, r * 0.48, -r * 0.52, r * 0.42, 0.25, "#f59e0b", "#fda4af", "#b45309");

    // Round head
    const headGrad = ctx.createRadialGradient(-r * 0.2, -r * 0.35, r * 0.1, 0, -r * 0.15, r * 0.95);
    headGrad.addColorStop(0, "#fde68a");
    headGrad.addColorStop(1, "#f59e0b");
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.18, r * 0.82, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Forehead tabby stripes
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = Math.max(2, r * 0.075);
    ctx.lineCap = "round";
    for (const dx of [-0.2, 0, 0.2]) {
      ctx.beginPath();
      ctx.moveTo(r * dx, -r * 0.82);
      ctx.lineTo(r * dx, -r * 0.62);
      ctx.stroke();
    }

    // Face
    ctx.save();
    ctx.translate(lookX * r * 0.06, -r * 0.18 + lookY * r * 0.05);
    drawExpressiveFace(ctx, r * 0.88, blinking, angry, happy, lookX, lookY, "#451a03", "#fb7185");
    ctx.restore();

    // Little front paws (tap alternately during focus!)
    ctx.fillStyle = "#fef3c7";
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = Math.max(1.8, r * 0.05);
    ctx.beginPath();
    ctx.ellipse(-r * 0.36, r * 0.72 + pawTap, r * 0.22, r * 0.16, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(r * 0.36, r * 0.72 - pawTap, r * 0.22, r * 0.16, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    return;
  }

  if (kind === "chaos-goose") {
    // Wing flap on warn/break
    const flap = phase === "break" || phase === "warn" ? Math.sin(t * 14) * 0.35 : Math.sin(t * 2.5) * 0.06;
    ctx.fillStyle = "#f1f5f9";
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = Math.max(2, r * 0.05);
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * r * 0.68, r * 0.22);
      ctx.rotate(dir * (0.35 + flap));
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.26, r * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Round fluffy goose body + head
    const grad = ctx.createRadialGradient(-r * 0.2, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(1, "#e2e8f0");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, r * 0.15, r * 0.82, r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute feather tuft
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(-r * 0.1, -r * 0.66, r * 0.14, r * 0.22, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eyes
    ctx.save();
    ctx.translate(lookX * r * 0.06, -r * 0.15 + lookY * r * 0.05);
    drawTrackingEyes(ctx, r * 0.9, blinking, angry, happy, lookX, lookY, "#0f172a");
    ctx.restore();

    // Big vibrant orange goose beak
    ctx.fillStyle = "#f97316";
    ctx.strokeStyle = "#c2410c";
    ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.beginPath();
    ctx.ellipse(lookX * r * 0.08, r * 0.16, r * 0.42, r * 0.21, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Orange webbed feet
    ctx.fillStyle = "#fb923c";
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, r * 0.86 + pawTap, r * 0.24, r * 0.12, -0.1, 0, Math.PI * 2);
    ctx.ellipse(r * 0.34, r * 0.86 - pawTap, r * 0.24, r * 0.12, 0.1, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (kind === "pixel-shiba") {
    // Curled Shiba tail
    ctx.save();
    ctx.strokeStyle = "#ea580c";
    ctx.lineWidth = r * 0.22;
    ctx.lineCap = "round";
    const wag = Math.sin(t * 6.5) * r * 0.14;
    ctx.beginPath();
    ctx.arc(r * 0.72, r * 0.36 + wag, r * 0.26, -Math.PI * 0.6, Math.PI * 0.9);
    ctx.stroke();
    ctx.restore();

    // Body
    ctx.fillStyle = "#f97316";
    ctx.strokeStyle = "#9a3412";
    ctx.lineWidth = Math.max(2, r * 0.055);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.34, r * 0.8, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fef3c7";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.45, r * 0.5, r * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pointy Shiba ears
    drawTriangleEar(ctx, -r * 0.5, -r * 0.54, r * 0.4, -0.22, "#ea580c", "#fde68a", "#9a3412");
    drawTriangleEar(ctx, r * 0.5, -r * 0.54, r * 0.4, 0.22, "#ea580c", "#fde68a", "#9a3412");

    // Fluffy wide Shiba head
    ctx.fillStyle = "#fb923c";
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.16, r * 0.86, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cream cheek mask
    ctx.fillStyle = "#fef3c7";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.08, r * 0.72, r * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iconic Shiba dot eyebrows
    ctx.fillStyle = "#fef3c7";
    ctx.beginPath();
    ctx.ellipse(-r * 0.28, -r * 0.42, r * 0.12, r * 0.08, -0.2, 0, Math.PI * 2);
    ctx.ellipse(r * 0.28, -r * 0.42, r * 0.12, r * 0.08, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // Red collar with gold bell
    ctx.strokeStyle = "#dc2626";
    ctx.lineWidth = r * 0.11;
    ctx.beginPath();
    ctx.arc(0, r * 0.28, r * 0.46, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(0, r * 0.74, r * 0.11, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(lookX * r * 0.06, -r * 0.14 + lookY * r * 0.05);
    drawExpressiveFace(ctx, r * 0.88, blinking, angry, happy, lookX, lookY, "#1c1917", "#1c1917");
    ctx.restore();
    return;
  }

  // chill-capybara
  ctx.fillStyle = "#92400e";
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = Math.max(2, r * 0.055);
  ctx.beginPath();
  ctx.ellipse(-r * 0.56, -r * 0.56, r * 0.17, r * 0.22, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(r * 0.56, -r * 0.56, r * 0.17, r * 0.22, 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Loaf-like warm brown capybara body
  const capyGrad = ctx.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.1, 0, r * 0.1, r * 1.1);
  capyGrad.addColorStop(0, "#d97706");
  capyGrad.addColorStop(1, "#92400e");
  ctx.fillStyle = capyGrad;
  ctx.beginPath();
  ctx.roundRect(-r * 0.88, -r * 0.62, r * 1.76, r * 1.48, r * 0.58);
  ctx.fill();
  ctx.stroke();

  // Signature tangerine balancing on head
  const yuzuBob = Math.sin(t * 2.1) * r * 0.03;
  ctx.fillStyle = "#fb923c";
  ctx.strokeStyle = "#c2410c";
  ctx.lineWidth = Math.max(1.8, r * 0.045);
  ctx.beginPath();
  ctx.arc(0, -r * 0.78 + yuzuBob, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#22c55e";
  ctx.beginPath();
  ctx.ellipse(r * 0.13, -r * 1.02 + yuzuBob, r * 0.13, r * 0.06, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Zen eyes
  ctx.strokeStyle = "#292524";
  ctx.lineWidth = Math.max(2.5, r * 0.075);
  ctx.lineCap = "round";
  if (happy) {
    ctx.beginPath();
    ctx.arc(-r * 0.32, -r * 0.08, r * 0.14, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(r * 0.32, -r * 0.08, r * 0.14, Math.PI, 0);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-r * 0.46, -r * 0.08);
    ctx.lineTo(-r * 0.18, -r * 0.08);
    ctx.moveTo(r * 0.18, -r * 0.08);
    ctx.lineTo(r * 0.46, -r * 0.08);
    ctx.stroke();
  }

  // Blush
  ctx.fillStyle = "rgba(251, 113, 133, 0.38)";
  ctx.beginPath();
  ctx.ellipse(-r * 0.54, r * 0.12, r * 0.14, r * 0.08, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.54, r * 0.12, r * 0.14, r * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();

  // Snout
  ctx.fillStyle = "#78350f";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.22, r * 0.26, r * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawTriangleEar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rot: number,
  outer: string,
  inner: string,
  stroke: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = outer;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(2, size * 0.12);
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(-size * 0.6, size * 0.45);
  ctx.lineTo(0, -size * 0.85);
  ctx.lineTo(size * 0.6, size * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.moveTo(-size * 0.32, size * 0.28);
  ctx.lineTo(0, -size * 0.48);
  ctx.lineTo(size * 0.32, size * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTrackingEyes(
  ctx: CanvasRenderingContext2D,
  r: number,
  blinking: boolean,
  angry: boolean,
  happy: boolean,
  lookX: number,
  lookY: number,
  color: string
): void {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2.2, r * 0.075);
  ctx.lineCap = "round";

  if (happy) {
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(dir * r * 0.32, -r * 0.02, r * 0.13, Math.PI * 1.05, -Math.PI * 0.05);
      ctx.stroke();
    }
    return;
  }

  if (blinking) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, -r * 0.04);
    ctx.lineTo(-r * 0.2, -r * 0.04);
    ctx.moveTo(r * 0.2, -r * 0.04);
    ctx.lineTo(r * 0.42, -r * 0.04);
    ctx.stroke();
    return;
  }

  const px = lookX * r * 0.04;
  const py = lookY * r * 0.035;

  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(dir * r * 0.32 + px, -r * 0.04 + py, r * 0.115, 0, Math.PI * 2);
    ctx.fill();

    // Crisp eye specular highlight
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(
      dir * r * 0.32 + px - r * 0.035,
      -r * 0.075 + py,
      r * 0.042,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.fillStyle = color;

    if (angry) {
      ctx.beginPath();
      ctx.moveTo(dir * r * 0.14, -r * 0.19);
      ctx.lineTo(dir * r * 0.48, -r * 0.31);
      ctx.stroke();
    }
  }
}

function drawExpressiveFace(
  ctx: CanvasRenderingContext2D,
  r: number,
  blinking: boolean,
  angry: boolean,
  happy: boolean,
  lookX: number,
  lookY: number,
  eyeColor: string,
  noseColor: string
): void {
  drawTrackingEyes(ctx, r, blinking, angry, happy, lookX, lookY, eyeColor);

  // Soft blush
  ctx.fillStyle = happy ? "rgba(244, 63, 94, 0.5)" : "rgba(251, 113, 133, 0.38)";
  ctx.beginPath();
  ctx.ellipse(-r * 0.54, r * 0.16, r * 0.15, r * 0.09, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.54, r * 0.16, r * 0.15, r * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  // Nose
  ctx.fillStyle = noseColor;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.12, r * 0.1, r * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();

  // Mouth
  ctx.strokeStyle = eyeColor;
  ctx.lineWidth = Math.max(2, r * 0.055);
  ctx.beginPath();
  ctx.arc(-r * 0.1, r * 0.22, r * 0.1, 0, Math.PI);
  ctx.arc(r * 0.1, r * 0.22, r * 0.1, 0, Math.PI);
  ctx.stroke();
}
