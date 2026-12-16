import type { BreakModeId } from "./pomodoroEngine";

export interface BreakModePlugin {
  id: BreakModeId;
  name: string;
  tagline: string;
  milestone: "M1" | "M2" | "M3" | "M5";
  availableInCurrentBuild: boolean;
  /** Default catchphrases displayed when this break mode activates. */
  prompts: string[];
  /** Escalated catchphrases shown after user snoozed ("5 more minutes"). */
  escalatedPrompts: string[];
}

const BUILTIN_BREAK_MODES: BreakModePlugin[] = [
  {
    id: "giant-takeover",
    name: "巨宠霸屏",
    tagline: "到点瞬间弹性变大霸占屏幕，贴脸催你去休息",
    milestone: "M2",
    availableInCurrentBuild: true,
    prompts: [
      "停手！该起来伸个懒腰喝口水啦！",
      "屏幕已被本大王征用，休息 5 分钟再战！",
      "眼睛发干警告！快把视线移开屏幕～",
    ],
    escalatedPrompts: [
      "说好的再肝 5 分钟已经到了！这次绝不放过你！",
      "死亡凝视已解除，现在立刻马上给我去休息！",
    ],
  },
  {
    id: "mischief-grab",
    name: "捣蛋抢鼠标",
    tagline: "叼出魔性护肝便签并温和拉走鼠标（M3 完整上线）",
    milestone: "M3",
    availableInCurrentBuild: false,
    prompts: [
      "鼠标归我了！快去接杯温水！",
      "别点啦，颈椎正在发出求救信号！",
    ],
    escalatedPrompts: [
      "还敢继续卷？便签贴满你的桌面！",
    ],
  },
];

export class BreakModeRegistry {
  private plugins = new Map<BreakModeId, BreakModePlugin>();

  constructor() {
    for (const plugin of BUILTIN_BREAK_MODES) {
      this.plugins.set(plugin.id, plugin);
    }
  }

  public register(plugin: BreakModePlugin): void {
    this.plugins.set(plugin.id, plugin);
  }

  public get(id: BreakModeId): BreakModePlugin | undefined {
    return this.plugins.get(id);
  }

  public list(): BreakModePlugin[] {
    return Array.from(this.plugins.values());
  }

  public pickPrompt(id: BreakModeId, escalated: boolean, seed = 0): string {
    const mode = this.plugins.get(id) ?? BUILTIN_BREAK_MODES[0];
    const pool = escalated ? mode.escalatedPrompts : mode.prompts;
    if (pool.length === 0) return "到时间啦，休息一下吧！";
    return pool[Math.abs(seed) % pool.length];
  }
}

export const breakModeRegistry = new BreakModeRegistry();
