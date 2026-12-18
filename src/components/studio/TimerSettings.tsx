import { Check, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { inferPresetId, type AppSettings } from "../../core/appSettings";
import { breakModeRegistry } from "../../core/breakModes";
import {
  FORMAL_SNOOZE_SECONDS,
  POMODORO_PRESETS,
  validatePomodoroConfig,
  type ConfigValidationErrors,
  type FormalPresetId,
} from "../../core/pomodoroEngine";

export interface TimerSettingsProps {
  settings: AppSettings;
  isConnected: boolean;
  isRunning: boolean;
  pendingAction: boolean;
  onApplySettings: (next: AppSettings) => Promise<boolean>;
  onApplyAndStart: (next: AppSettings) => Promise<void>;
}

interface DraftFields {
  presetId: FormalPresetId;
  focusMin: string;
  focusSec: string;
  breakMin: string;
  breakSec: string;
  warnSec: string;
  snoozeEnabled: boolean;
}

function toDraft(settings: AppSettings): DraftFields {
  return {
    presetId: settings.presetId,
    focusMin: String(Math.floor(settings.focusSeconds / 60)),
    focusSec: String(settings.focusSeconds % 60),
    breakMin: String(Math.floor(settings.breakSeconds / 60)),
    breakSec: String(settings.breakSeconds % 60),
    warnSec: String(settings.warnSeconds),
    snoozeEnabled: settings.maxSnoozes > 0,
  };
}

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

export function TimerSettings({
  settings,
  isConnected,
  isRunning,
  pendingAction,
  onApplySettings,
  onApplyAndStart,
}: TimerSettingsProps) {
  const [draft, setDraft] = useState<DraftFields>(() => toDraft(settings));
  const [errors, setErrors] = useState<ConfigValidationErrors>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(toDraft(settings));
    setErrors({});
  }, [
    settings.focusSeconds,
    settings.breakSeconds,
    settings.warnSeconds,
    settings.maxSnoozes,
    settings.presetId,
  ]);

  const modes = breakModeRegistry.list();

  const selectPreset = (presetId: FormalPresetId) => {
    if (presetId === "custom") {
      setDraft((prev) => ({ ...prev, presetId: "custom" }));
      return;
    }
    const found = POMODORO_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setErrors({});
    setDraft({
      presetId,
      focusMin: String(Math.floor(found.config.focusSeconds / 60)),
      focusSec: String(found.config.focusSeconds % 60),
      breakMin: String(Math.floor(found.config.breakSeconds / 60)),
      breakSec: String(found.config.breakSeconds % 60),
      warnSec: String(found.config.warnSeconds),
      snoozeEnabled: found.config.maxSnoozes > 0,
    });
  };

  const buildValidatedSettings = (): AppSettings | null => {
    const fMin = parseNonNegativeInt(draft.focusMin);
    const fSec = parseNonNegativeInt(draft.focusSec);
    const bMin = parseNonNegativeInt(draft.breakMin);
    const bSec = parseNonNegativeInt(draft.breakSec);
    const wSec = parseNonNegativeInt(draft.warnSec);

    const fieldErrors: ConfigValidationErrors = {};
    if (fMin === null || fSec === null || fSec >= 60) {
      fieldErrors.focusSeconds = "请输入有效的分、秒整数（秒需为 0–59）";
    }
    if (bMin === null || bSec === null || bSec >= 60) {
      fieldErrors.breakSeconds = "请输入有效的分、秒整数（秒需为 0–59）";
    }
    if (wSec === null) {
      fieldErrors.warnSeconds = "提前预警需为非负整数秒";
    }

    const focusSeconds =
      fMin !== null && fSec !== null && fSec < 60 ? fMin * 60 + fSec : Number.NaN;
    const breakSeconds =
      bMin !== null && bSec !== null && bSec < 60 ? bMin * 60 + bSec : Number.NaN;
    const warnSeconds = wSec !== null ? wSec : Number.NaN;

    const validation = validatePomodoroConfig({
      focusSeconds,
      breakSeconds,
      warnSeconds,
      maxSnoozes: draft.snoozeEnabled ? 1 : 0,
      snoozeSeconds: draft.snoozeEnabled ? FORMAL_SNOOZE_SECONDS : 0,
      breakModeId: "giant-takeover",
    });

    const mergedErrors: ConfigValidationErrors = {
      ...validation.errors,
      ...fieldErrors,
    };

    if (!validation.ok || Object.keys(mergedErrors).length > 0 || !validation.config) {
      setErrors(mergedErrors);
      return null;
    }

    setErrors({});
    return {
      ...validation.config,
      presetId: inferPresetId(validation.config),
      petScale: settings.petScale,
    };
  };

  const handleApply = async () => {
    const next = buildValidatedSettings();
    if (!next) return;
    setSaving(true);
    try {
      await onApplySettings(next);
    } finally {
      setSaving(false);
    }
  };

  const handleApplyAndStart = async () => {
    const next = buildValidatedSettings();
    if (!next) return;
    setSaving(true);
    try {
      await onApplyAndStart(next);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-grid">
      <section className="studio-card">
        <h2 className="studio-section-title">
          <span>节奏预设</span>
          <span className="field-hint">本轮继续按原设置，下轮生效</span>
        </h2>

        <div className="preset-row">
          {POMODORO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-card ${draft.presetId === preset.id ? "is-active" : ""}`}
              onClick={() => selectPreset(preset.id)}
            >
              <span className="preset-title">{preset.label}</span>
              <span className="preset-desc">{preset.description}</span>
            </button>
          ))}
          <button
            type="button"
            className={`preset-card ${draft.presetId === "custom" ? "is-active" : ""}`}
            onClick={() => selectPreset("custom")}
          >
            <span className="preset-title">自定义</span>
            <span className="preset-desc">自由设定分、秒专注与休息时长</span>
          </button>
        </div>

        <div className="duration-row" style={{ marginTop: 16 }}>
          <div className="field-group">
            <label className="field-label">专注时长（分 / 秒）</label>
            <div className="min-sec-pair">
              <input
                type="number"
                min={0}
                max={180}
                className="field-input"
                value={draft.focusMin}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    presetId: "custom",
                    focusMin: e.target.value,
                  }))
                }
                aria-label="专注分钟"
              />
              <span className="field-hint">分</span>
              <input
                type="number"
                min={0}
                max={59}
                className="field-input"
                value={draft.focusSec}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    presetId: "custom",
                    focusSec: e.target.value,
                  }))
                }
                aria-label="专注秒数"
              />
              <span className="field-hint">秒</span>
            </div>
            {errors.focusSeconds && (
              <span className="field-error">{errors.focusSeconds}</span>
            )}
          </div>

          <div className="field-group">
            <label className="field-label">休息时长（分 / 秒）</label>
            <div className="min-sec-pair">
              <input
                type="number"
                min={0}
                max={60}
                className="field-input"
                value={draft.breakMin}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    presetId: "custom",
                    breakMin: e.target.value,
                  }))
                }
                aria-label="休息分钟"
              />
              <span className="field-hint">分</span>
              <input
                type="number"
                min={0}
                max={59}
                className="field-input"
                value={draft.breakSec}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    presetId: "custom",
                    breakSec: e.target.value,
                  }))
                }
                aria-label="休息秒数"
              />
              <span className="field-hint">秒</span>
            </div>
            {errors.breakSeconds && (
              <span className="field-error">{errors.breakSeconds}</span>
            )}
          </div>

          <div className="field-group">
            <label className="field-label">提前预警（秒）</label>
            <div className="min-sec-pair" style={{ gridTemplateColumns: "1fr auto" }}>
              <input
                type="number"
                min={2}
                max={600}
                className="field-input"
                value={draft.warnSec}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    presetId: "custom",
                    warnSec: e.target.value,
                  }))
                }
                aria-label="提前预警秒数"
              />
              <span className="field-hint">秒</span>
            </div>
            {errors.warnSeconds && (
              <span className="field-error">{errors.warnSeconds}</span>
            )}
          </div>
        </div>

        <label
          style={{
            marginTop: 16,
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={draft.snoozeEnabled}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                presetId: "custom",
                snoozeEnabled: e.target.checked,
              }))
            }
          />
          <span>允许每轮 1 次宽限（正式局宽限 5 分钟，极速体验宽限 4 秒）</span>
        </label>

        <div
          style={{
            marginTop: 18,
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void handleApply()}
            data-testid="settings-apply-btn"
          >
            <Check size={15} />
            <span>应用设置</span>
          </button>

          {!isRunning && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!isConnected || saving || pendingAction}
              onClick={() => void handleApplyAndStart()}
              data-testid="settings-apply-start-btn"
            >
              <Play size={14} />
              <span>应用并开始专注</span>
            </button>
          )}
        </div>
      </section>

      <section className="studio-card">
        <h2 className="studio-section-title">
          <span>休息模式</span>
          <span className="field-hint">当前版本开放巨宠霸屏预览</span>
        </h2>

        <div className="preset-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {modes.map((mode) => (
            <div
              key={mode.id}
              className={`preset-card ${
                mode.availableInCurrentBuild ? "is-active" : ""
              }`}
              style={{
                opacity: mode.availableInCurrentBuild ? 1 : 0.56,
                cursor: "default",
              }}
            >
              <span className="preset-title">
                {mode.name}{" "}
                <span className="field-hint">
                  {mode.availableInCurrentBuild ? "· 已启用" : `· ${mode.milestone} 规划中`}
                </span>
              </span>
              <span className="preset-desc">{mode.tagline}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
