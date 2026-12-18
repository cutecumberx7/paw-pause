import type { BuiltinPetKind, PetProfile } from "../core/petLibrary";
import type { PomodoroPhase } from "../core/pomodoroEngine";
import { getCharacterRenderer } from "./characters";
import type { DesignBounds } from "./characters/types";
import { evaluateMotionPose, type MotionPose } from "./motion";
import { drawCustomSticker } from "./sticker";

export interface TakeoverLayout {
  scale: number;
  renderedWidth: number;
  renderedHeight: number;
  centerX: number;
  centerY: number;
  topMargin: number;
  bottomMargin: number;
  compactBar: boolean;
  suppressOvershoot: boolean;
}

/**
 * Computes Section 2.2 takeover composition in logical pixels.
 * Guarantees visible silhouette long side targets 76% of workspace short side
 * (70%-80% steady state) without exceeding safe margins.
 */
export function computeTakeoverLayout(
  workspaceWidth: number,
  workspaceHeight: number,
  bounds: { width: number; height: number },
  pixelated = false
): TakeoverLayout {
  const W = Math.max(320, workspaceWidth);
  const H = Math.max(320, workspaceHeight);
  const compactBar = H < 540 || W < 640;
  const topMargin = compactBar ? 44 : 56;
  const bottomMargin = compactBar ? 78 : 96;
  const availW = Math.max(120, W - 48);
  const availH = Math.max(120, H - topMargin - bottomMargin);

  const w = Math.max(1, bounds.width);
  const h = Math.max(1, bounds.height);
  const targetLongSide = 0.76 * Math.min(W, H);

  let scale = Math.min(
    targetLongSide / Math.max(w, h),
    availW / w,
    availH / h
  );

  if (pixelated) {
    // Integer pixel grid size closest to target without exceeding safe area
    const maxSafeInt = Math.max(1, Math.floor(Math.min(availW / w, availH / h)));
    const targetInt = Math.max(1, Math.round(scale));
    scale = Math.min(targetInt, maxSafeInt);
  }

  const renderedWidth = w * scale;
  const renderedHeight = h * scale;
  const suppressOvershoot =
    renderedWidth * 1.03 > availW || renderedHeight * 1.03 > availH;

  return {
    scale,
    renderedWidth,
    renderedHeight,
    centerX: W / 2,
    centerY: topMargin + availH / 2,
    topMargin,
    bottomMargin,
    compactBar,
    suppressOvershoot,
  };
}

/**
 * Computes Section 2.2.4 dock visible long side (140px default, 196px in snooze),
 * scaled by user petScale (0.75..1.35) and capped to leave 40px for the dock pill.
 */
export function computeDockLongSide(
  phase: PomodoroPhase,
  petScale: number,
  availableWidth: number,
  availableHeight: number
): number {
  const base = phase === "snooze" ? 196 : 140;
  const desired = base * Math.max(0.75, Math.min(1.35, petScale));
  const cap = Math.max(72, Math.min(availableWidth - 12, availableHeight - 40));
  return Math.round(Math.min(desired, cap));
}

export interface StickerImageEntry {
  cacheKey: string;
  image: HTMLImageElement;
  width: number;
  height: number;
  loaded: boolean;
  failed: boolean;
}

class BoundedStickerCache {
  private readonly maxEntries = 24;
  private readonly map = new Map<string, StickerImageEntry>();

  public get(
    cacheKey: string,
    src: string,
    onLoaded: () => void
  ): StickerImageEntry {
    const existing = this.map.get(cacheKey);
    if (existing) {
      // Refresh LRU order
      this.map.delete(cacheKey);
      this.map.set(cacheKey, existing);
      return existing;
    }

    const img = new Image();
    const entry: StickerImageEntry = {
      cacheKey,
      image: img,
      width: 0,
      height: 0,
      loaded: false,
      failed: false,
    };

    img.onload = () => {
      entry.width = img.naturalWidth || img.width;
      entry.height = img.naturalHeight || img.height;
      entry.loaded = true;
      onLoaded();
    };
    img.onerror = () => {
      entry.failed = true;
      onLoaded();
    };
    img.src = src;

    this.map.set(cacheKey, entry);
    this.evictIfNeeded();
    return entry;
  }

  public evict(cacheKeyPrefix: string): void {
    for (const key of Array.from(this.map.keys())) {
      if (key.startsWith(cacheKeyPrefix)) {
        this.map.delete(key);
      }
    }
  }

  private evictIfNeeded(): void {
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.map.delete(oldestKey);
    }
  }
}

export const stickerImageCache = new BoundedStickerCache();

export interface StageCanvasTask {
  id: number;
  getTargetFps: () => number;
  isActive: () => boolean;
  render: (nowMs: number) => void;
  lastRenderedAt: number;
  dirty: boolean;
}

/**
 * Shared single-RAF animation scheduler per visible window (Section 3).
 * Stops ticking completely when hidden or when no active canvases are mounted.
 */
class SharedAnimationScheduler {
  private nextId = 1;
  private tasks = new Map<number, StageCanvasTask>();
  private rafId: number | null = null;
  private globallyPaused = false;
  private visibilityBound = false;

  public register(
    getTargetFps: () => number,
    isActive: () => boolean,
    render: (nowMs: number) => void
  ): { id: number; markDirty: () => void; unregister: () => void } {
    this.bindVisibilityListener();
    const id = this.nextId++;
    const task: StageCanvasTask = {
      id,
      getTargetFps,
      isActive,
      render,
      lastRenderedAt: -Infinity,
      dirty: true,
    };
    this.tasks.set(id, task);
    this.ensureLoop();
    return {
      id,
      markDirty: () => {
        task.dirty = true;
        this.ensureLoop();
      },
      unregister: () => {
        this.tasks.delete(id);
        if (this.tasks.size === 0) {
          this.stopLoop();
        }
      },
    };
  }

  public setGloballyPaused(paused: boolean): void {
    this.globallyPaused = paused;
    if (paused) {
      this.stopLoop();
    } else {
      for (const task of this.tasks.values()) {
        task.dirty = true;
      }
      this.ensureLoop();
    }
  }

  public renderTaskNow(id: number): void {
    const task = this.tasks.get(id);
    if (!task) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    task.dirty = false;
    task.lastRenderedAt = now;
    task.render(now);
  }

  private bindVisibilityListener(): void {
    if (this.visibilityBound || typeof document === "undefined") return;
    this.visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stopLoop();
      } else if (!this.globallyPaused && this.tasks.size > 0) {
        for (const task of this.tasks.values()) {
          task.dirty = true;
        }
        this.ensureLoop();
      }
    });
  }

  private ensureLoop(): void {
    if (this.globallyPaused) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (this.rafId !== null || this.tasks.size === 0) return;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (nowMs: number): void => {
    this.rafId = null;
    if (this.globallyPaused || (typeof document !== "undefined" && document.hidden)) {
      return;
    }

    let anyActive = false;
    for (const task of this.tasks.values()) {
      if (!task.isActive()) continue;
      anyActive = true;
      const fps = Math.max(1, task.getTargetFps());
      const minInterval = 1000 / fps;
      if (task.dirty || nowMs - task.lastRenderedAt >= minInterval - 1) {
        task.dirty = false;
        task.lastRenderedAt = nowMs;
        task.render(nowMs);
      }
    }

    if (anyActive && this.tasks.size > 0) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };
}

export const stageScheduler = new SharedAnimationScheduler();

export interface StageRenderOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  pet: PetProfile;
  phase: PomodoroPhase;
  phaseElapsedMs: number;
  remainingMs: number;
  timeMs: number;
  escalationLevel: number;
  dragVelocityX: number;
  lastTapAtMs: number | null;
  entranceStartedAtMs: number | null;
  mode: "dock" | "studio" | "takeover";
  targetLongSide?: number;
  takeoverOrigin?: { x: number; y: number } | null;
  onImageReady?: () => void;
}

export function determineTargetFps(
  mode: "dock" | "studio" | "takeover",
  phase: PomodoroPhase,
  isInteracting: boolean,
  isEntering: boolean
): number {
  if (isInteracting || isEntering || phase === "warn" || mode === "takeover") {
    return 60;
  }
  if (mode === "studio") {
    return phase === "focus" ? 30 : 15;
  }
  if (phase === "focus") {
    return 30;
  }
  return 15;
}

/**
 * Draws either a built-in layered character or a custom L1 sticker on a single unified path.
 */
export function renderPetStageFrame(options: StageRenderOptions): {
  pose: MotionPose;
  layout?: TakeoverLayout;
} {
  const {
    ctx,
    width,
    height,
    dpr,
    pet,
    phase,
    mode,
    timeMs,
    onImageReady,
  } = options;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const isTakeover = mode === "takeover";

  if (pet.source === "custom" && pet.imageDataUrl) {
    const cacheKey = `${pet.id}:${pet.imageRevision ?? 1}:${pet.imageDataUrl.slice(0, 48)}`;
    const entry = stickerImageCache.get(
      cacheKey,
      pet.imageDataUrl,
      onImageReady ?? (() => {})
    );

    const imgW = entry.loaded && entry.width > 0 ? entry.width : 200;
    const imgH = entry.loaded && entry.height > 0 ? entry.height : 200;
    const layout = isTakeover
      ? computeTakeoverLayout(width, height, { width: imgW, height: imgH }, false)
      : undefined;

    const pose = evaluateMotionPose({
      phase,
      phaseElapsedMs: options.phaseElapsedMs,
      remainingMs: options.remainingMs,
      timeMs,
      escalationLevel: options.escalationLevel,
      dragVelocityX: options.dragVelocityX,
      lastTapAtMs: options.lastTapAtMs,
      entranceStartedAtMs: options.entranceStartedAtMs,
      suppressOvershoot: layout?.suppressOvershoot,
    });

    if (entry.loaded && !entry.failed) {
      if (isTakeover && layout) {
        const startX = options.takeoverOrigin?.x ?? width * 0.84;
        const startY = options.takeoverOrigin?.y ?? height * 0.84;
        const drawCenterX =
          startX + (layout.centerX - startX) * pose.entranceProgress;
        const drawCenterY =
          startY + (layout.centerY - startY) * pose.entranceProgress;
        const scaledLongSide =
          Math.max(layout.renderedWidth, layout.renderedHeight) *
          pose.entranceScale;

        ctx.save();
        ctx.translate(drawCenterX - width / 2, drawCenterY - height / 2);
        drawCustomSticker({
          ctx,
          image: entry.image,
          imageWidth: imgW,
          imageHeight: imgH,
          canvasWidth: width,
          canvasHeight: height,
          targetLongSide: scaledLongSide,
          footAnchorY: height - 10,
          phase,
          pose,
          isTakeover: true,
        });
        ctx.restore();
      } else {
        const longSide =
          options.targetLongSide ?? Math.round(Math.min(width, height) * 0.78);
        drawCustomSticker({
          ctx,
          image: entry.image,
          imageWidth: imgW,
          imageHeight: imgH,
          canvasWidth: width,
          canvasHeight: height,
          targetLongSide: longSide,
          footAnchorY: height - 10,
          phase,
          pose,
          isTakeover: false,
        });
      }
    }

    ctx.restore();
    return { pose, layout };
  }

  // Built-in layered character path (same renderer for dock, studio, and takeover!)
  const renderer = getCharacterRenderer(pet.builtinKind as BuiltinPetKind);
  const geom = renderer.geometry;
  const bounds: DesignBounds = isTakeover
    ? geom.breakBounds
    : geom.normalBounds;

  const layout = isTakeover
    ? computeTakeoverLayout(width, height, bounds, Boolean(geom.pixelated))
    : undefined;

  const pose = evaluateMotionPose({
    phase,
    phaseElapsedMs: options.phaseElapsedMs,
    remainingMs: options.remainingMs,
    timeMs,
    escalationLevel: options.escalationLevel,
    dragVelocityX: options.dragVelocityX,
    lastTapAtMs: options.lastTapAtMs,
    entranceStartedAtMs: options.entranceStartedAtMs,
    suppressOvershoot: layout?.suppressOvershoot,
  });

  if (geom.pixelated) {
    ctx.imageSmoothingEnabled = false;
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
  }

  if (isTakeover && layout) {
    const boundsCenterX = (bounds.minX + bounds.maxX) / 2;
    const boundsCenterY = (bounds.minY + bounds.maxY) / 2;
    const startX = options.takeoverOrigin?.x ?? width * 0.85;
    const startY = options.takeoverOrigin?.y ?? height * 0.82;
    const drawCenterX =
      startX + (layout.centerX - startX) * pose.entranceProgress;
    const drawCenterY =
      startY + (layout.centerY - startY) * pose.entranceProgress;
    const effectiveScale = layout.scale * pose.entranceScale;

    ctx.save();
    ctx.translate(drawCenterX, drawCenterY + pose.entranceCrouch * 18);
    ctx.scale(effectiveScale, effectiveScale);
    ctx.translate(-boundsCenterX, -boundsCenterY);
    renderer.draw({ ctx, phase, pose, isTakeover: true });
    ctx.restore();
  } else {
    const desiredLongSide =
      options.targetLongSide ?? Math.round(Math.min(width, height) * 0.78);
    const boundsLongSide = Math.max(bounds.width, bounds.height);
    let scale = desiredLongSide / boundsLongSide;
    if (geom.pixelated) {
      scale = Math.max(1, Math.floor(scale));
    }

    const footX = width / 2;
    const footY = height - 8;

    ctx.save();
    ctx.translate(footX, footY);
    ctx.scale(scale, scale);
    ctx.translate(-geom.footAnchor.x, -geom.footAnchor.y);
    renderer.draw({ ctx, phase, pose, isTakeover: false });
    ctx.restore();
  }

  ctx.restore();
  return { pose, layout };
}
