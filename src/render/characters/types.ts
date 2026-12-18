import type { PomodoroPhase } from "../../core/pomodoroEngine";
import type { MotionPose } from "../motion";

export interface DesignBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface CharacterGeometry {
  /** Logical design canvas size (256x256 for vector pets, 32x32 for pixel-shiba). */
  designSize: number;
  /** Visible character silhouette bounds in design space (excluding shadows/FX/text). */
  normalBounds: DesignBounds;
  /** Visible character silhouette bounds in close-up break pose. */
  breakBounds: DesignBounds;
  /** Foot anchor point in design space (pivot for breathing & floor alignment). */
  footAnchor: { x: number; y: number };
  /** Face center in design space for expressions & hit feedback. */
  faceCenter: { x: number; y: number };
  /** Whether integer pixel-grid scaling without smoothing should be used (pixel-shiba). */
  pixelated?: boolean;
}

export interface CharacterDrawContext {
  ctx: CanvasRenderingContext2D;
  phase: PomodoroPhase;
  pose: MotionPose;
  /** True when rendering in full-screen break takeover close-up. */
  isTakeover: boolean;
}

export interface CharacterRenderer {
  readonly id: string;
  readonly geometry: CharacterGeometry;
  draw(params: CharacterDrawContext): void;
}
