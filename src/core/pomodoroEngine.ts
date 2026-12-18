export type PomodoroPhase =
  | "idle"
  | "focus"
  | "warn"
  | "break"
  | "snooze"
  | "stealth_pause";

export type BreakModeId = "giant-takeover" | "mischief-grab";

export type SessionKind = "normal" | "demo" | "preview";

export type SessionOutcome =
  | "none"
  | "completed"
  | "demo_completed"
  | "preview_completed"
  | "reset"
  | "emergency"
  | "aborted_by_hide";

export type BreakExitReason =
  | "snooze"
  | "complete"
  | "reset"
  | "emergency"
  | "hide"
  | "expired";

export interface PomodoroConfig {
  /** Total focus duration in seconds (5..10800). */
  focusSeconds: number;
  /** Threshold before focus ends to enter buildup warning phase (2..min(600, focusSeconds - 1)). */
  warnSeconds: number;
  /** Standard break duration in seconds (5..3600). */
  breakSeconds: number;
  /** Snooze grace duration in seconds (300 for formal, 4 for demo). */
  snoozeSeconds: number;
  /** Maximum allowed snoozes per cycle (0 or 1 in M1). */
  maxSnoozes: number;
  /** Active break mode plugin ID. */
  breakModeId: BreakModeId;
}

export type FormalPresetId = "classic" | "deep" | "custom";

export interface PomodoroPreset {
  id: Exclude<FormalPresetId, "custom">;
  label: string;
  description: string;
  config: Omit<PomodoroConfig, "breakModeId">;
}

export const FOCUS_MIN_SECONDS = 5;
export const FOCUS_MAX_SECONDS = 180 * 60; // 10800
export const BREAK_MIN_SECONDS = 5;
export const BREAK_MAX_SECONDS = 60 * 60; // 3600
export const WARN_MIN_SECONDS = 2;
export const WARN_MAX_SECONDS = 10 * 60; // 600
export const FORMAL_SNOOZE_SECONDS = 5 * 60; // 300

export const POMODORO_PRESETS: PomodoroPreset[] = [
  {
    id: "classic",
    label: "经典 25/5",
    description: "25 分钟专注 + 5 分钟休息（提前 60 秒蓄力预警）",
    config: {
      focusSeconds: 25 * 60,
      warnSeconds: 60,
      breakSeconds: 5 * 60,
      snoozeSeconds: FORMAL_SNOOZE_SECONDS,
      maxSnoozes: 1,
    },
  },
  {
    id: "deep",
    label: "深度 50/10",
    description: "50 分钟专注 + 10 分钟休息（提前 60 秒蓄力预警）",
    config: {
      focusSeconds: 50 * 60,
      warnSeconds: 60,
      breakSeconds: 10 * 60,
      snoozeSeconds: FORMAL_SNOOZE_SECONDS,
      maxSnoozes: 1,
    },
  },
];

export const DEFAULT_POMODORO_CONFIG: PomodoroConfig = {
  ...POMODORO_PRESETS[0].config,
  breakModeId: "giant-takeover",
};

/** 15-second demo entry config (5s focus incl. last 3s warn + 5s break + 4s snooze). */
export const DEMO_RUN_CONFIG: PomodoroConfig = {
  focusSeconds: 5,
  warnSeconds: 3,
  breakSeconds: 5,
  snoozeSeconds: 4,
  maxSnoozes: 1,
  breakModeId: "giant-takeover",
};

/** 5-second direct takeover preview config (no snooze). */
export const PREVIEW_RUN_CONFIG: PomodoroConfig = {
  focusSeconds: 5,
  warnSeconds: 3,
  breakSeconds: 5,
  snoozeSeconds: 0,
  maxSnoozes: 0,
  breakModeId: "giant-takeover",
};

export interface ConfigValidationErrors {
  focusSeconds?: string;
  warnSeconds?: string;
  breakSeconds?: string;
  maxSnoozes?: string;
  breakModeId?: string;
}

export interface ConfigValidationResult {
  ok: boolean;
  errors: ConfigValidationErrors;
  config?: PomodoroConfig;
}

export function isKnownBreakModeId(value: unknown): value is BreakModeId {
  return value === "giant-takeover" || value === "mischief-grab";
}

export function maxWarnSecondsForFocus(focusSeconds: number): number {
  return Math.max(WARN_MIN_SECONDS, Math.min(WARN_MAX_SECONDS, focusSeconds - 1));
}

export function validatePomodoroConfig(input: {
  focusSeconds: unknown;
  warnSeconds: unknown;
  breakSeconds: unknown;
  maxSnoozes?: unknown;
  snoozeSeconds?: unknown;
  breakModeId?: unknown;
}): ConfigValidationResult {
  const errors: ConfigValidationErrors = {};

  if (
    typeof input.focusSeconds !== "number" ||
    !Number.isInteger(input.focusSeconds)
  ) {
    errors.focusSeconds = "专注时长必须是整数秒";
  } else if (
    input.focusSeconds < FOCUS_MIN_SECONDS ||
    input.focusSeconds > FOCUS_MAX_SECONDS
  ) {
    errors.focusSeconds = `专注时长需在 ${FOCUS_MIN_SECONDS}–${FOCUS_MAX_SECONDS} 秒之间`;
  }

  if (
    typeof input.breakSeconds !== "number" ||
    !Number.isInteger(input.breakSeconds)
  ) {
    errors.breakSeconds = "休息时长必须是整数秒";
  } else if (
    input.breakSeconds < BREAK_MIN_SECONDS ||
    input.breakSeconds > BREAK_MAX_SECONDS
  ) {
    errors.breakSeconds = `休息时长需在 ${BREAK_MIN_SECONDS}–${BREAK_MAX_SECONDS} 秒之间`;
  }

  const validFocus =
    typeof input.focusSeconds === "number" &&
    Number.isInteger(input.focusSeconds) &&
    input.focusSeconds >= FOCUS_MIN_SECONDS &&
    input.focusSeconds <= FOCUS_MAX_SECONDS
      ? input.focusSeconds
      : DEFAULT_POMODORO_CONFIG.focusSeconds;
  const maxWarn = maxWarnSecondsForFocus(validFocus);

  if (
    typeof input.warnSeconds !== "number" ||
    !Number.isInteger(input.warnSeconds)
  ) {
    errors.warnSeconds = "提前预警必须是整数秒";
  } else if (input.warnSeconds < WARN_MIN_SECONDS || input.warnSeconds > maxWarn) {
    errors.warnSeconds = `提前预警需在 ${WARN_MIN_SECONDS}–${maxWarn} 秒之间`;
  }

  const maxSnoozesRaw = input.maxSnoozes ?? 1;
  if (
    typeof maxSnoozesRaw !== "number" ||
    !Number.isInteger(maxSnoozesRaw) ||
    (maxSnoozesRaw !== 0 && maxSnoozesRaw !== 1)
  ) {
    errors.maxSnoozes = "宽限次数仅支持关闭(0)或开启(1)";
  }

  const modeRaw = input.breakModeId ?? "giant-takeover";
  if (modeRaw !== "giant-takeover") {
    errors.breakModeId = "当前版本仅开放「巨宠霸屏」休息模式";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const maxSnoozes = maxSnoozesRaw as number;
  const snoozeSeconds =
    maxSnoozes === 1
      ? typeof input.snoozeSeconds === "number" &&
        Number.isInteger(input.snoozeSeconds) &&
        input.snoozeSeconds >= 3 &&
        input.snoozeSeconds <= 1800
        ? input.snoozeSeconds
        : FORMAL_SNOOZE_SECONDS
      : 0;

  return {
    ok: true,
    errors: {},
    config: {
      focusSeconds: input.focusSeconds as number,
      warnSeconds: input.warnSeconds as number,
      breakSeconds: input.breakSeconds as number,
      snoozeSeconds,
      maxSnoozes,
      breakModeId: "giant-takeover",
    },
  };
}

export function sanitizePomodoroConfig(
  raw?: Partial<PomodoroConfig> | null,
  options?: { allowCustomSnoozeSeconds?: boolean }
): PomodoroConfig {
  const focusSeconds = clampInt(
    raw?.focusSeconds,
    FOCUS_MIN_SECONDS,
    FOCUS_MAX_SECONDS,
    DEFAULT_POMODORO_CONFIG.focusSeconds
  );
  const maxWarn = maxWarnSecondsForFocus(focusSeconds);
  const warnSeconds = clampInt(
    raw?.warnSeconds,
    WARN_MIN_SECONDS,
    maxWarn,
    Math.min(DEFAULT_POMODORO_CONFIG.warnSeconds, maxWarn)
  );
  const breakSeconds = clampInt(
    raw?.breakSeconds,
    BREAK_MIN_SECONDS,
    BREAK_MAX_SECONDS,
    DEFAULT_POMODORO_CONFIG.breakSeconds
  );
  const rawSnoozes =
    typeof raw?.maxSnoozes === "number" && Number.isFinite(raw.maxSnoozes)
      ? Math.round(raw.maxSnoozes)
      : DEFAULT_POMODORO_CONFIG.maxSnoozes;
  const maxSnoozes = rawSnoozes <= 0 ? 0 : 1;

  const snoozeSeconds =
    maxSnoozes === 0
      ? 0
      : options?.allowCustomSnoozeSeconds
        ? clampInt(raw?.snoozeSeconds, 3, 1800, FORMAL_SNOOZE_SECONDS)
        : FORMAL_SNOOZE_SECONDS;

  // M1 only allows giant-takeover at runtime; unknown/unavailable falls back safely.
  const breakModeId: BreakModeId =
    raw?.breakModeId === "giant-takeover" ? "giant-takeover" : "giant-takeover";

  return {
    focusSeconds,
    warnSeconds,
    breakSeconds,
    snoozeSeconds,
    maxSnoozes,
    breakModeId,
  };
}

export interface PomodoroState {
  savedConfig: PomodoroConfig;
  runConfig: PomodoroConfig | null;
  runId: number;
  entryId: number;
  kind: SessionKind | null;
  phase: PomodoroPhase;
  phaseStartedAtMs: number;
  deadlineMs: number | null;
  pausedRemainingMs: number | null;
  previousPhase: PomodoroPhase | null;
  snoozeCount: number;
  escalationLevel: number;
  completedCycles: number;
  lastOutcome: SessionOutcome;
}

export interface PomodoroSnapshot {
  runId: number;
  entryId: number;
  kind: SessionKind | null;
  phase: PomodoroPhase;
  previousPhase: PomodoroPhase | null;
  phaseStartedAtMs: number;
  deadlineMs: number | null;
  remainingMs: number;
  remainingSeconds: number;
  totalSeconds: number;
  snoozeCount: number;
  escalationLevel: number;
  canSnooze: boolean;
  completedCycles: number;
  breakModeId: BreakModeId;
  lastOutcome: SessionOutcome;
  config: PomodoroConfig;
  savedConfig: PomodoroConfig;
}

export type PomodoroEvent =
  | { type: "START" }
  | { type: "DEMO" }
  | { type: "PREVIEW"; breakModeId?: BreakModeId }
  | { type: "TICK" }
  | { type: "SNOOZE" }
  | { type: "FINISH"; runId?: number; entryId?: number }
  | { type: "RESET" }
  | { type: "EMERGENCY" }
  | { type: "HIDE" }
  | { type: "SHOW" }
  | { type: "UPDATE_SAVED_CONFIG"; config: Partial<PomodoroConfig> };

export type PomodoroEffect =
  | {
      type: "ENTER_BREAK";
      runId: number;
      entryId: number;
      breakModeId: BreakModeId;
      escalated: boolean;
      kind: SessionKind;
      remainingMs: number;
    }
  | {
      type: "EXIT_BREAK";
      runId: number;
      entryId: number;
      reason: BreakExitReason;
    }
  | {
      type: "PHASE_CHANGED";
      from: PomodoroPhase;
      to: PomodoroPhase;
      runId: number;
      kind: SessionKind | null;
    }
  | {
      type: "BREAK_COMPLETED";
      runId: number;
      kind: SessionKind;
      counted: boolean;
    };

export type PomodoroRejectReason =
  | "busy"
  | "invalid_phase"
  | "snooze_exhausted"
  | "mode_unavailable"
  | "stale_entry"
  | "noop";

export interface PomodoroTransitionResult {
  state: PomodoroState;
  effects: PomodoroEffect[];
  accepted: boolean;
  rejectReason?: PomodoroRejectReason;
}

export function createPomodoroState(
  initialConfig?: Partial<PomodoroConfig>,
  nowMs = 0,
  options?: { allowCustomSnoozeSeconds?: boolean }
): PomodoroState {
  const savedConfig = sanitizePomodoroConfig(initialConfig, options);
  return {
    savedConfig,
    runConfig: null,
    runId: 0,
    entryId: 0,
    kind: null,
    phase: "idle",
    phaseStartedAtMs: nowMs,
    deadlineMs: null,
    pausedRemainingMs: null,
    previousPhase: null,
    snoozeCount: 0,
    escalationLevel: 0,
    completedCycles: 0,
    lastOutcome: "none",
  };
}

function getActiveConfig(state: PomodoroState): PomodoroConfig {
  return state.runConfig ?? state.savedConfig;
}

function getTotalSecondsForPhase(
  phase: PomodoroPhase,
  previousPhase: PomodoroPhase | null,
  config: PomodoroConfig
): number {
  const effectivePhase =
    phase === "stealth_pause" ? (previousPhase ?? "idle") : phase;
  switch (effectivePhase) {
    case "break":
      return config.breakSeconds;
    case "snooze":
      return config.snoozeSeconds;
    case "focus":
    case "warn":
    case "idle":
    default:
      return config.focusSeconds;
  }
}

export function derivePomodoroSnapshot(
  state: PomodoroState,
  nowMs: number
): PomodoroSnapshot {
  const config = getActiveConfig(state);
  const totalSeconds = getTotalSecondsForPhase(
    state.phase,
    state.previousPhase,
    config
  );

  let remainingMs: number;
  if (state.phase === "idle") {
    remainingMs = config.focusSeconds * 1000;
  } else if (state.phase === "stealth_pause") {
    remainingMs =
      state.pausedRemainingMs !== null
        ? Math.max(0, state.pausedRemainingMs)
        : config.focusSeconds * 1000;
  } else if (state.deadlineMs !== null) {
    remainingMs = Math.max(0, state.deadlineMs - nowMs);
  } else {
    remainingMs = 0;
  }

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const canSnooze =
    state.phase === "break" &&
    state.runConfig !== null &&
    state.snoozeCount < state.runConfig.maxSnoozes &&
    state.runConfig.snoozeSeconds > 0;

  return {
    runId: state.runId,
    entryId: state.entryId,
    kind: state.kind,
    phase: state.phase,
    previousPhase: state.previousPhase,
    phaseStartedAtMs: state.phaseStartedAtMs,
    deadlineMs: state.deadlineMs,
    remainingMs,
    remainingSeconds,
    totalSeconds,
    snoozeCount: state.snoozeCount,
    escalationLevel: state.escalationLevel,
    canSnooze,
    completedCycles: state.completedCycles,
    breakModeId: config.breakModeId,
    lastOutcome: state.lastOutcome,
    config: { ...config },
    savedConfig: { ...state.savedConfig },
  };
}

/**
 * Computes the next timestamp (ms) at which either the displayed whole second,
 * the warn threshold, or the current phase deadline changes.
 */
export function computeNextBoundaryMs(
  state: PomodoroState,
  nowMs: number
): number | null {
  if (
    state.phase === "idle" ||
    state.phase === "stealth_pause" ||
    state.deadlineMs === null
  ) {
    return null;
  }

  const remainingMs = state.deadlineMs - nowMs;
  if (remainingMs <= 0) {
    return nowMs;
  }

  let next = state.deadlineMs;

  if (state.phase === "focus" && state.runConfig) {
    const warnAtMs = state.deadlineMs - state.runConfig.warnSeconds * 1000;
    if (warnAtMs > nowMs && warnAtMs < next) {
      next = warnAtMs;
    }
  }

  // Current displayed whole second `s = ceil(remainingMs / 1000)`.
  // It drops to `s - 1` at `remainingMs = (s - 1) * 1000`.
  const currentDisplayedSec = Math.ceil(remainingMs / 1000);
  if (currentDisplayedSec > 1) {
    const nextSecAtMs = state.deadlineMs - (currentDisplayedSec - 1) * 1000;
    if (nextSecAtMs > nowMs && nextSecAtMs < next) {
      next = nextSecAtMs;
    }
  }

  return next;
}

function advanceStateTo(
  initial: PomodoroState,
  nowMs: number,
  effects: PomodoroEffect[]
): PomodoroState {
  if (
    initial.phase === "idle" ||
    initial.phase === "stealth_pause" ||
    initial.deadlineMs === null ||
    initial.runConfig === null
  ) {
    return initial;
  }

  const startingPhase = initial.phase;
  const wasAlreadyInBreak = startingPhase === "break";
  let current: PomodoroState = initial;
  let pendingBreakEnter: Extract<PomodoroEffect, { type: "ENTER_BREAK" }> | null =
    null;

  // Step through any crossed deadlines deterministically using previous segment deadlines.
  for (let guard = 0; guard < 8; guard++) {
    if (
      current.deadlineMs === null ||
      current.runConfig === null ||
      nowMs < current.deadlineMs
    ) {
      break;
    }

    const boundaryMs = current.deadlineMs;
    const cfg = current.runConfig;
    const kind = current.kind ?? "normal";

    if (current.phase === "focus" || current.phase === "warn") {
      const nextEntryId = current.entryId + 1;
      const breakDeadline = boundaryMs + cfg.breakSeconds * 1000;
      current = {
        ...current,
        entryId: nextEntryId,
        phase: "break",
        phaseStartedAtMs: boundaryMs,
        deadlineMs: breakDeadline,
      };
      pendingBreakEnter = {
        type: "ENTER_BREAK",
        runId: current.runId,
        entryId: nextEntryId,
        breakModeId: cfg.breakModeId,
        escalated: current.escalationLevel > 0,
        kind,
        remainingMs: Math.max(0, breakDeadline - nowMs),
      };
      continue;
    }

    if (current.phase === "snooze") {
      const nextEntryId = current.entryId + 1;
      const nextEscalation = current.escalationLevel + 1;
      const breakDeadline = boundaryMs + cfg.breakSeconds * 1000;
      current = {
        ...current,
        entryId: nextEntryId,
        escalationLevel: nextEscalation,
        phase: "break",
        phaseStartedAtMs: boundaryMs,
        deadlineMs: breakDeadline,
      };
      pendingBreakEnter = {
        type: "ENTER_BREAK",
        runId: current.runId,
        entryId: nextEntryId,
        breakModeId: cfg.breakModeId,
        escalated: true,
        kind,
        remainingMs: Math.max(0, breakDeadline - nowMs),
      };
      continue;
    }

    if (current.phase === "break") {
      const counted = kind === "normal";
      const outcome: SessionOutcome =
        kind === "normal"
          ? "completed"
          : kind === "demo"
            ? "demo_completed"
            : "preview_completed";
      const completedRunId = current.runId;
      const completedEntryId = current.entryId;

      if (pendingBreakEnter) {
        // Break both started and expired before wake-up: do NOT pop up an expired window.
        pendingBreakEnter = null;
      } else if (wasAlreadyInBreak) {
        effects.push({
          type: "EXIT_BREAK",
          runId: completedRunId,
          entryId: completedEntryId,
          reason: "expired",
        });
      }

      current = {
        ...current,
        runConfig: null,
        kind: null,
        phase: "idle",
        phaseStartedAtMs: boundaryMs,
        deadlineMs: null,
        pausedRemainingMs: null,
        previousPhase: null,
        snoozeCount: 0,
        escalationLevel: 0,
        completedCycles: current.completedCycles + (counted ? 1 : 0),
        lastOutcome: outcome,
      };

      effects.push({
        type: "BREAK_COMPLETED",
        runId: completedRunId,
        kind,
        counted,
      });
      break;
    }

    break;
  }

  // Check focus -> warn threshold without exceeding deadline.
  if (
    current.phase === "focus" &&
    current.deadlineMs !== null &&
    current.runConfig !== null
  ) {
    const remainingMs = current.deadlineMs - nowMs;
    const warnMs = current.runConfig.warnSeconds * 1000;
    if (remainingMs > 0 && remainingMs <= warnMs) {
      const warnStartedAt = Math.max(
        current.phaseStartedAtMs,
        current.deadlineMs - warnMs
      );
      current = {
        ...current,
        phase: "warn",
        phaseStartedAtMs: warnStartedAt,
      };
    }
  }

  if (current.phase !== startingPhase) {
    effects.push({
      type: "PHASE_CHANGED",
      from: startingPhase,
      to: current.phase,
      runId: current.runId,
      kind: current.kind,
    });
  }

  if (pendingBreakEnter && current.phase === "break") {
    effects.push(pendingBreakEnter);
  }

  return current;
}

export function transitionPomodoro(
  state: PomodoroState,
  event: PomodoroEvent,
  nowMs: number
): PomodoroTransitionResult {
  const effects: PomodoroEffect[] = [];

  if (event.type === "UPDATE_SAVED_CONFIG") {
    const merged = sanitizePomodoroConfig(
      { ...state.savedConfig, ...event.config },
      { allowCustomSnoozeSeconds: true }
    );
    return {
      state: { ...state, savedConfig: merged },
      effects: [],
      accepted: true,
    };
  }

  if (event.type === "TICK") {
    const next = advanceStateTo(state, nowMs, effects);
    return { state: next, effects, accepted: true };
  }

  if (event.type === "HIDE") {
    if (state.phase === "stealth_pause") {
      return { state, effects: [], accepted: false, rejectReason: "noop" };
    }

    // Advance up to hide timestamp to know whether a break had already expired,
    // while suppressing any newly-started break popup right at the hide instant.
    const preEffects: PomodoroEffect[] = [];
    const caughtUp = advanceStateTo(state, nowMs, preEffects);
    const enteredBreakDuringCatchup = preEffects.some(
      (e) => e.type === "ENTER_BREAK"
    );

    if (
      caughtUp.phase === "break" ||
      caughtUp.phase === "snooze" ||
      caughtUp.kind === "preview"
    ) {
      if (state.phase === "break" && !enteredBreakDuringCatchup) {
        effects.push({
          type: "EXIT_BREAK",
          runId: state.runId,
          entryId: state.entryId,
          reason: "hide",
        });
      }
      const next: PomodoroState = {
        ...caughtUp,
        runConfig: null,
        kind: null,
        phase: "stealth_pause",
        previousPhase: "idle",
        phaseStartedAtMs: nowMs,
        deadlineMs: null,
        pausedRemainingMs: null,
        snoozeCount: 0,
        escalationLevel: 0,
        lastOutcome: "aborted_by_hide",
      };
      effects.push({
        type: "PHASE_CHANGED",
        from: state.phase,
        to: "stealth_pause",
        runId: next.runId,
        kind: null,
      });
      return { state: next, effects, accepted: true };
    }

    // Idle, focus, or warn: preserve exact remaining milliseconds.
    const preservedRemainingMs =
      caughtUp.deadlineMs !== null
        ? Math.max(0, caughtUp.deadlineMs - nowMs)
        : null;
    for (const eff of preEffects) {
      if (eff.type === "BREAK_COMPLETED") {
        effects.push(eff);
      }
    }
    const next: PomodoroState = {
      ...caughtUp,
      phase: "stealth_pause",
      previousPhase: caughtUp.phase,
      phaseStartedAtMs: nowMs,
      deadlineMs: null,
      pausedRemainingMs: preservedRemainingMs,
    };
    effects.push({
      type: "PHASE_CHANGED",
      from: state.phase,
      to: "stealth_pause",
      runId: next.runId,
      kind: next.kind,
    });
    return { state: next, effects, accepted: true };
  }

  if (event.type === "SHOW") {
    if (state.phase !== "stealth_pause") {
      return { state, effects: [], accepted: false, rejectReason: "noop" };
    }

    const restorePhase = state.previousPhase ?? "idle";
    if (
      (restorePhase === "focus" || restorePhase === "warn") &&
      state.runConfig !== null &&
      state.pausedRemainingMs !== null
    ) {
      const restored: PomodoroState = {
        ...state,
        phase: restorePhase,
        previousPhase: null,
        phaseStartedAtMs: nowMs,
        deadlineMs: nowMs + state.pausedRemainingMs,
        pausedRemainingMs: null,
      };
      effects.push({
        type: "PHASE_CHANGED",
        from: "stealth_pause",
        to: restorePhase,
        runId: restored.runId,
        kind: restored.kind,
      });
      const finalState = advanceStateTo(restored, nowMs, effects);
      return { state: finalState, effects, accepted: true };
    }

    const idleState: PomodoroState = {
      ...state,
      runConfig: null,
      kind: null,
      phase: "idle",
      previousPhase: null,
      phaseStartedAtMs: nowMs,
      deadlineMs: null,
      pausedRemainingMs: null,
      snoozeCount: 0,
      escalationLevel: 0,
    };
    effects.push({
      type: "PHASE_CHANGED",
      from: "stealth_pause",
      to: "idle",
      runId: idleState.runId,
      kind: null,
    });
    return { state: idleState, effects, accepted: true };
  }

  if (event.type === "RESET") {
    const wasBreak = state.phase === "break";
    const fromPhase = state.phase;
    const prevRunId = state.runId;
    const prevEntryId = state.entryId;

    if (wasBreak) {
      effects.push({
        type: "EXIT_BREAK",
        runId: prevRunId,
        entryId: prevEntryId,
        reason: "reset",
      });
    }

    const next: PomodoroState = {
      ...state,
      runConfig: null,
      kind: null,
      phase: "idle",
      previousPhase: null,
      phaseStartedAtMs: nowMs,
      deadlineMs: null,
      pausedRemainingMs: null,
      snoozeCount: 0,
      escalationLevel: 0,
      lastOutcome: fromPhase === "idle" ? state.lastOutcome : "reset",
    };
    if (fromPhase !== "idle") {
      effects.push({
        type: "PHASE_CHANGED",
        from: fromPhase,
        to: "idle",
        runId: next.runId,
        kind: null,
      });
    }
    return { state: next, effects, accepted: true };
  }

  // For all other events, advance timer to event timestamp first.
  const current = advanceStateTo(state, nowMs, effects);

  if (event.type === "EMERGENCY") {
    if (current.phase !== "break" && current.phase !== "snooze") {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "invalid_phase",
      };
    }

    const fromPhase = current.phase;
    if (fromPhase === "break") {
      effects.push({
        type: "EXIT_BREAK",
        runId: current.runId,
        entryId: current.entryId,
        reason: "emergency",
      });
    }
    const next: PomodoroState = {
      ...current,
      runConfig: null,
      kind: null,
      phase: "idle",
      previousPhase: null,
      phaseStartedAtMs: nowMs,
      deadlineMs: null,
      pausedRemainingMs: null,
      snoozeCount: 0,
      escalationLevel: 0,
      lastOutcome: "emergency",
    };
    effects.push({
      type: "PHASE_CHANGED",
      from: fromPhase,
      to: "idle",
      runId: next.runId,
      kind: null,
    });
    return { state: next, effects, accepted: true };
  }

  if (event.type === "START" || event.type === "DEMO") {
    if (current.phase !== "idle") {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "busy",
      };
    }

    const kind: SessionKind = event.type === "DEMO" ? "demo" : "normal";
    const runConfig: PomodoroConfig =
      kind === "demo"
        ? { ...DEMO_RUN_CONFIG }
        : sanitizePomodoroConfig(current.savedConfig, {
            allowCustomSnoozeSeconds: true,
          });
    const nextRunId = current.runId + 1;
    const deadlineMs = nowMs + runConfig.focusSeconds * 1000;
    const startPhase: PomodoroPhase =
      runConfig.focusSeconds <= runConfig.warnSeconds ? "warn" : "focus";

    const next: PomodoroState = {
      ...current,
      runConfig,
      runId: nextRunId,
      kind,
      phase: startPhase,
      previousPhase: null,
      phaseStartedAtMs: nowMs,
      deadlineMs,
      pausedRemainingMs: null,
      snoozeCount: 0,
      escalationLevel: 0,
      lastOutcome: "none",
    };
    effects.push({
      type: "PHASE_CHANGED",
      from: "idle",
      to: startPhase,
      runId: nextRunId,
      kind,
    });
    return { state: next, effects, accepted: true };
  }

  if (event.type === "PREVIEW") {
    if (event.breakModeId && event.breakModeId !== "giant-takeover") {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "mode_unavailable",
      };
    }
    if (current.phase !== "idle") {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "busy",
      };
    }

    const runConfig: PomodoroConfig = { ...PREVIEW_RUN_CONFIG };
    const nextRunId = current.runId + 1;
    const nextEntryId = current.entryId + 1;
    const breakMs = runConfig.breakSeconds * 1000;

    const next: PomodoroState = {
      ...current,
      runConfig,
      runId: nextRunId,
      entryId: nextEntryId,
      kind: "preview",
      phase: "break",
      previousPhase: null,
      phaseStartedAtMs: nowMs,
      deadlineMs: nowMs + breakMs,
      pausedRemainingMs: null,
      snoozeCount: 0,
      escalationLevel: 0,
      lastOutcome: "none",
    };
    effects.push({
      type: "PHASE_CHANGED",
      from: "idle",
      to: "break",
      runId: nextRunId,
      kind: "preview",
    });
    effects.push({
      type: "ENTER_BREAK",
      runId: nextRunId,
      entryId: nextEntryId,
      breakModeId: "giant-takeover",
      escalated: false,
      kind: "preview",
      remainingMs: breakMs,
    });
    return { state: next, effects, accepted: true };
  }

  if (event.type === "SNOOZE") {
    if (current.phase !== "break" || current.runConfig === null) {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "invalid_phase",
      };
    }
    if (
      current.snoozeCount >= current.runConfig.maxSnoozes ||
      current.runConfig.snoozeSeconds <= 0
    ) {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "snooze_exhausted",
      };
    }

    const exitedEntryId = current.entryId;
    const next: PomodoroState = {
      ...current,
      phase: "snooze",
      phaseStartedAtMs: nowMs,
      deadlineMs: nowMs + current.runConfig.snoozeSeconds * 1000,
      snoozeCount: current.snoozeCount + 1,
    };
    effects.push({
      type: "EXIT_BREAK",
      runId: current.runId,
      entryId: exitedEntryId,
      reason: "snooze",
    });
    effects.push({
      type: "PHASE_CHANGED",
      from: "break",
      to: "snooze",
      runId: current.runId,
      kind: current.kind,
    });
    return { state: next, effects, accepted: true };
  }

  if (event.type === "FINISH") {
    if (
      (event.runId !== undefined && event.runId !== current.runId) ||
      (event.entryId !== undefined && event.entryId !== current.entryId)
    ) {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "stale_entry",
      };
    }
    if (current.phase !== "break") {
      return {
        state: current,
        effects,
        accepted: false,
        rejectReason: "invalid_phase",
      };
    }

    const kind = current.kind ?? "normal";
    const counted = kind === "normal";
    const outcome: SessionOutcome =
      kind === "normal"
        ? "completed"
        : kind === "demo"
          ? "demo_completed"
          : "preview_completed";
    const completedRunId = current.runId;
    const completedEntryId = current.entryId;

    const next: PomodoroState = {
      ...current,
      runConfig: null,
      kind: null,
      phase: "idle",
      previousPhase: null,
      phaseStartedAtMs: nowMs,
      deadlineMs: null,
      pausedRemainingMs: null,
      snoozeCount: 0,
      escalationLevel: 0,
      completedCycles: current.completedCycles + (counted ? 1 : 0),
      lastOutcome: outcome,
    };

    effects.push({
      type: "EXIT_BREAK",
      runId: completedRunId,
      entryId: completedEntryId,
      reason: "complete",
    });
    effects.push({
      type: "PHASE_CHANGED",
      from: "break",
      to: "idle",
      runId: completedRunId,
      kind: null,
    });
    effects.push({
      type: "BREAK_COMPLETED",
      runId: completedRunId,
      kind,
      counted,
    });
    return { state: next, effects, accepted: true };
  }

  return { state: current, effects, accepted: false, rejectReason: "noop" };
}

export interface PomodoroCallbacks {
  onPhaseChange?: (snapshot: PomodoroSnapshot) => void;
  onBreakStart?: (snapshot: PomodoroSnapshot) => void;
  onBreakComplete?: (snapshot: PomodoroSnapshot) => void;
}

/**
 * Deterministic stateful facade over `transitionPomodoro` preserving
 * simple unit-test ergonomics with an internal virtual millisecond clock.
 */
export class PomodoroEngine {
  private state: PomodoroState;
  private nowMs = 0;
  private callbacks: PomodoroCallbacks;

  constructor(
    initialConfig?: Partial<PomodoroConfig>,
    callbacks: PomodoroCallbacks = {}
  ) {
    this.state = createPomodoroState(initialConfig, 0, {
      allowCustomSnoozeSeconds: true,
    });
    this.callbacks = callbacks;
  }

  public getState(): PomodoroState {
    return this.state;
  }

  public getSnapshot(): PomodoroSnapshot {
    return derivePomodoroSnapshot(this.state, this.nowMs);
  }

  public updateConfig(patch: Partial<PomodoroConfig>): PomodoroSnapshot {
    this.dispatch({ type: "UPDATE_SAVED_CONFIG", config: patch });
    return this.getSnapshot();
  }

  public startFocus(): PomodoroSnapshot {
    this.dispatch({ type: "START" });
    return this.getSnapshot();
  }

  public startDemo(): PomodoroSnapshot {
    this.dispatch({ type: "DEMO" });
    return this.getSnapshot();
  }

  public startPreview(breakModeId?: BreakModeId): PomodoroSnapshot {
    this.dispatch({ type: "PREVIEW", breakModeId });
    return this.getSnapshot();
  }

  public reset(): PomodoroSnapshot {
    this.dispatch({ type: "RESET" });
    return this.getSnapshot();
  }

  public emergencyExit(): PomodoroSnapshot {
    this.dispatch({ type: "EMERGENCY" });
    return this.getSnapshot();
  }

  public tick(deltaSeconds = 1): PomodoroSnapshot {
    if (deltaSeconds <= 0) return this.getSnapshot();
    this.nowMs += deltaSeconds * 1000;
    this.dispatch({ type: "TICK" });
    return this.getSnapshot();
  }

  public tickMs(deltaMs: number): PomodoroSnapshot {
    if (deltaMs <= 0) return this.getSnapshot();
    this.nowMs += deltaMs;
    this.dispatch({ type: "TICK" });
    return this.getSnapshot();
  }

  public snooze(): boolean {
    const res = this.dispatch({ type: "SNOOZE" });
    return res.accepted;
  }

  public canSnooze(): boolean {
    return this.getSnapshot().canSnooze;
  }

  public completeBreak(): PomodoroSnapshot {
    this.dispatch({ type: "FINISH" });
    return this.getSnapshot();
  }

  public enterStealth(): PomodoroSnapshot {
    this.dispatch({ type: "HIDE" });
    return this.getSnapshot();
  }

  public exitStealth(): PomodoroSnapshot {
    this.dispatch({ type: "SHOW" });
    return this.getSnapshot();
  }

  private dispatch(event: PomodoroEvent): PomodoroTransitionResult {
    const res = transitionPomodoro(this.state, event, this.nowMs);
    this.state = res.state;
    const snap = derivePomodoroSnapshot(this.state, this.nowMs);
    for (const effect of res.effects) {
      if (effect.type === "PHASE_CHANGED") {
        this.callbacks.onPhaseChange?.(snap);
      } else if (effect.type === "ENTER_BREAK") {
        this.callbacks.onBreakStart?.(snap);
      } else if (effect.type === "BREAK_COMPLETED") {
        this.callbacks.onBreakComplete?.(snap);
      }
    }
    return res;
  }
}

export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function clampInt(
  val: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}
