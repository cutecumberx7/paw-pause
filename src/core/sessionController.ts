import {
  BreakModeRegistry,
  breakModeRegistry,
  type BreakModeInteraction,
  type BreakModeIntent,
} from "./breakModes";
import {
  computeNextBoundaryMs,
  createPomodoroState,
  derivePomodoroSnapshot,
  transitionPomodoro,
  type BreakExitReason,
  type BreakModeId,
  type PomodoroConfig,
  type PomodoroEffect,
  type PomodoroEvent,
  type PomodoroState,
} from "./pomodoroEngine";
import type {
  BridgeResult,
  DesktopWindowMode,
  SessionCommandResult,
  SessionRequest,
  SessionSnapshot,
  SessionStateMessage,
  ShellState,
  WindowModeRequest,
} from "./protocol";

export interface MonotonicClock {
  now(): number;
}

export interface TimerScheduler {
  setTimeout(fn: () => void, delayMs: number): number;
  clearTimeout(id: number): void;
}

export interface SessionWindowBridge {
  getShellState(): Promise<BridgeResult<ShellState>>;
  setWindowMode(request: WindowModeRequest): Promise<BridgeResult<ShellState>>;
  setVisibility(visible: boolean, reason?: string): Promise<BridgeResult<ShellState>>;
  setClickThrough(enabled: boolean): Promise<BridgeResult<ShellState>>;
  hideStudioWindow(): Promise<BridgeResult<void>>;
  emitSessionState?(message: SessionStateMessage): Promise<BridgeResult<void>>;
}

export interface SessionControllerOptions {
  runtimeId?: string;
  initialConfig?: Partial<PomodoroConfig>;
  initialProfileRevision?: number;
  initialActivePetId?: string;
  clock?: MonotonicClock;
  scheduler?: TimerScheduler;
  registry?: BreakModeRegistry;
  bridge?: SessionWindowBridge;
  onReloadProfile?: (
    minRevision?: number
  ) => Promise<{
    profileRevision: number;
    config: PomodoroConfig;
    activePetId: string;
  }>;
  onStateBroadcast?: (message: SessionStateMessage) => void;
  onBubbleHint?: (text: string) => void;
}

const defaultClock: MonotonicClock = {
  now: () =>
    typeof performance !== "undefined" ? performance.now() : Date.now(),
};

const defaultScheduler: TimerScheduler = {
  setTimeout: (fn, delayMs) => window.setTimeout(fn, delayMs),
  clearTimeout: (id) => window.clearTimeout(id),
};

export function createBrowserShellBridge(
  clock: MonotonicClock = defaultClock
): SessionWindowBridge {
  let shellRevision = 1;
  let visible = true;
  let mode: DesktopWindowMode = "compact";
  let clickThrough = false;
  let runId = 0;
  let entryId = 0;
  let hiddenTotalMs = 0;
  let hiddenSinceMs: number | null = null;
  let lastHideRevision = 0;
  let cancelRevision = 0;
  let takeoverOrigin: { x: number; y: number } | null = null;

  const makeState = (reason: string): ShellState => {
    const now = Math.round(clock.now());
    const w = typeof window !== "undefined" ? window.innerWidth : 1280;
    const h = typeof window !== "undefined" ? window.innerHeight : 720;
    return {
      shellRevision,
      visible,
      mode,
      clickThrough,
      reason,
      runId,
      entryId,
      shortcutAvailable: true,
      nowMs: now,
      hiddenTotalMs,
      hiddenSinceMs,
      lastHideRevision,
      cancelRevision,
      scaleFactor: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      workArea: { x: 0, y: 0, width: w, height: h },
      compactRect: {
        x: Math.max(0, w - 260 - 24),
        y: Math.max(0, h - 295 - 24),
        width: 260,
        height: 295,
      },
      takeoverOrigin,
    };
  };

  return {
    async getShellState() {
      return { ok: true, value: makeState("query") };
    },
    async setWindowMode(request) {
      if (request.expectedShellRevision !== shellRevision) {
        return {
          ok: false,
          code: "stale_revision",
          error: "shell revision mismatch",
        };
      }
      shellRevision += 1;
      mode = request.mode;
      runId = request.runId;
      entryId = request.entryId;
      if (request.mode === "takeover") {
        const w = typeof window !== "undefined" ? window.innerWidth : 1280;
        const h = typeof window !== "undefined" ? window.innerHeight : 720;
        takeoverOrigin = {
          x: Math.max(0, w - 260 - 24) + (request.anchorLogicalX ?? 130),
          y: Math.max(0, h - 295 - 24) + (request.anchorLogicalY ?? 240),
        };
      } else {
        takeoverOrigin = null;
      }
      return { ok: true, value: makeState(`mode:${request.mode}`) };
    },
    async setVisibility(nextVisible, reason = "toggle") {
      const now = Math.round(clock.now());
      if (nextVisible === visible) {
        return { ok: true, value: makeState("noop") };
      }
      shellRevision += 1;
      if (!nextVisible) {
        visible = false;
        mode = "compact";
        takeoverOrigin = null;
        hiddenSinceMs = now;
        lastHideRevision += 1;
      } else {
        if (hiddenSinceMs !== null) {
          hiddenTotalMs += Math.max(0, now - hiddenSinceMs);
          hiddenSinceMs = null;
        }
        visible = true;
      }
      return { ok: true, value: makeState(reason) };
    },
    async setClickThrough(enabled) {
      shellRevision += 1;
      clickThrough = enabled;
      return { ok: true, value: makeState("click_through") };
    },
    async hideStudioWindow() {
      return { ok: true, value: undefined };
    },
  };
}

export class SessionController {
  public readonly runtimeId: string;

  private readonly clock: MonotonicClock;
  private readonly scheduler: TimerScheduler;
  private readonly registry: BreakModeRegistry;
  private readonly bridge: SessionWindowBridge;
  private readonly onReloadProfile?: SessionControllerOptions["onReloadProfile"];
  private readonly onStateBroadcast?: SessionControllerOptions["onStateBroadcast"];
  private readonly onBubbleHint?: SessionControllerOptions["onBubbleHint"];

  private state: PomodoroState;
  private revision = 1;
  private profileRevision: number;
  private activePetId: string;
  private lockedPetId: string | null = null;
  private ready = false;
  private disposed = false;

  // Native shell & effective clock alignment
  private clockOffsetMs = 0; // nativeNowMs ≈ localNowMs + clockOffsetMs
  private shellRevision = 1;
  private windowMode: DesktopWindowMode = "compact";
  private takeoverReady = false;
  private takeoverDegraded = false;
  private takeoverOrigin: { x: number; y: number } | null = null;
  private shortcutAvailable = true;
  private clickThrough = false;
  private visible = true;
  private hiddenTotalMs = 0;
  private hiddenSinceMs: number | null = null;
  private consumedHideRevision = 0;
  private consumedCancelRevision = 0;
  private activePrompt = "";
  private activePluginId: BreakModeId | null = null;
  private lastTickSecondForPlugin: number | null = null;
  private anchorLogical = { x: 130, y: 240 };

  private timerId: number | null = null;
  private listeners = new Set<() => void>();
  private cachedSnapshot: SessionSnapshot;
  private requestReplies = new Map<string, SessionStateMessage>();
  private windowOpSeq = 0;

  constructor(options: SessionControllerOptions = {}) {
    this.runtimeId =
      options.runtimeId ??
      `rt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    this.clock = options.clock ?? defaultClock;
    this.scheduler = options.scheduler ?? defaultScheduler;
    this.registry = options.registry ?? breakModeRegistry;
    this.bridge = options.bridge ?? createBrowserShellBridge(this.clock);
    this.onReloadProfile = options.onReloadProfile;
    this.onStateBroadcast = options.onStateBroadcast;
    this.onBubbleHint = options.onBubbleHint;
    this.profileRevision = options.initialProfileRevision ?? 1;
    this.activePetId = options.initialActivePetId ?? "builtin-orange-cat";

    this.state = createPomodoroState(
      options.initialConfig,
      this.getEffectiveNowMs(),
      { allowCustomSnoozeSeconds: true }
    );
    this.cachedSnapshot = this.buildSnapshot();
  }

  public setFootAnchorLogical(x: number, y: number): void {
    this.anchorLogical = { x, y };
  }

  public getEffectiveNowMs(): number {
    const localNow = this.clock.now();
    const nativeNow = localNow + this.clockOffsetMs;
    const ongoingHidden =
      this.hiddenSinceMs !== null
        ? Math.max(0, nativeNow - this.hiddenSinceMs)
        : 0;
    return Math.max(0, nativeNow - this.hiddenTotalMs - ongoingHidden);
  }

  public getSnapshot = (): SessionSnapshot => {
    return this.cachedSnapshot;
  };

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public async initialize(): Promise<SessionSnapshot> {
    const t0 = this.clock.now();
    const res = await this.bridge.getShellState();
    const t1 = this.clock.now();
    if (res.ok) {
      const mid = (t0 + t1) / 2;
      this.clockOffsetMs = res.value.nowMs - mid;
      this.consumedHideRevision = res.value.lastHideRevision;
      this.consumedCancelRevision = res.value.cancelRevision;
      this.applyShellSnapshot(res.value, /* isBootstrap */ true);
    }
    this.ready = true;
    this.commitAndNotify();
    this.broadcastState();
    return this.cachedSnapshot;
  }

  public markReady(
    profileRevision?: number,
    config?: PomodoroConfig,
    activePetId?: string
  ): void {
    if (profileRevision !== undefined) {
      this.profileRevision = Math.max(this.profileRevision, profileRevision);
    }
    if (activePetId) {
      this.activePetId = activePetId;
    }
    if (config) {
      this.dispatchEngine({ type: "UPDATE_SAVED_CONFIG", config });
    }
    this.ready = true;
    this.commitAndNotify();
    this.broadcastState();
  }

  public applyProfileUpdate(
    profileRevision: number,
    config: PomodoroConfig,
    activePetId: string
  ): void {
    if (profileRevision < this.profileRevision) return;
    this.profileRevision = profileRevision;
    this.activePetId = activePetId;
    this.dispatchEngine({ type: "UPDATE_SAVED_CONFIG", config });
    this.commitAndNotify();
    this.broadcastState();
  }

  public setActivePetId(petId: string): void {
    this.activePetId = petId;
    this.commitAndNotify();
  }

  /**
   * Reconciles a native `pawpause://shell-state` event or query result.
   * Consumes missed hide/cancel revisions before advancing timer so merged
   * hide+show notifications never resurrect an aborted break.
   */
  public syncShellState(
    shell: ShellState,
    sampleMidLocalMs?: number
  ): SessionSnapshot {
    if (this.disposed) return this.cachedSnapshot;
    const localMid = sampleMidLocalMs ?? this.clock.now();
    this.clockOffsetMs = shell.nowMs - localMid;
    this.applyShellSnapshot(shell, false);
    this.reconcileNow();
    return this.cachedSnapshot;
  }

  private applyShellSnapshot(shell: ShellState, isBootstrap: boolean): void {
    this.shellRevision = Math.max(this.shellRevision, shell.shellRevision);
    this.shortcutAvailable = shell.shortcutAvailable;
    this.clickThrough = shell.clickThrough;
    this.visible = shell.visible;
    this.windowMode = shell.mode;
    this.takeoverOrigin = shell.takeoverOrigin;
    this.hiddenTotalMs = shell.hiddenTotalMs;
    this.hiddenSinceMs = shell.hiddenSinceMs;

    if (isBootstrap) {
      if (shell.mode === "takeover") {
        // Recover from a reloaded page that left a takeover window behind.
        void this.requestCompactWindow(this.state.runId, this.state.entryId);
      }
      return;
    }

    const hadMissedHide = shell.lastHideRevision > this.consumedHideRevision;
    const hadMissedCancel = shell.cancelRevision > this.consumedCancelRevision;
    this.consumedHideRevision = Math.max(
      this.consumedHideRevision,
      shell.lastHideRevision
    );
    this.consumedCancelRevision = Math.max(
      this.consumedCancelRevision,
      shell.cancelRevision
    );

    // 1. Consume missed cancel (e.g. tray emergency exit or native watchdog).
    if (hadMissedCancel) {
      if (this.state.phase === "break" || this.state.phase === "snooze") {
        this.dispatchEngine({ type: "EMERGENCY" });
      }
    }

    // 2. Consume missed hide even if window is already visible again.
    if (hadMissedHide) {
      if (this.state.phase !== "stealth_pause") {
        this.dispatchEngine({ type: "HIDE" });
      }
    }

    // 3. Apply explicit target visibility (never flip/invert!).
    if (!shell.visible) {
      if (this.state.phase !== "stealth_pause") {
        this.dispatchEngine({ type: "HIDE" });
      }
    } else if (this.state.phase === "stealth_pause") {
      this.dispatchEngine({ type: "SHOW" });
    }
  }

  public async handleRequest(
    req: SessionRequest
  ): Promise<SessionStateMessage> {
    const cached = this.requestReplies.get(req.requestId);
    if (cached) {
      this.broadcastMessage(cached);
      return cached;
    }

    if (!this.ready && req.action !== "getState") {
      return this.finalizeRequest(req.requestId, {
        ok: false,
        error: "not_ready",
        message: "桌宠正在初始化，请稍候",
      });
    }

    // Ensure profile revision is up to date before starting a normal session.
    if (
      req.action === "start" &&
      req.profileRevision !== undefined &&
      req.profileRevision > this.profileRevision
    ) {
      if (this.onReloadProfile) {
        try {
          const loaded = await this.onReloadProfile(req.profileRevision);
          this.profileRevision = loaded.profileRevision;
          this.activePetId = loaded.activePetId;
          this.dispatchEngine({
            type: "UPDATE_SAVED_CONFIG",
            config: loaded.config,
          });
        } catch {
          return this.finalizeRequest(req.requestId, {
            ok: false,
            error: "profile_error",
            message: "读取最新配置失败，请重试",
          });
        }
      }
    }

    let result: SessionCommandResult = { ok: true };

    switch (req.action) {
      case "getState":
        this.reconcileNow();
        break;
      case "start": {
        const res = this.dispatchEngine({ type: "START" });
        if (!res.accepted) {
          result = {
            ok: false,
            error: "busy",
            message: "当前已有运行中的计时，请先重置",
          };
        }
        break;
      }
      case "demo": {
        const res = this.dispatchEngine({ type: "DEMO" });
        if (!res.accepted) {
          result = {
            ok: false,
            error: "busy",
            message: "当前正在运行中，请先重置再启动极速体验",
          };
        }
        break;
      }
      case "preview": {
        const targetMode = req.breakModeId ?? "giant-takeover";
        if (!this.registry.isAvailable(targetMode)) {
          result = {
            ok: false,
            error: "mode_unavailable",
            message: "该休息模式暂未开放",
          };
          break;
        }
        const res = this.dispatchEngine({
          type: "PREVIEW",
          breakModeId: targetMode,
        });
        if (!res.accepted) {
          result = {
            ok: false,
            error:
              res.rejectReason === "mode_unavailable"
                ? "mode_unavailable"
                : "busy",
            message: "当前正在运行中，请先重置再试玩霸屏",
          };
        }
        break;
      }
      case "reset":
        this.dispatchEngine({ type: "RESET" });
        break;
    }

    return this.finalizeRequest(req.requestId, result);
  }

  public startFocus(): SessionCommandResult {
    const res = this.dispatchEngine({ type: "START" });
    return res.accepted
      ? { ok: true }
      : { ok: false, error: "busy", message: "当前已有运行中的计时" };
  }

  public startDemo(): SessionCommandResult {
    const res = this.dispatchEngine({ type: "DEMO" });
    return res.accepted
      ? { ok: true }
      : { ok: false, error: "busy", message: "当前已有运行中的计时" };
  }

  public startPreview(breakModeId: BreakModeId = "giant-takeover"): SessionCommandResult {
    if (!this.registry.isAvailable(breakModeId)) {
      return { ok: false, error: "mode_unavailable", message: "该模式暂未开放" };
    }
    const res = this.dispatchEngine({ type: "PREVIEW", breakModeId });
    return res.accepted
      ? { ok: true }
      : { ok: false, error: "busy", message: "当前已有运行中的计时" };
  }

  public snooze(): SessionCommandResult {
    const res = this.dispatchEngine({ type: "SNOOZE" });
    if (!res.accepted) {
      return {
        ok: false,
        error:
          res.rejectReason === "snooze_exhausted"
            ? "snooze_exhausted"
            : "invalid_phase",
      };
    }
    return { ok: true };
  }

  public finishBreak(runId?: number, entryId?: number): SessionCommandResult {
    const res = this.dispatchEngine({ type: "FINISH", runId, entryId });
    if (!res.accepted) {
      return { ok: false, error: "invalid_phase" };
    }
    return { ok: true };
  }

  public reset(): void {
    this.dispatchEngine({ type: "RESET" });
  }

  public emergencyExit(): void {
    this.dispatchEngine({ type: "EMERGENCY" });
  }

  public async toggleHide(): Promise<void> {
    const targetVisible = !this.visible;
    const t0 = this.clock.now();
    const res = await this.bridge.setVisibility(
      targetVisible,
      targetVisible ? "user_show" : "user_hide"
    );
    const t1 = this.clock.now();
    if (res.ok) {
      this.syncShellState(res.value, (t0 + t1) / 2);
    } else {
      // Fallback for local state when native bridge fails.
      this.dispatchEngine({ type: targetVisible ? "SHOW" : "HIDE" });
    }
  }

  public interactBreakMode(action: BreakModeInteraction): BreakModeIntent {
    if (!this.activePluginId) return { type: "none" };
    const plugin = this.registry.get(this.activePluginId);
    if (!plugin) return { type: "none" };
    const intent = plugin.onInteract(action);
    if (intent.type === "request_snooze") {
      this.snooze();
    } else if (intent.type === "request_finish") {
      this.finishBreak(this.state.runId, this.state.entryId);
    } else if (intent.type === "request_emergency") {
      this.emergencyExit();
    }
    return intent;
  }

  public reconcileNow(): SessionSnapshot {
    if (this.disposed) return this.cachedSnapshot;
    const nowMs = this.getEffectiveNowMs();
    const res = transitionPomodoro(this.state, { type: "TICK" }, nowMs);
    this.applyTransitionResult(res, nowMs);
    return this.cachedSnapshot;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearScheduledTick();
    if (this.activePluginId) {
      this.registry.get(this.activePluginId)?.onExit("reset");
      this.activePluginId = null;
    }
    this.listeners.clear();
  }

  private dispatchEngine(event: PomodoroEvent) {
    const nowMs = this.getEffectiveNowMs();
    const res = transitionPomodoro(this.state, event, nowMs);
    this.applyTransitionResult(res, nowMs);
    return res;
  }

  private applyTransitionResult(
    res: ReturnType<typeof transitionPomodoro>,
    nowMs: number
  ): void {
    const prevSnapshot = this.cachedSnapshot;
    this.state = res.state;

    for (const effect of res.effects) {
      this.handleEffect(effect);
    }

    // Drive plugin onTick once per whole-second change while in break.
    if (this.state.phase === "break" && this.activePluginId) {
      const snap = derivePomodoroSnapshot(this.state, nowMs);
      if (this.lastTickSecondForPlugin !== snap.remainingSeconds) {
        this.lastTickSecondForPlugin = snap.remainingSeconds;
        this.registry.get(this.activePluginId)?.onTick(snap);
      }
    } else {
      this.lastTickSecondForPlugin = null;
    }

    this.scheduleNextTick();
    const changed = this.commitAndNotify();

    // Only broadcast cross-window state when phase, whole second, outcome, or mode changed.
    if (
      changed &&
      (prevSnapshot.phase !== this.cachedSnapshot.phase ||
        prevSnapshot.remainingSeconds !==
          this.cachedSnapshot.remainingSeconds ||
        prevSnapshot.completedCycles !== this.cachedSnapshot.completedCycles ||
        prevSnapshot.windowMode !== this.cachedSnapshot.windowMode ||
        prevSnapshot.profileRevision !== this.cachedSnapshot.profileRevision)
    ) {
      this.broadcastState();
    }
  }

  private handleEffect(effect: PomodoroEffect): void {
    if (effect.type === "ENTER_BREAK") {
      // Lock active pet for the duration of this takeover entry.
      this.lockedPetId = this.activePetId;
      this.takeoverReady = false;
      this.takeoverDegraded = false;
      const modeId = this.registry.resolveAvailable(effect.breakModeId);
      const plugin = this.registry.get(modeId);
      this.activePluginId = modeId;
      if (plugin) {
        const entered = plugin.onEnter({
          runId: effect.runId,
          entryId: effect.entryId,
          kind: effect.kind,
          escalated: effect.escalated,
          remainingSeconds: Math.ceil(effect.remainingMs / 1000),
        });
        this.activePrompt = entered.promptText;
      } else {
        this.activePrompt = effect.escalated
          ? "说好了，这次要歇一会儿"
          : "到点啦，先歇一会儿喝口水～";
      }
      // Per Section 4.2.3: temporarily hide studio (keeping draft) before expanding.
      void this.requestTakeoverWindow(
        effect.runId,
        effect.entryId,
        effect.remainingMs
      );
      return;
    }

    if (effect.type === "EXIT_BREAK") {
      this.exitActivePlugin(effect.reason);
      this.lockedPetId = null;
      this.takeoverReady = false;
      this.takeoverDegraded = false;
      this.activePrompt = "";
      if (effect.reason !== "hide") {
        void this.requestCompactWindow(effect.runId, effect.entryId);
      }
      return;
    }

    if (effect.type === "BREAK_COMPLETED") {
      if (effect.kind === "demo") {
        this.onBubbleHint?.("演示完成");
      } else if (effect.kind === "normal") {
        this.onBubbleHint?.("休息完成，继续加油～");
      }
    }
  }

  private exitActivePlugin(reason: BreakExitReason): void {
    if (!this.activePluginId) return;
    const plugin = this.registry.get(this.activePluginId);
    this.activePluginId = null;
    this.lastTickSecondForPlugin = null;
    plugin?.onExit(reason);
  }

  private async requestTakeoverWindow(
    runId: number,
    entryId: number,
    remainingMs: number
  ): Promise<void> {
    const opSeq = ++this.windowOpSeq;
    await this.bridge.hideStudioWindow();
    if (!this.isBreakEntryStillActive(runId, entryId, opSeq)) return;

    const attempt = async (): Promise<BridgeResult<ShellState>> =>
      this.bridge.setWindowMode({
        runId,
        entryId,
        expectedShellRevision: this.shellRevision,
        mode: "takeover",
        remainingMs,
        anchorLogicalX: this.anchorLogical.x,
        anchorLogicalY: this.anchorLogical.y,
      });

    let res = await attempt();
    if (!this.isBreakEntryStillActive(runId, entryId, opSeq)) {
      if (res.ok && res.value.mode === "takeover") {
        this.shellRevision = Math.max(this.shellRevision, res.value.shellRevision);
        void this.requestCompactWindow(runId, entryId);
      }
      return;
    }

    if (!res.ok && res.code === "stale_revision") {
      const fresh = await this.bridge.getShellState();
      if (fresh.ok) {
        this.syncShellState(fresh.value);
      }
      if (!this.isBreakEntryStillActive(runId, entryId, opSeq)) return;
      res = await attempt();
    }

    if (!this.isBreakEntryStillActive(runId, entryId, opSeq)) {
      if (res.ok && res.value.mode === "takeover") {
        this.shellRevision = Math.max(this.shellRevision, res.value.shellRevision);
        void this.requestCompactWindow(runId, entryId);
      }
      return;
    }

    if (res.ok && res.value.mode === "takeover") {
      this.shellRevision = Math.max(this.shellRevision, res.value.shellRevision);
      this.windowMode = "takeover";
      this.takeoverOrigin = res.value.takeoverOrigin;
      this.takeoverReady = true;
      this.takeoverDegraded = false;
      this.commitAndNotify();
      this.broadcastState();
    } else {
      // Section 7.2.2 degraded fallback: stay in corner with clickable finish/snooze buttons.
      this.windowMode = "compact";
      this.takeoverReady = false;
      this.takeoverDegraded = true;
      this.commitAndNotify();
      this.broadcastState();
    }
  }

  private async requestCompactWindow(
    runId: number,
    entryId: number
  ): Promise<void> {
    const attempt = async () =>
      this.bridge.setWindowMode({
        runId,
        entryId,
        expectedShellRevision: this.shellRevision,
        mode: "compact",
        remainingMs: 0,
      });

    let res = await attempt();
    if (!res.ok && res.code === "stale_revision") {
      const fresh = await this.bridge.getShellState();
      if (fresh.ok) {
        this.shellRevision = Math.max(this.shellRevision, fresh.value.shellRevision);
      }
      res = await attempt();
    }

    if (res.ok) {
      this.shellRevision = Math.max(this.shellRevision, res.value.shellRevision);
      this.windowMode = res.value.mode;
      this.takeoverOrigin = null;
      this.commitAndNotify();
    }
  }

  private isBreakEntryStillActive(
    runId: number,
    entryId: number,
    opSeq: number
  ): boolean {
    if (this.disposed) return false;
    if (opSeq !== this.windowOpSeq) return false;
    return (
      this.visible &&
      this.state.phase === "break" &&
      this.state.runId === runId &&
      this.state.entryId === entryId
    );
  }

  private scheduleNextTick(): void {
    this.clearScheduledTick();
    if (this.disposed) return;

    const nowMs = this.getEffectiveNowMs();
    const nextBoundary = computeNextBoundaryMs(this.state, nowMs);
    if (nextBoundary === null) return;

    const delayMs = Math.max(0, Math.ceil(nextBoundary - nowMs));
    this.timerId = this.scheduler.setTimeout(() => {
      this.timerId = null;
      this.reconcileNow();
    }, delayMs);
  }

  private clearScheduledTick(): void {
    if (this.timerId !== null) {
      this.scheduler.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private buildSnapshot(): SessionSnapshot {
    const base = derivePomodoroSnapshot(this.state, this.getEffectiveNowMs());
    return {
      ...base,
      runtimeId: this.runtimeId,
      revision: this.revision,
      profileRevision: this.profileRevision,
      ready: this.ready,
      windowMode: this.windowMode,
      takeoverReady: this.takeoverReady,
      takeoverDegraded: this.takeoverDegraded,
      takeoverOrigin: this.takeoverOrigin,
      activePrompt: this.activePrompt,
      shortcutAvailable: this.shortcutAvailable,
      clickThrough: this.clickThrough,
      visible: this.visible,
      lockedPetId: this.lockedPetId,
    };
  }

  private commitAndNotify(): boolean {
    const next = this.buildSnapshot();
    if (isSameDisplaySnapshot(this.cachedSnapshot, next)) {
      return false;
    }
    this.revision += 1;
    this.cachedSnapshot = { ...next, revision: this.revision };
    for (const listener of this.listeners) {
      listener();
    }
    return true;
  }

  private finalizeRequest(
    requestId: string,
    result: SessionCommandResult
  ): SessionStateMessage {
    const message: SessionStateMessage = {
      runtimeId: this.runtimeId,
      revision: this.cachedSnapshot.revision,
      profileRevision: this.profileRevision,
      replyTo: requestId,
      result,
      snapshot: this.cachedSnapshot,
    };
    this.requestReplies.set(requestId, message);
    if (this.requestReplies.size > 64) {
      const oldest = this.requestReplies.keys().next().value;
      if (oldest !== undefined) {
        this.requestReplies.delete(oldest);
      }
    }
    this.broadcastMessage(message);
    return message;
  }

  private broadcastState(): void {
    const message: SessionStateMessage = {
      runtimeId: this.runtimeId,
      revision: this.cachedSnapshot.revision,
      profileRevision: this.profileRevision,
      snapshot: this.cachedSnapshot,
    };
    this.broadcastMessage(message);
  }

  private broadcastMessage(message: SessionStateMessage): void {
    this.onStateBroadcast?.(message);
    if (this.bridge.emitSessionState) {
      void this.bridge.emitSessionState(message);
    }
  }
}

function isSameDisplaySnapshot(
  a: SessionSnapshot,
  b: SessionSnapshot
): boolean {
  return (
    a.ready === b.ready &&
    a.profileRevision === b.profileRevision &&
    a.runId === b.runId &&
    a.entryId === b.entryId &&
    a.kind === b.kind &&
    a.phase === b.phase &&
    a.previousPhase === b.previousPhase &&
    a.remainingSeconds === b.remainingSeconds &&
    a.totalSeconds === b.totalSeconds &&
    a.snoozeCount === b.snoozeCount &&
    a.escalationLevel === b.escalationLevel &&
    a.canSnooze === b.canSnooze &&
    a.completedCycles === b.completedCycles &&
    a.breakModeId === b.breakModeId &&
    a.lastOutcome === b.lastOutcome &&
    a.windowMode === b.windowMode &&
    a.takeoverReady === b.takeoverReady &&
    a.takeoverDegraded === b.takeoverDegraded &&
    a.activePrompt === b.activePrompt &&
    a.shortcutAvailable === b.shortcutAvailable &&
    a.clickThrough === b.clickThrough &&
    a.visible === b.visible &&
    a.lockedPetId === b.lockedPetId &&
    a.savedConfig.focusSeconds === b.savedConfig.focusSeconds &&
    a.savedConfig.warnSeconds === b.savedConfig.warnSeconds &&
    a.savedConfig.breakSeconds === b.savedConfig.breakSeconds &&
    a.savedConfig.maxSnoozes === b.savedConfig.maxSnoozes
  );
}
