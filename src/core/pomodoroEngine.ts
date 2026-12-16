export type PomodoroPhase =
  | "idle"
  | "focus"
  | "warn"
  | "break"
  | "snooze"
  | "stealth_pause";

export type BreakModeId = "giant-takeover" | "mischief-grab" | string;

export interface PomodoroConfig {
  /** Total focus duration in seconds. */
  focusSeconds: number;
  /** Threshold before focus ends to enter buildup warning phase. */
  warnSeconds: number;
  /** Standard break duration in seconds. */
  breakSeconds: number;
  /** Snooze ("5 more minutes") grace duration in seconds. */
  snoozeSeconds: number;
  /** Maximum allowed snoozes per cycle before forcing rest. */
  maxSnoozes: number;
  /** Active break mode plugin ID. */
  breakModeId: BreakModeId;
}

export interface PomodoroPreset {
  id: string;
  label: string;
  description: string;
  config: Omit<PomodoroConfig, "breakModeId">;
}

export const POMODORO_PRESETS: PomodoroPreset[] = [
  {
    id: "classic",
    label: "经典 25/5",
    description: "25 分钟专注 + 5 分钟休息（剩余 60s 蓄力预警）",
    config: {
      focusSeconds: 25 * 60,
      warnSeconds: 60,
      breakSeconds: 5 * 60,
      snoozeSeconds: 5 * 60,
      maxSnoozes: 1,
    },
  },
  {
    id: "deep",
    label: "深度 50/10",
    description: "50 分钟深度工作 + 10 分钟大休息",
    config: {
      focusSeconds: 50 * 60,
      warnSeconds: 60,
      breakSeconds: 10 * 60,
      snoozeSeconds: 5 * 60,
      maxSnoozes: 1,
    },
  },
  {
    id: "demo",
    label: "极速体验 8s",
    description: "8 秒专注（剩余 3s 蓄力）+ 6 秒霸屏演示，便于测试",
    config: {
      focusSeconds: 8,
      warnSeconds: 3,
      breakSeconds: 6,
      snoozeSeconds: 4,
      maxSnoozes: 1,
    },
  },
];

export interface PomodoroSnapshot {
  phase: PomodoroPhase;
  previousPhase: PomodoroPhase | null;
  remainingSeconds: number;
  totalSeconds: number;
  snoozeCount: number;
  escalationLevel: number;
  completedCycles: number;
  breakModeId: BreakModeId;
  config: PomodoroConfig;
}

export interface PomodoroCallbacks {
  onPhaseChange?: (snapshot: PomodoroSnapshot) => void;
  onBreakStart?: (snapshot: PomodoroSnapshot) => void;
  onBreakComplete?: (snapshot: PomodoroSnapshot) => void;
}

export class PomodoroEngine {
  private config: PomodoroConfig;
  private phase: PomodoroPhase = "idle";
  private previousPhase: PomodoroPhase | null = null;
  private remainingSeconds: number;
  private totalSeconds: number;
  private snoozeCount = 0;
  private escalationLevel = 0;
  private completedCycles = 0;
  private callbacks: PomodoroCallbacks;

  constructor(
    initialConfig?: Partial<PomodoroConfig>,
    callbacks: PomodoroCallbacks = {}
  ) {
    const base = POMODORO_PRESETS[0].config;
    this.config = {
      ...base,
      breakModeId: "giant-takeover",
      ...initialConfig,
    };
    this.remainingSeconds = this.config.focusSeconds;
    this.totalSeconds = this.config.focusSeconds;
    this.callbacks = callbacks;
  }

  public getSnapshot(): PomodoroSnapshot {
    return {
      phase: this.phase,
      previousPhase: this.previousPhase,
      remainingSeconds: this.remainingSeconds,
      totalSeconds: this.totalSeconds,
      snoozeCount: this.snoozeCount,
      escalationLevel: this.escalationLevel,
      completedCycles: this.completedCycles,
      breakModeId: this.config.breakModeId,
      config: { ...this.config },
    };
  }

  public updateConfig(patch: Partial<PomodoroConfig>): PomodoroSnapshot {
    this.config = { ...this.config, ...patch };
    if (this.phase === "idle") {
      this.remainingSeconds = this.config.focusSeconds;
      this.totalSeconds = this.config.focusSeconds;
    }
    return this.getSnapshot();
  }

  public startFocus(): PomodoroSnapshot {
    this.snoozeCount = 0;
    this.escalationLevel = 0;
    this.remainingSeconds = this.config.focusSeconds;
    this.totalSeconds = this.config.focusSeconds;
    const nextPhase: PomodoroPhase =
      this.remainingSeconds <= this.config.warnSeconds ? "warn" : "focus";
    this.transitionTo(nextPhase);
    return this.getSnapshot();
  }

  public reset(): PomodoroSnapshot {
    this.snoozeCount = 0;
    this.escalationLevel = 0;
    this.previousPhase = null;
    this.remainingSeconds = this.config.focusSeconds;
    this.totalSeconds = this.config.focusSeconds;
    this.transitionTo("idle");
    return this.getSnapshot();
  }

  /**
   * Advance the timer by `deltaSeconds` (default 1s).
   * Pure deterministic step function for both real intervals and unit tests.
   */
  public tick(deltaSeconds = 1): PomodoroSnapshot {
    if (deltaSeconds <= 0) return this.getSnapshot();
    if (this.phase === "idle" || this.phase === "stealth_pause") {
      return this.getSnapshot();
    }

    this.remainingSeconds = Math.max(0, this.remainingSeconds - deltaSeconds);

    if (this.phase === "focus") {
      if (this.remainingSeconds === 0) {
        this.enterBreak();
      } else if (this.remainingSeconds <= this.config.warnSeconds) {
        this.transitionTo("warn");
      }
      return this.getSnapshot();
    }

    if (this.phase === "warn") {
      if (this.remainingSeconds === 0) {
        this.enterBreak();
      }
      return this.getSnapshot();
    }

    if (this.phase === "snooze") {
      if (this.remainingSeconds === 0) {
        this.escalationLevel += 1;
        this.enterBreak();
      }
      return this.getSnapshot();
    }

    if (this.phase === "break") {
      if (this.remainingSeconds === 0) {
        this.completeBreak();
      }
      return this.getSnapshot();
    }

    return this.getSnapshot();
  }

  /**
   * Request a grace period ("5 more minutes") during break takeover.
   * Returns false if snooze limit has already been reached.
   */
  public snooze(): boolean {
    if (this.phase !== "break") return false;
    if (this.snoozeCount >= this.config.maxSnoozes) return false;

    this.snoozeCount += 1;
    this.remainingSeconds = this.config.snoozeSeconds;
    this.totalSeconds = this.config.snoozeSeconds;
    this.transitionTo("snooze");
    return true;
  }

  public canSnooze(): boolean {
    return this.phase === "break" && this.snoozeCount < this.config.maxSnoozes;
  }

  /**
   * Complete the current break (either naturally or via interactive unlock).
   */
  public completeBreak(): PomodoroSnapshot {
    if (this.phase !== "break" && this.phase !== "snooze") {
      return this.getSnapshot();
    }
    this.completedCycles += 1;
    this.snoozeCount = 0;
    this.escalationLevel = 0;
    this.remainingSeconds = this.config.focusSeconds;
    this.totalSeconds = this.config.focusSeconds;
    this.transitionTo("idle");
    this.callbacks.onBreakComplete?.(this.getSnapshot());
    return this.getSnapshot();
  }

  /**
   * Boss key or Do-Not-Disturb suspension.
   * If `abortBreak` is true while in break phase, safely exits break to idle.
   */
  public enterStealth(abortBreak = false): PomodoroSnapshot {
    if (this.phase === "stealth_pause") return this.getSnapshot();
    if (abortBreak && (this.phase === "break" || this.phase === "snooze")) {
      this.previousPhase = "idle";
      this.remainingSeconds = this.config.focusSeconds;
      this.totalSeconds = this.config.focusSeconds;
      this.snoozeCount = 0;
      this.escalationLevel = 0;
    } else {
      this.previousPhase = this.phase;
    }
    this.transitionTo("stealth_pause");
    return this.getSnapshot();
  }

  public exitStealth(): PomodoroSnapshot {
    if (this.phase !== "stealth_pause") return this.getSnapshot();
    const restore = this.previousPhase ?? "idle";
    this.previousPhase = null;
    this.transitionTo(restore);
    return this.getSnapshot();
  }

  private enterBreak(): void {
    this.remainingSeconds = this.config.breakSeconds;
    this.totalSeconds = this.config.breakSeconds;
    this.transitionTo("break");
    this.callbacks.onBreakStart?.(this.getSnapshot());
  }

  private transitionTo(next: PomodoroPhase): void {
    if (this.phase === next) return;
    this.phase = next;
    this.callbacks.onPhaseChange?.(this.getSnapshot());
  }
}

export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
