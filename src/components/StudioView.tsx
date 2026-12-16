import {
  Check,
  Eraser,
  Eye,
  Heart,
  ImagePlus,
  Layers,
  Paintbrush,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Timer,
  Trash2,
  Wand2,
  Zap,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  loadAppSettings,
  saveAppSettings,
  type AppSettings,
  type BreakUnlockStyle,
} from "../core/appSettings";
import { breakModeRegistry } from "../core/breakModes";
import {
  extractPetWithAI,
  extractPetWithFloodFill,
  finalizePetSprite,
  imageToCanvas,
  loadImageFromSrc,
  readFileAsDataUrl,
  type CutoutProgress,
} from "../core/petCutout";
import {
  BUILTIN_PETS,
  loadActivePetId,
  loadCustomPets,
  saveActivePetId,
  saveCustomPets,
  validatePetImageFile,
  type PetProfile,
} from "../core/petLibrary";
import { POMODORO_PRESETS } from "../core/pomodoroEngine";
import { notifyStateSync, requestBreakPreview } from "../core/tauriBridge";
import { PetCanvas } from "./PetCanvas";

type StudioTab = "library" | "cutout" | "pomodoro";
type BrushMode = "erase" | "restore";

interface StudioViewProps {
  /** When embedded inside browser preview modal, provide close callback. */
  onCloseEmbedded?: () => void;
  onEmbeddedStateChange?: () => void;
  onEmbeddedBreakPreview?: () => void;
}

export function StudioView({
  onCloseEmbedded,
  onEmbeddedStateChange,
  onEmbeddedBreakPreview,
}: StudioViewProps) {
  const [tab, setTab] = useState<StudioTab>("library");
  const [customPets, setCustomPets] = useState<PetProfile[]>(() =>
    loadCustomPets()
  );
  const [activePetId, setActivePetId] = useState<string>(() =>
    loadActivePetId()
  );
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadAppSettings()
  );
  const [toast, setToast] = useState<string | null>(null);

  // Cutout workshop state
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [petName, setPetName] = useState("我的爱宠");
  const [catchphrase, setCatchphrase] = useState("停手！快起来喝口水伸个懒腰！");
  const [stickerOutline, setStickerOutline] = useState(true);
  const [cutoutBusy, setCutoutBusy] = useState(false);
  const [cutoutProgress, setCutoutProgress] = useState<CutoutProgress | null>(
    null
  );
  const [cutoutError, setCutoutError] = useState<string | null>(null);
  const [cutoutModeUsed, setCutoutModeUsed] = useState<
    "ai" | "floodfill" | null
  >(null);
  const [floodTolerance, setFloodTolerance] = useState(36);
  const [brushMode, setBrushMode] = useState<BrushMode>("erase");
  const [brushSize, setBrushSize] = useState(26);
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [undoCount, setUndoCount] = useState(0);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string>("");

  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const paintingRef = useRef(false);

  const allPets = [...BUILTIN_PETS, ...customPets];

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const broadcastSync = (reason: string) => {
    void notifyStateSync(reason);
    onEmbeddedStateChange?.();
  };

  // Redraw display canvas whenever compare toggle or edits happen
  const redrawEditorCanvas = () => {
    const display = displayCanvasRef.current;
    const src = comparingOriginal
      ? originalCanvasRef.current
      : workingCanvasRef.current;
    if (!display || !src) return;
    if (display.width !== src.width || display.height !== src.height) {
      display.width = src.width;
      display.height = src.height;
    }
    const ctx = display.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, display.width, display.height);
    ctx.drawImage(src, 0, 0);
  };

  const refreshLiveSpritePreview = () => {
    const work = workingCanvasRef.current;
    if (!work) return;
    const url = finalizePetSprite(work, {
      stickerOutline,
      maxSide: 380,
    });
    setLivePreviewUrl(url);
  };

  useEffect(() => {
    redrawEditorCanvas();
  }, [comparingOriginal]);

  useEffect(() => {
    if (workingCanvasRef.current) {
      refreshLiveSpritePreview();
    }
  }, [stickerOutline]);

  const handleSelectPet = (id: string) => {
    setActivePetId(id);
    saveActivePetId(id);
    broadcastSync("pet-selected");
    const target = allPets.find((p) => p.id === id);
    if (target) showToast(`已召唤「${target.name}」到桌面！`);
  };

  const handleDeleteCustomPet = (id: string) => {
    const updated = customPets.filter((p) => p.id !== id);
    setCustomPets(updated);
    saveCustomPets(updated);
    if (activePetId === id) {
      setActivePetId(BUILTIN_PETS[0].id);
      saveActivePetId(BUILTIN_PETS[0].id);
    }
    broadcastSync("pet-deleted");
    showToast("已删除该自定义宠物");
  };

  const updateSettings = (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveAppSettings(next);
    broadcastSync("settings-updated");
  };

  const loadSourceFileAndRunAI = async (file: File) => {
    const validation = validatePetImageFile(file);
    if (!validation.ok) {
      setCutoutError(validation.error ?? "文件不符合要求");
      return;
    }

    setCutoutError(null);
    setSourceFile(file);
    setComparingOriginal(false);
    undoStackRef.current = [];
    setUndoCount(0);

    const stem = file.name.replace(/\.[^.]+$/, "").slice(0, 14);
    if (stem) setPetName(stem);

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const img = await loadImageFromSrc(dataUrl);
      const origCanvas = imageToCanvas(img, 768);
      originalCanvasRef.current = origCanvas;

      // Immediately run AI subject segmentation to isolate ONLY the pet
      await runAICutout(file, origCanvas);
    } catch (err) {
      setCutoutError(err instanceof Error ? err.message : "图片加载失败");
    }
  };

  const runAICutout = async (file: File, origCanvas: HTMLCanvasElement) => {
    setCutoutBusy(true);
    setCutoutError(null);
    setCutoutProgress({
      stage: "loading-model",
      percent: 5,
      label: "正在启动 AI 主体识别引擎...",
    });

    try {
      const aiCanvas = await extractPetWithAI(file, (p) =>
        setCutoutProgress(p)
      );

      // Align AI mask canvas to exact dimensions of origCanvas so Restore Brush matches pixel-for-pixel
      const aligned = document.createElement("canvas");
      aligned.width = origCanvas.width;
      aligned.height = origCanvas.height;
      const actx = aligned.getContext("2d");
      if (actx) {
        actx.drawImage(aiCanvas, 0, 0, origCanvas.width, origCanvas.height);
      }

      workingCanvasRef.current = aligned;
      undoStackRef.current = [];
      setUndoCount(0);
      setCutoutModeUsed("ai");
      redrawEditorCanvas();
      refreshLiveSpritePreview();
      showToast("AI 主体抠图完成！可用画笔微调边缘");
    } catch (err) {
      console.warn("[PawPause] AI cutout failed, falling back:", err);
      // Graceful offline fallback: border-connected flood fill
      const fallback = extractPetWithFloodFill(origCanvas, floodTolerance);
      workingCanvasRef.current = fallback;
      setCutoutModeUsed("floodfill");
      redrawEditorCanvas();
      refreshLiveSpritePreview();
      setCutoutError(
        "AI 模型加载失败（可能是网络受限），已自动切换为「离线边缘去背」模式，你也可以直接用橡皮擦/还原笔手动精修。"
      );
    } finally {
      setCutoutBusy(false);
      setCutoutProgress(null);
    }
  };

  const runFloodFillCutout = (tol: number) => {
    const orig = originalCanvasRef.current;
    if (!orig) return;
    setFloodTolerance(tol);
    const next = extractPetWithFloodFill(orig, tol);
    workingCanvasRef.current = next;
    undoStackRef.current = [];
    setUndoCount(0);
    setCutoutModeUsed("floodfill");
    setCutoutError(null);
    redrawEditorCanvas();
    refreshLiveSpritePreview();
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) void loadSourceFileAndRunAI(f);
    e.target.value = "";
  };

  const handleDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f) void loadSourceFileAndRunAI(f);
  };

  // Interactive Erase / Restore Brush
  const getCanvasPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      radius: (brushSize / 2) * scaleX,
    };
  };

  const applyBrushAt = (x: number, y: number, radius: number) => {
    const work = workingCanvasRef.current;
    const orig = originalCanvasRef.current;
    if (!work || !orig) return;
    const wctx = work.getContext("2d");
    if (!wctx) return;

    wctx.save();
    if (brushMode === "erase") {
      wctx.globalCompositeOperation = "destination-out";
      const grad = wctx.createRadialGradient(x, y, radius * 0.4, x, y, radius);
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      wctx.fillStyle = grad;
      wctx.beginPath();
      wctx.arc(x, y, radius, 0, Math.PI * 2);
      wctx.fill();
    } else {
      // Restore original pixels within soft circle clip
      wctx.beginPath();
      wctx.arc(x, y, radius, 0, Math.PI * 2);
      wctx.clip();
      wctx.drawImage(orig, 0, 0);
    }
    wctx.restore();
    redrawEditorCanvas();
  };

  const handleEditorPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (comparingOriginal || cutoutBusy) return;
    const work = workingCanvasRef.current;
    const pt = getCanvasPoint(e);
    if (!work || !pt) return;
    const wctx = work.getContext("2d");
    if (!wctx) return;

    // Push undo snapshot before stroke
    undoStackRef.current.push(wctx.getImageData(0, 0, work.width, work.height));
    if (undoStackRef.current.length > 15) undoStackRef.current.shift();
    setUndoCount(undoStackRef.current.length);

    paintingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyBrushAt(pt.x, pt.y, pt.radius);
  };

  const handleEditorPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!paintingRef.current) return;
    const pt = getCanvasPoint(e);
    if (pt) applyBrushAt(pt.x, pt.y, pt.radius);
  };

  const handleEditorPointerUp = () => {
    if (!paintingRef.current) return;
    paintingRef.current = false;
    refreshLiveSpritePreview();
  };

  const handleUndo = () => {
    const work = workingCanvasRef.current;
    const prev = undoStackRef.current.pop();
    if (!work || !prev) return;
    const wctx = work.getContext("2d");
    wctx?.putImageData(prev, 0, 0);
    setUndoCount(undoStackRef.current.length);
    redrawEditorCanvas();
    refreshLiveSpritePreview();
  };

  const handleSaveCustomPet = () => {
    if (!livePreviewUrl) return;
    const newPet: PetProfile = {
      id: `custom-${Date.now()}`,
      name: petName.trim() || "我的爱宠",
      source: "custom",
      imageDataUrl: livePreviewUrl,
      stickerOutline,
      accentColor: "#f59e0b",
      catchphrase: catchphrase.trim() || "到时间休息啦！",
      patLines: [
        "哼哼，被你摸得好舒服～",
        "休息好了效率才高嘛！",
        catchphrase.trim() || "快起来喝口水！",
      ],
      personality: "AI 抠图专属爱宠",
    };

    const updated = [...customPets, newPet];
    setCustomPets(updated);
    saveCustomPets(updated);
    setActivePetId(newPet.id);
    saveActivePetId(newPet.id);
    broadcastSync("custom-pet-added");
    showToast(`「${newPet.name}」已成功召唤到桌面！`);
    setTab("library");
  };

  const handleTriggerPreviewBreak = () => {
    if (onEmbeddedBreakPreview) {
      onEmbeddedBreakPreview();
    } else {
      void requestBreakPreview();
    }
    showToast("已通知桌面宠物立即演示「巨宠霸屏」！");
  };

  const livePreviewPet: PetProfile = {
    id: "preview-temp",
    name: petName,
    source: "custom",
    imageDataUrl: livePreviewUrl,
    stickerOutline,
    accentColor: "#f59e0b",
    catchphrase,
    personality: "预览",
  };

  const breakModes = breakModeRegistry.list();

  return (
    <div className="studio-shell">
      <aside className="studio-sidebar">
        <div className="studio-brand">
          <div className="brand-mark">🐾</div>
          <div>
            <div className="brand-title">PawPause</div>
            <div className="brand-sub">萌爪歇 · 宠物工坊</div>
          </div>
        </div>

        <nav className="studio-nav">
          <button
            className={`nav-item ${tab === "library" ? "active" : ""}`}
            onClick={() => setTab("library")}
          >
            <Layers size={18} />
            <span>宠物素材库</span>
          </button>
          <button
            className={`nav-item ${tab === "cutout" ? "active" : ""}`}
            onClick={() => setTab("cutout")}
          >
            <Scissors size={18} />
            <span>AI 抠图传宠</span>
            <span className="nav-badge">AI</span>
          </button>
          <button
            className={`nav-item ${tab === "pomodoro" ? "active" : ""}`}
            onClick={() => setTab("pomodoro")}
          >
            <Timer size={18} />
            <span>番茄钟与休息模式</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <button
            className="btn-test-takeover"
            onClick={handleTriggerPreviewBreak}
          >
            <Zap size={16} />
            <span>立即试玩巨宠霸屏</span>
          </button>
          <p className="shortcut-note">全局老板键：Ctrl + Alt + H</p>
          {onCloseEmbedded && (
            <button className="btn-outline full" onClick={onCloseEmbedded}>
              返回桌面宠物视图
            </button>
          )}
        </div>
      </aside>

      <main className="studio-main">
        {toast && <div className="studio-toast">{toast}</div>}

        {tab === "library" && (
          <div className="studio-page">
            <header className="page-header">
              <div>
                <h1>宠物素材库</h1>
                <p>点击任意宠物即可立刻召唤到桌面陪伴你，或前往「AI 抠图传宠」导入自家主子。</p>
              </div>
              <button
                className="btn-primary-amber"
                onClick={() => setTab("cutout")}
              >
                <ImagePlus size={16} />
                <span>上传我的宠物</span>
              </button>
            </header>

            <div className="library-grid">
              {allPets.map((pet) => {
                const active = pet.id === activePetId;
                return (
                  <div
                    key={pet.id}
                    className={`library-card ${active ? "is-active" : ""}`}
                    onClick={() => handleSelectPet(pet.id)}
                  >
                    <div className="library-card-preview">
                      <PetCanvas
                        pet={pet}
                        phase="idle"
                        escalationLevel={0}
                        size={128}
                      />
                      {active && (
                        <span className="active-chip">
                          <Check size={12} /> 正在桌面陪伴
                        </span>
                      )}
                    </div>
                    <div className="library-card-body">
                      <div className="library-card-row">
                        <strong>{pet.name}</strong>
                        <span className="soft-tag">
                          {pet.source === "builtin" ? "官方原创" : "AI 抠图"}
                        </span>
                      </div>
                      <p className="card-desc">{pet.personality}</p>
                      <p className="card-quote">“{pet.catchphrase}”</p>
                    </div>
                    {pet.source === "custom" && (
                      <button
                        className="card-delete"
                        title="删除此宠物"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomPet(pet.id);
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "cutout" && (
          <div className="studio-page">
            <header className="page-header">
              <div>
                <h1>AI 宠物抠图工坊</h1>
                <p>
                  上传自家猫狗照片，本地神经网络自动识别宠物轮廓、剔除沙发/地板等杂乱背景，并支持画笔精修与自动裁切。
                </p>
              </div>
              {sourceFile && (
                <label className="btn-outline file-btn">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleFileInput}
                  />
                  <ImagePlus size={15} />
                  <span>换一张照片</span>
                </label>
              )}
            </header>

            {!sourceFile ? (
              <div
                className="drop-zone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDropFile}
              >
                <div className="drop-icon">
                  <Sparkles size={34} />
                </div>
                <h3>拖入宠物照片，或点击选择文件</h3>
                <p>
                  支持 JPG / PNG / WebP，AI 将自动把背景剥离，只留下你的宠物主体作为透明桌宠
                </p>
                <label className="btn-primary-amber file-btn">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleFileInput}
                  />
                  <ImagePlus size={16} />
                  <span>选择宠物照片</span>
                </label>
                {cutoutError && <p className="inline-error">{cutoutError}</p>}
              </div>
            ) : (
              <div className="cutout-workspace">
                <div className="cutout-canvas-col">
                  <div className="editor-toolbar">
                    <div className="tool-group">
                      <button
                        className={`tool-btn ${brushMode === "erase" ? "active" : ""}`}
                        onClick={() => setBrushMode("erase")}
                        title="擦除多余背景杂物"
                      >
                        <Eraser size={15} />
                        <span>橡皮擦</span>
                      </button>
                      <button
                        className={`tool-btn ${brushMode === "restore" ? "active" : ""}`}
                        onClick={() => setBrushMode("restore")}
                        title="涂回被误抠的毛发/耳朵"
                      >
                        <Paintbrush size={15} />
                        <span>还原笔</span>
                      </button>
                      <label className="brush-slider">
                        <span>笔刷 {brushSize}px</span>
                        <input
                          type="range"
                          min={8}
                          max={72}
                          value={brushSize}
                          onChange={(e) => setBrushSize(Number(e.target.value))}
                        />
                      </label>
                    </div>

                    <div className="tool-group">
                      <button
                        className="tool-btn"
                        disabled={undoCount === 0}
                        onClick={handleUndo}
                      >
                        <RotateCcw size={14} />
                        <span>撤销</span>
                      </button>
                      <button
                        className={`tool-btn ${comparingOriginal ? "active" : ""}`}
                        onPointerDown={() => setComparingOriginal(true)}
                        onPointerUp={() => setComparingOriginal(false)}
                        onPointerLeave={() => setComparingOriginal(false)}
                      >
                        <Eye size={14} />
                        <span>按住看原图</span>
                      </button>
                    </div>
                  </div>

                  <div className="checkerboard-stage">
                    <canvas
                      ref={displayCanvasRef}
                      className="editor-canvas"
                      onPointerDown={handleEditorPointerDown}
                      onPointerMove={handleEditorPointerMove}
                      onPointerUp={handleEditorPointerUp}
                      onPointerLeave={handleEditorPointerUp}
                    />
                    {cutoutBusy && cutoutProgress && (
                      <div className="ai-progress-overlay">
                        <div className="ai-progress-card">
                          <Wand2 size={24} className="spin-gentle" />
                          <strong>{cutoutProgress.label}</strong>
                          <div className="progress-track">
                            <div
                              className="progress-fill"
                              style={{ width: `${cutoutProgress.percent}%` }}
                            />
                          </div>
                          <span className="progress-num">
                            {cutoutProgress.percent}%
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="cutout-engine-bar">
                    <button
                      className={`engine-pill ${cutoutModeUsed === "ai" ? "active" : ""}`}
                      disabled={cutoutBusy}
                      onClick={() => {
                        if (sourceFile && originalCanvasRef.current) {
                          void runAICutout(sourceFile, originalCanvasRef.current);
                        }
                      }}
                    >
                      <Wand2 size={14} />
                      <span>重新 AI 智能抠图</span>
                    </button>

                    <div className="flood-fallback">
                      <button
                        className={`engine-pill ${cutoutModeUsed === "floodfill" ? "active" : ""}`}
                        disabled={cutoutBusy}
                        onClick={() => runFloodFillCutout(floodTolerance)}
                      >
                        <Sliders size={14} />
                        <span>离线纯色去背</span>
                      </button>
                      {cutoutModeUsed === "floodfill" && (
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={floodTolerance}
                          onChange={(e) =>
                            runFloodFillCutout(Number(e.target.value))
                          }
                          title="纯色去背容差"
                        />
                      )}
                    </div>
                  </div>

                  {cutoutError && <p className="inline-error">{cutoutError}</p>}
                </div>

                <div className="cutout-side-col">
                  <div className="live-pet-box">
                    <div className="live-pet-label">桌面活体效果预览（自动紧致裁切）</div>
                    {livePreviewUrl ? (
                      <PetCanvas
                        pet={livePreviewPet}
                        phase="idle"
                        escalationLevel={0}
                        size={146}
                      />
                    ) : (
                      <div className="live-placeholder">等待抠图完成…</div>
                    )}
                  </div>

                  <div className="form-card">
                    <label className="studio-field">
                      <span>宠物昵称</span>
                      <input
                        type="text"
                        maxLength={16}
                        value={petName}
                        onChange={(e) => setPetName(e.target.value)}
                      />
                    </label>

                    <label className="studio-field">
                      <span>到点霸屏台词</span>
                      <input
                        type="text"
                        maxLength={40}
                        value={catchphrase}
                        onChange={(e) => setCatchphrase(e.target.value)}
                      />
                    </label>

                    <label className="toggle-line">
                      <input
                        type="checkbox"
                        checked={stickerOutline}
                        onChange={(e) => setStickerOutline(e.target.checked)}
                      />
                      <span>添加精致贴纸白边（桌面辨识度更高）</span>
                    </label>

                    <button
                      className="btn-primary-amber full"
                      disabled={!livePreviewUrl || cutoutBusy}
                      onClick={handleSaveCustomPet}
                    >
                      <Sparkles size={16} />
                      <span>保存并召唤到桌面</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "pomodoro" && (
          <div className="studio-page">
            <header className="page-header">
              <div>
                <h1>番茄钟与休息模式</h1>
                <p>所有修改会实时同步到桌面悬浮宠物，随时可一键试玩霸屏演出。</p>
              </div>
            </header>

            <section className="settings-section">
              <h3>快捷节律预设</h3>
              <div className="preset-row">
                {POMODORO_PRESETS.map((preset) => {
                  const selected = settings.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      className={`preset-card ${selected ? "selected" : ""}`}
                      onClick={() =>
                        updateSettings({
                          presetId: preset.id,
                          ...preset.config,
                        })
                      }
                    >
                      <strong>{preset.label}</strong>
                      <span>{preset.description}</span>
                    </button>
                  );
                })}
              </div>

              <div className="custom-time-grid">
                <label className="studio-field">
                  <span>专注时长（秒）</span>
                  <input
                    type="number"
                    min={5}
                    max={10800}
                    value={settings.focusSeconds}
                    onChange={(e) =>
                      updateSettings({
                        presetId: "custom",
                        focusSeconds: Math.max(5, Number(e.target.value) || 25),
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>蓄力预告（秒）</span>
                  <input
                    type="number"
                    min={2}
                    max={300}
                    value={settings.warnSeconds}
                    onChange={(e) =>
                      updateSettings({
                        presetId: "custom",
                        warnSeconds: Math.max(2, Number(e.target.value) || 3),
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>休息霸屏时长（秒）</span>
                  <input
                    type="number"
                    min={5}
                    max={3600}
                    value={settings.breakSeconds}
                    onChange={(e) =>
                      updateSettings({
                        presetId: "custom",
                        breakSeconds: Math.max(5, Number(e.target.value) || 10),
                      })
                    }
                  />
                </label>
                <label className="studio-field">
                  <span>宠物尺寸缩放（{Math.round(settings.petScale * 100)}%）</span>
                  <input
                    type="range"
                    min={0.75}
                    max={1.3}
                    step={0.05}
                    value={settings.petScale}
                    onChange={(e) =>
                      updateSettings({ petScale: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
            </section>

            <section className="settings-section">
              <h3>休息模式矩阵（V1 按顺序开放 2 大模式）</h3>
              <div className="mode-grid">
                {breakModes.map((mode) => {
                  const selected = settings.breakModeId === mode.id;
                  return (
                    <div
                      key={mode.id}
                      className={`mode-card ${selected ? "selected" : ""} ${
                        mode.availableInCurrentBuild ? "" : "locked"
                      }`}
                      onClick={() => {
                        if (mode.availableInCurrentBuild) {
                          updateSettings({ breakModeId: mode.id });
                        }
                      }}
                    >
                      <div className="mode-card-head">
                        <strong>{mode.name}</strong>
                        <span className="soft-tag">
                          {mode.availableInCurrentBuild
                            ? "已启用"
                            : `排期 ${mode.milestone}`}
                        </span>
                      </div>
                      <p>{mode.tagline}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="settings-section">
              <h3>模式 1「巨宠霸屏」解锁交互</h3>
              <div className="unlock-row">
                {(
                  [
                    {
                      id: "petting" as BreakUnlockStyle,
                      title: "摸头充电解锁（推荐）",
                      desc: "霸屏时用鼠标来回抚摸宠物头顶积满爱心条，或等倒计时结束自动放行",
                    },
                    {
                      id: "gentle" as BreakUnlockStyle,
                      title: "温柔呼吸倒计时",
                      desc: "显示呼吸引导光环与倒计时，可随时点击「我已起身休息，结束霸屏」退场",
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    className={`preset-card ${
                      settings.unlockStyle === item.id ? "selected" : ""
                    }`}
                    onClick={() => updateSettings({ unlockStyle: item.id })}
                  >
                    <strong className="inline-icon-title">
                      <Heart size={15} /> {item.title}
                    </strong>
                    <span>{item.desc}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
