import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BreakPreview } from "./components/BreakPreview";
import { PetDock } from "./components/PetDock";
import { StudioView } from "./components/StudioView";
import { DEFAULT_SETTINGS, type AppSettings } from "./core/appSettings";
import { BUILTIN_PETS, type PetProfile } from "./core/petLibrary";
import { sharedPetRepository } from "./core/petRepository";
import { SessionController } from "./core/sessionController";
import {
  createEmbeddedStudioClient,
  type StudioProfileData,
} from "./core/studioClient";
import {
  createDesktopSessionBridge,
  isTauriRuntime,
  openStudioWindow,
  revealMainWindowAfterFirstFrame,
  startWindowDragging,
  subscribeMainWindowEvents,
} from "./core/tauriBridge";
import { stageScheduler } from "./render/stage";

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
  }));
  const [activeCustomPet, setActiveCustomPet] = useState<PetProfile | null>(
    null
  );
  const [lockedPetSnapshot, setLockedPetSnapshot] = useState<PetProfile | null>(
    null
  );
  const [activePetId, setActivePetId] = useState<string>(BUILTIN_PETS[0].id);
  const [speechBubble, setSpeechBubble] = useState<string | null>(null);
  const [embeddedStudioOpen, setEmbeddedStudioOpen] = useState(false);
  const [dragVelocityX, setDragVelocityX] = useState(0);

  const patIndexRef = useRef(0);
  const bubbleTimerRef = useRef<number | null>(null);
  const dragDecayTimerRef = useRef<number | null>(null);
  const lastMoveSampleRef = useRef<{ x: number; t: number } | null>(null);
  const revealedWindowRef = useRef(false);

  const showBubble = useCallback((text: string, durationMs = 2500) => {
    setSpeechBubble(text);
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
    }
    bubbleTimerRef.current = window.setTimeout(() => {
      setSpeechBubble(null);
      bubbleTimerRef.current = null;
    }, durationMs);
  }, []);

  const controllerRef = useRef<SessionController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new SessionController({
      bridge: createDesktopSessionBridge(),
      onReloadProfile: async () => {
        const loaded = await sharedPetRepository.loadActivePetOnly();
        setSettings(loaded.settings);
        setActivePetId(loaded.activePetId);
        setActiveCustomPet(loaded.activeCustomPet);
        return {
          profileRevision: loaded.profileRevision,
          config: loaded.settings,
          activePetId: loaded.activePetId,
        };
      },
      onBubbleHint: (text) => {
        showBubble(text, 2500);
      },
    });
  }
  const controller = controllerRef.current;

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );

  // Bootstrap: main window runs one-time IndexedDB migration before publishing ready snapshot (Section 4.2.1 & 6.2)
  useEffect(() => {
    let active = true;

    const unsubNative = subscribeMainWindowEvents({
      onSessionRequest: (req) => {
        void controller.handleRequest(req);
      },
      onProfileChanged: () => {
        void sharedPetRepository.loadActivePetOnly().then((loaded) => {
          if (!active) return;
          setSettings(loaded.settings);
          setActivePetId(loaded.activePetId);
          setActiveCustomPet(loaded.activeCustomPet);
          controller.applyProfileUpdate(
            loaded.profileRevision,
            loaded.settings,
            loaded.activePetId
          );
        });
      },
      onShellState: (shell) => {
        controller.syncShellState(shell);
        stageScheduler.setGloballyPaused(!shell.visible);
      },
      onWindowMoved: (pos) => {
        const now = performance.now();
        const prev = lastMoveSampleRef.current;
        lastMoveSampleRef.current = { x: pos.x, t: now };
        if (prev && now - prev.t > 4 && now - prev.t < 150) {
          const vx = ((pos.x - prev.x) / (now - prev.t)) * 1000;
          setDragVelocityX(vx);
          if (dragDecayTimerRef.current !== null) {
            window.clearTimeout(dragDecayTimerRef.current);
          }
          dragDecayTimerRef.current = window.setTimeout(() => {
            setDragVelocityX(0);
            lastMoveSampleRef.current = null;
          }, 180);
        }
      },
    });

    const onVisibility = () => {
      if (!document.hidden) {
        controller.reconcileNow();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    void (async () => {
      await sharedPetRepository.bootstrapAndMigrate();
      const loaded = await sharedPetRepository.loadActivePetOnly();
      if (!active) return;
      setSettings(loaded.settings);
      setActivePetId(loaded.activePetId);
      setActiveCustomPet(loaded.activeCustomPet);
      await controller.initialize();
      if (!active) return;
      controller.markReady(
        loaded.profileRevision,
        loaded.settings,
        loaded.activePetId
      );
    })();

    return () => {
      active = false;
      unsubNative();
      document.removeEventListener("visibilitychange", onVisibility);
      if (bubbleTimerRef.current !== null) {
        window.clearTimeout(bubbleTimerRef.current);
      }
      if (dragDecayTimerRef.current !== null) {
        window.clearTimeout(dragDecayTimerRef.current);
      }
    };
  }, [controller]);

  // Browser preview fallback for Boss Key (Ctrl+Alt+H)
  useEffect(() => {
    if (isTauriRuntime()) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        void controller.toggleHide();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller]);

  useEffect(() => {
    stageScheduler.setGloballyPaused(snapshot.phase === "stealth_pause");
  }, [snapshot.phase]);

  useEffect(() => {
    if (snapshot.phase === "break" && embeddedStudioOpen) {
      setEmbeddedStudioOpen(false);
    }
  }, [snapshot.phase, embeddedStudioOpen]);

  const currentSelectedPet = useMemo(() => {
    if (activeCustomPet && activeCustomPet.id === activePetId) {
      return activeCustomPet;
    }
    return BUILTIN_PETS.find((p) => p.id === activePetId) ?? BUILTIN_PETS[0];
  }, [activePetId, activeCustomPet]);

  // Lock the pet snapshot for the entire duration of an active break takeover
  useEffect(() => {
    if (snapshot.phase === "break" && !lockedPetSnapshot) {
      setLockedPetSnapshot(currentSelectedPet);
    } else if (snapshot.phase !== "break" && lockedPetSnapshot) {
      setLockedPetSnapshot(null);
    }
  }, [snapshot.phase, lockedPetSnapshot, currentSelectedPet]);

  const activePet =
    snapshot.phase === "break" && lockedPetSnapshot
      ? lockedPetSnapshot
      : currentSelectedPet;

  const embeddedStudioClient = useMemo(() => {
    if (isTauriRuntime()) return null;
    return createEmbeddedStudioClient({
      controller,
      repository: sharedPetRepository,
      onProfileCommitted: (profile: StudioProfileData) => {
        setSettings(profile.settings);
        setActivePetId(profile.activePetId);
        const matchCustom =
          profile.customPets.find((p) => p.id === profile.activePetId) ?? null;
        setActiveCustomPet(matchCustom);
        controller.applyProfileUpdate(
          profile.profileRevision,
          profile.settings,
          profile.activePetId
        );
      },
      onHideStudio: () => setEmbeddedStudioOpen(false),
    });
  }, [controller]);

  useEffect(() => {
    return () => {
      embeddedStudioClient?.dispose();
    };
  }, [embeddedStudioClient]);

  const handleFirstFramePainted = useCallback(() => {
    if (revealedWindowRef.current || !isTauriRuntime()) return;
    revealedWindowRef.current = true;
    void revealMainWindowAfterFirstFrame();
  }, []);

  const handleOpenStudio = useCallback(() => {
    if (isTauriRuntime()) {
      void openStudioWindow();
    } else {
      setEmbeddedStudioOpen(true);
    }
  }, []);

  const handlePatPet = useCallback(() => {
    const pool =
      activePet.patLines && activePet.patLines.length > 0
        ? activePet.patLines
        : [activePet.catchphrase];
    const line = pool[patIndexRef.current % pool.length];
    patIndexRef.current += 1;
    showBubble(line, 2500);
  }, [activePet, showBubble]);

  const handleStartOrReset = useCallback(() => {
    if (snapshot.phase === "idle") {
      const res = controller.startFocus();
      if (res.ok) {
        showBubble("专注开始，我乖乖陪着你～", 2200);
      }
    } else {
      controller.reset();
      showBubble("本轮计时已重置", 2000);
    }
  }, [controller, snapshot.phase, showBubble]);

  const handleStartDemo = useCallback(() => {
    const res = controller.startDemo();
    if (!res.ok) {
      showBubble("请先重置当前计时再体验", 2200);
    }
  }, [controller, showBubble]);

  const handleSnooze = useCallback(() => {
    const res = controller.snooze();
    if (res.ok) {
      showBubble("盯紧你啦", 1600);
    }
  }, [controller, showBubble]);

  const handleFinishBreak = useCallback(() => {
    controller.finishBreak(snapshot.runId, snapshot.entryId);
  }, [controller, snapshot.runId, snapshot.entryId]);

  const handleEmergencyExit = useCallback(() => {
    controller.emergencyExit();
  }, [controller]);

  const handleHide = useCallback(() => {
    void controller.toggleHide();
  }, [controller]);

  const handleBreakPetTap = useCallback(() => {
    controller.interactBreakMode({ type: "pet_tap" });
  }, [controller]);

  const isTakeoverVisible =
    snapshot.phase === "break" &&
    !snapshot.takeoverDegraded &&
    (snapshot.takeoverReady || !isTauriRuntime());

  const isStealth = snapshot.phase === "stealth_pause";

  return (
    <div
      className={`pet-viewport ${isTauriRuntime() ? "is-tauri" : "is-browser"} ${
        isTakeoverVisible ? "is-takeover-active" : ""
      }`}
    >
      {isStealth ? (
        !isTauriRuntime() ? (
          <button
            type="button"
            className="stealth-restore-chip"
            onClick={handleHide}
          >
            已隐藏桌宠 · 点击恢复 (Ctrl+Alt+H)
          </button>
        ) : null
      ) : isTakeoverVisible ? (
        <BreakPreview
          pet={activePet}
          snapshot={snapshot}
          getEffectiveNowMs={() => controller.getEffectiveNowMs()}
          onPetTap={handleBreakPetTap}
          onSnooze={handleSnooze}
          onFinishBreak={handleFinishBreak}
          onEmergencyExit={handleEmergencyExit}
        />
      ) : (
        <PetDock
          pet={activePet}
          snapshot={snapshot}
          petScale={settings.petScale}
          speechBubble={speechBubble}
          draggable={isTauriRuntime()}
          dragVelocityX={dragVelocityX}
          getEffectiveNowMs={() => controller.getEffectiveNowMs()}
          onDragStart={() => {
            void startWindowDragging();
          }}
          onPatPet={handlePatPet}
          onOpenStudio={handleOpenStudio}
          onStartOrReset={handleStartOrReset}
          onStartDemo={handleStartDemo}
          onHide={handleHide}
          onFinishBreak={handleFinishBreak}
          onSnooze={handleSnooze}
          onFirstFramePainted={handleFirstFramePainted}
        />
      )}

      {!isTauriRuntime() &&
        embeddedStudioOpen &&
        !isTakeoverVisible &&
        embeddedStudioClient && (
          <div className="embedded-studio-backdrop">
            <div className="embedded-studio-shell">
              <StudioView client={embeddedStudioClient} />
            </div>
          </div>
        )}
    </div>
  );
}
