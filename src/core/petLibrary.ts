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
  /** Object URL or DataURL for custom L1 sticker pets. */
  imageDataUrl?: string;
  /** Optional revision counter used to evict stale image cache entries. */
  imageRevision?: number;
  width?: number;
  height?: number;
  /** Sticker white outline flag (already baked into saved PNG). */
  stickerOutline?: boolean;
  createdAt?: number;
  accentColor: string;
  catchphrase: string;
  patLines?: string[];
  personality: string;
}

export const BUILTIN_PETS: PetProfile[] = [
  {
    id: "builtin-orange-cat",
    name: "摸鱼橘猫",
    source: "builtin",
    builtinKind: "orange-cat",
    accentColor: "#f59e0b",
    catchphrase: "喵～代码写不完的，先伸个懒腰吧！",
    patLines: [
      "呼噜呼噜～手感不错嘛",
      "专注很棒，记得眨眨眼喝口温水～",
      "再摸一下我就摊开粉肉垫霸屏哦",
    ],
    personality: "黏人撒娇 · 霸屏招牌",
  },
  {
    id: "builtin-chaos-goose",
    name: "暴躁大鹅",
    source: "builtin",
    builtinKind: "chaos-goose",
    accentColor: "#fb7185",
    catchphrase: "嘎！再不休息我就伸脖子催你！",
    patLines: [
      "嘎嘎！谁允许你戳鹅头的！",
      "脖子前倾啦，快把肩膀放松下来！",
      "再肝下去我就拍翅膀抗议了！",
    ],
    personality: "毒舌督工 · 精力充沛",
  },
  {
    id: "builtin-pixel-shiba",
    name: "像素柴犬",
    source: "builtin",
    builtinKind: "pixel-shiba",
    accentColor: "#ea580c",
    catchphrase: "汪！主人的颈椎需要充能啦！",
    patLines: [
      "汪汪！今日元气值 +10！",
      "尾巴摇两下，歇一会陪我玩嘛",
      "站起来走两步，精神百倍！",
    ],
    personality: "像素元气 · 活力陪伴",
  },
  {
    id: "builtin-chill-capybara",
    name: "佛系水豚",
    source: "builtin",
    builtinKind: "chill-capybara",
    accentColor: "#84cc16",
    catchphrase: "情绪稳定，喝口温水，万事不慌。",
    patLines: [
      "头顶橘子稳如泰山…",
      "深呼吸，吸气…呼气…世界很和平",
      "需求慢慢改，身体最要紧。",
    ],
    personality: "佛系护肝 · 情绪稳定",
  },
];

export const LEGACY_CUSTOM_PETS_STORAGE_KEY = "paw-pause:custom-pets:v1";
export const LEGACY_ACTIVE_PET_STORAGE_KEY = "paw-pause:active-pet-id:v1";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_IMAGE_PIXELS = 24_000_000; // 24 MP guard (Section 6.1)
export const ALLOWED_IMAGE_MIME = new Set([
  "image/png",
  "image/jpeg",
]);

export interface UploadValidationResult {
  ok: boolean;
  error?: string;
}

export function validatePetImageFile(file: {
  type: string;
  size: number;
  name?: string;
}): UploadValidationResult {
  if (file.size <= 0) {
    return {
      ok: false,
      error: "图片文件内容为空，请重新选择",
    };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: "图片超过 10 MiB 上限，请压缩后再导入",
    };
  }
  const hasAllowedMime = ALLOWED_IMAGE_MIME.has(file.type);
  const extAllowed =
    !file.type &&
    typeof file.name === "string" &&
    /\.(png|jpe?g)$/i.test(file.name);
  if (!hasAllowedMime && !extAllowed) {
    return {
      ok: false,
      error: "仅支持静态 PNG 或 JPG/JPEG 图片",
    };
  }
  return { ok: true };
}

/**
 * Verifies actual magic bytes (PNG signature or JPEG SOI) instead of trusting extensions.
 */
export function detectImageMagicFormat(
  bytes: Uint8Array
): "png" | "jpeg" | null {
  if (bytes.length < 8) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  return null;
}

/**
 * Checks whether a PNG buffer contains an `acTL` animation chunk (APNG).
 */
export function isAnimatedPng(bytes: Uint8Array): boolean {
  if (detectImageMagicFormat(bytes) !== "png") return false;
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length =
      (bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3];
    const type =
      String.fromCharCode(
        bytes[offset + 4],
        bytes[offset + 5],
        bytes[offset + 6],
        bytes[offset + 7]
      );
    if (type === "acTL") return true;
    if (type === "IDAT" || type === "IEND") return false;
    if (length < 0) return false;
    offset += 12 + length;
  }
  return false;
}

export function loadCustomPets(storage: Storage = localStorage): PetProfile[] {
  try {
    const raw = storage.getItem(LEGACY_CUSTOM_PETS_STORAGE_KEY);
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
  storage.setItem(LEGACY_CUSTOM_PETS_STORAGE_KEY, JSON.stringify(customOnly));
}

export function loadActivePetId(storage: Storage = localStorage): string {
  try {
    return storage.getItem(LEGACY_ACTIVE_PET_STORAGE_KEY) || BUILTIN_PETS[0].id;
  } catch {
    return BUILTIN_PETS[0].id;
  }
}

export function saveActivePetId(
  petId: string,
  storage: Storage = localStorage
): void {
  storage.setItem(LEGACY_ACTIVE_PET_STORAGE_KEY, petId);
}
