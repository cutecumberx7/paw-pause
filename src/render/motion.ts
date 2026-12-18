import type { PomodoroPhase } from "../core/pomodoroEngine";

export type EyeExpression = "normal" | "wide" | "happy" | "glare" | "focused";

export interface MotionInput {
  phase: PomodoroPhase;
  /** Elapsed time inside the current phase in milliseconds. */
  phaseElapsedMs: number;
  /** Remaining time inside the current phase in milliseconds. */
  remainingMs: number;
  /** Monotonic animation clock in milliseconds (continuous across frames). */
  timeMs: number;
  /** Escalation count (0 = first break, >=1 = post-snooze escalated break). */
  escalationLevel: number;
  /** Horizontal drag velocity in logical px/s (positive = moving right). */
  dragVelocityX: number;
  /** Timestamp (same timebase as `timeMs`) of the most recent tap/pat, or null. */
  lastTapAtMs: number | null;
  /** Timestamp when a break entrance animation started, or null. */
  entranceStartedAtMs?: number | null;
  /** Whether the entrance overshoot should be suppressed (e.g. tight viewport). */
  suppressOvershoot?: boolean;
}

export interface MotionPose {
  /** Breathing vertical scale (around 1.0, ~2% amplitude, 3.2s period). */
  breathScaleY: number;
  breathScaleX: number;
  /** Squash/stretch from tap compression rebound or crouch. */
  squashX: number;
  squashY: number;
  /** Vertical body offset (positive = crouch down) in 256-unit space. */
  bodyOffsetY: number;
  /** Tremble jitter in 256-unit space (only active in last 3s of warn). */
  trembleX: number;
  trembleY: number;
  /** Tilt rotation in radians (drag inertia up to ±8°). */
  tiltRad: number;
  /** Left & right paw alternating tap offsets (-1..1, opposite phases during focus). */
  leftPawTap: number;
  rightPawTap: number;
  /** Tail wag value (-1..1). */
  tailWag: number;
  /** Impatient tail-tip flick pulse (0..1) during snooze. */
  tailFlick: number;
  /** Ear alertness (0 = relaxed, 1 = perked upright in warn, -0.5 = flattened in snooze). */
  earAlert: number;
  /** Haunch coil factor (0..1) during the final 500ms of warn. */
  coilFactor: number;
  /** Whether eyelids are closed for a blink (120-180ms every 3-6s). */
  blinking: boolean;
  /** Eye expression mode. */
  eyeExpression: EyeExpression;
  /** Normalized gaze vector (-1..1). */
  lookX: number;
  lookY: number;
  /** 0..1 intensity of recent tap reaction (smile + hearts). */
  happyAmount: number;
  /** Elapsed ms since last tap (null if not active). */
  tapElapsedMs: number | null;
  /** Whether warning exclamation mark should be shown. */
  showExclamation: boolean;
  /** Entrance animation progress (0..1) and scale multiplier (0..1.03). */
  entranceProgress: number;
  entranceScale: number;
  entranceCrouch: number;
  /** Escalated intensity (0 or 1+). */
  escalationLevel: number;
  /** Continuous animation seconds for secondary prop motion. */
  timeSec: number;
}

const MAX_DRAG_TILT_RAD = (8 * Math.PI) / 180; // 8 degrees

/**
 * Deterministic blink schedule: blinks for 150ms every ~4.1s (within 3-6s range),
 * disabled during break close-up, warn crouch, snooze glare, or happy smile.
 */
export function evaluateBlink(
  timeMs: number,
  phase: PomodoroPhase,
  happyAmount: number
): boolean {
  if (happyAmount > 0.15) return false;
  if (phase === "break" || phase === "snooze" || phase === "warn") {
    return false;
  }
  // Irregular-feeling deterministic cycle between 3.6s and 4.8s
  const cycleIndex = Math.floor(timeMs / 4200);
  const jitter = ((cycleIndex * 137) % 900) - 450; // -450..+449ms
  const local = ((timeMs % 4200) + 4200) % 4200;
  const blinkStart = 3200 + jitter * 0.5;
  return local >= blinkStart && local < blinkStart + 150;
}

/**
 * Evaluates segmented pounce entrance curve (Section 2.2.3):
 * - 0..80ms: light crouch at origin
 * - 80..350ms: leap & scale toward center
 * - 350..480ms: settle from max 1.03x overshoot (or 1.0x if suppressed)
 */
export function evaluateEntranceCurve(
  elapsedMs: number,
  suppressOvershoot = false
): { progress: number; scale: number; crouch: number } {
  if (elapsedMs <= 0) {
    return { progress: 0, scale: 0.28, crouch: 0 };
  }
  if (elapsedMs < 80) {
    const u = elapsedMs / 80;
    const crouch = Math.sin(u * Math.PI * 0.5);
    return { progress: 0, scale: 0.28 - crouch * 0.02, crouch };
  }
  if (elapsedMs < 350) {
    const u = (elapsedMs - 80) / 270;
    // Cubic ease-out
    const eased = 1 - Math.pow(1 - u, 3);
    const peak = suppressOvershoot ? 1.0 : 1.03;
    const scale = 0.26 + (peak - 0.26) * eased;
    return { progress: eased, scale, crouch: (1 - eased) * 0.3 };
  }
  if (elapsedMs < 480) {
    const u = (elapsedMs - 350) / 130;
    const eased = 1 - Math.pow(1 - u, 2);
    const peak = suppressOvershoot ? 1.0 : 1.03;
    const scale = peak + (1.0 - peak) * eased;
    return { progress: 1, scale, crouch: 0 };
  }
  return { progress: 1, scale: 1, crouch: 0 };
}

export function evaluateMotionPose(input: MotionInput): MotionPose {
  const timeSec = input.timeMs / 1000;
  const { phase, remainingMs, escalationLevel } = input;

  // Breathing: 3.2s period, ~2% vertical amplitude anchored at feet
  const breathWave = Math.sin((timeSec * Math.PI * 2) / 3.2);
  const breathAmp = phase === "warn" ? 0.012 : 0.02;
  const breathScaleY = 1 + breathWave * breathAmp;
  const breathScaleX = 1 - breathWave * (breathAmp * 0.55);

  // Tap compression rebound & smile (lasts ~950ms; compression rebound in first 220ms)
  const tapElapsedMs =
    input.lastTapAtMs !== null && input.timeMs >= input.lastTapAtMs
      ? input.timeMs - input.lastTapAtMs
      : null;
  let tapSquashX = 1;
  let tapSquashY = 1;
  let happyAmount = 0;
  if (tapElapsedMs !== null && tapElapsedMs < 1100) {
    if (tapElapsedMs < 240) {
      const u = tapElapsedMs / 240;
      const bounce = Math.sin(u * Math.PI);
      const decay = 1 - u * 0.6;
      tapSquashX = 1 + bounce * 0.09 * decay;
      tapSquashY = 1 - bounce * 0.1 * decay;
    }
    happyAmount =
      tapElapsedMs < 800
        ? 1
        : Math.max(0, 1 - (tapElapsedMs - 800) / 300);
  }

  // Warning buildup: only tremble in final 3000ms (1 -> 3 px), coil haunches in final 500ms
  let bodyOffsetY = 0;
  let trembleX = 0;
  let trembleY = 0;
  let earAlert = 0;
  let coilFactor = 0;
  let squashX = tapSquashX;
  let squashY = tapSquashY;

  if (phase === "warn") {
    earAlert = 1;
    bodyOffsetY = 9; // crouch low
    squashX *= 1.04;
    squashY *= 0.94;
    if (remainingMs <= 3000) {
      const urgency = 1 - Math.max(0, remainingMs) / 3000; // 0..1
      const amp = 1 + urgency * 2; // 1px -> 3px
      trembleX = Math.sin(timeSec * 52) * amp;
      trembleY = Math.cos(timeSec * 61) * (amp * 0.45);
    }
    if (remainingMs <= 500) {
      coilFactor = 1 - Math.max(0, remainingMs) / 500;
      bodyOffsetY += coilFactor * 8;
      squashX *= 1 + coilFactor * 0.06;
      squashY *= 1 - coilFactor * 0.08;
    }
  } else if (phase === "snooze") {
    earAlert = -0.35;
    bodyOffsetY = 2;
  }

  // Alternating paw tap during focus (~3.4 Hz beat, opposite phases)
  let leftPawTap = 0;
  let rightPawTap = 0;
  if (phase === "focus") {
    const beat = Math.sin(timeSec * Math.PI * 2 * 2.6);
    leftPawTap = beat;
    rightPawTap = -beat;
  }

  // Tail wag & impatient snooze double-flick
  let tailWag = Math.sin(timeSec * 2.1) * 0.65;
  let tailFlick = 0;
  if (phase === "focus") {
    tailWag = Math.sin(timeSec * 3.8) * 0.45;
  } else if (phase === "warn") {
    tailWag = Math.sin(timeSec * 12) * 0.25;
  } else if (phase === "snooze") {
    // Impatient double-flick every 2.2s
    const cycle = (timeSec % 2.2) / 2.2;
    if (cycle < 0.14) {
      tailFlick = Math.sin((cycle / 0.14) * Math.PI);
    } else if (cycle >= 0.19 && cycle < 0.33) {
      tailFlick = Math.sin(((cycle - 0.19) / 0.14) * Math.PI);
    }
    tailWag = tailFlick * 0.95;
  }

  // Eye expression & gaze
  let eyeExpression: EyeExpression = "normal";
  let lookX = 0;
  let lookY = 0;
  if (happyAmount > 0.25) {
    eyeExpression = "happy";
  } else if (phase === "snooze") {
    eyeExpression = "glare";
    lookX = 0;
    lookY = -0.08;
  } else if (phase === "break") {
    eyeExpression = "wide";
    lookX = 0;
    lookY = 0;
  } else if (phase === "warn") {
    eyeExpression = "wide";
    lookX = 0;
    lookY = -0.15;
  } else if (phase === "focus") {
    eyeExpression = "focused";
    lookX = Math.sin(timeSec * 2.6) * 0.22;
    lookY = 0.28;
  } else {
    eyeExpression = "normal";
    lookX = Math.sin(timeSec * 0.7) * 0.15;
    lookY = 0;
  }

  const blinking = evaluateBlink(input.timeMs, phase, happyAmount);

  // Drag tilt: lean opposite to horizontal velocity, clamped to ±8 degrees
  const clampedNorm = Math.max(-1, Math.min(1, -input.dragVelocityX / 650));
  const tiltRad = clampedNorm * MAX_DRAG_TILT_RAD;

  // Break pounce entrance curve
  const entrance =
    phase === "break" && input.entranceStartedAtMs != null
      ? evaluateEntranceCurve(
          Math.max(0, input.timeMs - input.entranceStartedAtMs),
          input.suppressOvershoot
        )
      : { progress: 1, scale: 1, crouch: 0 };

  return {
    breathScaleY,
    breathScaleX,
    squashX,
    squashY,
    bodyOffsetY,
    trembleX,
    trembleY,
    tiltRad,
    leftPawTap,
    rightPawTap,
    tailWag,
    tailFlick,
    earAlert,
    coilFactor,
    blinking,
    eyeExpression,
    lookX,
    lookY,
    happyAmount,
    tapElapsedMs,
    showExclamation: phase === "warn",
    entranceProgress: entrance.progress,
    entranceScale: entrance.scale,
    entranceCrouch: entrance.crouch,
    escalationLevel,
    timeSec,
  };
}
