import { useEffect, useMemo, useRef, useState } from "react";
import { PetCanvas } from "./components/PetCanvas";
import { PetStudioModal } from "./components/PetStudioModal";
import { breakModeRegistry } from "./core/breakModes";
import {
  BUILTIN_PETS,
  loadActivePetId,
  loadCustomPets,
  saveActivePetId,
  saveCustomPets,
  type PetProfile,
} from "./core/petLibrary";
import {
  POMODORO_PRESETS,
  PomodoroEngine,
  formatTime,
  type BreakModeId,
  type PomodoroSnapshot,
} from "./core/pomodoroEngine";
import {
  isTauriRuntime,
  setDesktopWindowMode,
  subscribeNativeEvents,
  triggerEmergencyHide,
} from "./core/tauriBridge";

const PHASE_LABELS: Record<PomodoroSnapshot["phase"], string> = {
  idle: "待机摸鱼中",
  focus: "专注陪伴中",
  warn: "即将到点！蓄力中",
  break: "霸屏催休中",
  snooze: "宽限死亡凝视",
  stealth_pause: "老板键隐身中",
};

export function App() {
  const [customPets, setCustomPets] = useState<PetProfile[]>(() =>
    loadCustomPets()
  );
  const [activePetId, setActivePetId] = useState<string>(() =>
    loadActivePetId()
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>("demo");
  const [studioOpen, setStudioOpen] = useState(false);
  const [speechBubble, setSpeechBubble] = useState<string | null>(null);

  const engineRef = useRef<PomodoroEngine | null>(null);
  if (!engineRef.current) {
    const demoPreset =
      POMODORO_PRESETS.find((p) => p.id === "demo") ?? POMODORO_PRESETS[0];
    engineRef.current = new PomodoroEngine({
      ...demoPreset.config,
      breakModeId: "giant-takeover",
    });
  }

  const [snapshot, setSnapshot] = useState<PomodoroSnapshot>(() =>
    engineRef.current!.getSnapshot()
  );

  const allPets = useMemo(
    () => [...BUILTIN_PETS, ...customPets],
    [customPets]
  );

  const activePet = useMemo(
    () => allPets.find((p) => p.id === activePetId) ?? BUILTIN_PETS[0],
    [allPets, activePetId]
  );

  const breakModes = useMemo(() => breakModeRegistry.list(), []);

  // 1-second deterministic timer loop
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!engineRef.current) return;
      const next = engineRef.current.tick(1);
      setSnapshot(next);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Sync Tauri desktop window mode when entering/exiting break takeover
  useEffect(() => {
    const isTakeover = snapshot.phase === "break";
    void setDesktopWindowMode(isTakeover ? "takeover" : "compact");
  }, [snapshot.phase]);

  // Listen to native Boss Key / Tray emergency exit events
  useEffect(() => {
    let cleanup = () => {};
    void subscribeNativeEvents({
      onBossKey: () => {
        const engine = engineRef.current;
        if (!engine) return;
        const curr = engine.getSnapshot();
        if (curr.phase === "stealth_pause") {
          setSnapshot(engine.exitStealth());
        } else {
          setSnapshot(engine.enterStealth(true));
        }
      },
      onEmergencyExitBreak: () => {
        const engine = engineRef.current;
        if (!engine) return;
        setSnapshot(engine.reset());
      },
    }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup();
  }, []);

  // Keyboard shortcut fallback for browser preview (Ctrl+Alt+H)
  useEffect(() => {
    if (isTauriRuntime()) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        const engine = engineRef.current;
        if (!engine) return;
        const curr = engine.getSnapshot();
        setSnapshot(
          curr.phase === "stealth_pause"
            ? engine.exitStealth()
            : engine.enterStealth(true)
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSelectPet = (id: string) => {
    setActivePetId(id);
    saveActivePetId(id);
  };

  const handleAddCustomPet = (pet: PetProfile) => {
    const updated = [...customPets, pet];
    setCustomPets(updated);
    saveCustomPets(updated);
    handleSelectPet(pet.id);
    setStudioOpen(false);
    showBubble(`欢迎 ${pet.name} 入驻桌面！`);
  };

  const handleDeleteCustomPet = (id: string) => {
    const updated = customPets.filter((p) => p.id !== id);
    setCustomPets(updated);
    saveCustomPets(updated);
    if (activePetId === id) {
      handleSelectPet(BUILTIN_PETS[0].id);
    }
  };

  const handlePresetChange = (presetId: string) => {
    const preset = POMODORO_PRESETS.find((p) => p.id === presetId);
    if (!preset || !engineRef.current) return;
    setSelectedPresetId(presetId);
    engineRef.current.reset();
    setSnapshot(engineRef.current.updateConfig(preset.config));
  };

  const handleBreakModeChange = (modeId: BreakModeId) => {
    if (!engineRef.current) return;
    setSnapshot(engineRef.current.updateConfig({ breakModeId: modeId }));
  };

  const showBubble = (text: string) => {
    setSpeechBubble(text);
    window.setTimeout(() => {
      setSpeechBubble((curr) => (curr === text ? null : curr));
    }, 2800);
  };

  const handleStartOrReset = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (snapshot.phase === "idle") {
      setSnapshot(engine.startFocus());
      showBubble("专注开始！我乖乖陪着你～");
    } else {
      setSnapshot(engine.reset());
      showBubble("已重置番茄钟");
    }
  };

  const handleSnooze = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.snooze()) {
      setSnapshot(engine.getSnapshot());
      showBubble("好吧，就再给你一次机会，我会盯着你的！");
    }
  };

  const handleCompleteBreak = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setSnapshot(engine.completeBreak());
    showBubble("休息完毕，元气满满！");
  };

  const handleBossKeyClick = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (isTauriRuntime()) {
      void triggerEmergencyHide();
    }
    const curr = engine.getSnapshot();
    setSnapshot(
      curr.phase === "stealth_pause"
        ? engine.exitStealth()
        : engine.enterStealth(true)
    );
  };

  const isTakeover = snapshot.phase === "break";
  const isStealth = snapshot.phase === "stealth_pause";
  const breakPrompt = breakModeRegistry.pickPrompt(
    snapshot.breakModeId,
    snapshot.escalationLevel > 0,
    snapshot.completedCycles + snapshot.escalationLevel
  );

  return (
    <div
      className={`app-root ${isTakeover ? "mode-takeover" : "mode-compact"} ${
        isTauriRuntime() ? "env-tauri" : "env-web"
      }`}
    >
      {isStealth ? (
        <div className="stealth-pill" onClick={handleBossKeyClick}>
          🕶️ 老板键隐身中（按 Ctrl+Alt+H 或点此恢复）
        </div>
      ) : isTakeover ? (
        <div className="takeover-stage">
          <div className="takeover-badge">
            {snapshot.escalationLevel > 0
              ? "🔥 宽限到期 · 强力霸屏"
              : "🐾 巨宠霸屏预览（M1 骨架）"}
          </div>

          <PetCanvas
            pet={activePet}
            phase={snapshot.phase}
            escalationLevel={snapshot.escalationLevel}
            size={320}
            onPetClick={() => showBubble("别戳我，快去喝水伸懒腰！")}
          />

          <h1 className="takeover-timer">
            {formatTime(snapshot.remainingSeconds)}
          </h1>
          <p className="takeover-prompt">
            {activePet.source === "custom" ? activePet.catchphrase : breakPrompt}
          </p>

          <div className="takeover-actions">
            <button className="btn-primary" onClick={handleCompleteBreak}>
              我去休息了（结束霸屏）
            </button>
            {engineRef.current?.canSnooze() && (
              <button className="btn-warn" onClick={handleSnooze}>
                再肝一会儿（死亡凝视）
              </button>
            )}
          </div>
          <p className="escape-hint">
            紧急逃生：按全局老板键 <code>Ctrl+Alt+H</code> 一键隐藏
          </p>
        </div>
      ) : (
        <div className="compact-stage">
          {speechBubble && <div className="speech-bubble">{speechBubble}</div>}

          <div className="pet-wrapper" data-tauri-drag-region>
            <PetCanvas
              pet={activePet}
              phase={snapshot.phase}
              escalationLevel={snapshot.escalationLevel}
              size={snapshot.phase === "snooze" ? 196 : 168}
              onPetClick={() => showBubble(activePet.catchphrase)}
            />
          </div>

          <div className="hud-card">
            <div className="hud-top">
              <span className="pet-name">{activePet.name}</span>
              <span className={`phase-pill phase-${snapshot.phase}`}>
                {PHASE_LABELS[snapshot.phase]}
              </span>
            </div>

            <div className="timer-readout">
              {formatTime(snapshot.remainingSeconds)}
            </div>

            <div className="hud-row">
              <button className="btn-primary" onClick={handleStartOrReset}>
                {snapshot.phase === "idle" ? "开始专注" : "重置"}
              </button>
              <button
                className="btn-secondary"
                onClick={() => setStudioOpen(true)}
              >
                换宠 / 上传
              </button>
              <button
                className="btn-ghost"
                onClick={handleBossKeyClick}
                title="老板键隐藏 (Ctrl+Alt+H)"
              >
                隐身
              </button>
            </div>

            <div className="hud-selectors">
              <select
                aria-label="番茄钟预设"
                value={selectedPresetId}
                onChange={(e) => handlePresetChange(e.target.value)}
              >
                {POMODORO_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="休息模式"
                value={snapshot.breakModeId}
                onChange={(e) => handleBreakModeChange(e.target.value)}
              >
                {breakModes.map((mode) => (
                  <option
                    key={mode.id}
                    value={mode.id}
                    disabled={!mode.availableInCurrentBuild}
                  >
                    {mode.name}
                    {mode.availableInCurrentBuild ? "" : ` (${mode.milestone})`}
                  </option>
                ))}
              </select>
            </div>

            <div className="hud-footer">
              <span>已完成番茄：{snapshot.completedCycles}</span>
              <span>老板键：Ctrl+Alt+H</span>
            </div>
          </div>
        </div>
      )}

      {studioOpen && (
        <PetStudioModal
          pets={allPets}
          activePetId={activePet.id}
          onSelectPet={handleSelectPet}
          onAddCustomPet={handleAddCustomPet}
          onDeleteCustomPet={handleDeleteCustomPet}
          onClose={() => setStudioOpen(false)}
        />
      )}
    </div>
  );
}
