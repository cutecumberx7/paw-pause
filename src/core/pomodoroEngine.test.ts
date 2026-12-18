import { describe, expect, it, vi } from "vitest";
import { migrateAppSettings } from "./appSettings";
import {
  DEFAULT_POMODORO_CONFIG,
  PomodoroEngine,
  computeNextBoundaryMs,
  createPomodoroState,
  derivePomodoroSnapshot,
  formatTime,
  transitionPomodoro,
  validatePomodoroConfig,
} from "./pomodoroEngine";

describe("PomodoroEngine & pure transitions (TC-POMO-01 ~ TC-POMO-07)", () => {
  it("TC-POMO-01: initializes in idle with focusSeconds", () => {
    const engine = new PomodoroEngine({ focusSeconds: 1500, warnSeconds: 60 });
    const snap = engine.getSnapshot();
    expect(snap.phase).toBe("idle");
    expect(snap.remainingSeconds).toBe(1500);
    expect(snap.completedCycles).toBe(0);
  });

  it("TC-POMO-02/03/07: classic 25/5 exact boundaries (1439s focus, 1440s warn, 1500s break, 1800s complete once)", () => {
    let state = createPomodoroState(DEFAULT_POMODORO_CONFIG, 0);
    const startRes = transitionPomodoro(state, { type: "START" }, 0);
    expect(startRes.accepted).toBe(true);
    state = startRes.state;

    // 1439s -> remaining 61s -> still focus
    const at1439 = transitionPomodoro(state, { type: "TICK" }, 1439_000);
    state = at1439.state;
    expect(state.phase).toBe("focus");
    expect(derivePomodoroSnapshot(state, 1439_000).remainingSeconds).toBe(61);

    // 1440s -> remaining 60s -> enters warn
    const at1440 = transitionPomodoro(state, { type: "TICK" }, 1440_000);
    state = at1440.state;
    expect(state.phase).toBe("warn");
    expect(derivePomodoroSnapshot(state, 1440_000).remainingSeconds).toBe(60);

    // 1500s -> enters break
    const at1500 = transitionPomodoro(state, { type: "TICK" }, 1500_000);
    state = at1500.state;
    expect(state.phase).toBe("break");
    expect(derivePomodoroSnapshot(state, 1500_000).remainingSeconds).toBe(300);
    expect(at1500.effects.some((e) => e.type === "ENTER_BREAK")).toBe(true);

    // 1800s -> completes once
    const at1800 = transitionPomodoro(state, { type: "TICK" }, 1800_000);
    state = at1800.state;
    expect(state.phase).toBe("idle");
    expect(state.completedCycles).toBe(1);
    expect(
      at1800.effects.filter((e) => e.type === "BREAK_COMPLETED")
    ).toHaveLength(1);

    // Extra ticks at 1801s do not double-count
    const at1801 = transitionPomodoro(state, { type: "TICK" }, 1801_000);
    expect(at1801.state.completedCycles).toBe(1);
  });

  it("Section 1.2: 15-second demo script runs exact timeline without altering formal 25/5 or completedCycles", () => {
    let state = createPomodoroState(DEFAULT_POMODORO_CONFIG, 0);

    // 0.0s: DEMO starts focus 00:05
    let res = transitionPomodoro(state, { type: "DEMO" }, 0);
    expect(res.accepted).toBe(true);
    state = res.state;
    expect(state.phase).toBe("focus");
    expect(formatTime(derivePomodoroSnapshot(state, 0).remainingSeconds)).toBe(
      "00:05"
    );

    // 2.0s: warn 00:03
    res = transitionPomodoro(state, { type: "TICK" }, 2000);
    state = res.state;
    expect(state.phase).toBe("warn");
    expect(
      formatTime(derivePomodoroSnapshot(state, 2000).remainingSeconds)
    ).toBe("00:03");

    // 5.0s: break 00:05 (canSnooze = true)
    res = transitionPomodoro(state, { type: "TICK" }, 5000);
    state = res.state;
    expect(state.phase).toBe("break");
    const snap5 = derivePomodoroSnapshot(state, 5000);
    expect(formatTime(snap5.remainingSeconds)).toBe("00:05");
    expect(snap5.canSnooze).toBe(true);

    // 6.0s: user clicks snooze -> snooze 00:04
    res = transitionPomodoro(state, { type: "SNOOZE" }, 6000);
    expect(res.accepted).toBe(true);
    state = res.state;
    expect(state.phase).toBe("snooze");
    expect(
      formatTime(derivePomodoroSnapshot(state, 6000).remainingSeconds)
    ).toBe("00:04");
    expect(
      res.effects.some((e) => e.type === "EXIT_BREAK" && e.reason === "snooze")
    ).toBe(true);

    // Cannot finish/complete during snooze!
    const finishInSnooze = transitionPomodoro(state, { type: "FINISH" }, 7000);
    expect(finishInSnooze.accepted).toBe(false);
    expect(finishInSnooze.state.phase).toBe("snooze");
    expect(finishInSnooze.state.completedCycles).toBe(0);

    // 10.0s: snooze ends -> escalated break 00:05 (canSnooze = false)
    res = transitionPomodoro(state, { type: "TICK" }, 10_000);
    state = res.state;
    expect(state.phase).toBe("break");
    const snap10 = derivePomodoroSnapshot(state, 10_000);
    expect(snap10.escalationLevel).toBe(1);
    expect(snap10.canSnooze).toBe(false);
    expect(formatTime(snap10.remainingSeconds)).toBe("00:05");

    // Second snooze rejected
    const secondSnooze = transitionPomodoro(state, { type: "SNOOZE" }, 11_000);
    expect(secondSnooze.accepted).toBe(false);
    expect(secondSnooze.rejectReason).toBe("snooze_exhausted");

    // 15.0s: demo ends naturally -> idle, formal 25/5 & completedCycles untouched
    res = transitionPomodoro(state, { type: "TICK" }, 15_000);
    state = res.state;
    expect(state.phase).toBe("idle");
    expect(state.lastOutcome).toBe("demo_completed");
    expect(state.completedCycles).toBe(0);
    expect(state.savedConfig.focusSeconds).toBe(1500);
    expect(state.savedConfig.breakSeconds).toBe(300);
  });

  it("handles delayed wake-up across segments (7.2s shows 00:03 break; 12s returns idle without popup)", () => {
    // Wake at 7.2s during demo (5s focus + 5s break) -> 2.8s remaining -> displays 00:03
    let s1 = createPomodoroState(DEFAULT_POMODORO_CONFIG, 0);
    s1 = transitionPomodoro(s1, { type: "DEMO" }, 0).state;
    const wake72 = transitionPomodoro(s1, { type: "TICK" }, 7200);
    expect(wake72.state.phase).toBe("break");
    const snap72 = derivePomodoroSnapshot(wake72.state, 7200);
    expect(snap72.remainingMs).toBe(2800);
    expect(snap72.remainingSeconds).toBe(3);
    expect(formatTime(snap72.remainingSeconds)).toBe("00:03");
    expect(wake72.effects.some((e) => e.type === "ENTER_BREAK")).toBe(true);

    // Wake at 12.0s -> already expired, go straight to idle, NO ENTER_BREAK!
    let s2 = createPomodoroState(DEFAULT_POMODORO_CONFIG, 0);
    s2 = transitionPomodoro(s2, { type: "DEMO" }, 0).state;
    const wake12 = transitionPomodoro(s2, { type: "TICK" }, 12_000);
    expect(wake12.state.phase).toBe("idle");
    expect(wake12.effects.some((e) => e.type === "ENTER_BREAK")).toBe(false);
  });

  it("TC-POMO-04 & TC-POMO-05: engine facade supports snooze escalation and blocks second snooze", () => {
    const onBreakStart = vi.fn();
    const engine = new PomodoroEngine(
      {
        focusSeconds: 5,
        warnSeconds: 2,
        breakSeconds: 6,
        snoozeSeconds: 4,
        maxSnoozes: 1,
      },
      { onBreakStart }
    );

    engine.startFocus();
    engine.tick(5);
    expect(engine.getSnapshot().phase).toBe("break");
    expect(onBreakStart).toHaveBeenCalledTimes(1);
    expect(engine.canSnooze()).toBe(true);

    expect(engine.snooze()).toBe(true);
    expect(engine.getSnapshot().phase).toBe("snooze");
    expect(engine.getSnapshot().snoozeCount).toBe(1);

    engine.tick(4);
    expect(engine.getSnapshot().phase).toBe("break");
    expect(engine.getSnapshot().escalationLevel).toBe(1);
    expect(onBreakStart).toHaveBeenCalledTimes(2);

    expect(engine.canSnooze()).toBe(false);
    expect(engine.snooze()).toBe(false);
  });

  it("TC-POMO-06: HIDE freezes focus/warn and aborts break/snooze/preview; EMERGENCY ignores focus", () => {
    let state = createPomodoroState(
      { focusSeconds: 10, warnSeconds: 3, breakSeconds: 5 },
      0
    );
    state = transitionPomodoro(state, { type: "START" }, 0).state;

    // Emergency during focus must NOT disturb focus!
    const emInFocus = transitionPomodoro(state, { type: "EMERGENCY" }, 2000);
    expect(emInFocus.accepted).toBe(false);
    expect(emInFocus.state.phase).toBe("focus");

    // Hide at 3.5s -> 6.5s preserved
    const hidden = transitionPomodoro(state, { type: "HIDE" }, 3500);
    state = hidden.state;
    expect(state.phase).toBe("stealth_pause");
    expect(state.pausedRemainingMs).toBe(6500);

    // Show 10s later -> restores focus with 6.5s left
    const shown = transitionPomodoro(state, { type: "SHOW" }, 13_500);
    state = shown.state;
    expect(state.phase).toBe("focus");
    expect(derivePomodoroSnapshot(state, 13_500).remainingMs).toBe(6500);

    // Advance into break, then hide -> aborts to idle on show
    state = transitionPomodoro(state, { type: "TICK" }, 20_000).state;
    expect(state.phase).toBe("break");
    const hideBreak = transitionPomodoro(state, { type: "HIDE" }, 21_000);
    expect(
      hideBreak.effects.some((e) => e.type === "EXIT_BREAK" && e.reason === "hide")
    ).toBe(true);
    const showAfterAbort = transitionPomodoro(
      hideBreak.state,
      { type: "SHOW" },
      25_000
    );
    expect(showAfterAbort.state.phase).toBe("idle");
    expect(showAfterAbort.state.completedCycles).toBe(0);
  });

  it("computes exact next boundary timestamps and validates/migrates settings", () => {
    let state = createPomodoroState(DEFAULT_POMODORO_CONFIG, 0);
    state = transitionPomodoro(state, { type: "DEMO" }, 0).state;
    expect(computeNextBoundaryMs(state, 0)).toBe(1000);
    expect(computeNextBoundaryMs(state, 1200)).toBe(2000);

    const invalid = validatePomodoroConfig({
      focusSeconds: 5,
      warnSeconds: 5, // must be <= focusSeconds - 1
      breakSeconds: 3, // below 5s min
      maxSnoozes: 1,
      breakModeId: "giant-takeover",
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.warnSeconds).toBeTruthy();
    expect(invalid.errors.breakSeconds).toBeTruthy();

    const migratedDemo = migrateAppSettings({
      presetId: "demo",
      focusSeconds: 8,
      warnSeconds: 3,
      breakSeconds: 6,
      snoozeSeconds: 4,
      maxSnoozes: 1,
      breakModeId: "mischief-grab",
      petScale: 1.1,
    });
    expect(migratedDemo.presetId).toBe("classic");
    expect(migratedDemo.focusSeconds).toBe(1500);
    expect(migratedDemo.breakModeId).toBe("giant-takeover");
    expect(migratedDemo.petScale).toBe(1.1);
  });

  it("formats mm:ss cleanly", () => {
    expect(formatTime(1500)).toBe("25:00");
    expect(formatTime(65)).toBe("01:05");
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(-5)).toBe("00:00");
  });
});
