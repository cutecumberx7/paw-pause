import type { CharacterDrawContext, CharacterRenderer } from "./types";

/**
 * 摸鱼橘猫 (Orange Cat) layered 256x256 renderer.
 * Layer order: Tail -> Body -> Ears -> Head & Face -> Front Paws -> Props/FX.
 * Foot anchor at (128, 232), eye centers around (96, 104) and (160, 104).
 */
export const orangeCatRenderer: CharacterRenderer = {
  id: "orange-cat",
  geometry: {
    designSize: 256,
    normalBounds: {
      minX: 36,
      minY: 30,
      maxX: 224,
      maxY: 234,
      width: 188,
      height: 204,
    },
    breakBounds: {
      minX: 14,
      minY: 22,
      maxX: 242,
      maxY: 238,
      width: 228,
      height: 216,
    },
    footAnchor: { x: 128, y: 232 },
    faceCenter: { x: 128, y: 106 },
  },
  draw(params: CharacterDrawContext) {
    if (params.isTakeover) {
      drawOrangeCatTakeover(params);
    } else {
      drawOrangeCatStandard(params);
    }
  },
};

function drawOrangeCatStandard({ ctx, phase, pose }: CharacterDrawContext) {
  const footX = 128;
  const footY = 232;
  const crouch = pose.bodyOffsetY;

  ctx.save();
  // Anchor breath, squash, and drag tilt at foot midpoint
  ctx.translate(footX + pose.trembleX, footY + pose.trembleY);
  ctx.rotate(pose.tiltRad);
  ctx.scale(
    pose.breathScaleX * pose.squashX,
    pose.breathScaleY * pose.squashY
  );
  ctx.translate(-footX, -footY);

  // Subtle ground shadow (excluded from silhouette bounds)
  ctx.save();
  ctx.fillStyle = "rgba(120, 53, 15, 0.14)";
  ctx.beginPath();
  ctx.ellipse(128, 234, 68 + pose.coilFactor * 8, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 1. TAIL (joint-pivoted near lower right hip)
  drawCatTail(ctx, 184, 206 + crouch * 0.35, pose.tailWag, pose.tailFlick, phase === "warn");

  // 2. BODY (chubby pear-shaped tabby body + cream belly + hind feet)
  drawCatBody(ctx, crouch, pose.coilFactor);

  // 3. EARS (joint-pivoted on top of head)
  const headY = 104 + crouch * 0.92;
  const earTwitch =
    phase === "idle" && Math.sin(pose.timeSec * 2.9) > 0.94 ? 0.12 : 0;
  const earAlertRot = pose.earAlert * 0.18;
  drawCatEar(ctx, 74, headY - 40, -0.32 + earAlertRot - earTwitch, 1.0);
  drawCatEar(ctx, 182, headY - 40, 0.32 - earAlertRot, 1.0);

  // 4. HEAD & FACE
  drawCatHead(ctx, 128, headY, 1.0);
  drawCatFace(ctx, 128, headY, pose, false);

  // 5. FRONT PAWS + 6. TOMATO PROP
  if (phase === "idle" || phase === "stealth_pause") {
    // Holding tomato comfortably against belly
    drawTomato(ctx, 128, 174 + crouch * 0.4, 21);
    drawSittingPaw(ctx, 98, 178 + crouch * 0.4, -0.25);
    drawSittingPaw(ctx, 158, 178 + crouch * 0.4, 0.25);
  } else if (phase === "focus") {
    // Tomato rests neatly by the cat's left foot; front paws alternate tap clearly!
    drawTomato(ctx, 56, 218, 15);
    const leftLift = pose.leftPawTap * 11;
    const rightLift = pose.rightPawTap * 11;
    drawTappingPaw(
      ctx,
      96,
      202 - leftLift,
      -0.14 - pose.leftPawTap * 0.16,
      pose.leftPawTap < -0.5
    );
    drawTappingPaw(
      ctx,
      160,
      202 - rightLift,
      0.14 - pose.rightPawTap * 0.16,
      pose.rightPawTap < -0.5
    );
  } else if (phase === "warn") {
    // Tomato rests aside; paws tucked tightly under chin in crouched pounce stance
    drawTomato(ctx, 54, 220, 14);
    drawSittingPaw(ctx, 99, 186 + crouch * 0.55, 0.2);
    drawSittingPaw(ctx, 157, 186 + crouch * 0.55, -0.2);
  } else {
    // Snooze glare: tomato rests aside, paws planted firmly forward, zero tapping
    drawTomato(ctx, 54, 220, 14);
    drawTappingPaw(ctx, 96, 212, -0.06, false);
    drawTappingPaw(ctx, 160, 212, 0.06, false);
  }

  // Exclamation mark above head during warn buildup
  if (pose.showExclamation) {
    drawExclamationBadge(ctx, 128, headY - 76, pose.timeSec, pose.coilFactor);
  }

  // Floating hearts on tap
  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    drawTapHearts(ctx, 128, headY - 52, pose.tapElapsedMs / 950);
  }

  ctx.restore();
}

function drawOrangeCatTakeover({ ctx, pose }: CharacterDrawContext) {
  const footX = 128;
  const footY = 236;
  const escalated = pose.escalationLevel > 0;
  const pawPush = escalated ? 1.09 : 1.0;
  const pawBob = Math.sin(pose.timeSec * 2.8) * 3.2;

  ctx.save();
  ctx.translate(footX, footY);
  ctx.scale(
    pose.breathScaleX * pose.squashX,
    pose.breathScaleY * pose.squashY
  );
  ctx.translate(-footX, -footY);

  // 1. TAIL peeking gently behind right side
  drawCatTail(ctx, 202, 208, pose.tailWag * 0.6, 0, false);

  // 2. BROAD FLUFFY CHEST & LOWER BODY (close-up proportion)
  ctx.save();
  const bodyGrad = ctx.createRadialGradient(112, 160, 16, 128, 190, 108);
  bodyGrad.addColorStop(0, "#fde68a");
  bodyGrad.addColorStop(0.55, "#f59e0b");
  bodyGrad.addColorStop(1, "#d97706");
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(128, 190, 84, 52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Fluffy cream chest fur
  ctx.fillStyle = "#fffbeb";
  ctx.beginPath();
  ctx.ellipse(128, 194, 50, 38, 0, 0, Math.PI * 2);
  ctx.fill();

  // Side tabby stripes on shoulders
  ctx.strokeStyle = "#b45309";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(128 + side * 56, 174);
    ctx.lineTo(128 + side * 74, 180);
    ctx.moveTo(128 + side * 58, 194);
    ctx.lineTo(128 + side * 76, 198);
    ctx.stroke();
  }
  ctx.restore();

  // 3. EARS (slightly larger in close-up)
  const headY = 98;
  drawCatEar(ctx, 72, headY - 44, -0.26, 1.08);
  drawCatEar(ctx, 184, headY - 44, 0.26, 1.08);

  // 4. HEAD & CLOSE-UP WIDE EYES (or happy squint on tap)
  drawCatHead(ctx, 128, headY, 1.06);
  drawCatFace(ctx, 128, headY, pose, true);

  // 5. BIG OUTSTRETCHED FRONT PAWS WITH PINK TOE BEANS!
  // Positioned forward on both sides of the face, pushed even closer on escalation.
  const leftPawX = escalated ? 52 : 48;
  const rightPawX = escalated ? 204 : 208;
  const pawY = escalated ? 152 + pawBob : 160 + pawBob;
  drawOutstretchedPaw(ctx, leftPawX, pawY, -0.18, pawPush, true);
  drawOutstretchedPaw(ctx, rightPawX, pawY, 0.18, pawPush, false);

  // Floating hearts when user taps/pets during break
  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    drawTapHearts(ctx, 128, 34, pose.tapElapsedMs / 950);
  }

  ctx.restore();
}

function drawCatTail(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  wag: number,
  flick: number,
  tucked: boolean
) {
  ctx.save();
  ctx.translate(baseX, baseY);
  const angle = tucked ? 0.35 + wag * 0.15 : wag * 0.36;
  ctx.rotate(angle);

  const tipLift = tucked ? -12 : -46 - flick * 18;
  const tipX = tucked ? 24 : 32 + flick * 8;
  const ctrlX = tucked ? 22 : 36;
  const ctrlY = tucked ? -2 : -6;

  // Outline stroke
  ctx.lineCap = "round";
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipLift);
  ctx.stroke();

  // Inner orange fill
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipLift);
  ctx.stroke();

  // Cream tail tip
  ctx.fillStyle = "#fffbeb";
  ctx.beginPath();
  ctx.arc(tipX, tipLift, 7.2, 0, Math.PI * 2);
  ctx.fill();

  // Tabby ring stripes strictly inside the tail silhouette
  if (!tucked) {
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(15, -6);
    ctx.lineTo(22, -16);
    ctx.moveTo(23, -22);
    ctx.lineTo(31, -28);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCatBody(
  ctx: CanvasRenderingContext2D,
  crouch: number,
  coilFactor: number
) {
  ctx.save();
  const bodyCenterY = 176 + crouch * 0.45;
  const bodyRx = 68 + coilFactor * 6;
  const bodyRy = 55 - coilFactor * 4;

  // Chubby pear torso
  const bodyGrad = ctx.createRadialGradient(
    112,
    bodyCenterY - 22,
    12,
    128,
    bodyCenterY + 6,
    82
  );
  bodyGrad.addColorStop(0, "#fde68a");
  bodyGrad.addColorStop(0.55, "#f59e0b");
  bodyGrad.addColorStop(1, "#d97706");

  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.ellipse(128, bodyCenterY, bodyRx, bodyRy, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Soft cream belly patch
  ctx.fillStyle = "#fffbeb";
  ctx.beginPath();
  ctx.ellipse(128, bodyCenterY + 11, 41, 35 - coilFactor * 2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Side tabby stripes
  ctx.strokeStyle = "#b45309";
  ctx.lineWidth = 4.2;
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(128 + side * 46, bodyCenterY - 12);
    ctx.lineTo(128 + side * 62, bodyCenterY - 6);
    ctx.moveTo(128 + side * 49, bodyCenterY + 6);
    ctx.lineTo(128 + side * 65, bodyCenterY + 11);
    ctx.stroke();
  }

  // Grounded hind feet anchored at y = 232
  ctx.fillStyle = "#fef3c7";
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 3.2;
  for (const side of [-1, 1]) {
    const fx = 128 + side * 34;
    ctx.beginPath();
    ctx.ellipse(fx, 224, 21, 11, side * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Tiny toe creases
    ctx.beginPath();
    ctx.moveTo(fx - 5, 220);
    ctx.lineTo(fx - 5, 231);
    ctx.moveTo(fx + 5, 220);
    ctx.lineTo(fx + 5, 231);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCatEar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rotation: number,
  scale: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);

  ctx.fillStyle = "#f59e0b";
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 3.8;
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(-22, 16);
  ctx.quadraticCurveTo(-4, -34, 0, -34);
  ctx.quadraticCurveTo(4, -34, 22, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Warm pink inner ear
  ctx.fillStyle = "#fda4af";
  ctx.beginPath();
  ctx.moveTo(-12, 10);
  ctx.quadraticCurveTo(0, -21, 12, 10);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawCatHead(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const headGrad = ctx.createRadialGradient(-18, -22, 10, 0, 0, 76);
  headGrad.addColorStop(0, "#fef08a");
  headGrad.addColorStop(0.5, "#fbbf24");
  headGrad.addColorStop(1, "#ea580c");

  ctx.fillStyle = headGrad;
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, 68, 56, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream muzzle/cheek highlight
  ctx.fillStyle = "rgba(255, 251, 235, 0.85)";
  ctx.beginPath();
  ctx.ellipse(0, 22, 34, 21, 0, 0, Math.PI * 2);
  ctx.fill();

  // Signature 3 forehead tabby stripes
  ctx.strokeStyle = "#9a3412";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  for (const [dx, topY, botY] of [
    [-16, -49, -31],
    [0, -52, -29],
    [16, -49, -31],
  ]) {
    ctx.beginPath();
    ctx.moveTo(dx, topY);
    ctx.lineTo(dx * 0.85, botY);
    ctx.stroke();
  }

  // Cheek tabby marks
  ctx.lineWidth = 3.6;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 44, -2);
    ctx.lineTo(side * 61, -6);
    ctx.moveTo(side * 46, 10);
    ctx.lineTo(side * 62, 12);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCatFace(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pose: CharacterDrawContext["pose"],
  isTakeover: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);

  const eyeOffsetX = 32; // eyes at (96, 104) & (160, 104) when head at (128, 104)
  const eyeY = 0;
  const lookPx = pose.lookX * 4.5;
  const lookPy = pose.lookY * 3.5;

  // Soft rosy cheeks
  ctx.fillStyle =
    pose.eyeExpression === "happy"
      ? "rgba(244, 63, 94, 0.42)"
      : "rgba(251, 113, 133, 0.34)";
  ctx.beginPath();
  ctx.ellipse(-42, 14, 13, 7.5, 0, 0, Math.PI * 2);
  ctx.ellipse(42, 14, 13, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // EYES
  for (const side of [-1, 1]) {
    const ex = side * eyeOffsetX;
    if (pose.eyeExpression === "happy") {
      // Adorable happy squint arcs ^ ^
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ex, eyeY + 4, 12, Math.PI * 1.12, -Math.PI * 0.12);
      ctx.stroke();
    } else if (pose.blinking) {
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 4.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ex - 11, eyeY + 1);
      ctx.quadraticCurveTo(ex, eyeY + 5, ex + 11, eyeY + 1);
      ctx.stroke();
    } else {
      const eyeR =
        pose.eyeExpression === "wide" ? (isTakeover ? 14.5 : 13) : 11.5;
      // Warm amber iris rim
      ctx.fillStyle = "#d97706";
      ctx.beginPath();
      ctx.arc(ex + lookPx * 0.35, eyeY + lookPy * 0.35, eyeR, 0, Math.PI * 2);
      ctx.fill();

      // Deep espresso pupil
      ctx.fillStyle = "#291407";
      ctx.beginPath();
      ctx.arc(
        ex + lookPx,
        eyeY + lookPy,
        pose.eyeExpression === "glare" ? eyeR * 0.68 : eyeR * 0.8,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // Primary + secondary white specular highlights (makes eyes look alive!)
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(
        ex + lookPx - eyeR * 0.32,
        eyeY + lookPy - eyeR * 0.32,
        eyeR * 0.3,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.beginPath();
      ctx.arc(
        ex + lookPx + eyeR * 0.25,
        eyeY + lookPy + eyeR * 0.26,
        eyeR * 0.14,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // Eye outline
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(ex + lookPx * 0.35, eyeY + lookPy * 0.35, eyeR, 0, Math.PI * 2);
      ctx.stroke();

      // Snooze GLARE: clip upper lid strictly inside eye circle using matching head gradient!
      // Eyes stay unmistakably WIDE OPEN staring at the user with zero rectangle seam.
      if (pose.eyeExpression === "glare") {
        ctx.save();
        ctx.beginPath();
        ctx.arc(
          ex + lookPx * 0.35,
          eyeY + lookPy * 0.35,
          eyeR + 1.5,
          0,
          Math.PI * 2
        );
        ctx.clip();

        const lidGrad = ctx.createRadialGradient(-18, -22, 10, 0, 0, 76);
        lidGrad.addColorStop(0, "#fef08a");
        lidGrad.addColorStop(0.5, "#fbbf24");
        lidGrad.addColorStop(1, "#ea580c");
        ctx.fillStyle = lidGrad;
        ctx.beginPath();
        ctx.moveTo(ex - eyeR - 4, eyeY - eyeR - 4);
        ctx.lineTo(ex + eyeR + 4, eyeY - eyeR - 4);
        ctx.lineTo(ex + eyeR + 4, eyeY - 3 - side * 3.8);
        ctx.lineTo(ex - eyeR - 4, eyeY - 3 + side * 3.8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Crisp dark lowered brow line
        ctx.strokeStyle = "#451a03";
        ctx.lineWidth = 4.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ex - eyeR - 2, eyeY - 3 + side * 3.8);
        ctx.lineTo(ex + eyeR + 2, eyeY - 3 - side * 3.8);
        ctx.stroke();
      }
    }
  }

  // Cute pink triangle nose
  ctx.fillStyle = "#fb7185";
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(-6, 11);
  ctx.lineTo(6, 11);
  ctx.lineTo(0, 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Mouth (:3 cat mouth; tighter flat frown in glare)
  ctx.strokeStyle = "#451a03";
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  if (pose.eyeExpression === "glare") {
    ctx.beginPath();
    ctx.moveTo(-10, 26);
    ctx.quadraticCurveTo(0, 22, 10, 26);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, 18);
    ctx.lineTo(0, 22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-8, 22, 8, 0.12 * Math.PI, 0.92 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(8, 22, 8, 0.08 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();
  }

  // Whiskers
  ctx.strokeStyle = "rgba(124, 45, 18, 0.55)";
  ctx.lineWidth = 2;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 34, 16);
    ctx.lineTo(side * 66, 12);
    ctx.moveTo(side * 35, 23);
    ctx.lineTo(side * 65, 26);
    ctx.stroke();
  }

  ctx.restore();
}

function drawSittingPaw(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = "#fffbeb";
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 17, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Cute toe lines
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-5, 3);
  ctx.lineTo(-5, 11);
  ctx.moveTo(4, 3);
  ctx.lineTo(4, 11);
  ctx.stroke();
  ctx.restore();
}

function drawTappingPaw(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number,
  isDownTap: boolean
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  if (isDownTap) {
    // Subtle desk tap ripple cue when paw strikes down
    ctx.strokeStyle = "rgba(245, 158, 11, 0.55)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 14, 21, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Orange foreleg stub behind paw
  ctx.fillStyle = "#f59e0b";
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.ellipse(0, -8, 13, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream front paw
  ctx.fillStyle = "#fffbeb";
  ctx.beginPath();
  ctx.ellipse(0, 2, 18, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Small pink bean hint underneath
  ctx.fillStyle = "#fda4af";
  ctx.beginPath();
  ctx.ellipse(0, 6, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawOutstretchedPaw(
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
  ctx.scale(scale, scale);

  // Fluffy striped forearm extending from body
  ctx.fillStyle = "#f59e0b";
  ctx.strokeStyle = "#7c2d12";
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.ellipse(isLeft ? 10 : -10, 30, 24, 34, isLeft ? -0.25 : 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Big open paw palm
  const pawGrad = ctx.createRadialGradient(-4, -8, 4, 0, 0, 36);
  pawGrad.addColorStop(0, "#fffbeb");
  pawGrad.addColorStop(1, "#fde68a");
  ctx.fillStyle = pawGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 31, 35, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 4 adorable pink toe beans!
  const beans = [
    [-16, -13, 7.2, 8.8, -0.22],
    [-5.5, -20, 7.2, 9.2, -0.06],
    [6.5, -20, 7.2, 9.2, 0.08],
    [16.5, -12, 7.0, 8.6, 0.24],
  ];
  ctx.fillStyle = "#f472b6";
  ctx.strokeStyle = "#9d174d";
  ctx.lineWidth = 2;
  for (const [bx, by, rx, ry, r] of beans) {
    ctx.beginPath();
    ctx.ellipse(bx, by, rx, ry, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Big heart-shaped pink center pad
  ctx.fillStyle = "#fb7185";
  ctx.beginPath();
  ctx.moveTo(0, -4);
  ctx.bezierCurveTo(-16, -6, -20, 12, 0, 18);
  ctx.bezierCurveTo(20, 12, 16, -6, 0, -4);
  ctx.fill();
  ctx.stroke();

  // Soft glossy highlight on pad
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  ctx.beginPath();
  ctx.ellipse(-5, 3, 5, 3, -0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawTomato(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number
) {
  ctx.save();
  ctx.translate(x, y);

  const grad = ctx.createRadialGradient(
    -radius * 0.3,
    -radius * 0.3,
    radius * 0.12,
    0,
    0,
    radius * 1.05
  );
  grad.addColorStop(0, "#fca5a5");
  grad.addColorStop(0.35, "#ef4444");
  grad.addColorStop(1, "#b91c1c");

  ctx.fillStyle = grad;
  ctx.strokeStyle = "#7f1d1d";
  ctx.lineWidth = Math.max(2, radius * 0.13);
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 1.08, radius * 0.94, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glossy shine
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.beginPath();
  ctx.ellipse(
    -radius * 0.35,
    -radius * 0.28,
    radius * 0.24,
    radius * 0.13,
    -0.5,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Green calyx leaves
  ctx.fillStyle = "#16a34a";
  ctx.strokeStyle = "#14532d";
  ctx.lineWidth = Math.max(1.5, radius * 0.09);
  ctx.beginPath();
  ctx.moveTo(0, -radius * 1.08);
  ctx.lineTo(-radius * 0.45, -radius * 0.65);
  ctx.lineTo(-radius * 0.12, -radius * 0.72);
  ctx.lineTo(0, -radius * 0.48);
  ctx.lineTo(radius * 0.12, -radius * 0.72);
  ctx.lineTo(radius * 0.45, -radius * 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawExclamationBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeSec: number,
  coilFactor: number
) {
  const pulse = 1 + Math.sin(timeSec * 12) * 0.08 + coilFactor * 0.15;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);

  ctx.fillStyle = "#ef4444";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(-2.6, -9, 5.2, 11, 2.5);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 6.8, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawTapHearts(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number
) {
  const alpha = Math.max(0, 1 - progress);
  const offsets = [
    [-26, -progress * 26, 0.9],
    [22, -progress * 32 - 4, 1.05],
    [0, -progress * 22 - 12, 0.75],
  ];
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const [dx, dy, s] of offsets) {
    ctx.save();
    ctx.translate(cx + dx, cy + dy);
    ctx.scale(s, s);
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.bezierCurveTo(-10, -4, -10, -14, 0, -7);
    ctx.bezierCurveTo(10, -14, 10, -4, 0, 4);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
