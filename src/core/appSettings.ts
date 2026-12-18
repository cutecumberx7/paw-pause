import {
  DEFAULT_POMODORO_CONFIG,
  FORMAL_SNOOZE_SECONDS,
  POMODORO_PRESETS,
  sanitizePomodoroConfig,
  type FormalPresetId,
  type PomodoroConfig,
} from "./pomodoroEngine";

export interface AppSettings extends PomodoroConfig {
  presetId: FormalPresetId;
  petScale: number;
}

export const LEGACY_SETTINGS_STORAGE_KEY = "paw-pause:settings:v1";

export const DEFAULT_SETTINGS: AppSettings = {
  presetId: "classic",
  ...DEFAULT_POMODORO_CONFIG,
  petScale: 1,
};

export function inferPresetId(config: PomodoroConfig): FormalPresetId {
  for (const preset of POMODORO_PRESETS) {
    if (
      config.focusSeconds === preset.config.focusSeconds &&
      config.warnSeconds === preset.config.warnSeconds &&
      config.breakSeconds === preset.config.breakSeconds &&
      config.maxSnoozes === preset.config.maxSnoozes
    ) {
      return preset.id;
    }
  }
  return "custom";
}

/**
 * Sanitizes and migrates v1 or partial settings objects into valid M1 AppSettings.
 * Handles legacy `presetId === "demo"` (8/3/6/4) by restoring classic 25/5.
 */
export function migrateAppSettings(
  raw: Record<string, unknown> | Partial<AppSettings> | null | undefined
): AppSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SETTINGS };
  }

  const record = raw as Record<string, unknown>;
  const isLegacyDemoPreset =
    record.presetId === "demo" &&
    record.focusSeconds === 8 &&
    record.warnSeconds === 3 &&
    record.breakSeconds === 6 &&
    record.snoozeSeconds === 4;

  if (isLegacyDemoPreset) {
    return {
      ...DEFAULT_SETTINGS,
      petScale: clampFloat(record.petScale, 0.75, 1.35, 1),
    };
  }

  const sanitized = sanitizePomodoroConfig({
    focusSeconds:
      typeof record.focusSeconds === "number" ? record.focusSeconds : undefined,
    warnSeconds:
      typeof record.warnSeconds === "number" ? record.warnSeconds : undefined,
    breakSeconds:
      typeof record.breakSeconds === "number" ? record.breakSeconds : undefined,
    snoozeSeconds: FORMAL_SNOOZE_SECONDS,
    maxSnoozes:
      typeof record.maxSnoozes === "number" ? record.maxSnoozes : undefined,
    breakModeId:
      record.breakModeId === "giant-takeover"
        ? "giant-takeover"
        : "giant-takeover",
  });

  return {
    ...sanitized,
    presetId: inferPresetId(sanitized),
    petScale: clampFloat(record.petScale, 0.75, 1.35, 1),
  };
}

export function loadAppSettings(storage: Storage = localStorage): AppSettings {
  try {
    const raw = storage.getItem(LEGACY_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return migrateAppSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveAppSettings(
  settings: AppSettings,
  storage: Storage = localStorage
): void {
  const sanitized = migrateAppSettings(settings);
  storage.setItem(LEGACY_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
}

function clampFloat(
  val: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val * 100) / 100));
}
