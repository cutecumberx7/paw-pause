import type { CharacterDrawContext, CharacterRenderer } from "./types";

/**
 * 佛系水豚 (Chill Capybara) layered 256x256 renderer.
 * Signature traits: blunt loaf snout, warm cinnamon brown fur, orange tangerine with green leaf balanced on head.
 */
export const chillCapybaraRenderer: CharacterRenderer = {
  id: "chill-capybara",
  geometry: {
    designSize: 256,
    normalBounds: {
      minX: 30,
      minY: 22,
      maxX: 226,
      maxY: 234,
      width: 196,
      height: 212,
    },
    breakBounds: {
      minX: 16,
      minY: 4,
      maxX: 240,
      maxY: 240,
      width: 224,
      height: 236,
    },
    footAnchor: { x: 128, y: 232 },
    faceCenter: { x: 112, y: 116 },
  },
  draw(params: CharacterDrawContext) {
    if (params.isTakeover) {
      drawCapybaraTakeover(params);
    } else {
      drawCapybaraStandard(params);
    }
  },
};

function drawCapybaraStandard({ ctx, phase, pose }: CharacterDrawContext) {
  const footX = 128;
  const footY = 232;
  const crouch = pose.bodyOffsetY;
  const isFocus = phase === "focus";
  const isWarn = phase === "warn";
  const isSnooze = phase === "snooze";

  // Slow rhythmic nod during focus
  const headNod = isFocus ? Math.sin(pose.timeSec * 3.1) * 5.5 : 0;

  ctx.save();
  ctx.translate(footX + pose.trembleX, footY + pose.trembleY);
  ctx.rotate(pose.tiltRad);
  ctx.scale(
    pose.breathScaleX * pose.squashX,
    pose.breathScaleY * pose.squashY
  );
  ctx.translate(-footX, -footY);

  // Soft shadow
  ctx.fillStyle = "rgba(69, 26, 3, 0.14)";
  ctx.beginPath();
  ctx.ellipse(128, 232, 82, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // 1. Loaf body (sinks lower during warn)
  const bodyY = 176 + crouch * 0.55;
  const bodyGrad = ctx.createRadialGradient(110, bodyY - 24, 16, 128, bodyY + 10, 98);
  bodyGrad.addColorStop(0, "#d99b66");
  bodyGrad.addColorStop(0.55, "#b97a45");
  bodyGrad.addColorStop(1, "#8d5524");
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.roundRect(42, bodyY - 46, 174, 96, 46);
  ctx.fill();
  ctx.stroke();

  // Haunch fold line
  ctx.strokeStyle = "#5c2d0c";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(176, bodyY + 16, 26, -Math.PI * 0.65, Math.PI * 0.15);
  ctx.stroke();

  // Back foot tucked neatly
  ctx.fillStyle = "#8d5524";
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.ellipse(174, 224, 22, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 2. Small round ears
  const headY = 114 + crouch * 0.95 + headNod;
  drawCapyEar(ctx, 78, headY - 42, -0.35);
  drawCapyEar(ctx, 166, headY - 40, 0.35);

  // 3. Capybara blunt loaf head
  const headGrad = ctx.createRadialGradient(104, headY - 18, 12, 122, headY + 4, 78);
  headGrad.addColorStop(0, "#e2ab79");
  headGrad.addColorStop(0.6, "#c28550");
  headGrad.addColorStop(1, "#9a6030");
  ctx.fillStyle = headGrad;
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.roundRect(54, headY - 46, 136, 94, 42);
  ctx.fill();
  ctx.stroke();

  // Soft blush
  ctx.fillStyle = "rgba(244, 114, 182, 0.32)";
  ctx.beginPath();
  ctx.ellipse(78, headY + 14, 13, 7.5, 0, 0, Math.PI * 2);
  ctx.ellipse(164, headY + 14, 13, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Blunt snout patch
  ctx.fillStyle = "#8d5524";
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.roundRect(96, headY - 2, 52, 40, 18);
  ctx.fill();
  ctx.stroke();

  // Nostrils & chill Y-mouth
  ctx.fillStyle = "#3b1506";
  ctx.beginPath();
  ctx.ellipse(110, headY + 10, 4.2, 2.8, -0.2, 0, Math.PI * 2);
  ctx.ellipse(134, headY + 10, 4.2, 2.8, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3b1506";
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(122, headY + 16);
  ctx.lineTo(122, headY + 25);
  ctx.moveTo(122, headY + 25);
  ctx.quadraticCurveTo(114, headY + 30, 108, headY + 27);
  ctx.moveTo(122, headY + 25);
  ctx.quadraticCurveTo(130, headY + 30, 136, headY + 27);
  ctx.stroke();

  // 4. Eyes (zen calm in idle/focus, half-open judging stare in snooze!)
  drawCapyEyes(ctx, 122, headY - 12, pose, phase, false);

  // 5. Front paws (gentle alternating pat during focus)
  const leftPat = isFocus ? pose.leftPawTap * 6.5 : 0;
  const rightPat = isFocus ? pose.rightPawTap * 6.5 : 0;
  drawCapyPaw(ctx, 84, 218 - leftPat);
  drawCapyPaw(ctx, 134, 218 - rightPat);

  // 6. Signature tangerine balanced on head:
  // - idle/focus: gentle sway
  // - warn: lags half a beat behind body crouch (hovers slightly higher!)
  // - snooze: completely frozen & still!
  const yuzuSwayX = isSnooze ? 0 : Math.sin(pose.timeSec * 1.8) * 3;
  const yuzuLagY = isWarn
    ? -11 - pose.coilFactor * 7
    : isSnooze
      ? 0
      : Math.sin(pose.timeSec * 1.8 + 0.6) * 2.2;
  drawTangerine(ctx, 122 + yuzuSwayX, headY - 62 + yuzuLagY, 21, isSnooze ? 0 : yuzuSwayX * 0.03);

  if (pose.showExclamation) {
    drawCapyExclamation(ctx, 178, headY - 58, pose.timeSec);
  }
  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    drawCapyHearts(ctx, 122, headY - 82, pose.tapElapsedMs / 950);
  }

  ctx.restore();
}

function drawCapybaraTakeover({ ctx, pose }: CharacterDrawContext) {
  const footX = 128;
  const footY = 236;
  const escalated = pose.escalationLevel > 0;
  // Playful tangerine bounce up and down on head within safe bounds
  const bouncePhase = (pose.timeSec * (escalated ? 2.4 : 1.8)) % 1;
  const yuzuBounce = Math.abs(Math.sin(bouncePhase * Math.PI)) * 10;

  ctx.save();
  ctx.translate(footX, footY);
  ctx.scale(
    pose.breathScaleX * pose.squashX,
    pose.breathScaleY * pose.squashY
  );
  ctx.translate(-footX, -footY);

  // Broad warm loaf shoulders
  const bodyGrad = ctx.createRadialGradient(110, 172, 16, 128, 198, 108);
  bodyGrad.addColorStop(0, "#d99b66");
  bodyGrad.addColorStop(1, "#8d5524");
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(128, 198, 92, 42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Ears
  drawCapyEar(ctx, 64, 84, -0.4);
  drawCapyEar(ctx, 192, 84, 0.4);

  // Big close-up head thrusting snout forward toward user
  const headGrad = ctx.createRadialGradient(110, 100, 18, 128, 124, 96);
  headGrad.addColorStop(0, "#e2ab79");
  headGrad.addColorStop(0.6, "#c28550");
  headGrad.addColorStop(1, "#9a6030");
  ctx.fillStyle = headGrad;
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(38, 72, 180, 134, 58);
  ctx.fill();
  ctx.stroke();

  // Rosy cheeks
  ctx.fillStyle = "rgba(244, 114, 182, 0.36)";
  ctx.beginPath();
  ctx.ellipse(68, 146, 18, 10, 0, 0, Math.PI * 2);
  ctx.ellipse(188, 146, 18, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes (happy curved closed eyes on tap, calm wide zen eyes otherwise)
  drawCapyEyes(ctx, 128, 118, pose, "break", true);

  // Big boopable blunt snout pushed forward!
  const snoutScale = escalated ? 1.09 : 1.0;
  ctx.save();
  ctx.translate(128, 158);
  ctx.scale(snoutScale, snoutScale);
  ctx.fillStyle = "#8d5524";
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.roundRect(-42, -26, 84, 58, 24);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#3b1506";
  ctx.beginPath();
  ctx.ellipse(-16, -6, 7.5, 5, -0.2, 0, Math.PI * 2);
  ctx.ellipse(16, -6, 7.5, 5, 0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#3b1506";
  ctx.lineWidth = 3.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(0, 16);
  ctx.moveTo(0, 16);
  ctx.quadraticCurveTo(-12, 24, -22, 18);
  ctx.moveTo(0, 16);
  ctx.quadraticCurveTo(12, 24, 22, 18);
  ctx.stroke();
  ctx.restore();

  // Front paws resting at bottom corners
  drawCapyPaw(ctx, 64, 222);
  drawCapyPaw(ctx, 192, 222);

  // Bouncing tangerine on top of head!
  drawTangerine(ctx, 128, 52 - yuzuBounce, 24, Math.sin(pose.timeSec * 3.5) * 0.08);

  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    drawCapyHearts(ctx, 128, 24, pose.tapElapsedMs / 950);
  }

  ctx.restore();
}

function drawCapyEar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = "#8d5524";
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 14, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#6c3d15";
  ctx.beginPath();
  ctx.ellipse(0, 2, 7, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCapyEyes(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pose: CharacterDrawContext["pose"],
  phase: CharacterDrawContext["phase"],
  isTakeover: boolean
) {
  const spread = isTakeover ? 46 : 36;
  ctx.strokeStyle = "#3b1506";
  ctx.lineCap = "round";

  for (const side of [-1, 1]) {
    const ex = cx + side * spread;
    if (pose.eyeExpression === "happy") {
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(ex, cy + 3, 10, Math.PI * 1.12, -Math.PI * 0.12);
      ctx.stroke();
    } else if (phase === "snooze") {
      // Half-opened deadpan judging eyes (flat upper lid + visible dark pupil underneath!)
      ctx.fillStyle = "#fffbeb";
      ctx.strokeStyle = "#3b1506";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(ex, cy, 9.5, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#291407";
      ctx.beginPath();
      ctx.arc(ex, cy + 3.5, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(ex - 11, cy);
      ctx.lineTo(ex + 11, cy);
      ctx.stroke();
    } else if (isTakeover || phase === "warn") {
      // Curious open dark bead eyes
      ctx.fillStyle = "#291407";
      ctx.beginPath();
      ctx.arc(ex, cy, isTakeover ? 9.5 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex - 2.5, cy - 2.5, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Classic serene capybara horizontal relaxed eyes
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(ex - 10, cy);
      ctx.quadraticCurveTo(ex, cy + (pose.blinking ? 3 : 1.5), ex + 10, cy);
      ctx.stroke();
    }
  }
}

function drawCapyPaw(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#8d5524";
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 18, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-6, -2);
  ctx.lineTo(-6, 8);
  ctx.moveTo(4, -2);
  ctx.lineTo(4, 8);
  ctx.stroke();
  ctx.restore();
}

function drawTangerine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rot: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  const grad = ctx.createRadialGradient(-radius * 0.3, -radius * 0.3, 3, 0, 0, radius);
  grad.addColorStop(0, "#fde047");
  grad.addColorStop(0.4, "#fb923c");
  grad.addColorStop(1, "#ea580c");
  ctx.fillStyle = grad;
  ctx.strokeStyle = "#9a3412";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 1.08, radius * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glossy highlight
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.beginPath();
  ctx.ellipse(-radius * 0.34, -radius * 0.25, radius * 0.24, radius * 0.14, -0.4, 0, Math.PI * 2);
  ctx.fill();

  // Stem + green leaf
  ctx.strokeStyle = "#365314";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.88);
  ctx.lineTo(2, -radius * 1.2);
  ctx.stroke();

  ctx.fillStyle = "#22c55e";
  ctx.strokeStyle = "#166534";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(radius * 0.48, -radius * 1.12, radius * 0.44, radius * 0.22, -0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawCapyExclamation(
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

function drawCapyHearts(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - progress);
  for (const [dx, dy] of [
    [-20, -progress * 22],
    [20, -progress * 26],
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
