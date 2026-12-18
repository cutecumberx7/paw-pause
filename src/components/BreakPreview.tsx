import { Clock, CheckCircle2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { PetProfile } from "../core/petLibrary";
import { formatTime } from "../core/pomodoroEngine";
import type { SessionSnapshot } from "../core/protocol";
import { getCharacterRenderer } from "../render/characters";
import { computeTakeoverLayout } from "../render/stage";
import { PetCanvas } from "./PetCanvas";

export interface BreakPreviewProps {
  pet: PetProfile;
  snapshot: SessionSnapshot;
  getEffectiveNowMs: () => number;
  onPetTap: () => void;
  onSnooze: () => void;
  onFinishBreak: () => void;
  onEmergencyExit: () => void;
}

function formatSnoozeButtonLabel(snoozeSeconds: number): string {
  if (snoozeSeconds < 60) {
    return `再给我 ${snoozeSeconds} 秒`;
  }
  const mins = Math.round(snoozeSeconds / 60);
  return `再肝 ${mins} 分钟`;
}

export function BreakPreview({
  pet,
  snapshot,
  getEffectiveNowMs,
  onPetTap,
  onSnooze,
  onFinishBreak,
  onEmergencyExit,
}: BreakPreviewProps) {
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isPreview = snapshot.kind === "preview";
  const isEscalated = snapshot.escalationLevel > 0;

  const bounds =
    pet.source === "custom"
      ? { width: pet.width || 200, height: pet.height || 200 }
      : getCharacterRenderer(pet.builtinKind).geometry.breakBounds;
  const pixelated =
    pet.source === "builtin" &&
    Boolean(getCharacterRenderer(pet.builtinKind).geometry.pixelated);

  const layout = computeTakeoverLayout(
    viewport.width,
    viewport.height,
    bounds,
    pixelated
  );

  const promptText =
    isEscalated
      ? "说好了，这次要歇一会儿"
      : pet.source === "custom" && pet.catchphrase
        ? pet.catchphrase
        : snapshot.activePrompt || "到点啦，先歇一会儿喝口水～";

  const finishLabel = isPreview ? "结束试玩" : "结束休息";

  return (
    <div
      className={`break-preview-backdrop ${isEscalated ? "is-escalated" : ""} ${
        layout.compactBar ? "is-compact" : ""
      }`}
      data-testid="break-preview"
    >
      {/* Fixed top-right emergency exit (Section 2.1) */}
      <button
        type="button"
        className="break-emergency-btn"
        onClick={onEmergencyExit}
        title="紧急退出休息"
      >
        <X size={15} />
        <span>紧急退出</span>
      </button>

      {/* Full-workspace pet canvas — no 620px card, no overlay covering face/body */}
      <div className="break-pet-layer">
        <PetCanvas
          pet={pet}
          phase={snapshot.phase}
          width={viewport.width}
          height={viewport.height}
          mode="takeover"
          deadlineMs={snapshot.deadlineMs}
          phaseStartedAtMs={snapshot.phaseStartedAtMs}
          getEffectiveNowMs={getEffectiveNowMs}
          escalationLevel={snapshot.escalationLevel}
          takeoverOrigin={snapshot.takeoverOrigin}
          entranceKey={snapshot.entryId}
          onSingleTap={onPetTap}
          className="break-pet-canvas"
        />
      </div>

      {/* Bottom control dock safely within reserved bottom margin */}
      <div className="break-bottom-bar">
        <div className="break-copy-group">
          <span className="break-countdown" data-testid="break-countdown">
            {formatTime(snapshot.remainingSeconds)}
          </span>
          <span className="break-prompt">{promptText}</span>
        </div>

        <div className="break-actions">
          {snapshot.canSnooze && (
            <button
              type="button"
              className="break-action-btn secondary"
              onClick={onSnooze}
              data-testid="break-snooze-btn"
            >
              <Clock size={15} />
              <span>{formatSnoozeButtonLabel(snapshot.config.snoozeSeconds)}</span>
            </button>
          )}
          <button
            type="button"
            className="break-action-btn primary"
            onClick={onFinishBreak}
            data-testid="break-finish-btn"
          >
            <CheckCircle2 size={15} />
            <span>{finishLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
