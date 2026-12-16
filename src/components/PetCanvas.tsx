import { useEffect, useRef } from "react";
import type { BuiltinPetKind, PetProfile } from "../core/petLibrary";
import type { PomodoroPhase } from "../core/pomodoroEngine";

interface PetCanvasProps {
  pet: PetProfile;
  phase: PomodoroPhase;
  escalationLevel: number;
  size: number;
  onPetClick?: () => void;
}

/**
 * 60FPS HTML5 Canvas pet renderer.
 * All animation coordinates & spring physics live inside refs + requestAnimationFrame
 * so React never re-renders per frame (keeps CPU/RAM minimal).
 */
export function PetCanvas({
  pet,
  phase,
  escalationLevel,
  size,
  onPetClick,
}: PetCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const customImageRef = useRef<HTMLImageElement | null>(null);
  const stateRef = useRef({
    pet,
    phase,
    escalationLevel,
    size,
    bounceVelocity: 0,
    bounceOffset: 0,
  });

  stateRef.current.pet = pet;
  stateRef.current.phase = phase;
  stateRef.current.escalationLevel = escalationLevel;
  stateRef.current.size = size;

  // Load custom uploaded image into ref whenever it changes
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const startTime = performance.now();

    const render = (now: number) => {
      const elapsed = (now - startTime) / 1000;
      const {
        pet: currentPet,
        phase: currentPhase,
        escalationLevel: esc,
        size: logicalSize,
      } = stateRef.current;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetPx = Math.round(logicalSize * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, logicalSize, logicalSize);

      // Spring bounce decay on user click
      stateRef.current.bounceOffset += stateRef.current.bounceVelocity;
      stateRef.current.bounceVelocity *= 0.84;
      stateRef.current.bounceOffset *= 0.82;

      const cx = logicalSize / 2;
      const cy = logicalSize / 2;

      // Procedural animation parameters by Pomodoro phase
      let scaleX = 1;
      let scaleY = 1;
      let shakeX = 0;
      let shakeY = 0;
      let tilt = 0;

      if (currentPhase === "idle" || currentPhase === "stealth_pause") {
        const breathe = Math.sin(elapsed * 2.2) * 0.035;
        scaleX = 1 + breathe;
        scaleY = 1 - breathe;
      } else if (currentPhase === "focus") {
        // Gentle focused bobbing
        const bob = Math.sin(elapsed * 4.2) * 0.025;
        scaleX = 1 + bob;
        scaleY = 1 - bob;
        tilt = Math.sin(elapsed * 2.1) * 0.03;
      } else if (currentPhase === "warn") {
        // Buildup tremble!
        const pulse = Math.sin(elapsed * 18) * 0.045;
        scaleX = 1.04 + pulse;
        scaleY = 1.04 - pulse;
        shakeX = Math.sin(elapsed * 45) * 3.5;
        shakeY = Math.cos(elapsed * 38) * 2.5;
      } else if (currentPhase === "break") {
        // Giant takeover lively bounce
        const power = 1 + esc * 0.08;
        const bounce = Math.sin(elapsed * 6.5) * 0.055;
        scaleX = power + bounce;
        scaleY = power - bounce;
        tilt = Math.sin(elapsed * 4.5) * 0.06;
      } else if (currentPhase === "snooze") {
        // Death-stare looming slightly larger
        const pulse = Math.sin(elapsed * 3.2) * 0.02;
        scaleX = 1.06 + pulse;
        scaleY = 1.06 - pulse;
      }

      const clickSquash = stateRef.current.bounceOffset;
      scaleX += clickSquash * 0.012;
      scaleY -= clickSquash * 0.012;

      // Soft ground shadow
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
      ctx.beginPath();
      ctx.ellipse(
        cx,
        logicalSize * 0.86,
        logicalSize * 0.28 * scaleX,
        logicalSize * 0.065,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      ctx.translate(cx + shakeX, cy + shakeY - Math.abs(clickSquash) * 1.4);
      ctx.rotate(tilt);
      ctx.scale(scaleX, scaleY);

      if (currentPet.source === "custom" && customImageRef.current) {
        drawCustomPetImage(ctx, customImageRef.current, logicalSize * 0.78);
      } else {
        drawBuiltinPet(
          ctx,
          currentPet.builtinKind ?? "orange-cat",
          logicalSize * 0.36,
          elapsed,
          currentPhase
        );
      }

      // Phase badge indicator (e.g., warning exclamation mark)
      if (currentPhase === "warn") {
        drawWarningBubble(ctx, logicalSize * 0.28, -logicalSize * 0.28, elapsed);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleClick = () => {
    stateRef.current.bounceVelocity = 12;
    onPetClick?.();
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        cursor: "pointer",
        display: "block",
      }}
      aria-label={`桌宠 ${pet.name}`}
    />
  );
}

function drawCustomPetImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  maxBox: number
): void {
  const ratio = Math.min(maxBox / img.width, maxBox / img.height);
  const drawW = img.width * ratio;
  const drawH = img.height * ratio;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
}

function drawWarningBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number
): void {
  const pop = 1 + Math.sin(t * 14) * 0.12;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.fillStyle = "#ef4444";
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 18px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("!", 0, 1);
  ctx.restore();
}

function drawBuiltinPet(
  ctx: CanvasRenderingContext2D,
  kind: BuiltinPetKind,
  r: number,
  t: number,
  phase: PomodoroPhase
): void {
  const blinking = Math.sin(t * 1.7) > 0.96 && phase !== "break";
  const angry = phase === "warn" || phase === "snooze" || phase === "break";

  if (kind === "orange-cat") {
    // Ears
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(-r * 0.78, -r * 0.32);
    ctx.lineTo(-r * 0.48, -r * 1.05);
    ctx.lineTo(-r * 0.12, -r * 0.68);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(r * 0.78, -r * 0.32);
    ctx.lineTo(r * 0.48, -r * 1.05);
    ctx.lineTo(r * 0.12, -r * 0.68);
    ctx.closePath();
    ctx.fill();

    // Inner pink ears
    ctx.fillStyle = "#fda4af";
    ctx.beginPath();
    ctx.moveTo(-r * 0.64, -r * 0.42);
    ctx.lineTo(-r * 0.47, -r * 0.86);
    ctx.lineTo(-r * 0.25, -r * 0.64);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(r * 0.64, -r * 0.42);
    ctx.lineTo(r * 0.47, -r * 0.86);
    ctx.lineTo(r * 0.25, -r * 0.64);
    ctx.closePath();
    ctx.fill();

    // Chubby round body/head
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.95, r * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();

    // Forehead stripes
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.lineCap = "round";
    for (const dx of [-0.22, 0, 0.22]) {
      ctx.beginPath();
      ctx.moveTo(r * dx, -r * 0.72);
      ctx.lineTo(r * dx, -r * 0.5);
      ctx.stroke();
    }

    drawCuteFace(ctx, r, blinking, angry, "#78350f", "#fb7185");
    return;
  }

  if (kind === "chaos-goose") {
    // White goose head & round body
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.12, r * 0.88, r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute tuft
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.ellipse(-r * 0.08, -r * 0.72, r * 0.18, r * 0.24, -0.3, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    drawEyes(ctx, r, blinking, angry, "#0f172a");

    // Big orange beak
    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.2, r * 0.42, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#c2410c";
    ctx.lineWidth = Math.max(1.5, r * 0.04);
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, r * 0.2);
    ctx.lineTo(r * 0.34, r * 0.2);
    ctx.stroke();
    return;
  }

  if (kind === "pixel-shiba") {
    // Shiba ears
    ctx.fillStyle = "#ea580c";
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, -r * 0.35);
    ctx.lineTo(-r * 0.55, -r * 1.0);
    ctx.lineTo(-r * 0.18, -r * 0.68);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(r * 0.75, -r * 0.35);
    ctx.lineTo(r * 0.55, -r * 1.0);
    ctx.lineTo(r * 0.18, -r * 0.68);
    ctx.closePath();
    ctx.fill();

    // Head
    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.94, r * 0.84, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cream cheeks & snout mask
    ctx.fillStyle = "#fef3c7";
    ctx.beginPath();
    ctx.ellipse(0, r * 0.28, r * 0.74, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iconic white eyebrows
    ctx.fillStyle = "#fef3c7";
    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.3, r * 0.14, r * 0.09, -0.2, 0, Math.PI * 2);
    ctx.ellipse(r * 0.32, -r * 0.3, r * 0.14, r * 0.09, 0.2, 0, Math.PI * 2);
    ctx.fill();

    drawCuteFace(ctx, r, blinking, angry, "#1c1917", "#1c1917");
    return;
  }

  // chill-capybara
  ctx.fillStyle = "#a16207";
  ctx.beginPath();
  ctx.ellipse(-r * 0.58, -r * 0.62, r * 0.18, r * 0.22, -0.4, 0, Math.PI * 2);
  ctx.ellipse(r * 0.58, -r * 0.62, r * 0.18, r * 0.22, 0.4, 0, Math.PI * 2);
  ctx.fill();

  // Capybara rectangular-round head
  ctx.fillStyle = "#b45309";
  ctx.beginPath();
  ctx.roundRect(-r * 0.92, -r * 0.72, r * 1.84, r * 1.48, r * 0.55);
  ctx.fill();

  // Little orange yuzu fruit on head
  ctx.fillStyle = "#fb923c";
  ctx.beginPath();
  ctx.arc(0, -r * 0.86, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#22c55e";
  ctx.beginPath();
  ctx.ellipse(r * 0.12, -r * 1.1, r * 0.12, r * 0.06, -0.4, 0, Math.PI * 2);
  ctx.fill();

  // Zen half-closed eyes (unless giant takeover)
  ctx.strokeStyle = "#292524";
  ctx.lineWidth = Math.max(2.5, r * 0.07);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-r * 0.46, -r * 0.06);
  ctx.lineTo(-r * 0.18, -r * 0.06);
  ctx.moveTo(r * 0.18, -r * 0.06);
  ctx.lineTo(r * 0.46, -r * 0.06);
  ctx.stroke();

  // Snout
  ctx.fillStyle = "#78350f";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.25, r * 0.24, r * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawEyes(
  ctx: CanvasRenderingContext2D,
  r: number,
  blinking: boolean,
  angry: boolean,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.lineCap = "round";

  if (blinking) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, -r * 0.08);
    ctx.lineTo(-r * 0.2, -r * 0.08);
    ctx.moveTo(r * 0.2, -r * 0.08);
    ctx.lineTo(r * 0.42, -r * 0.08);
    ctx.stroke();
    return;
  }

  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(dir * r * 0.32, -r * 0.08, r * 0.11, 0, Math.PI * 2);
    ctx.fill();

    // Eye highlight
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(
      dir * r * 0.32 - r * 0.03,
      -r * 0.11,
      r * 0.04,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.fillStyle = color;

    if (angry) {
      ctx.beginPath();
      ctx.moveTo(dir * r * 0.16, -r * 0.22);
      ctx.lineTo(dir * r * 0.46, -r * 0.32);
      ctx.stroke();
    }
  }
}

function drawCuteFace(
  ctx: CanvasRenderingContext2D,
  r: number,
  blinking: boolean,
  angry: boolean,
  eyeColor: string,
  noseColor: string
): void {
  drawEyes(ctx, r, blinking, angry, eyeColor);

  // Blush cheeks
  ctx.fillStyle = "rgba(251, 113, 133, 0.4)";
  ctx.beginPath();
  ctx.ellipse(-r * 0.54, r * 0.14, r * 0.15, r * 0.09, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.54, r * 0.14, r * 0.15, r * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  // Nose
  ctx.fillStyle = noseColor;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.1, r * 0.1, r * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();

  // ":3" mouth
  ctx.strokeStyle = eyeColor;
  ctx.lineWidth = Math.max(2, r * 0.055);
  ctx.beginPath();
  ctx.arc(-r * 0.1, r * 0.21, r * 0.1, 0, Math.PI);
  ctx.arc(r * 0.1, r * 0.21, r * 0.1, 0, Math.PI);
  ctx.stroke();
}
