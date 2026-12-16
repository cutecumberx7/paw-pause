export type BuiltinPetKind =
  | "orange-cat"
  | "chaos-goose"
  | "pixel-shiba"
  | "chill-capybara";

export interface PetProfile {
  id: string;
  name: string;
  source: "builtin" | "custom";
  builtinKind?: BuiltinPetKind;
  /** Data URL for custom uploaded pet (processed PNG with alpha). */
  imageDataUrl?: string;
  /** Sticker white outline toggle for custom images. */
  stickerOutline?: boolean;
  accentColor: string;
  catchphrase: string;
  personality: string;
}

export const BUILTIN_PETS: PetProfile[] = [
  {
    id: "builtin-orange-cat",
    name: "摸鱼橘猫",
    source: "builtin",
    builtinKind: "orange-cat",
    accentColor: "#f59e0b",
    catchphrase: "喵～代码写不完的，先伸个懒腰！",
    personality: "黏人撒娇型",
  },
  {
    id: "builtin-chaos-goose",
    name: "暴躁大鹅",
    source: "builtin",
    builtinKind: "chaos-goose",
    accentColor: "#fb7185",
    catchphrase: "嘎！再不休息我就把你鼠标叼走！",
    personality: "毒舌督促型",
  },
  {
    id: "builtin-pixel-shiba",
    name: "像素柴犬",
    source: "builtin",
    builtinKind: "pixel-shiba",
    accentColor: "#ea580c",
    catchphrase: "汪！主人的颈椎需要充能啦！",
    personality: "元气陪伴型",
  },
  {
    id: "builtin-chill-capybara",
    name: "佛系水豚",
    source: "builtin",
    builtinKind: "chill-capybara",
    accentColor: "#84cc16",
    catchphrase: "情绪稳定，喝口温水，万事不慌。",
    personality: "佛系护肝型",
  },
];

const CUSTOM_PETS_STORAGE_KEY = "paw-pause:custom-pets:v1";
const ACTIVE_PET_STORAGE_KEY = "paw-pause:active-pet-id:v1";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_IMAGE_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export interface UploadValidationResult {
  ok: boolean;
  error?: string;
}

export function validatePetImageFile(file: {
  type: string;
  size: number;
}): UploadValidationResult {
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    return {
      ok: false,
      error: "仅支持 PNG / JPG / WebP / GIF 格式的图片哦",
    };
  }
  if (file.size <= 0) {
    return {
      ok: false,
      error: "图片文件内容为空，请重新选择",
    };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: "图片超过 10MB 上限，请压缩后再上传",
    };
  }
  return { ok: true };
}

export function loadCustomPets(storage: Storage = localStorage): PetProfile[] {
  try {
    const raw = storage.getItem(CUSTOM_PETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PetProfile =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        item.source === "custom" &&
        typeof item.imageDataUrl === "string"
    );
  } catch {
    return [];
  }
}

export function saveCustomPets(
  pets: PetProfile[],
  storage: Storage = localStorage
): void {
  const customOnly = pets.filter((p) => p.source === "custom");
  storage.setItem(CUSTOM_PETS_STORAGE_KEY, JSON.stringify(customOnly));
}

export function loadActivePetId(storage: Storage = localStorage): string {
  try {
    return storage.getItem(ACTIVE_PET_STORAGE_KEY) || BUILTIN_PETS[0].id;
  } catch {
    return BUILTIN_PETS[0].id;
  }
}

export function saveActivePetId(
  petId: string,
  storage: Storage = localStorage
): void {
  storage.setItem(ACTIVE_PET_STORAGE_KEY, petId);
}

/**
 * Pure frontend image processor for L1 custom photo -> desktop pet sticker:
 * - Scales down to max 360x360 keeping aspect ratio
 * - Optional corner-sampled background removal with tolerance (0..120)
 * - Optional cute white sticker outline
 */
export async function processCustomPetImage(
  file: File,
  options: { removeBgTolerance: number; stickerOutline: boolean }
): Promise<string> {
  const bitmapUrl = await readFileAsDataUrl(file);
  const img = await loadHtmlImage(bitmapUrl);

  const maxSide = 360;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const pad = options.stickerOutline ? 14 : 4;

  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const wctx = workCanvas.getContext("2d");
  if (!wctx) return bitmapUrl;

  wctx.drawImage(img, 0, 0, w, h);

  if (options.removeBgTolerance > 0) {
    const imgData = wctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Sample average background color from the 4 corners
    const corners = [
      0,
      (w - 1) * 4,
      (h - 1) * w * 4,
      ((h - 1) * w + (w - 1)) * 4,
    ];
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    let opaqueCorners = 0;
    for (const idx of corners) {
      if (data[idx + 3] > 200) {
        bgR += data[idx];
        bgG += data[idx + 1];
        bgB += data[idx + 2];
        opaqueCorners += 1;
      }
    }

    if (opaqueCorners > 0) {
      bgR /= opaqueCorners;
      bgG /= opaqueCorners;
      bgB /= opaqueCorners;
      const tol = options.removeBgTolerance;
      const softBand = 20;

      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const dr = data[i] - bgR;
        const dg = data[i + 1] - bgG;
        const db = data[i + 2] - bgB;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist <= tol) {
          data[i + 3] = 0;
        } else if (dist < tol + softBand) {
          const factor = (dist - tol) / softBand;
          data[i + 3] = Math.round(data[i + 3] * factor);
        }
      }
      wctx.putImageData(imgData, 0, 0);
    }
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = w + pad * 2;
  outCanvas.height = h + pad * 2;
  const octx = outCanvas.getContext("2d");
  if (!octx) return workCanvas.toDataURL("image/png");

  if (options.stickerOutline) {
    const radius = 6;
    const steps = 16;
    octx.save();
    // Create solid white silhouette on an offscreen canvas
    const sil = document.createElement("canvas");
    sil.width = w;
    sil.height = h;
    const sctx = sil.getContext("2d");
    if (sctx) {
      sctx.drawImage(workCanvas, 0, 0);
      sctx.globalCompositeOperation = "source-in";
      sctx.fillStyle = "#ffffff";
      sctx.fillRect(0, 0, w, h);

      for (let i = 0; i < steps; i++) {
        const angle = (i / steps) * Math.PI * 2;
        octx.drawImage(
          sil,
          pad + Math.cos(angle) * radius,
          pad + Math.sin(angle) * radius
        );
      }
    }
    octx.restore();
  }

  octx.drawImage(workCanvas, pad, pad);
  return outCanvas.toDataURL("image/png");
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("解码图片失败"));
    img.src = src;
  });
}
