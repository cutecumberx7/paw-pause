import { describe, expect, it, vi } from "vitest";
import { BreakModeRegistry, type BreakModePlugin } from "./breakModes";
import { DEFAULT_POMODORO_CONFIG } from "./pomodoroEngine";
import type { BridgeResult, ShellState, WindowModeRequest } from "./protocol";
import {
  SessionController,
  type MonotonicClock,
  type SessionWindowBridge,
  type TimerScheduler,
} from "./sessionController";

class FakeClockAndScheduler implements MonotonicClock, TimerScheduler {
  public currentMs = 0;
  private nextId = 1;
  private timers = new Map<number, { fireAt: number; fn: () => void }>();

  public now(): number {
    return this.currentMs;
  }

  public setTimeout(fn: () => void, delayMs: number): number {
    const id = this.nextId++;
    this.timers.set(id, { fireAt: this.currentMs + Math.max(0, delayMs), fn });
    return id;
  }

  public clearTimeout(id: number): void {
    this.timers.delete(id);
  }

  public advanceBy(deltaMs: number): void {
    const target = this.currentMs + deltaMs;
    while (true) {
      let earliestId: number | null = null;
      let earliestAt = Infinity;
      for (const [id, entry] of this.timers.entries()) {
        if (entry.fireAt <= target && entry.fireAt < earliestAt) {
          earliestAt = entry.fireAt;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const item = this.timers.get(earliestId)!;
      this.timers.delete(earliestId);
      this.currentMs = item.fireAt;
      item.fn();
    }
    this.currentMs = target;
  }
}

function createFakeBridge(clock: MonotonicClock) {
  let shellRevision = 1;
  let visible = true;
  let mode: "compact" | "takeover" = "compact";
  let runId = 0;
  let entryId = 0;
  let hiddenTotalMs = 0;
  let hiddenSinceMs: number | null = null;
  let lastHideRevision = 0;
  let cancelRevision = 0;
  let pendingResolve: ((res: BridgeResult<ShellState>) => void) | null = null;
  let deferTakeover = false;

  const makeShell = (reason: string): ShellState => ({
    shellRevision,
    visible,
    mode,
    clickThrough: false,
    reason,
    runId,
    entryId,
    shortcutAvailable: true,
    nowMs: clock.now(),
    hiddenTotalMs,
    hiddenSinceMs,
    lastHideRevision,
    cancelRevision,
    scaleFactor: 1,
    workArea: { x: 0, y: 0, width: 1280, height: 720 },
    compactRect: { x: 996, y: 401, width: 260, height: 295 },
    takeoverOrigin: mode === "takeover" ? { x: 1126, y: 641 } : null,
  });

  const modeCalls: WindowModeRequest[] = [];

  const bridge: SessionWindowBridge = {
    async getShellState() {
      return { ok: true, value: makeShell("query") };
    },
    async setWindowMode(req) {
      modeCalls.push(req);
      if (req.mode === "takeover" && deferTakeover) {
        return new Promise<BridgeResult<ShellState>>((resolve) => {
          pendingResolve = resolve;
        });
      }
      shellRevision += 1;
      mode = req.mode;
      runId = req.runId;
      entryId = req.entryId;
      return { ok: true, value: makeShell(`mode:${req.mode}`) };
    },
    async setVisibility(nextVisible, reason = "toggle") {
      if (nextVisible === visible) {
        return { ok: true, value: makeShell("noop") };
      }
      shellRevision += 1;
      if (!nextVisible) {
        visible = false;
        mode = "compact";
        hiddenSinceMs = clock.now();
        lastHideRevision += 1;
      } else {
        if (hiddenSinceMs !== null) {
          hiddenTotalMs += Math.max(0, clock.now() - hiddenSinceMs);
          hiddenSinceMs = null;
        }
        visible = true;
      }
      return { ok: true, value: makeShell(reason) };
    },
    async setClickThrough() {
      return { ok: true, value: makeShell("click_through") };
    },
    async hideStudioWindow() {
      return { ok: true, value: undefined };
    },
  };

  return {
    bridge,
    modeCalls,
    setDeferTakeover(v: boolean) {
      deferTakeover = v;
    },
    resolveDeferredTakeover() {
      if (pendingResolve) {
        shellRevision += 1;
        mode = "takeover";
        const r = pendingResolve;
        pendingResolve = null;
        r({ ok: true, value: makeShell("late_takeover_ack") });
      }
    },
    simulateNativeHideAndShow() {
      shellRevision += 2;
      lastHideRevision += 1;
      mode = "compact";
      visible = true;
      return makeShell("merged_hide_show");
    },
  };
}

describe("SessionController (Section 8.1)", () => {
  it("rejects demo/preview while normal session is running and applies config updates on next run", async () => {
    const clock = new FakeClockAndScheduler();
    const { bridge } = createFakeBridge(clock);
    const controller = new SessionController({
      clock,
      scheduler: clock,
      bridge,
      initialConfig: DEFAULT_POMODORO_CONFIG,
    });
    await controller.initialize();

    const startReply = await controller.handleRequest({
      requestId: "req-start-1",
      action: "start",
      profileRevision: 1,
    });
    expect(startReply.result?.ok).toBe(true);
    expect(controller.getSnapshot().phase).toBe("focus");

    clock.advanceBy(10_000);
    expect(controller.getSnapshot().remainingSeconds).toBe(1490);

    // Demo & preview while busy must be rejected without touching timer
    const demoReply = await controller.handleRequest({
      requestId: "req-demo-busy",
      action: "demo",
    });
    expect(demoReply.result?.ok).toBe(false);
    expect(demoReply.result?.error).toBe("busy");

    const previewReply = await controller.handleRequest({
      requestId: "req-preview-busy",
      action: "preview",
    });
    expect(previewReply.result?.ok).toBe(false);
    expect(previewReply.result?.error).toBe("busy");
    expect(controller.getSnapshot().remainingSeconds).toBe(1490);

    // Config change mid-run only applies to next run
    controller.applyProfileUpdate(
      2,
      { ...DEFAULT_POMODORO_CONFIG, focusSeconds: 600, warnSeconds: 30 },
      "builtin-orange-cat"
    );
    expect(controller.getSnapshot().remainingSeconds).toBe(1490);

    controller.reset();
    expect(controller.getSnapshot().remainingSeconds).toBe(600);
    controller.dispose();
  });

  it("reloads newer profileRevision when start request arrives before profile-changed notification", async () => {
    const clock = new FakeClockAndScheduler();
    const { bridge } = createFakeBridge(clock);
    const onReloadProfile = vi.fn().mockResolvedValue({
      profileRevision: 5,
      config: {
        ...DEFAULT_POMODORO_CONFIG,
        focusSeconds: 180,
        warnSeconds: 20,
        breakSeconds: 60,
      },
      activePetId: "builtin-chaos-goose",
    });

    const controller = new SessionController({
      clock,
      scheduler: clock,
      bridge,
      initialProfileRevision: 1,
      onReloadProfile,
    });
    await controller.initialize();

    const reply = await controller.handleRequest({
      requestId: "req-start-newer",
      action: "start",
      profileRevision: 5,
    });
    expect(onReloadProfile).toHaveBeenCalledWith(5);
    expect(reply.result?.ok).toBe(true);
    expect(reply.snapshot.remainingSeconds).toBe(180);
    expect(reply.profileRevision).toBe(5);

    // Duplicate requestId replays original reply without restarting
    clock.advanceBy(2000);
    const duplicate = await controller.handleRequest({
      requestId: "req-start-newer",
      action: "start",
      profileRevision: 5,
    });
    expect(duplicate.replyTo).toBe("req-start-newer");
    expect(controller.getSnapshot().remainingSeconds).toBe(178);
    controller.dispose();
  });

  it("invokes break mode plugin onEnter twice and onExit twice across snooze escalation, and rejects unavailable mode", async () => {
    const clock = new FakeClockAndScheduler();
    const { bridge } = createFakeBridge(clock);
    const onEnter = vi.fn().mockReturnValue({ promptText: "歇一会儿" });
    const onTick = vi.fn();
    const onExit = vi.fn();
    const spyPlugin: BreakModePlugin = {
      id: "giant-takeover",
      name: "巨宠霸屏",
      tagline: "test",
      milestone: "M1",
      availableInCurrentBuild: true,
      prompts: ["歇一会儿"],
      escalatedPrompts: ["说好了，这次要歇一会儿"],
      onEnter,
      onTick,
      onInteract: () => ({ type: "none" }),
      onExit,
    };
    const registry = new BreakModeRegistry([spyPlugin]);
    const controller = new SessionController({
      clock,
      scheduler: clock,
      bridge,
      registry,
    });
    await controller.initialize();

    // Unavailable mode rejected
    const badMode = await controller.handleRequest({
      requestId: "req-bad-mode",
      action: "preview",
      breakModeId: "mischief-grab",
    });
    expect(badMode.result?.ok).toBe(false);
    expect(badMode.result?.error).toBe("mode_unavailable");

    // Run full 15s demo with 1 snooze
    expect(controller.startDemo().ok).toBe(true);
    clock.advanceBy(5000); // enters break #1
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(0);

    clock.advanceBy(1000);
    expect(controller.snooze().ok).toBe(true); // exits break #1
    expect(onExit).toHaveBeenCalledTimes(1);

    clock.advanceBy(4000); // enters break #2 (escalated)
    expect(onEnter).toHaveBeenCalledTimes(2);
    expect(onEnter.mock.calls[1][0].escalated).toBe(true);

    clock.advanceBy(5000); // exits break #2 naturally
    expect(onExit).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().phase).toBe("idle");
    controller.dispose();
  });

  it("deduplicates concurrent finish + expiry and ignores stale takeover ack after hide", async () => {
    const clock = new FakeClockAndScheduler();
    const fake = createFakeBridge(clock);
    const controller = new SessionController({
      clock,
      scheduler: clock,
      bridge: fake.bridge,
      initialConfig: {
        ...DEFAULT_POMODORO_CONFIG,
        focusSeconds: 5,
        warnSeconds: 2,
        breakSeconds: 5,
      },
    });
    await controller.initialize();

    controller.startFocus();
    clock.advanceBy(5000); // break
    const snap = controller.getSnapshot();
    expect(snap.phase).toBe("break");

    // Manual finish right at break end + clock advance: completedCycles increments only once
    expect(controller.finishBreak(snap.runId, snap.entryId).ok).toBe(true);
    expect(controller.finishBreak(snap.runId, snap.entryId).ok).toBe(false);
    clock.advanceBy(5000);
    expect(controller.getSnapshot().completedCycles).toBe(1);

    // Defer takeover window ack, hide before ack resolves -> late ack must revert to compact
    const flush = () => new Promise<void>((r) => setTimeout(r, 0));
    fake.setDeferTakeover(true);
    controller.startPreview("giant-takeover");
    await flush();
    await controller.toggleHide();
    expect(controller.getSnapshot().phase).toBe("stealth_pause");

    fake.resolveDeferredTakeover();
    await flush();
    expect(controller.getSnapshot().takeoverReady).toBe(false);
    expect(
      fake.modeCalls[fake.modeCalls.length - 1]?.mode
    ).toBe("compact");

    // Merged native hide+show notification cancels active break cleanly
    fake.setDeferTakeover(false);
    await controller.toggleHide(); // back to visible idle
    controller.startPreview("giant-takeover");
    expect(controller.getSnapshot().phase).toBe("break");
    controller.syncShellState(fake.simulateNativeHideAndShow());
    expect(controller.getSnapshot().phase).toBe("idle");
    controller.dispose();
  });
});
