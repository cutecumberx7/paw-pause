import { Play, RotateCcw, Sparkles, Trash2, Zap } from "lucide-react";
import type { AppSettings } from "../../core/appSettings";
import type { PetProfile } from "../../core/petLibrary";
import { formatTime, type PomodoroPhase } from "../../core/pomodoroEngine";
import type { SessionSnapshot } from "../../core/protocol";
import { PetCanvas } from "../PetCanvas";

const PHASE_LABELS: Record<PomodoroPhase, string> = {
  idle: "待机中",
  focus: "专注中",
  warn: "蓄力预警",
  break: "休息霸屏中",
  snooze: "宽限凝视中",
  stealth_pause: "已隐身暂停",
};

export interface LibraryPaneProps {
  allPets: PetProfile[];
  activePet: PetProfile;
  settings: AppSettings;
  snapshot: SessionSnapshot | null;
  studioVisible: boolean;
  isConnected: boolean;
  isRunning: boolean;
  pendingAction: boolean;
  onSelectPet: (petId: string) => void;
  onDeleteCustomPet: (petId: string) => void;
  onChangeScale: (scale: number) => void;
  onStartFocus: () => void;
  onResetSession: () => void;
  onStartDemo: () => void;
  onStartPreview: () => void;
}

export function LibraryPane({
  allPets,
  activePet,
  settings,
  snapshot,
  studioVisible,
  isConnected,
  isRunning,
  pendingAction,
  onSelectPet,
  onDeleteCustomPet,
  onChangeScale,
  onStartFocus,
  onResetSession,
  onStartDemo,
  onStartPreview,
}: LibraryPaneProps) {
  const builtinPets = allPets.filter((p) => p.source === "builtin");
  const customPets = allPets.filter((p) => p.source === "custom");

  return (
    <div className="studio-home-grid">
      {/* Left ~40%: active pet live stage + real timer snapshot & controls */}
      <section className="studio-card studio-live-panel">
        <div className="studio-stage-box">
          <PetCanvas
            pet={activePet}
            phase={snapshot?.phase ?? "idle"}
            width={220}
            height={200}
            mode="studio"
            targetLongSide={152}
            escalationLevel={snapshot?.escalationLevel ?? 0}
            paused={!studioVisible}
          />
          <strong style={{ marginTop: 4 }}>{activePet.name}</strong>
          <span className="field-hint">{activePet.personality}</span>
        </div>

        <div className="studio-status-strip">
          <div>
            <div className="studio-phase-label" data-testid="studio-phase">
              {snapshot ? PHASE_LABELS[snapshot.phase] : "待机中"}
            </div>
            <div className="field-hint">
              正式完成番茄：{snapshot?.completedCycles ?? 0}
            </div>
          </div>
          <div className="studio-time-readout" data-testid="studio-timer">
            {formatTime(snapshot?.remainingSeconds ?? settings.focusSeconds)}
          </div>
        </div>

        <div className="studio-primary-actions">
          {isRunning ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={!isConnected || pendingAction}
              onClick={onResetSession}
              data-testid="studio-reset-btn"
            >
              <RotateCcw size={15} />
              <span>重置本轮</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!isConnected || pendingAction}
              onClick={onStartFocus}
              data-testid="studio-start-btn"
            >
              <Play size={15} />
              <span>开始专注</span>
            </button>
          )}

          <div className="studio-secondary-row">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!isConnected || isRunning || pendingAction}
              onClick={onStartDemo}
              data-testid="studio-demo-btn"
            >
              <Zap size={14} />
              <span>极速体验</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!isConnected || isRunning || pendingAction}
              onClick={onStartPreview}
              data-testid="studio-preview-btn"
            >
              <Sparkles size={14} />
              <span>只看霸屏</span>
            </button>
          </div>
        </div>

        <label className="studio-scale-row" style={{ width: "100%" }}>
          <span>桌角缩放</span>
          <input
            type="range"
            min={75}
            max={135}
            step={5}
            value={Math.round(settings.petScale * 100)}
            onChange={(e) => onChangeScale(Number(e.target.value) / 100)}
            aria-label="桌角缩放"
          />
          <strong style={{ minWidth: 42, textAlign: "right" }}>
            {Math.round(settings.petScale * 100)}%
          </strong>
        </label>
      </section>

      {/* Right ~60%: built-in starter pets + user custom stickers */}
      <section className="studio-card" style={{ overflowY: "auto" }}>
        <h2 className="studio-section-title">
          <span>内置桌宠（{builtinPets.length}）</span>
          <span className="field-hint">切换角色立即生效，不打断当前计时</span>
        </h2>

        <div className="studio-pet-grid">
          {builtinPets.map((pet) => (
            <button
              key={pet.id}
              type="button"
              className={`pet-tile ${pet.id === activePet.id ? "is-selected" : ""}`}
              onClick={() => onSelectPet(pet.id)}
              data-testid={`pet-tile-${pet.id}`}
            >
              <PetCanvas
                pet={pet}
                phase="idle"
                width={112}
                height={102}
                mode="studio"
                targetLongSide={84}
                paused={!studioVisible}
              />
              <span className="pet-tile-name">{pet.name}</span>
              <span className="pet-tile-sub">{pet.personality}</span>
            </button>
          ))}
        </div>

        <h2 className="studio-section-title" style={{ marginTop: 20 }}>
          <span>我的自定义贴纸（{customPets.length}）</span>
        </h2>

        {customPets.length === 0 ? (
          <p className="field-hint" style={{ margin: 0 }}>
            还没有自定义桌宠，切到顶部「导入照片」拖入一张 PNG/JPG 即可离线生成。
          </p>
        ) : (
          <div className="studio-pet-grid">
            {customPets.map((pet) => (
              <div
                key={pet.id}
                role="button"
                tabIndex={0}
                className={`pet-tile ${pet.id === activePet.id ? "is-selected" : ""}`}
                onClick={() => onSelectPet(pet.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectPet(pet.id);
                  }
                }}
                data-testid={`pet-tile-${pet.id}`}
              >
                <button
                  type="button"
                  className="pet-tile-delete"
                  title="删除自定义宠物"
                  aria-label={`删除 ${pet.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteCustomPet(pet.id);
                  }}
                >
                  <Trash2 size={13} />
                </button>
                <PetCanvas
                  pet={pet}
                  phase="idle"
                  width={112}
                  height={102}
                  mode="studio"
                  targetLongSide={84}
                  paused={!studioVisible}
                />
                <span className="pet-tile-name">{pet.name}</span>
                <span className="pet-tile-sub">
                  {pet.stickerOutline ? "贴纸白边" : "原图贴纸"}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
