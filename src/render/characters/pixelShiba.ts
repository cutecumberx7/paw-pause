import type { CharacterDrawContext, CharacterRenderer } from "./types";

/**
 * 像素柴犬 (Pixel Shiba) rendered on a true 32x32 integer pixel grid (no smoothing).
 * Uses discrete pose frames:
 * - idle: 2-frame wagging curled tail & ear twitch
 * - focus: 2-frame alternating left/right front paw taps
 * - warn: lowered haunches, frozen tail, pixel exclamation
 * - break: raised front paws, pink tongue out, happy pixel eyes on tap
 * - snooze: closed mouth, tilted side-glare eyes
 */
export const pixelShibaRenderer: CharacterRenderer = {
  id: "pixel-shiba",
  geometry: {
    designSize: 32,
    normalBounds: {
      minX: 4,
      minY: 3,
      maxX: 28,
      maxY: 29,
      width: 24,
      height: 26,
    },
    breakBounds: {
      minX: 4,
      minY: 4,
      maxX: 28,
      maxY: 29,
      width: 24,
      height: 25,
    },
    footAnchor: { x: 16, y: 29 },
    faceCenter: { x: 16, y: 12 },
    pixelated: true,
  },
  draw(params: CharacterDrawContext) {
    drawPixelShiba(params);
  },
};

const PAL = {
  out: "#431407", // dark espresso outline
  fur: "#ea580c", // Shiba orange
  furLt: "#fb923c", // lighter highlight fur
  cream: "#fef3c7", // cheek mask, belly, eyebrow dots
  earIn: "#fda4af", // inner ear pink
  scarf: "#6b9080", // sage green bandana
  scarfDk: "#4a6b5d", // scarf shadow
  eye: "#1c1917",
  white: "#ffffff",
  blush: "#fb7185",
  tongue: "#f472b6",
  red: "#ef4444",
};

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawPixelShiba({ ctx, phase, pose, isTakeover }: CharacterDrawContext) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;

  // Discrete 2-frame counters (integer pixel steps!)
  const frame2 = Math.floor(pose.timeSec * 3.2) % 2;
  const focusFrame = Math.floor(pose.timeSec * 5.2) % 2;
  const earTwitch = phase === "idle" && Math.floor(pose.timeSec * 1.4) % 5 === 0 ? 1 : 0;
  const crouchY = phase === "warn" ? 2 : 0;
  const trembleX =
    phase === "warn" && Math.abs(pose.trembleX) > 1.2
      ? Math.sign(pose.trembleX)
      : 0;
  const headShiftX = phase === "snooze" ? 1 : 0;
  const tapBounceY = pose.happyAmount > 0.5 ? -1 : 0;

  ctx.translate(trembleX, tapBounceY);

  // 1. CURLED PIXEL TAIL (behind right hip; 2-frame wag in idle/focus, frozen in warn/snooze)
  const tailY =
    20 +
    crouchY +
    (phase === "idle" || phase === "focus" ? (frame2 === 0 ? 0 : -1) : 0);
  px(ctx, 23, tailY, 4, 4, PAL.out);
  px(ctx, 24, tailY + 1, 2, 2, PAL.fur);
  px(ctx, 25, tailY - 1, 3, 3, PAL.out);
  px(ctx, 26, tailY, 1, 1, PAL.cream);

  // 2. BODY (lowered haunches in warn; broader chest in takeover)
  const bodyTop = 18 + crouchY;
  const bodyH = 10 - crouchY;
  px(ctx, 8, bodyTop, 16, bodyH, PAL.out);
  px(ctx, 9, bodyTop + 1, 14, bodyH - 2, PAL.fur);
  // Cream belly
  px(ctx, 12, bodyTop + 2, 8, Math.max(3, bodyH - 3), PAL.cream);

  // Iconic green bandana scarf across chest!
  px(ctx, 9, bodyTop, 14, 3, PAL.out);
  px(ctx, 10, bodyTop + 1, 12, 2, PAL.scarf);
  px(ctx, 12, bodyTop + 3, 8, 2, PAL.scarf);
  px(ctx, 14, bodyTop + 5, 4, 1, PAL.scarfDk);
  // Little scarf knot on right
  px(ctx, 22, bodyTop + 1, 2, 2, PAL.scarfDk);

  // Grounded hind paws
  px(ctx, 8, 27, 5, 2, PAL.out);
  px(ctx, 9, 27, 3, 1, PAL.cream);
  px(ctx, 19, 27, 5, 2, PAL.out);
  px(ctx, 20, 27, 3, 1, PAL.cream);

  // 3. POINTY SHIBA EARS (discrete ear twitch in idle)
  const headTop = 7 + crouchY;
  // Left ear
  px(ctx, 7 + headShiftX, headTop - 3, 4, 4, PAL.out);
  px(ctx, 8 + headShiftX, headTop - 2, 2, 3, PAL.fur);
  px(ctx, 9 + headShiftX, headTop - 1, 1, 2, PAL.earIn);
  // Right ear (twitches 1px in idle)
  px(ctx, 21 + headShiftX, headTop - 3 + earTwitch, 4, 4 - earTwitch, PAL.out);
  px(ctx, 22 + headShiftX, headTop - 2 + earTwitch, 2, 3 - earTwitch, PAL.fur);
  px(ctx, 22 + headShiftX, headTop - 1 + earTwitch, 1, 2 - earTwitch, PAL.earIn);

  // 4. HEAD & SHIBA MASK
  const hx = 6 + headShiftX;
  px(ctx, hx, headTop, 20, 12, PAL.out);
  px(ctx, hx + 1, headTop + 1, 18, 10, PAL.furLt);
  px(ctx, hx + 2, headTop + 1, 16, 3, PAL.fur);
  // Cream cheeks & lower face mask
  px(ctx, hx + 2, headTop + 6, 16, 5, PAL.cream);
  px(ctx, hx + 5, headTop + 5, 10, 2, PAL.cream);

  // Iconic Shiba cream dot eyebrows!
  px(ctx, hx + 5, headTop + 2, 2, 1, PAL.cream);
  px(ctx, hx + 13, headTop + 2, 2, 1, PAL.cream);

  // Blush pixels
  px(ctx, hx + 2, headTop + 7, 2, 1, PAL.blush);
  px(ctx, hx + 16, headTop + 7, 2, 1, PAL.blush);

  // 5. EYES (strictly pixel-crisp per state!)
  const ey = headTop + 4;
  if (pose.eyeExpression === "happy") {
    // ^ ^ pixel smiling eyes
    px(ctx, hx + 4, ey + 1, 1, 1, PAL.eye);
    px(ctx, hx + 5, ey, 2, 1, PAL.eye);
    px(ctx, hx + 7, ey + 1, 1, 1, PAL.eye);

    px(ctx, hx + 12, ey + 1, 1, 1, PAL.eye);
    px(ctx, hx + 13, ey, 2, 1, PAL.eye);
    px(ctx, hx + 15, ey + 1, 1, 1, PAL.eye);
  } else if (pose.blinking) {
    px(ctx, hx + 4, ey + 1, 3, 1, PAL.eye);
    px(ctx, hx + 13, ey + 1, 3, 1, PAL.eye);
  } else if (phase === "snooze") {
    // Side-looking open glare eyes (white sclera on right, dark pupil shifted left + flat brow)
    px(ctx, hx + 4, ey, 3, 2, PAL.white);
    px(ctx, hx + 4, ey + 1, 2, 1, PAL.eye);
    px(ctx, hx + 4, ey, 3, 1, PAL.out);

    px(ctx, hx + 13, ey, 3, 2, PAL.white);
    px(ctx, hx + 13, ey + 1, 2, 1, PAL.eye);
    px(ctx, hx + 13, ey, 3, 1, PAL.out);
  } else {
    // Bright pixel eyes with 1px white sparkle
    px(ctx, hx + 5, ey, 2, 2, PAL.eye);
    px(ctx, hx + 5, ey, 1, 1, PAL.white);

    px(ctx, hx + 13, ey, 2, 2, PAL.eye);
    px(ctx, hx + 13, ey, 1, 1, PAL.white);
  }

  // Nose & Mouth
  px(ctx, hx + 9, headTop + 6, 2, 1, PAL.eye);
  if (isTakeover) {
    // Happy open mouth with pink tongue sticking out!
    px(ctx, hx + 7, headTop + 8, 6, 1, PAL.eye);
    px(ctx, hx + 8, headTop + 9, 4, 2, PAL.tongue);
  } else if (phase === "snooze") {
    // Firmly closed flat mouth
    px(ctx, hx + 8, headTop + 8, 4, 1, PAL.eye);
  } else {
    // Cute Shiba smile
    px(ctx, hx + 8, headTop + 8, 4, 1, PAL.eye);
    px(ctx, hx + 7, headTop + 7, 1, 1, PAL.eye);
    px(ctx, hx + 12, headTop + 7, 1, 1, PAL.eye);
  }

  // 6. FRONT PAWS
  if (isTakeover) {
    // Both front paws raised eagerly on either side!
    const bob = frame2 === 0 ? 0 : 1;
    px(ctx, 4, 15 + bob, 4, 5, PAL.out);
    px(ctx, 5, 16 + bob, 2, 3, PAL.cream);
    px(ctx, 5, 17 + bob, 2, 1, PAL.earIn);

    px(ctx, 24, 15 + (1 - bob), 4, 5, PAL.out);
    px(ctx, 25, 16 + (1 - bob), 2, 3, PAL.cream);
    px(ctx, 25, 17 + (1 - bob), 2, 1, PAL.earIn);
  } else if (phase === "focus") {
    // Discrete 2-frame alternating left/right front paw taps!
    const leftY = focusFrame === 0 ? 22 : 25;
    const rightY = focusFrame === 0 ? 25 : 22;
    px(ctx, 10, leftY, 4, 3, PAL.out);
    px(ctx, 11, leftY + 1, 2, 1, PAL.cream);

    px(ctx, 18, rightY, 4, 3, PAL.out);
    px(ctx, 19, rightY + 1, 2, 1, PAL.cream);
  } else {
    // Resting neatly at front
    px(ctx, 10, 24, 4, 3, PAL.out);
    px(ctx, 11, 25, 2, 1, PAL.cream);
    px(ctx, 18, 24, 4, 3, PAL.out);
    px(ctx, 19, 25, 2, 1, PAL.cream);
  }

  // Pixel exclamation mark during warn
  if (pose.showExclamation) {
    px(ctx, 15, 2, 2, 3, PAL.red);
    px(ctx, 15, 6, 2, 1, PAL.red);
  }

  // Pixel heart on tap
  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    const lift = Math.floor((pose.tapElapsedMs / 950) * 3);
    px(ctx, 14, 3 - lift, 1, 1, PAL.blush);
    px(ctx, 17, 3 - lift, 1, 1, PAL.blush);
    px(ctx, 14, 4 - lift, 4, 1, PAL.blush);
    px(ctx, 15, 5 - lift, 2, 1, PAL.blush);
  }

  ctx.restore();
}
