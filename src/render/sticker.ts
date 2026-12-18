import type { PomodoroPhase } from "../core/pomodoroEngine";
import type { MotionPose } from "./motion";

export interface StickerRenderParams {
  ctx: CanvasRenderingContext2D;
  image: CanvasImageSource;
  imageWidth: number;
  imageHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  targetLongSide: number;
  footAnchorY: number;
  phase: PomodoroPhase;
  pose: MotionPose;
  isTakeover: boolean;
}

/**
 * Renders an uploaded L1 custom photo sticker anchored by its opaque bottom midpoint.
 * Applies only procedural deformations (breathing, tap squash-rebound, drag tilt,
 * warn crouch/tremble, pounce scale, and floating hearts) without assuming eye/head locations.
 * Snooze uses a slight forward lean plus a fixed gaze symbol above.
 */
export function drawCustomSticker({
  ctx,
  image,
  imageWidth,
  imageHeight,
  canvasWidth,
  canvasHeight,
  targetLongSide,
  footAnchorY,
  phase,
  pose,
  isTakeover,
}: StickerRenderParams): void {
  if (imageWidth <= 0 || imageHeight <= 0) return;

  const longSide = Math.max(imageWidth, imageHeight);
  const scale = targetLongSide / longSide;
  const drawW = imageWidth * scale;
  const drawH = imageHeight * scale;

  const footX = canvasWidth / 2;
  const footY = isTakeover
    ? canvasHeight / 2 + drawH / 2
    : footAnchorY;

  ctx.save();
  ctx.translate(footX + pose.trembleX, footY + pose.trembleY);
  ctx.rotate(pose.tiltRad + (phase === "snooze" ? -0.04 : 0));

  const leanScale = phase === "snooze" ? 1.03 : 1.0;
  ctx.scale(
    pose.breathScaleX * pose.squashX * leanScale,
    pose.breathScaleY * pose.squashY * leanScale
  );

  // Subtle shadow under sticker feet
  if (!isTakeover) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.14)";
    ctx.beginPath();
    ctx.ellipse(0, 2, Math.min(drawW * 0.36, 60), 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    -drawW / 2,
    -drawH + pose.bodyOffsetY * 0.35,
    drawW,
    drawH
  );

  // Warn exclamation badge above sticker
  if (pose.showExclamation) {
    const topY = -drawH - 14;
    ctx.fillStyle = "#ef4444";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, topY, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-2, topY - 7, 4, 8.5, 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, topY + 5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Snooze fixed gaze cue (never assumes photo eye coordinates)
  if (phase === "snooze") {
    const badgeY = -drawH - 10;
    ctx.fillStyle = "rgba(28, 25, 23, 0.84)";
    ctx.beginPath();
    ctx.roundRect(-22, badgeY - 11, 44, 22, 11);
    ctx.fill();
    // Stylized staring eyes symbol inside small pill above sticker
    for (const dx of [-8, 8]) {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(dx, badgeY, 5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1c1917";
      ctx.beginPath();
      ctx.arc(dx, badgeY + 0.5, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Floating tap hearts
  if (pose.tapElapsedMs !== null && pose.tapElapsedMs < 950) {
    const progress = pose.tapElapsedMs / 950;
    ctx.globalAlpha = Math.max(0, 1 - progress);
    for (const [dx, dy] of [
      [-18, -drawH - 6 - progress * 22],
      [16, -drawH - 12 - progress * 26],
    ]) {
      ctx.save();
      ctx.translate(dx, dy);
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.moveTo(0, 3);
      ctx.bezierCurveTo(-8, -3, -8, -11, 0, -5);
      ctx.bezierCurveTo(8, -11, 8, -3, 0, 3);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();
}
