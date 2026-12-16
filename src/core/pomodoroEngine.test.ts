import { describe, expect, it, vi } from "vitest";
import { PomodoroEngine, formatTime } from "./pomodoroEngine";

describe("PomodoroEngine (TC-POMO-01 ~ TC-POMO-07)", () => {
  it("TC-POMO-01: initializes in idle with focusSeconds", () => {
    const engine = new PomodoroEngine({ focusSeconds: 1500, warnSeconds: 60 });
    const snap = engine.getSnapshot();
    expect(snap.phase).toBe("idle");
    expect(snap.remainingSeconds).toBe(1500);
    expect(snap.completedCycles).toBe(0);
  });

  it("TC-POMO-02: transitions from focus to warn when remaining <= warnSeconds", () => {
    const engine = new PomodoroEngine({
      focusSeconds: 10,
      warnSeconds: 3,
      breakSeconds: 5,
    });
    engine.startFocus();
    expect(engine.getSnapshot().phase).toBe("focus");

    engine.tick(6); // remaining = 4
    expect(engine.getSnapshot().phase).toBe("focus");

    engine.tick(1); // remaining = 3
    expect(engine.getSnapshot().phase).toBe("warn");
  });

  it("TC-POMO-03: transitions from warn to break at 0 and fires onBreakStart", () => {
    const onBreakStart = vi.fn();
    const engine = new PomodoroEngine(
      {
        focusSeconds: 5,
        warnSeconds: 2,
        breakSeconds: 6,
        breakModeId: "giant-takeover",
      },
      { onBreakStart }
    );

    engine.startFocus();
    engine.tick(3); // remaining = 2 -> warn
    expect(engine.getSnapshot().phase).toBe("warn");

    engine.tick(2); // remaining = 0 -> break
    const snap = engine.getSnapshot();
    expect(snap.phase).toBe("break");
    expect(snap.remainingSeconds).toBe(6);
    expect(onBreakStart).toHaveBeenCalledTimes(1);
    expect(onBreakStart.mock.calls[0][0].breakModeId).toBe("giant-takeover");
  });

  it("TC-POMO-04 & TC-POMO-05: supports snooze with escalation and respects maxSnoozes", () => {
    const engine = new PomodoroEngine({
      focusSeconds: 5,
      warnSeconds: 2,
      breakSeconds: 6,
      snoozeSeconds: 4,
      maxSnoozes: 1,
    });

    engine.startFocus();
    engine.tick(5);
    expect(engine.getSnapshot().phase).toBe("break");
    expect(engine.canSnooze()).toBe(true);

    // First snooze allowed
    expect(engine.snooze()).toBe(true);
    expect(engine.getSnapshot().phase).toBe("snooze");
    expect(engine.getSnapshot().snoozeCount).toBe(1);
    expect(engine.getSnapshot().remainingSeconds).toBe(4);

    // Snooze finishes -> back to break with escalationLevel = 1
    engine.tick(4);
    expect(engine.getSnapshot().phase).toBe("break");
    expect(engine.getSnapshot().escalationLevel).toBe(1);

    // Second snooze blocked
    expect(engine.canSnooze()).toBe(false);
    expect(engine.snooze()).toBe(false);
    expect(engine.getSnapshot().phase).toBe("break");
  });

  it("TC-POMO-06: stealth pause freezes timer and restores previous state (or aborts break)", () => {
    const engine = new PomodoroEngine({
      focusSeconds: 10,
      warnSeconds: 3,
      breakSeconds: 5,
    });

    engine.startFocus();
    engine.tick(3); // remaining = 7
    engine.enterStealth();
    expect(engine.getSnapshot().phase).toBe("stealth_pause");

    // Ticks during stealth do not decrement remainingSeconds
    engine.tick(5);
    expect(engine.getSnapshot().remainingSeconds).toBe(7);

    engine.exitStealth();
    expect(engine.getSnapshot().phase).toBe("focus");
    expect(engine.getSnapshot().remainingSeconds).toBe(7);

    // Abort break on boss-key stealth
    engine.tick(7);
    expect(engine.getSnapshot().phase).toBe("break");
    engine.enterStealth(true);
    engine.exitStealth();
    expect(engine.getSnapshot().phase).toBe("idle");
  });

  it("TC-POMO-07: completes break naturally and increments completedCycles", () => {
    const onBreakComplete = vi.fn();
    const engine = new PomodoroEngine(
      { focusSeconds: 4, warnSeconds: 2, breakSeconds: 3 },
      { onBreakComplete }
    );

    engine.startFocus();
    engine.tick(4);
    expect(engine.getSnapshot().phase).toBe("break");

    engine.tick(3);
    const snap = engine.getSnapshot();
    expect(snap.phase).toBe("idle");
    expect(snap.completedCycles).toBe(1);
    expect(onBreakComplete).toHaveBeenCalledTimes(1);
  });

  it("formats mm:ss cleanly", () => {
    expect(formatTime(1500)).toBe("25:00");
    expect(formatTime(65)).toBe("01:05");
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(-5)).toBe("00:00");
  });
});
