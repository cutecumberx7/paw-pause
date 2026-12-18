import { ImagePlus, RotateCcw, Save, Upload } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  CutoutWorkerClient,
  analyzeBorderBackground,
  decodeBlobToWorkingRgba,
  downscaleRgba,
  inspectImageHeader,
  rgbaToPngBlob,
  type BackgroundAnalysis,
} from "../../core/petCutout";
import { validatePetImageFile, type PetProfile } from "../../core/petLibrary";
import type { PomodoroPhase } from "../../core/pomodoroEngine";
import { PetCanvas } from "../PetCanvas";

type PreviewActionMode = "idle" | "tap" | "warn" | "break";

export interface ImportPaneProps {
  studioVisible: boolean;
  onSaveCustomPet: (input: {
    name: string;
    catchphrase: string;
    pngBlob: Blob;
    width: number;
    height: number;
    stickerOutline: boolean;
  }) => Promise<boolean>;
  onReturnLibrary: () => void;
}

interface WorkingSource {
  jobSeq: number;
  originalUrl: string;
  workingRgba: Uint8ClampedArray;
  workingWidth: number;
  workingHeight: number;
  fastRgba: Uint8ClampedArray;
  fastWidth: number;
  fastHeight: number;
  naturalWidth: number;
  naturalHeight: number;
  analysis: BackgroundAnalysis;
}

export function ImportPane({
  studioVisible,
  onSaveCustomPet,
  onReturnLibrary,
}: ImportPaneProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workerRef = useRef<CutoutWorkerClient | null>(null);
  const loadSeqRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);

  const [dragOver, setDragOver] = useState(false);
  const [source, setSource] = useState<WorkingSource | null>(null);
  const [petName, setPetName] = useState("我的爱宠");
  const [catchphrase, setCatchphrase] = useState("主人，歇一会儿喝口水吧～");
  const [removeBg, setRemoveBg] = useState(false);
  const [tolerance, setTolerance] = useState(32);
  const [stickerOutline, setStickerOutline] = useState(true);
  const [previewMode, setPreviewMode] = useState<PreviewActionMode>("idle");
  const [tapSignal, setTapSignal] = useState(0);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [highResReady, setHighResReady] = useState(false);
  const [saving, setSaving] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [previewRev, setPreviewRev] = useState(1);
  const [finalBlob, setFinalBlob] = useState<Blob | null>(null);
  const [finalSize, setFinalSize] = useState<{ width: number; height: number }>(
    { width: 0, height: 0 }
  );

  const sourceUrlRef = useRef<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const revokeUrl = (ref: React.MutableRefObject<string | null>) => {
    if (ref.current) {
      URL.revokeObjectURL(ref.current);
      ref.current = null;
    }
  };

  useEffect(() => {
    const client = new CutoutWorkerClient();
    workerRef.current = client;
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      client.terminate();
      workerRef.current = null;
      revokeUrl(sourceUrlRef);
      revokeUrl(previewUrlRef);
    };
  }, []);

  const runCutoutPass = useCallback(
    async (
      src: WorkingSource,
      opts: { removeBg: boolean; tolerance: number; stickerOutline: boolean },
      fastOnly: boolean
    ) => {
      const worker = workerRef.current;
      if (!worker) return;

      setProcessing(true);
      if (!fastOnly) {
        setHighResReady(false);
        setFinalBlob(null);
      }

      const rgba = fastOnly ? src.fastRgba : src.workingRgba;
      const w = fastOnly ? src.fastWidth : src.workingWidth;
      const h = fastOnly ? src.fastHeight : src.workingHeight;

      const res = await worker.process(rgba, w, h, {
        removeBackground: opts.removeBg,
        tolerance: opts.removeBg ? opts.tolerance : 0,
        stickerOutline: opts.stickerOutline,
      });

      // Stale job discarded cleanly!
      if (!res || src.jobSeq !== loadSeqRef.current) return;

      if (!res.result.ok || !res.result.rgba) {
        setError(res.result.error ?? "主体已被去掉，请降低容差或恢复原图");
        setProcessing(false);
        setHighResReady(false);
        setFinalBlob(null);
        revokeUrl(previewUrlRef);
        setPreviewUrl("");
        return;
      }

      try {
        const blob = await rgbaToPngBlob(
          res.result.rgba,
          res.result.width,
          res.result.height
        );
        if (src.jobSeq !== loadSeqRef.current) return;

        const nextUrl = URL.createObjectURL(blob);
        revokeUrl(previewUrlRef);
        previewUrlRef.current = nextUrl;

        setError(null);
        setPreviewUrl(nextUrl);
        setPreviewRev((r) => r + 1);
        setProcessing(false);
        if (!fastOnly) {
          setFinalBlob(blob);
          setFinalSize({ width: res.result.width, height: res.result.height });
          setHighResReady(true);
        }
      } catch (err) {
        if (src.jobSeq !== loadSeqRef.current) return;
        setError(err instanceof Error ? err.message : "预览生成失败");
        setProcessing(false);
        setHighResReady(false);
      }
    },
    []
  );

  const scheduleFullPass = useCallback(
    (
      src: WorkingSource,
      opts: { removeBg: boolean; tolerance: number; stickerOutline: boolean },
      delayMs = 110
    ) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void runCutoutPass(src, opts, false);
      }, delayMs);
    },
    [runCutoutPass]
  );

  const handleIncomingFile = async (file: File) => {
    const seq = ++loadSeqRef.current;
    workerRef.current?.cancelAll();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    // Immediately clear previous results and disable save on image switch (Section 6.1.1)
    setError(null);
    setNotice(null);
    setHighResReady(false);
    setFinalBlob(null);
    revokeUrl(previewUrlRef);
    setPreviewUrl("");

    const basic = validatePetImageFile({
      type: file.type,
      size: file.size,
      name: file.name,
    });
    if (!basic.ok) {
      setError(basic.error ?? "图片不符合要求");
      return;
    }

    setProcessing(true);
    try {
      const buffer = await file.arrayBuffer();
      if (seq !== loadSeqRef.current) return;

      const bytes = new Uint8Array(buffer);
      const header = inspectImageHeader(bytes);
      if (!header.ok) {
        setError(header.error);
        setProcessing(false);
        return;
      }

      const decoded = await decodeBlobToWorkingRgba(
        file,
        header.info.exifOrientation,
        1280
      );
      if (seq !== loadSeqRef.current) return;

      const fast = downscaleRgba(decoded.rgba, decoded.width, decoded.height, 384);
      const analysis = analyzeBorderBackground(
        decoded.rgba,
        decoded.width,
        decoded.height
      );

      // Build clean oriented original preview blob URL
      const origBlob = await rgbaToPngBlob(
        decoded.rgba,
        decoded.width,
        decoded.height
      );
      if (seq !== loadSeqRef.current) return;

      const origUrl = URL.createObjectURL(origBlob);
      revokeUrl(sourceUrlRef);
      sourceUrlRef.current = origUrl;

      const stem = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 16);
      setPetName(stem || "我的爱宠");

      const autoRemove = !analysis.hasTransparency && analysis.isSolidBackground;
      const initTol = autoRemove ? analysis.recommendedTolerance : 0;

      const working: WorkingSource = {
        jobSeq: seq,
        originalUrl: origUrl,
        workingRgba: decoded.rgba,
        workingWidth: decoded.width,
        workingHeight: decoded.height,
        fastRgba: fast.rgba,
        fastWidth: fast.width,
        fastHeight: fast.height,
        naturalWidth: decoded.naturalWidth,
        naturalHeight: decoded.naturalHeight,
        analysis,
      };
      setSource(working);
      setRemoveBg(autoRemove);
      setTolerance(initTol);

      const hints: string[] = [];
      if (analysis.hasTransparency) {
        hints.push("已保留透明 PNG 原有 Alpha 通道");
      } else if (!analysis.isSolidBackground) {
        hints.push("背景较复杂，可以保留原图或调节容差");
      }
      if (Math.max(decoded.naturalWidth, decoded.naturalHeight) < 280) {
        hints.push("原图尺寸较小，霸屏放大时可能略显模糊");
      }
      setNotice(hints.length > 0 ? hints.join(" · ") : null);

      await runCutoutPass(
        working,
        { removeBg: autoRemove, tolerance: initTol, stickerOutline },
        false
      );
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : "图片解析失败，请换一张尝试");
      setProcessing(false);
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void handleIncomingFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleIncomingFile(file);
    }
  };

  const handleToggleRemoveBg = (checked: boolean) => {
    setRemoveBg(checked);
    const nextTol = checked ? (tolerance === 0 ? 32 : tolerance) : 0;
    setTolerance(nextTol);
    if (source) {
      void runCutoutPass(
        source,
        { removeBg: checked, tolerance: nextTol, stickerOutline },
        false
      );
    }
  };

  const handleSliderChange = (value: number) => {
    const nextRemove = value > 0;
    setTolerance(value);
    setRemoveBg(nextRemove);
    if (source) {
      setHighResReady(false);
      // Fast 384px pass while dragging + 100ms debounced high-res working pass (Section 6.1.5)
      void runCutoutPass(
        source,
        { removeBg: nextRemove, tolerance: value, stickerOutline },
        true
      );
      scheduleFullPass(
        source,
        { removeBg: nextRemove, tolerance: value, stickerOutline },
        110
      );
    }
  };

  const handleToggleOutline = (checked: boolean) => {
    setStickerOutline(checked);
    if (source) {
      void runCutoutPass(
        source,
        { removeBg, tolerance, stickerOutline: checked },
        false
      );
    }
  };

  const handleRestoreOriginal = () => {
    setRemoveBg(false);
    setTolerance(0);
    if (source) {
      void runCutoutPass(
        source,
        { removeBg: false, tolerance: 0, stickerOutline },
        false
      );
    }
  };

  const handleSave = async () => {
    if (!finalBlob || !highResReady || saving) return;
    setSaving(true);
    setError(null);
    try {
      const ok = await onSaveCustomPet({
        name: petName.trim() || "我的爱宠",
        catchphrase: catchphrase.trim() || "主人，歇一会儿喝口水吧～",
        pngBlob: finalBlob,
        width: finalSize.width,
        height: finalSize.height,
        stickerOutline,
      });
      if (ok) {
        onReturnLibrary();
      }
    } finally {
      setSaving(false);
    }
  };

  const previewPet = useMemo<PetProfile | null>(() => {
    if (!previewUrl) return null;
    return {
      id: "import-draft-preview",
      name: petName.trim() || "我的爱宠",
      source: "custom",
      imageDataUrl: previewUrl,
      imageRevision: previewRev,
      width: finalSize.width || 200,
      height: finalSize.height || 200,
      stickerOutline,
      accentColor: "#f59e0b",
      catchphrase,
      personality: "预览",
    };
  }, [previewUrl, previewRev, petName, catchphrase, stickerOutline, finalSize]);

  const previewPhase: PomodoroPhase =
    previewMode === "warn"
      ? "warn"
      : previewMode === "break"
        ? "break"
        : "idle";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
      }}
    >
      <div className="import-layout" style={{ flex: "1 1 auto", minHeight: 0 }}>
        {/* Left column: unified dropzone + checkerboard Original vs Processed comparison */}
        <div className="import-col">
          <div
            className={`dropzone ${dragOver ? "is-dragover" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            data-testid="import-dropzone"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              style={{ display: "none" }}
              onChange={handleFileInputChange}
              data-testid="import-file-input"
            />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
              <Upload size={22} color="#d97706" />
              <strong>点击选择或拖入一张静态 PNG / JPG 照片</strong>
              <span className="field-hint">
                纯离线本地处理，最大 10 MiB · 支持纯色去背、保留透明 PNG 与贴纸白边
              </span>
            </div>
          </div>

          {error && (
            <div
              className="studio-warning-banner is-error"
              style={{ borderRadius: 10 }}
              data-testid="import-error"
            >
              <span>{error}</span>
            </div>
          )}

          {notice && !error && (
            <div
              className="studio-warning-banner"
              style={{ borderRadius: 10 }}
              data-testid="import-notice"
            >
              <span>{notice}</span>
            </div>
          )}

          {source ? (
            <div className="studio-card">
              <div className="compare-grid">
                <div className="compare-pane">
                  <span className="compare-caption">
                    原图（{source.naturalWidth}×{source.naturalHeight}）
                  </span>
                  <div className="checkerboard-box" style={{ height: 220 }}>
                    <img
                      src={source.originalUrl}
                      alt="原图预览"
                      style={{
                        maxWidth: "92%",
                        maxHeight: "92%",
                        objectFit: "contain",
                      }}
                    />
                  </div>
                </div>

                <div className="compare-pane">
                  <span className="compare-caption">
                    处理后{processing ? "（处理中…）" : ""}
                  </span>
                  <div className="checkerboard-box" style={{ height: 220 }}>
                    {previewUrl ? (
                      <img
                        src={previewUrl}
                        alt="处理后预览"
                        style={{
                          maxWidth: "92%",
                          maxHeight: "92%",
                          objectFit: "contain",
                        }}
                      />
                    ) : (
                      <span className="field-hint">暂无有效前景</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div
              className="studio-card"
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                color: "var(--text-subtle)",
              }}
            >
              <ImagePlus size={30} />
              <span style={{ fontSize: 13 }}>
                导入照片后可对比去背与白边效果，无需联网或下载模型
              </span>
            </div>
          )}
        </div>

        {/* Right column: real-size dynamic sticker preview + metadata & cutout controls */}
        <div className="import-col">
          <div className="studio-card">
            <h3 className="studio-section-title">
              <span>动态贴纸预览</span>
              <div style={{ display: "flex", gap: 4 }}>
                {(
                  [
                    ["idle", "待机"],
                    ["tap", "轻点"],
                    ["warn", "蓄力"],
                    ["break", "放大"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`studio-nav-tab ${
                      previewMode === key ? "is-active" : ""
                    }`}
                    style={{ padding: "4px 8px", fontSize: 11 }}
                    onClick={() => {
                      setPreviewMode(key);
                      if (key === "tap") {
                        setTapSignal((n) => n + 1);
                      }
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </h3>

            <div
              className="checkerboard-box"
              style={{ height: 196, borderRadius: 12 }}
            >
              {previewPet ? (
                <PetCanvas
                  pet={previewPet}
                  phase={previewPhase}
                  width={260}
                  height={190}
                  mode="studio"
                  targetLongSide={previewMode === "break" ? 168 : 140}
                  remainingMs={previewMode === "warn" ? 1500 : 5000}
                  externalTapSignal={tapSignal}
                  paused={!studioVisible}
                />
              ) : (
                <span className="field-hint">请先选择一张图片</span>
              )}
            </div>
          </div>

          <div className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="field-group">
              <label className="field-label" htmlFor="import-pet-name">
                宠物名称
              </label>
              <input
                id="import-pet-name"
                type="text"
                maxLength={20}
                className="field-input"
                value={petName}
                onChange={(e) => setPetName(e.target.value)}
                placeholder="我的爱宠"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="import-pet-catchphrase">
                霸屏口头禅
              </label>
              <input
                id="import-pet-catchphrase"
                type="text"
                maxLength={40}
                className="field-input"
                value={catchphrase}
                onChange={(e) => setCatchphrase(e.target.value)}
                placeholder="主人，歇一会儿喝口水吧～"
              />
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={removeBg}
                  disabled={!source}
                  onChange={(e) => handleToggleRemoveBg(e.target.checked)}
                />
                <span>离线去纯色背景</span>
              </label>

              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "4px 10px", fontSize: 12 }}
                disabled={!source}
                onClick={handleRestoreOriginal}
              >
                <RotateCcw size={12} />
                <span>恢复原图</span>
              </button>
            </div>

            <div className="field-group">
              <div className="field-label">
                <span>去背容差（0 = 关闭）</span>
                <strong>{tolerance}</strong>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={!source}
                value={tolerance}
                onChange={(e) => handleSliderChange(Number(e.target.value))}
                style={{ accentColor: "var(--accent)" }}
                aria-label="去背容差"
              />
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={stickerOutline}
                disabled={!source}
                onChange={(e) => handleToggleOutline(e.target.checked)}
              />
              <span>添加贴纸白边（自动羽化防裁切）</span>
            </label>
          </div>
        </div>
      </div>

      {/* Fixed bottom action bar (Section 2.1) */}
      <div className="import-footer-bar" style={{ marginTop: 12, borderRadius: 12 }}>
        <span className="field-hint">
          {processing
            ? "正在后台线程处理像素…"
            : highResReady && finalSize.width > 0
              ? `导出尺寸 ${finalSize.width}×${finalSize.height} px · 仅存单份 PNG`
              : "导入并确认效果后即可保存到本地素材库"}
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onReturnLibrary}
          >
            返回素材库
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!highResReady || !finalBlob || processing || saving || Boolean(error)}
            onClick={() => void handleSave()}
            data-testid="import-save-btn"
          >
            <Save size={14} />
            <span>{saving ? "保存中…" : "保存并使用"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
