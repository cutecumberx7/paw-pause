import { useEffect, useState, type ChangeEvent } from "react";
import {
  processCustomPetImage,
  validatePetImageFile,
  type PetProfile,
} from "../core/petLibrary";

interface PetStudioModalProps {
  pets: PetProfile[];
  activePetId: string;
  onSelectPet: (id: string) => void;
  onAddCustomPet: (pet: PetProfile) => void;
  onDeleteCustomPet: (id: string) => void;
  onClose: () => void;
}

export function PetStudioModal({
  pets,
  activePetId,
  onSelectPet,
  onAddCustomPet,
  onDeleteCustomPet,
  onClose,
}: PetStudioModalProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [petName, setPetName] = useState("我的爱宠");
  const [catchphrase, setCatchphrase] = useState("主人，到点快起来喝口水！");
  const [removeBgTolerance, setRemoveBgTolerance] = useState(32);
  const [stickerOutline, setStickerOutline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl("");
      return;
    }
    let cancelled = false;
    setProcessing(true);
    processCustomPetImage(selectedFile, {
      removeBgTolerance,
      stickerOutline,
    })
      .then((url) => {
        if (!cancelled) {
          setPreviewUrl(url);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "图片处理失败");
        }
      })
      .finally(() => {
        if (!cancelled) setProcessing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFile, removeBgTolerance, stickerOutline]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validation = validatePetImageFile(file);
    if (!validation.ok) {
      setError(validation.error ?? "文件不符合要求");
      setSelectedFile(null);
      return;
    }
    setError(null);
    setSelectedFile(file);
    const stem = file.name.replace(/\.[^.]+$/, "").slice(0, 12);
    if (stem) setPetName(stem);
  };

  const handleCreateCustomPet = () => {
    if (!previewUrl) return;
    const newPet: PetProfile = {
      id: `custom-${Date.now()}`,
      name: petName.trim() || "我的爱宠",
      source: "custom",
      imageDataUrl: previewUrl,
      stickerOutline,
      accentColor: "#38bdf8",
      catchphrase: catchphrase.trim() || "到时间休息啦！",
      personality: "自定义爱宠",
    };
    onAddCustomPet(newPet);
    setSelectedFile(null);
    setPreviewUrl("");
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>🐾 宠物工坊 & 素材库</h2>
            <p className="muted">选择内置萌宠，或上传自家宠物照片一键生成贴纸桌宠</p>
          </div>
          <button className="btn-ghost" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <section className="studio-section">
          <h3>内置 & 已保存宠物</h3>
          <div className="pet-grid">
            {pets.map((pet) => {
              const selected = pet.id === activePetId;
              return (
                <div
                  key={pet.id}
                  className={`pet-card ${selected ? "selected" : ""}`}
                  onClick={() => onSelectPet(pet.id)}
                >
                  <div
                    className="pet-dot"
                    style={{ backgroundColor: pet.accentColor }}
                  />
                  <div className="pet-card-meta">
                    <div className="pet-card-title">
                      <span>{pet.name}</span>
                      <span className="tag">
                        {pet.source === "builtin" ? "内置" : "自定义"}
                      </span>
                    </div>
                    <div className="muted small">{pet.personality}</div>
                  </div>
                  {pet.source === "custom" && (
                    <button
                      className="btn-danger-mini"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteCustomPet(pet.id);
                      }}
                      title="删除该自定义宠物"
                    >
                      删
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="studio-section upload-box">
          <h3>✨ 上传自己的宠物（L1 单图一键成宠）</h3>
          <div className="upload-row">
            <label className="file-picker">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleFileChange}
              />
              <span>{selectedFile ? `已选：${selectedFile.name}` : "选择宠物照片 / PNG / GIF"}</span>
            </label>
          </div>

          {error && <p className="error-text">{error}</p>}

          {selectedFile && (
            <div className="upload-editor">
              <div className="preview-stage">
                {processing ? (
                  <span className="muted">处理中...</span>
                ) : (
                  previewUrl && (
                    <img
                      src={previewUrl}
                      alt="自定义宠物预览"
                      className="preview-img"
                    />
                  )
                )}
              </div>

              <div className="upload-controls">
                <label className="field">
                  <span>宠物昵称</span>
                  <input
                    type="text"
                    maxLength={16}
                    value={petName}
                    onChange={(e) => setPetName(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>霸屏催休台词</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={catchphrase}
                    onChange={(e) => setCatchphrase(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>纯色/浅色去背容差：{removeBgTolerance}</span>
                  <input
                    type="range"
                    min={0}
                    max={110}
                    value={removeBgTolerance}
                    onChange={(e) => setRemoveBgTolerance(Number(e.target.value))}
                  />
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={stickerOutline}
                    onChange={(e) => setStickerOutline(e.target.checked)}
                  />
                  <span>添加可爱贴纸白边</span>
                </label>

                <button
                  className="btn-primary"
                  disabled={!previewUrl || processing}
                  onClick={handleCreateCustomPet}
                >
                  保存并召唤到桌面
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
