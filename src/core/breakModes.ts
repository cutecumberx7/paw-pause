import type {
  BreakExitReason,
  BreakModeId,
  PomodoroSnapshot,
  SessionKind,
} from "./pomodoroEngine";

export interface BreakModeMetadata {
  readonly id: BreakModeId;
  readonly name: string;
  readonly tagline: string;
  readonly milestone: "M1" | "M2" | "M3";
  readonly availableInCurrentBuild: boolean;
  readonly prompts: readonly string[];
  readonly escalatedPrompts: readonly string[];
}

export interface BreakModeEnterContext {
  readonly runId: number;
  readonly entryId: number;
  readonly kind: SessionKind;
  readonly escalated: boolean;
  readonly remainingSeconds: number;
}

export type BreakModeInteraction =
  | { type: "pet_tap" }
  | { type: "snooze" }
  | { type: "finish" }
  | { type: "emergency" };

export type BreakModeIntent =
  | { type: "pet_smile" }
  | { type: "request_snooze" }
  | { type: "request_finish" }
  | { type: "request_emergency" }
  | { type: "none" };

export interface BreakModePlugin extends BreakModeMetadata {
  onEnter(context: BreakModeEnterContext): { promptText: string };
  onTick(snapshot: PomodoroSnapshot): void;
  onInteract(action: BreakModeInteraction): BreakModeIntent;
  onExit(reason: BreakExitReason): void;
}

export interface BreakModeState {
  activeEntryId: number | null;
  activeRunId: number | null;
  promptText: string;
  tickCount: number;
}

function createGiantTakeoverPlugin(): BreakModePlugin {
  const metadata: BreakModeMetadata = {
    id: "giant-takeover",
    name: "巨宠霸屏",
    tagline: "到点时桌宠从角落扑到眼前，提醒你起身喝水、远眺放松",
    milestone: "M1",
    availableInCurrentBuild: true,
    prompts: [
      "到点啦，先歇一会儿喝口水～",
      "代码写不完的，抬头远眺 20 秒吧！",
      "屏幕暂时归我保管，伸个懒腰再战～",
    ],
    escalatedPrompts: [
      "说好了，这次要歇一会儿",
      "宽限时间到，这次真的要休息啦！",
    ],
  };

  let activeRunId: number | null = null;
  let activeEntryId: number | null = null;

  return {
    ...metadata,
    onEnter(context) {
      activeRunId = context.runId;
      activeEntryId = context.entryId;
      const pool = context.escalated
        ? metadata.escalatedPrompts
        : metadata.prompts;
      const promptText =
        context.escalated
          ? pool[0]
          : pool[Math.abs(context.runId + context.entryId - 1) % pool.length];
      return { promptText };
    },
    onTick(_snapshot) {
      // Driven strictly by SessionController on whole-second updates; never spawns timers.
    },
    onInteract(action) {
      if (activeRunId === null || activeEntryId === null) {
        return { type: "none" };
      }
      switch (action.type) {
        case "pet_tap":
          return { type: "pet_smile" };
        case "snooze":
          return { type: "request_snooze" };
        case "finish":
          return { type: "request_finish" };
        case "emergency":
          return { type: "request_emergency" };
      }
    },
    onExit(_reason) {
      activeRunId = null;
      activeEntryId = null;
    },
  };
}

function createUnavailableMischiefPlaceholder(): BreakModePlugin {
  const metadata: BreakModeMetadata = {
    id: "mischief-grab",
    name: "捣蛋抢鼠标",
    tagline: "计划于 M3 开放：叼出护肝便签并温和引导指针前往休息区",
    milestone: "M3",
    availableInCurrentBuild: false,
    prompts: [],
    escalatedPrompts: [],
  };

  return {
    ...metadata,
    onEnter() {
      return { promptText: "" };
    },
    onTick() {},
    onInteract() {
      return { type: "none" };
    },
    onExit() {},
  };
}

export class BreakModeRegistry {
  private readonly plugins: ReadonlyMap<BreakModeId, BreakModePlugin>;

  constructor(customPlugins?: BreakModePlugin[]) {
    const list = customPlugins ?? [
      createGiantTakeoverPlugin(),
      createUnavailableMischiefPlaceholder(),
    ];
    this.plugins = new Map(list.map((p) => [p.id, p]));
  }

  public get(id: BreakModeId): BreakModePlugin | undefined {
    return this.plugins.get(id);
  }

  public list(): BreakModeMetadata[] {
    return Array.from(this.plugins.values()).map((p) => ({
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      milestone: p.milestone,
      availableInCurrentBuild: p.availableInCurrentBuild,
      prompts: p.prompts,
      escalatedPrompts: p.escalatedPrompts,
    }));
  }

  public isAvailable(id: BreakModeId): boolean {
    return this.plugins.get(id)?.availableInCurrentBuild === true;
  }

  public resolveAvailable(id: unknown): BreakModeId {
    if (id === "giant-takeover" && this.isAvailable("giant-takeover")) {
      return "giant-takeover";
    }
    return "giant-takeover";
  }

  public pickPrompt(id: BreakModeId, escalated: boolean, seed = 0): string {
    const mode =
      this.plugins.get(id) ?? this.plugins.get("giant-takeover")!;
    const pool = escalated ? mode.escalatedPrompts : mode.prompts;
    if (pool.length === 0) {
      return escalated ? "说好了，这次要歇一会儿" : "到点啦，先歇一会儿喝口水～";
    }
    return pool[Math.abs(seed) % pool.length];
  }
}

export const breakModeRegistry = new BreakModeRegistry();
