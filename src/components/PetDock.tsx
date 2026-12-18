import {
  EyeOff,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PetProfile } from "../core/petLibrary";
import { formatTime } from "../core/pomodoroEngine";
import type { SessionSnapshot } from "../core/protocol";
import { computeDockLongSide } from "../render/stage";
import { PetCanvas } from "./PetCanvas";

export interface PetDockProps {
  pet: PetProfile;
  snapshot: SessionSnapshot;
  petScale: number;
  speechBubble: string | null;
  draggable: boolean;
  dragVelocityX: number;
  getEffectiveNowMs: () => number;
  onDragStart: () => void;
  onPatPet: () => void;
  onOpenStudio: () => void;
  onStartOrReset: () => void;
  onStartDemo: () => void;
  onHide: () => void;
  onFinishBreak: () => void;
  onSnooze: () => void;
  onFirstFramePainted?: () => void;
}

const DOCK_BOX_WIDTH = 260;
const DOCK_BOX_HEIGHT = 295;

export function PetDock({
  pet,
  snapshot,
  petScale,
  speechBubble,
  draggable,
  dragVelocityX,
  getEffectiveNowMs,
  onDragStart,
  onPatPet,
  onOpenStudio,
  onStartOrReset,
  onStartDemo,
  onHide,
  onFinishBreak,
  onSnooze,
  onFirstFramePainted,
}: PetDockProps) {
  const [hovered, setHovered] = useState(false);
  const slotRef = useRef<HTMLDivElement | null>(null);

  const isRunning = snapshot.phase !== "idle";
  const isDegradedBreak =
    snapshot.phase === "break" && snapshot.takeoverDegraded;

  const targetLongSide = computeDockLongSide(
    snapshot.phase,
    petScale,
    DOCK_BOX_WIDTH,
    DOCK_BOX_HEIGHT - 24
  );

  // When enlarged in snooze, check whether bubble still fits above pet; if tight, swap pill copy temporarily
  const tightForBubble = targetLongSide > 186;
  const showBubbleAbove = Boolean(speechBubble) && !tightForBubble;
  const pillBubbleOverride = tightForBubble ? speechBubble : null;

  const canvasWidth = DOCK_BOX_WIDTH - 12;
  const canvasHeight = Math.min(234, Math.max(176, targetLongSide + 34));

  useEffect(() => {
    if (!hovered) return;
    const onBlur = () => setHovered(false);
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [hovered]);

  const stopBubblePropagation = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      className={`pet-dock-frame ${hovered ? "is-hovered" : ""} phase-${snapshot.phase}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Degraded takeover banner when native window expansion failed (Section 7.2.2) */}
      {isDegradedBreak && (
        <div className="pet-dock-degraded" onDoubleClick={stopBubblePropagation}>
          <span className="degraded-label">
            该休息了 · {formatTime(snapshot.remainingSeconds)}
          </span>
          <div className="degraded-actions">
            {snapshot.canSnooze && (
              <button
                type="button"
                className="degraded-btn secondary"
                onClick={onSnooze}
              >
                宽限
              </button>
            )}
            <button
              type="button"
              className="degraded-btn primary"
              onClick={onFinishBreak}
            >
              结束休息
            </button>
          </div>
        </div>
      )}

      {/* Middle pet canvas with fixed foot midpoint and snug top bubble */}
      <div className="pet-dock-stage" ref={slotRef}>
        {showBubbleAbove && (
          <div className="pet-dock-bubble" role="status" aria-live="polite">
            {speechBubble}
          </div>
        )}
        <PetCanvas
          pet={pet}
          phase={snapshot.phase}
          width={canvasWidth}
          height={canvasHeight}
          mode="dock"
          targetLongSide={targetLongSide}
          deadlineMs={snapshot.deadlineMs}
          phaseStartedAtMs={snapshot.phaseStartedAtMs}
          getEffectiveNowMs={getEffectiveNowMs}
          escalationLevel={snapshot.escalationLevel}
          dragVelocityX={dragVelocityX}
          draggable={draggable}
          onDragStart={onDragStart}
          onSingleTap={onPatPet}
          onDoubleTap={onOpenStudio}
          onFirstFramePainted={onFirstFramePainted}
        />
      </div>

      {/* Bottom capsule (low contrast when idle, monospace timer while running, action buttons on hover) */}
      <div
        className={`pet-dock-capsule phase-${snapshot.phase} ${
          hovered || isRunning ? "is-active" : "is-subtle"
        }`}
        onDoubleClick={stopBubblePropagation}
      >
        <span className={`dock-status-dot dot-${snapshot.phase}`} />
        <span className="dock-readout">
          {pillBubbleOverride
            ? isRunning
              ? `${formatTime(snapshot.remainingSeconds)} · ${pillBubbleOverride}`
              : pillBubbleOverride
            : isRunning
              ? formatTime(snapshot.remainingSeconds)
              : pet.name}
        </span>

        <div className="dock-btn-group">
          <button
            type="button"
            className="dock-btn"
            onClick={onStartOrReset}
            title={isRunning ? "重置本轮" : "开始专注"}
            aria-label={isRunning ? "重置本轮" : "开始专注"}
          >
            {isRunning ? <RotateCcw size={13} /> : <Play size={13} />}
          </button>

          <button
            type="button"
            className="dock-btn"
            onClick={onStartDemo}
            disabled={isRunning}
            title={isRunning ? "运行中不可启动极速体验" : "极速体验（15秒演示）"}
            aria-label="极速体验"
          >
            <Zap size={13} />
          </button>

          <button
            type="button"
            className="dock-btn is-accent"
            onClick={onOpenStudio}
            title="打开宠物工坊"
            aria-label="打开宠物工坊"
          >
            <SlidersHorizontal size={13} />
          </button>

          <button
            type="button"
            className="dock-btn"
            onClick={onHide}
            title="隐藏桌宠 (Ctrl+Alt+H)"
            aria-label="隐藏桌宠"
          >
            <EyeOff size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
