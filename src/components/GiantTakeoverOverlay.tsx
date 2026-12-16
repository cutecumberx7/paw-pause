import { Clock, Heart, ShieldAlert, Sparkles } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import type { BreakUnlockStyle } from "../core/appSettings";
import type { PetProfile } from "../core/petLibrary";
import { formatTime, type PomodoroSnapshot } from "../core/pomodoroEngine";
import { PetCanvas } from "./PetCanvas";

interface PawStamp {
  id: number;
  xPct: number;
  yPct: number;
  rotate: number;
  scale: number;
}

interface GiantTakeoverOverlayProps {
  pet: PetProfile;
  snapshot: PomodoroSnapshot;
  promptText: string;
  unlockStyle: BreakUnlockStyle;
  canSnooze: boolean;
  onCompleteBreak: () => void;
  onSnooze: () => void;
  onEmergencyEscape: () => void;
}

const PETTING_DISTANCE_GOAL = 1500;

export function GiantTakeoverOverlay({
  pet,
  snapshot,
  promptText,
  unlockStyle,
  canSnooze,
  onCompleteBreak,
  onSnooze,
  onEmergencyEscape,
}: GiantTakeoverOverlayProps) {
  const [pawStamps, setPawStamps] = useState<PawStamp[]>([]);
  const [petCharge, setPetCharge] = useState(0);
  const [activelyPetting, setActivelyPetting] = useState(false);
  const [breathPhase, setBreathPhase] = useState<"inhale" | "exhale">("inhale");
  const [petSize, setPetSize] = useState(() =>
    Math.min(440, Math.max(280, Math.round(window.innerHeight * 0.48)))
  );

  // Responsive giant pet size matching monitor height
  useEffect(() => {
    const onResize = () => {
      setPetSize(
        Math.min(460, Math.max(260, Math.round(window.innerHeight * 0.48)))
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Staggered glass paw-print slaps on entry!
  useEffect(() => {
    const initial: Array<{ delay: number; stamp: PawStamp }> = [
      {
        delay: 160,
        stamp: { id: 1, xPct: 18, yPct: 26, rotate: -22, scale: 1.05 },
      },
      {
        delay: 420,
        stamp: { id: 2, xPct: 81, yPct: 24, rotate: 18, scale: 0.96 },
      },
      {
        delay: 720,
        stamp: { id: 3, xPct: 76, yPct: 72, rotate: -14, scale: 1.12 },
      },
    ];
    const timers = initial.map(({ delay, stamp }) =>
      window.setTimeout(() => {
        setPawStamps((prev) => [...prev, stamp]);
      }, delay)
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  // 4-second gentle breathing cycle
  useEffect(() => {
    const id = window.setInterval(() => {
      setBreathPhase((p) => (p === "inhale" ? "exhale" : "inhale"));
    }, 4000);
    return () => clearInterval(id);
  }, []);

  // Decay active petting indicator briefly after cursor pauses
  useEffect(() => {
    if (!activelyPetting) return;
    const t = window.setTimeout(() => setActivelyPetting(false), 380);
    return () => clearTimeout(t);
  }, [activelyPetting, petCharge]);

  // ESC shortcut for safe instant escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onEmergencyEscape();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onEmergencyEscape]);

  const handlePetRub = (distancePx: number) => {
    setActivelyPetting(true);
    if (unlockStyle !== "petting") return;

    setPetCharge((prev) => {
      const next = Math.min(100, prev + (distancePx / PETTING_DISTANCE_GOAL) * 100);
      if (next >= 100 && prev < 100) {
        window.setTimeout(() => onCompleteBreak(), 320);
      }
      return next;
    });
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    setPawStamps((prev) => [
      ...prev.slice(-8),
      {
        id: Date.now() + Math.random(),
        xPct,
        yPct,
        rotate: Math.round((Math.random() - 0.5) * 56),
        scale: 0.82 + Math.random() * 0.4,
      },
    ]);
  };

  const escalated = snapshot.escalationLevel > 0;

  return (
    <div
      className={`takeover-root ${escalated ? "is-escalated" : ""}`}
      onClick={handleBackdropClick}
    >
      {/* Translucent paw-print slaps on the screen glass */}
      <div className="glass-effects-layer" aria-hidden="true">
        {pawStamps.map((stamp) => (
          <svg
            key={stamp.id}
            className="paw-stamp"
            viewBox="0 0 100 100"
            style={{
              left: `${stamp.xPct}%`,
              top: `${stamp.yPct}%`,
              transform: `translate(-50%, -50%) rotate(${stamp.rotate}deg) scale(${stamp.scale})`,
            }}
          >
            <ellipse cx="50" cy="64" rx="22" ry="18" />
            <ellipse cx="24" cy="40" rx="9" ry="12" transform="rotate(-18 24 40)" />
            <ellipse cx="42" cy="27" rx="9" ry="13" transform="rotate(-6 42 27)" />
            <ellipse cx="60" cy="27" rx="9" ry="13" transform="rotate(6 60 27)" />
            <ellipse cx="77" cy="40" rx="9" ry="12" transform="rotate(18 77 40)" />
          </svg>
        ))}

        {/* Warm breath mist fogging the glass */}
        <div
          className={`breath-mist ${breathPhase === "exhale" ? "expanding" : ""}`}
        />
      </div>

      {/* Center giant pet hero */}
      <div className="takeover-center">
        <div className={`takeover-pill ${escalated ? "danger" : ""}`}>
          <Sparkles size={14} />
          <span>
            {escalated
              ? "宽限到期 · 强制霸屏督休"
              : `${pet.name} 已霸占你的屏幕 · 该休息啦`}
          </span>
        </div>

        <div className="giant-pet-spring">
          <PetCanvas
            pet={pet}
            phase={snapshot.phase}
            escalationLevel={snapshot.escalationLevel}
            size={petSize}
            happy={activelyPetting || petCharge >= 100}
            onPetRub={handlePetRub}
          />
        </div>

        <div className="takeover-timer-block">
          <div className="takeover-clock">
            {formatTime(snapshot.remainingSeconds)}
          </div>
          <p className="takeover-dialogue">“{promptText}”</p>
        </div>

        {unlockStyle === "petting" ? (
          <div className="petting-unlock-box">
            <div className="petting-label">
              <Heart size={15} className="heart-beat" />
              <span>
                {petCharge >= 100
                  ? "主子满意啦，马上放你回去！"
                  : `用鼠标来回摸摸 ${pet.name} 的头安抚解锁（${Math.round(petCharge)}%）`}
              </span>
            </div>
            <div className="petting-track">
              <div
                className="petting-fill"
                style={{ width: `${petCharge}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="breath-guide-pill">
            <Clock size={14} />
            <span>
              {breathPhase === "inhale"
                ? "跟着深吸一口气 · 放松肩膀…"
                : "慢慢呼气 · 眼睛看向 6 米外远方…"}
            </span>
          </div>
        )}

        <div className="takeover-btn-row">
          <button className="btn-rest-done" onClick={onCompleteBreak}>
            我已起身休息，结束霸屏
          </button>
          {canSnooze && (
            <button className="btn-snooze" onClick={onSnooze}>
              再肝一会儿（死亡凝视）
            </button>
          )}
        </div>
      </div>

      {/* Subtle corner escape hatch */}
      <button
        className="escape-corner-btn"
        onClick={onEmergencyEscape}
        title="紧急退出霸屏 (Esc 或 Ctrl+Alt+H)"
      >
        <ShieldAlert size={13} />
        <span>Esc 紧急退场 · 老板键 Ctrl+Alt+H</span>
      </button>
    </div>
  );
}
