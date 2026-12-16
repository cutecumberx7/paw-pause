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
import { POMODORO_PRESETS, type BreakModeId } from "../core/pomodoroEngine";
import { notifyStateSync, requestBreakPreview } from "../core/tauriBridge";
import { PetCanvas } from "./PetCanvas";

type StudioTab = "modes" | "library" | "cutout";
type BrushMode = "erase" | "restore";

interface StudioViewProps {
  onCloseEmbedded?: () => void;
  onEmbeddedStateChange?: () => void;
  onEmbeddedBreakPreview?: (modeId?: BreakModeId) => void;
}

export function StudioView({
  onCloseEmbedded,
  onEmbeddedStateChange,
  onEmbeddedBreakPreview,
}: StudioViewProps) {
  const [tab, setTab] = useState<StudioTab>("modes");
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

  // AI Cutout workshop state
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string>("");
  const [petName, setPetName] = useState("咪咪");
  const [catchphrase, setCatchphrase] = useState("主人，工作辛苦啦！该休息一下摸摸我啦～");
  const [stickerOutline, setStickerOutline] = useState(true);
  const [outlineWidth, setOutlineWidth] = useState(7);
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
  const activePet =
    allPets.find((p) => p.id === activePetId) ?? BUILTIN_PETS[0];
  const breakModes = breakModeRegistry.list();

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
      outlineWidth,
      maxSide: 400,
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
  }, [stickerOutline, outlineWidth]);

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

  const triggerPreviewMode = (modeId: BreakModeId) => {
    if (onEmbeddedBreakPreview) {
      onEmbeddedBreakPreview(modeId);
    } else {
      void requestBreakPreview(modeId);
    }
    const label = modeId === "mischief-grab" ? "模式 2：捣蛋抢鼠标" : "模式 1：巨宠霸屏";
    showToast(`已在桌面触发「${label}」演出！`);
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
      setSourcePreviewUrl(dataUrl);
      const img = await loadImageFromSrc(dataUrl);
      const origCanvas = imageToCanvas(img, 768);
      originalCanvasRef.current = origCanvas;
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
      label: "正在启动本地 AI 宠物识别模型...",
    });

    try {
      const aiCanvas = await extractPetWithAI(file, (p) =>
        setCutoutProgress(p)
      );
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
      showToast("AI 主体抠图完成！可用橡皮擦/还原笔微调边缘");
    } catch (err) {
      console.warn("[PawPause] AI cutout failed, falling back:", err);
      const fallback = extractPetWithFloodFill(origCanvas, floodTolerance);
      workingCanvasRef.current = fallback;
      setCutoutModeUsed("floodfill");
      redrawEditorCanvas();
      refreshLiveSpritePreview();
      setCutoutError(
        "AI 模型下载受限，已自动切换为「离线边界去背」模式，你也可以直接用橡皮擦/还原笔手动精修。"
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
      takeoverImageUrl: livePreviewUrl,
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

  const orangeCatPreview = BUILTIN_PETS[0];
  const goosePreview = BUILTIN_PETS[1];

  return (
    <div className="glass-studio-shell">
      {/* Top Frosted Glass Header matching Image 5 */}
      <header className="glass-topbar">
        <div className="topbar-brand">
          <div className="topbar-paw-icon">🐾</div>
          <div>
            <div className="topbar-title">PawPause 萌爪歇</div>
            <div className="topbar-sub">番茄钟休息模式 · 桌面互动工坊</div>
          </div>
        </div>

        <nav className="topbar-tabs" aria-label="工坊导航">
          <button
            className={`top-tab ${tab === "modes" ? "active" : ""}`}
            onClick={() => setTab("modes")}
          >
            <Timer size={15} />
            <span>休息模式与番茄钟</span>
          </button>
          <button
            className={`top-tab ${tab === "library" ? "active" : ""}`}
            onClick={() => setTab("library")}
          >
            <Layers size={15} />
            <span>宠物素材库</span>
          </button>
          <button
            className={`top-tab ${tab === "cutout" ? "active" : ""}`}
            onClick={() => setTab("cutout")}
          >
            <Scissors size={15} />
            <span>AI 抠图工坊</span>
            <span className="tab-ai-dot">AI</span>
          </button>
        </nav>

        <div className="topbar-right">
          <button
            className="btn-glass-dark"
            onClick={() => triggerPreviewMode(settings.breakModeId)}
          >
            <Zap size={14} />
            <span>立即试玩当前模式</span>
          </button>
          {onCloseEmbedded && (
            <button className="btn-glass-light" onClick={onCloseEmbedded}>
              返回桌宠
            </button>
          )}
        </div>
      </header>

      {toast && <div className="studio-toast">{toast}</div>}

      <main className="glass-studio-body">
        {/* TAB 1: IMAGE-5 STYLE DUAL BREAK MODES + POMODORO */}
        {tab === "modes" && (
          <div className="studio-container">
            <section className="hero-modes-split">
              {/* Mode 1 Card (Left side of Image 5) */}
              <div
                className={`showcase-mode-card mode1-card ${
                  settings.breakModeId === "giant-takeover" ? "is-selected" : ""
                }`}
                onClick={() => updateSettings({ breakModeId: "giant-takeover" })}
              >
                <div className="showcase-pill-top">Mode 1 · 巨宠霸屏</div>
                <div className="showcase-visual-m1">
                  <div className="mini-stat-badge">
                    <span>已休息</span>
                    <strong>00:02</strong>
                  </div>
                  <img
                    src={
                      activePet.takeoverImageUrl ||
                      activePet.imageDataUrl ||
                      orangeCatPreview.takeoverImageUrl
                    }
                    alt="巨宠霸屏预览"
                    className="showcase-pet-img"
                  />
                  <div className="mini-overlay-hud">
                    <div className="mini-clock">04:58</div>
                    <div className="mini-heart-bar">
                      <Heart size={12} className="heart-filled" />
                      <div className="mini-heart-track">
                        <div className="mini-heart-fill" />
                      </div>
                    </div>
                    <span className="mini-heart-text">摸头安抚解锁 72%</span>
                  </div>
                </div>
                <div className="showcase-card-footer">
                  <div>
                    <div className="mode-title-row">
                      <strong>巨宠霸屏 / 贴脸撒娇</strong>
                      {settings.breakModeId === "giant-takeover" && (
                        <span className="selected-badge">
                          <Check size={12} /> 当前启用
                        </span>
                      )}
                    </div>
                    <p>宠物突然变大贴满磨砂屏幕，拍出肉垫爪印，摸头充能后放行。</p>
                  </div>
                  <button
                    className="btn-amber-pill"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateSettings({ breakModeId: "giant-takeover" });
                      triggerPreviewMode("giant-takeover");
                    }}
                  >
                    <Zap size={14} /> 试玩模式 1
                  </button>
                </div>
              </div>

              {/* Mode 2 Card (Right side of Image 5) */}
              <div
                className={`showcase-mode-card mode2-card ${
                  settings.breakModeId === "mischief-grab" ? "is-selected" : ""
                }`}
                onClick={() => updateSettings({ breakModeId: "mischief-grab" })}
              >
                <div className="showcase-pill-top">Mode 2 · 捣蛋抢鼠标</div>
                <div className="showcase-visual-m2">
                  <div className="mini-dark-alert">鼠标已被大鹅叼走 💢</div>
                  <div className="mini-sticky s-yellow">别卷了<br />喝口水 💧</div>
                  <div className="mini-sticky s-coral">颈椎 ⚠️<br />警告</div>
                  <div className="mini-sticky s-blue">该休息啦！</div>
                  <img
                    src={goosePreview.imageDataUrl}
                    alt="捣蛋抢鼠标预览"
                    className="showcase-goose-img"
                  />
                  <div className="mini-esc-pill">按 Esc 退出 (04:58)</div>
                </div>
                <div className="showcase-card-footer">
                  <div>
                    <div className="mode-title-row">
                      <strong>捣蛋抢鼠标 + 魔性便签</strong>
                      {settings.breakModeId === "mischief-grab" && (
                        <span className="selected-badge">
                          <Check size={12} /> 当前启用
                        </span>
                      )}
                    </div>
                    <p>宠物冲出桌面追着鼠标捣蛋，贴出可拍飞的护肝便签，按 Esc 秒退。</p>
                  </div>
                  <button
                    className="btn-amber-pill"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateSettings({ breakModeId: "mischief-grab" });
                      triggerPreviewMode("mischief-grab");
                    }}
                  >
                    <Zap size={14} /> 试玩模式 2
                  </button>
                </div>
              </div>
            </section>

            {/* Pomodoro Rhythm & Unlock Settings Glass Panel */}
            <section className="frosted-panel">
              <div className="panel-head-row">
                <div>
                  <h3>⏱️ 番茄钟节律与互动设置</h3>
                  <p>当前陪伴桌面宠物：<strong>{activePet.name}</strong> · 全局老板键 <code>Ctrl + Alt + H</code></p>
                </div>
                <div className="preset-pills">
                  {POMODORO_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      className={`preset-pill-btn ${
                        settings.presetId === preset.id ? "active" : ""
                      }`}
                      onClick={() =>
                        updateSettings({
                          presetId: preset.id,
                          ...preset.config,
                        })
                      }
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-four-grid">
                <label className="glass-field">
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
                <label className="glass-field">
                  <span>蓄力预警（秒）</span>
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
                <label className="glass-field">
                  <span>休息时长（秒）</span>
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
                <label className="glass-field">
                  <span>桌宠尺寸缩放（{Math.round(settings.petScale * 100)}%）</span>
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

              <div className="unlock-switch-row">
                <span className="unlock-label">模式 1 解锁方式：</span>
                {(
                  [
                    { id: "petting" as BreakUnlockStyle, label: "摸头充能解锁（推荐）" },
                    { id: "gentle" as BreakUnlockStyle, label: "温柔呼吸倒计时" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    className={`preset-pill-btn ${
                      settings.unlockStyle === opt.id ? "active" : ""
                    }`}
                    onClick={() => updateSettings({ unlockStyle: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="mode-meta-strip">
                {breakModes.map((m) => (
                  <span key={m.id} className="meta-chip">
                    {m.badge} {m.name}（已上线）
                  </span>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: PET LIBRARY */}
        {tab === "library" && (
          <div className="studio-container">
            <div className="section-banner">
              <div>
                <h2>宠物素材库</h2>
                <p>精选 4 只高精插画桌宠，或前往「AI 抠图工坊」把自家主子实拍图一键抠成透明桌宠。</p>
              </div>
              <button
                className="btn-amber-pill"
                onClick={() => setTab("cutout")}
              >
                <ImagePlus size={15} /> 上传自己的宠物
              </button>
            </div>

            <div className="glass-library-grid">
              {allPets.map((pet) => {
                const active = pet.id === activePetId;
                return (
                  <div
                    key={pet.id}
                    className={`glass-pet-card ${active ? "is-active" : ""}`}
                    onClick={() => handleSelectPet(pet.id)}
                  >
                    <div className="glass-pet-stage">
                      <PetCanvas
                        pet={pet}
                        phase="idle"
                        escalationLevel={0}
                        size={144}
                      />
                      {active && (
                        <span className="selected-badge floating">
                          <Check size={12} /> 桌面陪伴中
                        </span>
                      )}
                    </div>
                    <div className="glass-pet-info">
                      <div className="mode-title-row">
                        <strong>{pet.name}</strong>
                        <span className="soft-pill">
                          {pet.source === "builtin" ? "官方插画" : "AI 抠图"}
                        </span>
                      </div>
                      <p className="pet-persona">{pet.personality}</p>
                      <p className="pet-quote">“{pet.catchphrase}”</p>
                    </div>
                    {pet.source === "custom" && (
                      <button
                        className="card-delete-btn"
                        title="删除自定义宠物"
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

        {/* TAB 3: 3-COLUMN AI PET CUTOUT WORKBENCH */}
        {tab === "cutout" && (
          <div className="studio-container">
            <div className="section-banner">
              <div>
                <h2>AI 宠物抠图工坊</h2>
                <p>
                  上传实拍宠物照，本地神经网络自动剥离沙发/地板等杂乱背景，只留下宠物主体，支持橡皮擦与还原画笔精修。
                </p>
              </div>
              {sourceFile && (
                <label className="btn-glass-light file-label">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleFileInput}
                  />
                  <ImagePlus size={15} /> 换一张照片
                </label>
              )}
            </div>

            {!sourceFile ? (
              <div
                className="glass-drop-zone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDropFile}
              >
                <div className="drop-badge-circle">
                  <Sparkles size={32} />
                </div>
                <h3>拖入自家宠物照片，AI 自动扣出透明桌宠</h3>
                <p>
                  支持 JPG / PNG / WebP · 全程本地运行不上传云端 · 自动紧致裁切多余空白
                </p>
                <label className="btn-amber-pill file-label">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleFileInput}
                  />
                  <ImagePlus size={15} /> 选择宠物照片
                </label>
                {cutoutError && <p className="inline-error">{cutoutError}</p>}
              </div>
            ) : (
              <div className="three-col-cutout">
                {/* Col 1: Source Photo */}
                <div className="cutout-col-card">
                  <div className="col-title">1. 原图参考</div>
                  <div className="source-photo-box">
                    {sourcePreviewUrl && (
                      <img src={sourcePreviewUrl} alt="上传原图" />
                    )}
                  </div>
                  <div className="source-meta">
                    <strong>{sourceFile.name}</strong>
                    <span className="detected-pill">
                      {cutoutModeUsed === "ai"
                        ? "✓ AI 已识别宠物主体"
                        : cutoutModeUsed === "floodfill"
                          ? "离线边缘去背"
                          : "识别处理中..."}
                    </span>
                  </div>
                  <div className="engine-actions-col">
                    <button
                      className="btn-glass-light full"
                      disabled={cutoutBusy}
                      onClick={() => {
                        if (sourceFile && originalCanvasRef.current) {
                          void runAICutout(sourceFile, originalCanvasRef.current);
                        }
                      }}
                    >
                      <Wand2 size={14} /> 重新 AI 一键抠图
                    </button>
                    <button
                      className="btn-glass-light full"
                      disabled={cutoutBusy}
                      onClick={() => runFloodFillCutout(floodTolerance)}
                    >
                      <Sliders size={14} /> 离线纯色去背
                    </button>
                    {cutoutModeUsed === "floodfill" && (
                      <label className="glass-field">
                        <span>去背容差：{floodTolerance}</span>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={floodTolerance}
                          onChange={(e) =>
                            runFloodFillCutout(Number(e.target.value))
                          }
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Col 2: AI Cutout & Refinement Canvas */}
                <div className="cutout-col-card center-col">
                  <div className="editor-glass-toolbar">
                    <button
                      className={`tool-chip ${brushMode === "erase" ? "active" : ""}`}
                      onClick={() => setBrushMode("erase")}
                    >
                      <Eraser size={14} /> 橡皮擦
                    </button>
                    <button
                      className={`tool-chip ${brushMode === "restore" ? "active" : ""}`}
                      onClick={() => setBrushMode("restore")}
                    >
                      <Paintbrush size={14} /> 还原笔
                    </button>
                    <label className="brush-mini">
                      <span>{brushSize}px</span>
                      <input
                        type="range"
                        min={8}
                        max={72}
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                      />
                    </label>
                    <button
                      className="tool-chip"
                      disabled={undoCount === 0}
                      onClick={handleUndo}
                    >
                      <RotateCcw size={14} /> 撤销
                    </button>
                    <button
                      className={`tool-chip ${comparingOriginal ? "active" : ""}`}
                      onPointerDown={() => setComparingOriginal(true)}
                      onPointerUp={() => setComparingOriginal(false)}
                      onPointerLeave={() => setComparingOriginal(false)}
                    >
                      <Eye size={14} /> 按住对比
                    </button>
                  </div>

                  <div className="checkerboard-canvas-wrap">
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
                          <span>{cutoutProgress.percent}%</span>
                        </div>
                      </div>
                    )}
                  </div>
                  {cutoutError && <p className="inline-error">{cutoutError}</p>}
                </div>

                {/* Col 3: Live Desktop Preview & Summon */}
                <div className="cutout-col-card">
                  <div className="col-title">3. 桌面活体预览</div>
                  <div className="live-desk-preview">
                    {livePreviewUrl ? (
                      <PetCanvas
                        pet={livePreviewPet}
                        phase="idle"
                        escalationLevel={0}
                        size={148}
                      />
                    ) : (
                      <span className="muted-sm">等待抠图完成…</span>
                    )}
                  </div>

                  <label className="glass-field">
                    <span>宠物昵称</span>
                    <input
                      type="text"
                      maxLength={16}
                      value={petName}
                      onChange={(e) => setPetName(e.target.value)}
                    />
                  </label>

                  <label className="glass-field">
                    <span>霸屏提醒寄语</span>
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
                    <span>贴纸白边描边</span>
                  </label>

                  {stickerOutline && (
                    <div className="outline-seg">
                      {[
                        { label: "细", val: 4 },
                        { label: "中", val: 7 },
                        { label: "粗", val: 11 },
                      ].map((item) => (
                        <button
                          key={item.val}
                          className={`seg-btn ${outlineWidth === item.val ? "active" : ""}`}
                          onClick={() => setOutlineWidth(item.val)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    className="btn-amber-pill full"
                    disabled={!livePreviewUrl || cutoutBusy}
                    onClick={handleSaveCustomPet}
                  >
                    <Sparkles size={15} /> 保存并召唤至桌面
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
