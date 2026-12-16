import type { BreakModeId, PomodoroConfig } from "./pomodoroEngine";
import { POMODORO_PRESETS } from "./pomodoroEngine";

export type BreakUnlockStyle = "petting" | "gentle";

export interface AppSettings extends PomodoroConfig {
  presetId: string;
  unlockStyle: BreakUnlockStyle;
  petScale: number;
}

const SETTINGS_STORAGE_KEY = "paw-pause:settings:v1";

export const DEFAULT_SETTINGS: AppSettings = {
  presetId: "classic",
  ...POMODORO_PRESETS[0].config,
  breakModeId: "giant-takeover",
  unlockStyle: "petting",
  petScale: 1,
};

export function loadAppSettings(storage: Storage = localStorage): AppSettings {
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      focusSeconds: clampInt(parsed.focusSeconds, 5, 180 * 60, DEFAULT_SETTINGS.focusSeconds),
      warnSeconds: clampInt(parsed.warnSeconds, 2, 10 * 60, DEFAULT_SETTINGS.warnSeconds),
      breakSeconds: clampInt(parsed.breakSeconds, 5, 60 * 60, DEFAULT_SETTINGS.breakSeconds),
      snoozeSeconds: clampInt(parsed.snoozeSeconds, 3, 30 * 60, DEFAULT_SETTINGS.snoozeSeconds),
      maxSnoozes: clampInt(parsed.maxSnoozes, 0, 3, DEFAULT_SETTINGS.maxSnoozes),
      petScale: clampFloat(parsed.petScale, 0.75, 1.35, 1),
      unlockStyle: parsed.unlockStyle === "gentle" ? "gentle" : "petting",
      breakModeId: (parsed.breakModeId as BreakModeId) || "giant-takeover",
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveAppSettings(
  settings: AppSettings,
  storage: Storage = localStorage
): void {
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampFloat(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}
