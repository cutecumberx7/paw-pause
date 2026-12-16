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
  /** Tight-cropped transparent PNG Data URL for custom cutout pet. */
  imageDataUrl?: string;
  /** Sticker white outline toggle for custom images. */
  stickerOutline?: boolean;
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
    catchphrase: "喵～代码写不完的，先伸个懒腰！",
    patLines: [
      "呼噜呼噜～手感不错嘛",
      "再摸一下我就真不让你写代码了哦",
      "别忘了眨眨眼、喝口温水呀～",
    ],
    personality: "黏人撒娇型",
  },
  {
    id: "builtin-chaos-goose",
    name: "暴躁大鹅",
    source: "builtin",
    builtinKind: "chaos-goose",
    accentColor: "#fb7185",
    catchphrase: "嘎！再不休息我就把你鼠标叼走！",
    patLines: [
      "嘎嘎！谁允许你戳鹅头的！",
      "脖子往前伸成乌龟啦，坐直！",
      "再肝下去，今晚鼠标归我保管！",
    ],
    personality: "毒舌督促型",
  },
  {
    id: "builtin-pixel-shiba",
    name: "元气柴犬",
    source: "builtin",
    builtinKind: "pixel-shiba",
    accentColor: "#ea580c",
    catchphrase: "汪！主人的颈椎需要充能啦！",
    patLines: [
      "汪汪！给你加满元气值！",
      "尾巴摇成螺旋桨啦，歇一会陪我玩嘛",
      "站起来走两步，精神百倍！",
    ],
    personality: "元气陪伴型",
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
      "需求慢慢改，身体要紧。",
    ],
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
