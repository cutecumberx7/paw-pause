import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PetProfile } from "../core/petLibrary";
import type { PomodoroPhase } from "../core/pomodoroEngine";
import {
  determineTargetFps,
  renderPetStageFrame,
  stageScheduler,
} from "../render/stage";

export interface PetCanvasProps {
  pet: PetProfile;
  phase: PomodoroPhase;
  width: number;
  height: number;
  mode: "dock" | "studio" | "takeover";
  targetLongSide?: number;
  phaseElapsedMs?: number;
  remainingMs?: number;
  deadlineMs?: number | null;
  phaseStartedAtMs?: number;
  getEffectiveNowMs?: () => number;
  escalationLevel?: number;
  dragVelocityX?: number;
  takeoverOrigin?: { x: number; y: number } | null;
  entranceKey?: number;
  paused?: boolean;
  draggable?: boolean;
  /** External tap trigger timestamp (ms) for previewing tap animations. */
  externalTapSignal?: number;
  onDragStart?: () => void;
  onSingleTap?: () => void;
  onDoubleTap?: () => void;
  onFirstFramePainted?: () => void;
  className?: string;
}

const DRAG_THRESHOLD_PX = 5;
const DOUBLE_TAP_WINDOW_MS = 280;

export function PetCanvas({
  pet,
  phase,
  width,
  height,
  mode,
  targetLongSide,
  phaseElapsedMs = 0,
  remainingMs = 0,
  deadlineMs = null,
  phaseStartedAtMs = 0,
  getEffectiveNowMs,
  escalationLevel = 0,
  dragVelocityX = 0,
  takeoverOrigin = null,
  entranceKey = 0,
  paused = false,
  draggable = false,
  externalTapSignal = 0,
  onDragStart,
  onSingleTap,
  onDoubleTap,
  onFirstFramePainted,
  className = "",
}: PetCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    pet,
    phase,
    width,
    height,
    mode,
    targetLongSide,
    phaseElapsedMs,
    remainingMs,
    deadlineMs,
    phaseStartedAtMs,
    getEffectiveNowMs,
    escalationLevel,
    dragVelocityX,
    takeoverOrigin,
    paused,
  });
  propsRef.current = {
    pet,
    phase,
    width,
    height,
    mode,
    targetLongSide,
    phaseElapsedMs,
    remainingMs,
    deadlineMs,
    phaseStartedAtMs,
    getEffectiveNowMs,
    escalationLevel,
    dragVelocityX,
    takeoverOrigin,
    paused,
  };

  const inViewportRef = useRef(true);
  const lastTapAtRef = useRef<number | null>(null);
  const entranceStartedAtRef = useRef<number | null>(null);
  const paintedFirstFrameRef = useRef(false);
  const onFirstFrameRef = useRef(onFirstFramePainted);
  onFirstFrameRef.current = onFirstFramePainted;

  // Pointer disambiguation state (Section 2.1)
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    dragging: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    dragging: false,
  });
  const pendingSingleTapTimerRef = useRef<number | null>(null);
  const lastPointerUpAtRef = useRef<number>(0);

  // Trigger entrance curve whenever a new takeover entry starts
  useEffect(() => {
    if (mode === "takeover" && entranceKey > 0) {
      entranceStartedAtRef.current =
        typeof performance !== "undefined" ? performance.now() : Date.now();
    } else if (mode !== "takeover") {
      entranceStartedAtRef.current = null;
    }
  }, [mode, entranceKey]);

  // Allow studio preview mode to trigger a tap compression animation
  useEffect(() => {
    if (externalTapSignal > 0) {
      lastTapAtRef.current =
        typeof performance !== "undefined" ? performance.now() : Date.now();
    }
  }, [externalTapSignal]);

  // Pause offscreen studio cards via IntersectionObserver
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof IntersectionObserver === "undefined") return;
    if (mode !== "studio") {
      inViewportRef.current = true;
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        inViewportRef.current = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [mode]);

  const markDirtyRef = useRef<(() => void) | null>(null);

  // Register canvas with the single shared RAF scheduler
  useEffect(() => {
    const task = stageScheduler.register(
      () => {
        const p = propsRef.current;
        const now =
          typeof performance !== "undefined" ? performance.now() : Date.now();
        const isInteracting =
          (lastTapAtRef.current !== null && now - lastTapAtRef.current < 1200) ||
          Math.abs(p.dragVelocityX) > 2;
        const isEntering =
          entranceStartedAtRef.current !== null &&
          now - entranceStartedAtRef.current < 560;
        return determineTargetFps(p.mode, p.phase, isInteracting, isEntering);
      },
      () => !propsRef.current.paused && inViewportRef.current,
      (nowMs: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const p = propsRef.current;
        const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
        const targetBufW = Math.max(1, Math.round(p.width * dpr));
        const targetBufH = Math.max(1, Math.round(p.height * dpr));
        if (canvas.width !== targetBufW || canvas.height !== targetBufH) {
          canvas.width = targetBufW;
          canvas.height = targetBufH;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        let computedRemainingMs = p.remainingMs;
        let computedElapsedMs = p.phaseElapsedMs;
        if (p.getEffectiveNowMs && p.deadlineMs !== null) {
          const effNow = p.getEffectiveNowMs();
          computedRemainingMs = Math.max(0, p.deadlineMs - effNow);
          computedElapsedMs = Math.max(0, effNow - p.phaseStartedAtMs);
        }

        renderPetStageFrame({
          ctx,
          width: p.width,
          height: p.height,
          dpr,
          pet: p.pet,
          phase: p.phase,
          phaseElapsedMs: computedElapsedMs,
          remainingMs: computedRemainingMs,
          timeMs: nowMs,
          escalationLevel: p.escalationLevel,
          dragVelocityX: p.dragVelocityX,
          lastTapAtMs: lastTapAtRef.current,
          entranceStartedAtMs: entranceStartedAtRef.current,
          mode: p.mode,
          targetLongSide: p.targetLongSide,
          takeoverOrigin: p.takeoverOrigin,
          onImageReady: () => markDirtyRef.current?.(),
        });

        if (!paintedFirstFrameRef.current) {
          paintedFirstFrameRef.current = true;
          onFirstFrameRef.current?.();
        }
      }
    );

    markDirtyRef.current = task.markDirty;
    // Paint the first frame synchronously so hidden windows never wait on paused RAF (Section 7.1)
    stageScheduler.renderTaskNow(task.id);

    return () => {
      markDirtyRef.current = null;
      task.unregister();
      if (pendingSingleTapTimerRef.current !== null) {
        window.clearTimeout(pendingSingleTapTimerRef.current);
        pendingSingleTapTimerRef.current = null;
      }
    };
  }, []);

  // Mark dirty whenever visual inputs change
  useEffect(() => {
    markDirtyRef.current?.();
  }, [
    pet.id,
    pet.imageDataUrl,
    pet.imageRevision,
    phase,
    width,
    height,
    targetLongSide,
    escalationLevel,
    dragVelocityX,
    paused,
    entranceKey,
    externalTapSignal,
  ]);

  const resetPointerState = () => {
    pointerStateRef.current = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      dragging: false,
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    pointerStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors in synthetic test environments
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const st = pointerStateRef.current;
    if (!st.active || st.dragging) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      st.dragging = true;
      // Cancel any pending single tap once dragging starts
      if (pendingSingleTapTimerRef.current !== null) {
        window.clearTimeout(pendingSingleTapTimerRef.current);
        pendingSingleTapTimerRef.current = null;
      }
      if (draggable && onDragStart) {
        try {
          if (st.pointerId !== null) {
            e.currentTarget.releasePointerCapture(st.pointerId);
          }
        } catch {
          // Ignore
        }
        onDragStart();
      }
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const st = pointerStateRef.current;
    const wasDragging = st.dragging;
    const wasActive = st.active;
    try {
      if (st.pointerId !== null && e.currentTarget.hasPointerCapture(st.pointerId)) {
        e.currentTarget.releasePointerCapture(st.pointerId);
      }
    } catch {
      // Ignore
    }
    resetPointerState();

    if (!wasActive || wasDragging) return;

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    // Immediate compression rebound on release (Section 2.1)
    lastTapAtRef.current = now;
    markDirtyRef.current?.();

    const sincePrev = now - lastPointerUpAtRef.current;
    if (onDoubleTap && sincePrev > 0 && sincePrev <= DOUBLE_TAP_WINDOW_MS) {
      // Double-click detected: cancel pending single tap and open studio once
      lastPointerUpAtRef.current = 0;
      if (pendingSingleTapTimerRef.current !== null) {
        window.clearTimeout(pendingSingleTapTimerRef.current);
        pendingSingleTapTimerRef.current = null;
      }
      onDoubleTap();
      return;
    }

    lastPointerUpAtRef.current = now;
    if (onSingleTap) {
      if (onDoubleTap) {
        if (pendingSingleTapTimerRef.current !== null) {
          window.clearTimeout(pendingSingleTapTimerRef.current);
        }
        pendingSingleTapTimerRef.current = window.setTimeout(() => {
          pendingSingleTapTimerRef.current = null;
          onSingleTap();
        }, DOUBLE_TAP_WINDOW_MS);
      } else {
        onSingleTap();
      }
    }
  };

  const handlePointerCancel = () => {
    resetPointerState();
  };

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={`pet-canvas ${draggable ? "is-draggable" : ""} ${className}`}
      style={{ width, height }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
    />
  );
}
