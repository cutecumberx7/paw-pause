import type { CharacterDrawContext, CharacterRenderer } from "./types";

/**
 * 暴躁大鹅 (Chaos Goose) layered 256x256 renderer.
 * Signature traits: long expressive neck, red bandana scarf, bright orange beak & webbed feet.
 * Layer order: Tail -> Wings -> Body -> Neck & Red Scarf -> Head & Face -> Beak -> Feet/Props.
 */
export const chaosGooseRenderer: CharacterRenderer = {
  id: "chaos-goose",
  geometry: {
    designSize: 256,
    normalBounds: {
      minX: 34,
      minY: 24,
      maxX: 224,
      maxY: 236,
      width: 190,
      height: 212,
    },
    breakBounds: {
      minX: 10,
      minY: 18,
      maxX: 246,
      maxY: 238,
      width: 236,
      height: 220,
    },
    footAnchor: { x: 128, y: 234 },
    faceCenter: { x: 126, y: 74 },
  },
  draw(params: CharacterDrawContext) {
    if (params.isTakeover) {
      drawGooseTakeover(params);
    } else {
      drawGooseStandard(params);
    }
  },
};

function drawGooseStandard({ ctx, phase, pose }: CharacterDrawContext) {
  const footX = 128;
  const footY = 234;
  const crouch = pose.bodyOffsetY;
  const isSnooze = phase === "snooze";
  const isFocus = phase === "focus";
  const isWarn = phase === "warn";

  ctx.save();
  ctx.translate(footX + pose.trembleX, footY + pose.trembleY);
  ctx.rotate(pose.tiltRad);
  ctx.scale(
    pose.breathScaleX * pose.squashX,
    pose.breathScaleY * pose.squashY
  );
  ctx.translate(-footX, -footY);

  // Subtle shadow
  ctx.fillStyle = "rgba(71, 85, 105, 0.14)";
  ctx.beginPath();
  ctx.ellipse(128, 234, 62, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Feet anchored at bottom
  drawWebbedFoot(ctx, 102, 224, -0.1);
  drawWebbedFoot(ctx, 152, 224, 0.12);

  // 1. Tail feathers
  ctx.save();
  ctx.translate(184, 178 + crouch * 0.4);
  ctx.rotate(pose.tailWag * 0.14);
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(-6, -12);
  ctx.quadraticCurveTo(28, -22, 34, -4);
  ctx.quadraticCurveTo(22, 12, -4, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 2. Back / spread wings
  if (isWarn) {
    // Half-spread alert wings
    drawGooseWing(ctx, 74, 156 + crouch * 0.5, -0.78 - pose.coilFactor * 0.2, 0.92, true);
    drawGooseWing(ctx, 182, 156 + crouch * 0.5, 0.78 + pose.coilFactor * 0.2, 0.92, false);
  } else if (isFocus) {
    // Wing tips tap alternating beat
    drawGooseWing(ctx, 74, 166, -0.25 + pose.leftPawTap * 0.28, 0.85, true);
    drawGooseWing(ctx, 182, 166, 0.25 + pose.rightPawTap * 0.28, 0.85, false);
  } else if (isSnooze) {
    // Left wing akimbo on hip! Right wing folded
    drawGooseWing(ctx, 180, 168, 0.18, 0.82, false);
  } else {
    // Idle relaxed preen sway
    const preen = Math.sin(pose.timeSec * 1.9) * 0.08;
    drawGooseWing(ctx, 76, 168, -0.15 + preen, 0.82, true);
    drawGooseWing(ctx, 180, 168, 0.15 - preen, 0.82, false);
  }

  // 3. Plump white goose body
  const bodyY = 176 + crouch * 0.45;
  const bodyGrad = ctx.createRadialGradient(110, bodyY - 20, 14, 128, bodyY, 72);
  bodyGrad.addColorStop(0, "#ffffff");
  bodyGrad.addColorStop(0.7, "#f8fafc");
  bodyGrad.addColorStop(1, "#e2e8f0");
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.ellipse(128, bodyY, 64, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Snooze akimbo wing drawn IN FRONT of hip for clear silhouette
  if (isSnooze) {
    ctx.save();
    ctx.translate(72, bodyY - 2);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(8, -16);
    ctx.quadraticCurveTo(-30, -4, -18, 16);
    ctx.quadraticCurveTo(-2, 24, 12, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 4. Long expressive neck
  const peckX = isFocus ? pose.leftPawTap * 10 : 0;
  const peckY = isFocus ? Math.abs(pose.leftPawTap) * 14 + 10 : 0;
  const neckTopX = 124 + peckX;
  const neckTopY =
    (isWarn ? 104 + crouch * 0.9 : isFocus ? 86 + peckY : 78) +
    (phase === "idle" ? Math.sin(pose.timeSec * 1.9) * 3 : 0);

  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 36;
  ctx.beginPath();
  ctx.moveTo(128, bodyY - 24);
  ctx.quadraticCurveTo(126, (bodyY - 24 + neckTopY) / 2, neckTopX, neckTopY);
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 28.5;
  ctx.beginPath();
  ctx.moveTo(128, bodyY - 24);
  ctx.quadraticCurveTo(126, (bodyY - 24 + neckTopY) / 2, neckTopX, neckTopY);
  ctx.stroke();
  ctx.restore();

  // Iconic red bandana scarf around base of neck
  drawRedScarf(ctx, 128, bodyY - 26, 1.0);

  // 5. Head, tuft, eyes, beak
  drawGooseHead(ctx, neckTopX, neckTopY, pose, phase, false);

  if (pose.showExclamation) {
    drawGooseExclamation(ctx, neckTopX, neckTopY - 46, pose.timeSec);
  }
  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    drawGooseHearts(ctx, neckTopX, neckTopY - 38, pose.tapElapsedMs / 950);
  }

  ctx.restore();
}

function drawGooseTakeover({ ctx, pose }: CharacterDrawContext) {
  const footX = 128;
  const footY = 236;
  const escalated = pose.escalationLevel > 0;
  const happyTilt = pose.happyAmount * 0.22;
  const wingFlap = Math.sin(pose.timeSec * (escalated ? 9 : 6)) * 0.14;

  ctx.save();
  ctx.translate(footX, footY);
  ctx.scale(
    pose.breathScaleX * pose.squashX,
    pose.breathScaleY * pose.squashY
  );
  ctx.translate(-footX, -footY);

  // 1. Huge spread wings filling both sides!
  drawGooseWing(ctx, 64, 152, -1.15 - wingFlap, 1.32, true);
  drawGooseWing(ctx, 192, 152, 1.15 + wingFlap, 1.32, false);

  // 2. Plump close-up chest
  const bodyGrad = ctx.createRadialGradient(112, 166, 16, 128, 192, 92);
  bodyGrad.addColorStop(0, "#ffffff");
  bodyGrad.addColorStop(1, "#e2e8f0");
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(128, 194, 68, 44, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 3. Stretched long neck thrust forward
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 44;
  ctx.beginPath();
  ctx.moveTo(128, 164);
  ctx.quadraticCurveTo(128, 122, 128, 80);
  ctx.stroke();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 36;
  ctx.beginPath();
  ctx.moveTo(128, 164);
  ctx.quadraticCurveTo(128, 122, 128, 80);
  ctx.stroke();
  ctx.restore();

  // Iconic red scarf prominently across chest
  drawRedScarf(ctx, 128, 154, 1.24);

  // 4. Close-up head (tilts adorably & closes beak when tapped!)
  ctx.save();
  ctx.translate(128, 76);
  ctx.rotate(happyTilt);
  ctx.scale(1.16, 1.16);
  ctx.translate(-128, -76);
  drawGooseHead(ctx, 128, 76, pose, "break", true);
  ctx.restore();

  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    drawGooseHearts(ctx, 128, 28, pose.tapElapsedMs / 950);
  }

  ctx.restore();
}

function drawGooseWing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number,
  scale: number,
  isLeft: boolean
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(isLeft ? -scale : scale, scale);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 3.4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.quadraticCurveTo(36, -34, 54, -22);
  ctx.quadraticCurveTo(46, -4, 52, 4);
  ctx.quadraticCurveTo(36, 14, 42, 22);
  ctx.quadraticCurveTo(18, 28, 0, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawRedScarf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Knot tail fluttering to the right
  ctx.fillStyle = "#dc2626";
  ctx.strokeStyle = "#7f1d1d";
  ctx.lineWidth = 2.8;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(18, -4);
  ctx.lineTo(42, -16);
  ctx.lineTo(36, -2);
  ctx.lineTo(46, 6);
  ctx.lineTo(18, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Triangle bandana bib
  const grad = ctx.createLinearGradient(0, -10, 0, 32);
  grad.addColorStop(0, "#ef4444");
  grad.addColorStop(1, "#b91c1c");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-26, -6);
  ctx.quadraticCurveTo(0, 6, 26, -6);
  ctx.lineTo(0, 32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawGooseHead(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pose: CharacterDrawContext["pose"],
  phase: CharacterDrawContext["phase"],
  isTakeover: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);

  // Cute top feather tuft
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-4, -30);
  ctx.quadraticCurveTo(-12, -46, 2, -40);
  ctx.quadraticCurveTo(10, -48, 10, -30);
  ctx.fill();
  ctx.stroke();

  // Rounded head
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, 36, 32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Rosy cheeks
  ctx.fillStyle = "rgba(251, 113, 133, 0.34)";
  ctx.beginPath();
  ctx.ellipse(-22, 8, 8, 5, 0, 0, Math.PI * 2);
  ctx.ellipse(22, 8, 8, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes (snooze uses unmistakable side-eye glare!)
  const isSideEye = phase === "snooze";
  const pupilShiftX = isSideEye ? -4.5 : pose.lookX * 3.5;
  const pupilShiftY = isSideEye ? 0.5 : pose.lookY * 2.5;

  for (const side of [-1, 1]) {
    const ex = side * 16;
    const ey = -7;
    if (pose.eyeExpression === "happy") {
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 3.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ex, ey + 2, 7.5, Math.PI * 1.1, -Math.PI * 0.1);
      ctx.stroke();
    } else if (pose.blinking) {
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(ex - 7, ey);
      ctx.lineTo(ex + 7, ey);
      ctx.stroke();
    } else {
      // White sclera + dark pupil
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(ex, ey, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.arc(ex + pupilShiftX, ey + pupilShiftY, 4.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex + pupilShiftX - 1.5, ey + pupilShiftY - 1.8, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Angry V-brows in warn, snooze, or un-tapped break
      if (phase === "warn" || phase === "snooze" || isTakeover) {
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 3.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ex - side * 9, ey - 10 + (isSideEye ? 2 : 0));
        ctx.lineTo(ex + side * 8, ey - 14 + (isSideEye ? 4 : 0));
        ctx.stroke();
      }
    }
  }

  // Big bright orange goose beak (open honk on break unless tapped happy!)
  const beakOpen = isTakeover && pose.eyeExpression !== "happy";
  ctx.fillStyle = "#f97316";
  ctx.strokeStyle = "#9a3412";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";

  if (beakOpen) {
    // Open honking beak
    ctx.beginPath();
    ctx.ellipse(0, 8, 22, 11, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.ellipse(0, 12, 16, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fb923c";
    ctx.beginPath();
    ctx.ellipse(0, 16, 19, 8, 0, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Closed beak
    ctx.beginPath();
    ctx.ellipse(0, 11, 22, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-17, 12);
    ctx.quadraticCurveTo(0, 15, 17, 12);
    ctx.stroke();
  }

  ctx.restore();
}

function drawWebbedFoot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = "#fb923c";
  ctx.strokeStyle = "#9a3412";
  ctx.lineWidth = 2.8;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(-5, -14);
  ctx.lineTo(5, -14);
  ctx.lineTo(8, 0);
  ctx.lineTo(20, 9);
  ctx.lineTo(6, 11);
  ctx.lineTo(0, 14);
  ctx.lineTo(-8, 11);
  ctx.lineTo(-20, 9);
  ctx.lineTo(-8, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawGooseExclamation(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeSec: number
) {
  const pulse = 1 + Math.sin(timeSec * 12) * 0.08;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = "#ef4444";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(-2.4, -8, 4.8, 10, 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 6.2, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGooseHearts(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - progress);
  for (const [dx, dy] of [
    [-22, -progress * 24],
    [22, -progress * 30],
  ]) {
    ctx.save();
    ctx.translate(cx + dx, cy + dy);
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.bezierCurveTo(-9, -4, -9, -12, 0, -6);
    ctx.bezierCurveTo(9, -12, 9, -4, 0, 4);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
