import { Heart, ShieldAlert } from "lucide-react";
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

const PETTING_DISTANCE_GOAL = 1400;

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
    Math.min(430, Math.max(270, Math.round(window.innerHeight * 0.5)))
  );

  const elapsedRest = Math.max(
    0,
    snapshot.totalSeconds - snapshot.remainingSeconds
  );

  useEffect(() => {
    const onResize = () => {
      setPetSize(
        Math.min(440, Math.max(260, Math.round(window.innerHeight * 0.5)))
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Staggered cute translucent paw prints on the frosted glass
  useEffect(() => {
    const initial: Array<{ delay: number; stamp: PawStamp }> = [
      {
        delay: 140,
        stamp: { id: 1, xPct: 22, yPct: 24, rotate: -18, scale: 0.95 },
      },
      {
        delay: 380,
        stamp: { id: 2, xPct: 79, yPct: 26, rotate: 16, scale: 0.9 },
      },
    ];
    const timers = initial.map(({ delay, stamp }) =>
      window.setTimeout(() => {
        setPawStamps((prev) => [...prev, stamp]);
      }, delay)
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setBreathPhase((p) => (p === "inhale" ? "exhale" : "inhale"));
    }, 3600);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activelyPetting) return;
    const t = window.setTimeout(() => setActivelyPetting(false), 420);
    return () => clearTimeout(t);
  }, [activelyPetting, petCharge]);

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

  const addCharge = (deltaPercent: number) => {
    setActivelyPetting(true);
    setPetCharge((prev) => {
      const next = Math.min(100, prev + deltaPercent);
      if (next >= 100 && prev < 100) {
        window.setTimeout(() => onCompleteBreak(), 340);
      }
      return next;
    });
  };

  const handlePetRub = (distancePx: number) => {
    if (unlockStyle !== "petting") {
      setActivelyPetting(true);
      return;
    }
    addCharge((distancePx / PETTING_DISTANCE_GOAL) * 100);
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setPawStamps((prev) => [
      ...prev.slice(-7),
      {
        id: Date.now() + Math.random(),
        xPct: ((e.clientX - rect.left) / rect.width) * 100,
        yPct: ((e.clientY - rect.top) / rect.height) * 100,
        rotate: Math.round((Math.random() - 0.5) * 48),
        scale: 0.78 + Math.random() * 0.32,
      },
    ]);
  };

  const escalated = snapshot.escalationLevel > 0;

  return (
    <div
      className={`takeover-glass-backdrop ${escalated ? "is-escalated" : ""}`}
      onClick={handleBackdropClick}
    >
      {/* Frosted glass card matching Image 5 Left Panel */}
      <div className="takeover-glass-card">
        {/* Top floating white pill */}
        <div className="takeover-top-pill">
          {escalated ? "Mode 1 · 宽限到期强制霸屏" : "Mode 1 · 巨宠霸屏"}
        </div>

        {/* Top subtitle + right frosted stats widget */}
        <div className="takeover-card-meta">
          <p className="takeover-subcopy">{promptText}</p>
          <div className="rest-stat-widget">
            <span className="rest-stat-label">已休息</span>
            <strong className="rest-stat-time">{formatTime(elapsedRest)}</strong>
            <span className="rest-stat-hint">
              {unlockStyle === "petting" ? "抚摸宠物解锁" : "护眼放松中"}
            </span>
          </div>
        </div>

        {/* Paw print glass effects */}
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
          <div
            className={`breath-mist ${breathPhase === "exhale" ? "expanding" : ""}`}
          />
        </div>

        {/* Center giant pet pressing paws on glass */}
        <div className="giant-pet-hero">
          <PetCanvas
            pet={pet}
            phase={snapshot.phase}
            escalationLevel={snapshot.escalationLevel}
            size={petSize}
            useTakeoverSprite={true}
            showGroundShadow={false}
            happy={activelyPetting || petCharge >= 100}
            onPetRub={handlePetRub}
            onPetClick={() => addCharge(18)}
          />

          {/* Crisp overlay timer + heart petting bar matching Image 5 */}
          <div className="giant-pet-overlay-hud">
            <div className="giant-clock-digits">
              {formatTime(snapshot.remainingSeconds)}
            </div>

            {unlockStyle === "petting" ? (
              <div className="heart-bar-wrap">
                <div className="heart-bar-track-row">
                  <div className="heart-badge-circle">
                    <Heart size={16} className="heart-filled" />
                  </div>
                  <div className="heart-bar-track">
                    <div
                      className="heart-bar-fill"
                      style={{ width: `${petCharge}%` }}
                    />
                  </div>
                </div>
                <div className="heart-bar-caption">
                  {petCharge >= 100
                    ? "安抚完成，主子放你回去啦！"
                    : `摸头安抚解锁 ${Math.round(petCharge)}%`}
                </div>
              </div>
            ) : (
              <div className="gentle-breath-caption">
                {breathPhase === "inhale"
                  ? "深吸一口气 · 放松肩膀与双眼…"
                  : "缓缓呼气 · 远眺 6 米外景物…"}
              </div>
            )}

            {/* 3 rounded frosted glass pill buttons exactly like Image 5 */}
            <div className="takeover-pill-buttons">
              <button
                className="glass-pill-btn bright"
                onClick={() => addCharge(22)}
              >
                摸摸头
              </button>
              {canSnooze ? (
                <button className="glass-pill-btn" onClick={onSnooze}>
                  再肝一会儿
                </button>
              ) : (
                <button
                  className="glass-pill-btn"
                  onClick={() => addCharge(10)}
                >
                  继续休息
                </button>
              )}
              <button className="glass-pill-btn" onClick={onCompleteBreak}>
                提前解锁
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom subtle escape bar */}
      <button
        className="escape-corner-pill"
        onClick={onEmergencyEscape}
        title="紧急退出霸屏 (Esc 或 Ctrl+Alt+H)"
      >
        <ShieldAlert size={13} />
        <span>按 Esc 退出 · 老板键 Ctrl+Alt+H</span>
      </button>
    </div>
  );
}
