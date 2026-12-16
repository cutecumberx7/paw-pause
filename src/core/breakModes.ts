import type { BreakModeId } from "./pomodoroEngine";

export interface BreakModePlugin {
  id: BreakModeId;
  name: string;
  badge: string;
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
    badge: "Mode 1",
    tagline: "宠物突然膨胀贴在磨砂屏幕上，肉垫拍爪印，支持摸头充能解锁",
    milestone: "M2",
    availableInCurrentBuild: true,
    prompts: [
      "猫咪霸屏休眠中 · 抚摸解压，先喝口水再战！",
      "屏幕已被本大王征用，快起来伸个懒腰！",
      "眼睛发干警告！远眺 20 秒让我歇会儿～",
    ],
    escalatedPrompts: [
      "说好的再肝一会儿已经到了！这次绝不放过你！",
      "宽限到期！现在立刻马上给我起来活动一下！",
    ],
  },
  {
    id: "mischief-grab",
    name: "捣蛋抢鼠标",
    badge: "Mode 2",
    tagline: "淘气大鹅/萌宠冲出桌面追着鼠标跑，并贴满「别卷了喝口水」等魔性便签",
    milestone: "M3",
    availableInCurrentBuild: true,
    prompts: [
      "鼠标已被叼走！快去接杯温水活动颈椎！",
      "别点啦，颈椎正在发出红色警告！",
    ],
    escalatedPrompts: [
      "还敢继续卷？便签贴满你的整个屏幕！",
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
