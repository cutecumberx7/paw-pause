import {
  EyeOff,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GiantTakeoverOverlay } from "./components/GiantTakeoverOverlay";
import { MischiefBreakOverlay } from "./components/MischiefBreakOverlay";
import { PetCanvas } from "./components/PetCanvas";
import { StudioView } from "./components/StudioView";
import { loadAppSettings, type AppSettings } from "./core/appSettings";
import { breakModeRegistry } from "./core/breakModes";
import {
  BUILTIN_PETS,
  loadActivePetId,
  loadCustomPets,
  type PetProfile,
} from "./core/petLibrary";
import {
  PomodoroEngine,
  formatTime,
  type BreakModeId,
  type PomodoroSnapshot,
} from "./core/pomodoroEngine";
import {
  isTauriRuntime,
  openStudioWindow,
  setDesktopWindowMode,
  startWindowDragging,
  subscribeNativeEvents,
  triggerEmergencyHide,
} from "./core/tauriBridge";

export function App() {
  const [customPets, setCustomPets] = useState<PetProfile[]>(() =>
    loadCustomPets()
  );
  const [activePetId, setActivePetId] = useState<string>(() =>
    loadActivePetId()
  );
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadAppSettings()
  );
  const [hovered, setHovered] = useState(false);
  const [speechBubble, setSpeechBubble] = useState<string | null>(null);
  const [embeddedStudioOpen, setEmbeddedStudioOpen] = useState(false);
  const patIndexRef = useRef(0);
  const bubbleTimerRef = useRef<number | null>(null);

  const engineRef = useRef<PomodoroEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PomodoroEngine({
      focusSeconds: settings.focusSeconds,
      warnSeconds: settings.warnSeconds,
      breakSeconds: settings.breakSeconds,
      snoozeSeconds: settings.snoozeSeconds,
      maxSnoozes: settings.maxSnoozes,
      breakModeId: settings.breakModeId,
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

  const showBubble = useCallback((text: string, durationMs = 2800) => {
    setSpeechBubble(text);
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
    }
    bubbleTimerRef.current = window.setTimeout(() => {
      setSpeechBubble(null);
      bubbleTimerRef.current = null;
    }, durationMs);
  }, []);

  const syncFromStorage = useCallback(() => {
    const nextPets = loadCustomPets();
    const nextActiveId = loadActivePetId();
    const nextSettings = loadAppSettings();
    setCustomPets(nextPets);
    setActivePetId(nextActiveId);
    setSettings(nextSettings);

    if (engineRef.current) {
      const updated = engineRef.current.updateConfig({
        focusSeconds: nextSettings.focusSeconds,
        warnSeconds: nextSettings.warnSeconds,
        breakSeconds: nextSettings.breakSeconds,
        snoozeSeconds: nextSettings.snoozeSeconds,
        maxSnoozes: nextSettings.maxSnoozes,
        breakModeId: nextSettings.breakModeId,
      });
      setSnapshot(updated);
    }
  }, []);

  const triggerInstantBreakPreview = useCallback(
    (overrideModeId?: BreakModeId) => {
      const engine = engineRef.current;
      if (!engine) return;
      const latestSettings = loadAppSettings();
      const targetMode = overrideModeId || latestSettings.breakModeId;
      setSettings({ ...latestSettings, breakModeId: targetMode });
      setEmbeddedStudioOpen(false);

      engine.reset();
      engine.updateConfig({
        focusSeconds: 5,
        warnSeconds: 2,
        breakSeconds: Math.max(20, latestSettings.breakSeconds),
        snoozeSeconds: Math.min(30, latestSettings.snoozeSeconds),
        breakModeId: targetMode,
      });
      engine.startFocus();
      const breakSnap = engine.tick(5);
      setSnapshot(breakSnap);
      engine.updateConfig({ focusSeconds: latestSettings.focusSeconds });
    },
    []
  );

  // 1-second deterministic Pomodoro loop
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!engineRef.current) return;
      setSnapshot(engineRef.current.tick(1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Sync Tauri desktop window dimensions on takeover enter/exit
  useEffect(() => {
    const isTakeover = snapshot.phase === "break";
    void setDesktopWindowMode(isTakeover ? "takeover" : "compact");
  }, [snapshot.phase]);

  // Listen to native Tauri events + cross-window storage sync
  useEffect(() => {
    let cleanup = () => {};
    void subscribeNativeEvents({
      onBossKey: () => {
        const engine = engineRef.current;
        if (!engine) return;
        const curr = engine.getSnapshot();
        setSnapshot(
          curr.phase === "stealth_pause"
            ? engine.exitStealth()
            : engine.enterStealth(true)
        );
      },
      onEmergencyExitBreak: () => {
        const engine = engineRef.current;
        if (!engine) return;
        setSnapshot(engine.reset());
      },
      onStateSync: () => {
        syncFromStorage();
      },
      onTriggerBreakPreview: (modeId) => {
        triggerInstantBreakPreview(modeId || undefined);
      },
    }).then((fn) => {
      cleanup = fn;
    });

    const onStorage = () => syncFromStorage();
    window.addEventListener("storage", onStorage);
    return () => {
      cleanup();
      window.removeEventListener("storage", onStorage);
    };
  }, [syncFromStorage, triggerInstantBreakPreview]);

  // Browser preview fallback for Boss Key (Ctrl+Alt+H)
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

  const handleOpenStudio = () => {
    if (isTauriRuntime()) {
      void openStudioWindow();
    } else {
      setEmbeddedStudioOpen(true);
    }
  };

  const handlePatPet = () => {
    const pool =
      activePet.patLines && activePet.patLines.length > 0
        ? activePet.patLines
        : [activePet.catchphrase];
    const line = pool[patIndexRef.current % pool.length];
    patIndexRef.current += 1;
    showBubble(line);
  };

  const handleStartOrReset = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (snapshot.phase === "idle") {
      setSnapshot(engine.startFocus());
      showBubble("专注开始，我乖乖陪着你～");
    } else {
      setSnapshot(engine.reset());
      showBubble("番茄钟已重置");
    }
  };

  const handleSnooze = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.snooze()) {
      setSnapshot(engine.getSnapshot());
      showBubble("就再信你最后一次，我盯着你呢！", 3600);
    }
  };

  const handleCompleteBreak = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setSnapshot(engine.completeBreak());
    showBubble("休息充能完成，继续加油！");
  };

  const handleEmergencyEscape = () => {
    const engine = engineRef.current;
    if (!engine) return;
    setSnapshot(engine.reset());
  };

  const handleBossHide = () => {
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
  const breakPrompt =
    activePet.source === "custom"
      ? activePet.catchphrase
      : breakModeRegistry.pickPrompt(
          snapshot.breakModeId,
          snapshot.escalationLevel > 0,
          snapshot.completedCycles + snapshot.escalationLevel
        );

  const basePetSize = Math.round(
    (snapshot.phase === "snooze" ? 200 : 176) * settings.petScale
  );

  // Browser-only embedded Studio fallback when not inside Tauri dual-window runtime
  if (embeddedStudioOpen && !isTauriRuntime()) {
    return (
      <div className="embedded-studio-frame">
        <StudioView
          onCloseEmbedded={() => setEmbeddedStudioOpen(false)}
          onEmbeddedStateChange={syncFromStorage}
          onEmbeddedBreakPreview={(modeId) => triggerInstantBreakPreview(modeId)}
        />
      </div>
    );
  }

  return (
    <div
      className={`pet-viewport ${isTauriRuntime() ? "is-tauri" : "is-browser"}`}
    >
      {isStealth ? (
        <button className="stealth-chip" onClick={handleBossHide}>
          🕶️ 已隐身 · 点击恢复
        </button>
      ) : isTakeover ? (
        snapshot.breakModeId === "mischief-grab" ? (
          <MischiefBreakOverlay
            pet={activePet}
            snapshot={snapshot}
            canSnooze={engineRef.current?.canSnooze() ?? false}
            onCompleteBreak={handleCompleteBreak}
            onSnooze={handleSnooze}
            onEmergencyEscape={handleEmergencyEscape}
          />
        ) : (
          <GiantTakeoverOverlay
            pet={activePet}
            snapshot={snapshot}
            promptText={breakPrompt}
            unlockStyle={settings.unlockStyle}
            canSnooze={engineRef.current?.canSnooze() ?? false}
            onCompleteBreak={handleCompleteBreak}
            onSnooze={handleSnooze}
            onEmergencyEscape={handleEmergencyEscape}
          />
        )
      ) : (
        <div
          className={`pet-floating-unit ${hovered ? "is-hovered" : ""}`}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onDoubleClick={handleOpenStudio}
        >
          {speechBubble && (
            <div className="pet-bubble" role="status">
              {speechBubble}
            </div>
          )}

          <div className="pet-canvas-slot">
            <PetCanvas
              pet={activePet}
              phase={snapshot.phase}
              escalationLevel={snapshot.escalationLevel}
              size={Math.min(224, basePetSize)}
              draggable={isTauriRuntime()}
              onDragStart={() => {
                void startWindowDragging();
              }}
              onPetClick={handlePatPet}
            />
          </div>

          {/* Sleek frosted-glass hover pill */}
          <div
            className={`pet-dock-pill phase-${snapshot.phase} ${
              hovered || snapshot.phase !== "idle" ? "visible" : "subtle"
            }`}
          >
            <span className={`status-dot dot-${snapshot.phase}`} />
            <span className="dock-time">
              {snapshot.phase === "idle"
                ? activePet.name
                : formatTime(snapshot.remainingSeconds)}
            </span>

            <div className="dock-actions">
              <button
                className="dock-icon-btn"
                onClick={handleStartOrReset}
                title={snapshot.phase === "idle" ? "开始专注番茄钟" : "重置番茄钟"}
              >
                {snapshot.phase === "idle" ? (
                  <Play size={13} />
                ) : (
                  <RotateCcw size={13} />
                )}
              </button>
              <button
                className="dock-icon-btn"
                onClick={() => triggerInstantBreakPreview()}
                title="立即试玩休息模式"
              >
                <Zap size={13} />
              </button>
              <button
                className="dock-icon-btn accent"
                onClick={handleOpenStudio}
                title="打开宠物工坊 / AI 抠图与设置"
              >
                <SlidersHorizontal size={13} />
              </button>
              <button
                className="dock-icon-btn"
                onClick={handleBossHide}
                title="老板键隐藏 (Ctrl+Alt+H)"
              >
                <EyeOff size={13} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
