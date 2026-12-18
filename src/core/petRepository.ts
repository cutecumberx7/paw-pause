import {
  DEFAULT_SETTINGS,
  LEGACY_SETTINGS_STORAGE_KEY,
  migrateAppSettings,
  type AppSettings,
} from "./appSettings";
import {
  BUILTIN_PETS,
  LEGACY_ACTIVE_PET_STORAGE_KEY,
  LEGACY_CUSTOM_PETS_STORAGE_KEY,
  type PetProfile,
} from "./petLibrary";

export const DB_NAME = "paw-pause-v2";
export const DB_VERSION = 1;
export const PETS_STORE = "pets";
export const META_STORE = "meta";
const PROFILE_KEY = "profile";

export interface StoredCustomPetRecord {
  id: string;
  name: string;
  catchphrase: string;
  pngBlob: Blob;
  width: number;
  height: number;
  stickerOutline: boolean;
  createdAt: number;
  accentColor?: string;
}

export interface MigrationFailureItem {
  id: string;
  name: string;
  reason: string;
}

export interface MigrationStatus {
  completed: boolean;
  failedPets: MigrationFailureItem[];
  lastError: string | null;
}

export interface StoredProfileMeta {
  key: typeof PROFILE_KEY;
  schemaVersion: 2;
  profileRevision: number;
  activePetId: string;
  settings: AppSettings;
  migrationStatus: MigrationStatus;
}

export interface LoadedProfile {
  profileRevision: number;
  activePetId: string;
  settings: AppSettings;
  customPets: PetProfile[];
  migrationStatus: MigrationStatus;
}

interface LegacyPetRaw {
  id?: unknown;
  name?: unknown;
  catchphrase?: unknown;
  imageDataUrl?: unknown;
  takeoverImageUrl?: unknown;
  stickerOutline?: unknown;
  accentColor?: unknown;
  createdAt?: unknown;
}

export interface PetRepositoryOptions {
  indexedDBFactory?: IDBFactory;
  legacyStorage?: Storage | null;
  dbName?: string;
  decodeDataUrlToBlob?: (
    dataUrl: string
  ) => Promise<{ blob: Blob; width: number; height: number }>;
}

function defaultDecodeDataUrlToBlob(
  dataUrl: string
): Promise<{ blob: Blob; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    try {
      const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
      if (!match) {
        reject(new Error("旧图片数据格式无效"));
        return;
      }
      const mime = match[1];
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime });
      if (blob.size === 0) {
        reject(new Error("旧图片数据为空"));
        return;
      }
      resolve({ blob, width: 256, height: 256 });
    } catch {
      reject(new Error("旧图片 Base64 解码失败"));
    }
  });
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () =>
      reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export class PetRepository {
  private readonly idbFactory: IDBFactory | null;
  private readonly legacyStorage: Storage | null;
  private readonly dbName: string;
  private readonly decodeDataUrlToBlob: (
    dataUrl: string
  ) => Promise<{ blob: Blob; width: number; height: number }>;

  private dbPromise: Promise<IDBDatabase> | null = null;
  private objectUrls = new Map<string, string>();
  private urlRev = 1;

  // In-memory fallback only if IndexedDB is completely unavailable in host runtime
  private memMeta: StoredProfileMeta | null = null;
  private memPets = new Map<string, StoredCustomPetRecord>();

  constructor(options: PetRepositoryOptions = {}) {
    this.idbFactory =
      options.indexedDBFactory ??
      (typeof indexedDB !== "undefined" ? indexedDB : null);
    this.legacyStorage =
      options.legacyStorage !== undefined
        ? options.legacyStorage
        : typeof localStorage !== "undefined"
          ? localStorage
          : null;
    this.dbName = options.dbName ?? DB_NAME;
    this.decodeDataUrlToBlob =
      options.decodeDataUrlToBlob ?? defaultDecodeDataUrlToBlob;
  }

  private openDb(): Promise<IDBDatabase> {
    if (!this.idbFactory) {
      return Promise.reject(new Error("IndexedDB unavailable"));
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = this.idbFactory!.open(this.dbName, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PETS_STORE)) {
          db.createObjectStore(PETS_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error ?? new Error("Failed to open IndexedDB"));
      };
    });
    return this.dbPromise;
  }

  private makeUrlForPet(record: StoredCustomPetRecord): string {
    const existing = this.objectUrls.get(record.id);
    if (existing) return existing;
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const url = URL.createObjectURL(record.pngBlob);
      this.objectUrls.set(record.id, url);
      return url;
    }
    return "";
  }

  private toPetProfile(record: StoredCustomPetRecord): PetProfile {
    return {
      id: record.id,
      name: record.name,
      source: "custom",
      imageDataUrl: this.makeUrlForPet(record),
      imageRevision: this.urlRev,
      width: record.width,
      height: record.height,
      stickerOutline: record.stickerOutline,
      createdAt: record.createdAt,
      accentColor: record.accentColor ?? "#f59e0b",
      catchphrase: record.catchphrase || "主人，该起身喝口水休息啦！",
      personality: "L1 自制贴纸",
    };
  }

  public revokeAllUrls(): void {
    if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      for (const url of this.objectUrls.values()) {
        URL.revokeObjectURL(url);
      }
    }
    this.objectUrls.clear();
  }

  public close(): void {
    this.revokeAllUrls();
    if (this.dbPromise) {
      void this.dbPromise.then((db) => db.close()).catch(() => {});
      this.dbPromise = null;
    }
  }

  /**
   * Loads profile and runs one-time idempotent migration from v1 localStorage (Section 6.2).
   * Decoding/validation happens outside the IDB transaction; commit happens atomically.
   */
  public async bootstrapAndMigrate(): Promise<LoadedProfile> {
    if (!this.idbFactory) {
      return this.bootstrapMemoryFallback();
    }

    const db = await this.openDb();
    const existingMeta = await this.readMeta(db);
    if (existingMeta) {
      return this.buildLoadedProfile(db, existingMeta);
    }

    // Prepare legacy data OUTSIDE IDB transaction
    const legacyPrepared = await this.prepareLegacyMigration(null);

    try {
      const tx = db.transaction([PETS_STORE, META_STORE], "readwrite");
      const petsStore = tx.objectStore(PETS_STORE);
      const metaStore = tx.objectStore(META_STORE);

      // Re-check inside transaction in case another tab raced us
      const racedMeta = (await requestToPromise(
        metaStore.get(PROFILE_KEY)
      )) as StoredProfileMeta | undefined;
      if (racedMeta) {
        await txDone(tx);
        return this.buildLoadedProfile(db, racedMeta);
      }

      for (const rec of legacyPrepared.records) {
        petsStore.put(rec);
      }

      const validIds = new Set<string>([
        ...BUILTIN_PETS.map((p) => p.id),
        ...legacyPrepared.records.map((r) => r.id),
      ]);
      const safeActiveId = validIds.has(legacyPrepared.activePetId)
        ? legacyPrepared.activePetId
        : BUILTIN_PETS[0].id;

      const meta: StoredProfileMeta = {
        key: PROFILE_KEY,
        schemaVersion: 2,
        profileRevision: 1,
        activePetId: safeActiveId,
        settings: legacyPrepared.settings,
        migrationStatus: {
          completed: legacyPrepared.failedPets.length === 0,
          failedPets: legacyPrepared.failedPets,
          lastError:
            legacyPrepared.failedPets.length > 0
              ? `有 ${legacyPrepared.failedPets.length} 张旧宠物图片迁移失败，可点击重试`
              : null,
        },
      };
      metaStore.put(meta);
      await txDone(tx);
      return this.buildLoadedProfile(db, meta);
    } catch (err) {
      // Migration transaction failed: roll back automatically and return read-only fallback with retry info
      return {
        profileRevision: 1,
        activePetId: BUILTIN_PETS[0].id,
        settings: legacyPrepared.settings,
        customPets: [],
        migrationStatus: {
          completed: false,
          failedPets: legacyPrepared.failedPets,
          lastError:
            err instanceof Error ? err.message : "旧数据迁移事务失败，请重试",
        },
      };
    }
  }

  /**
   * Retries migrating ONLY the previously failed legacy pet IDs (never overwrites new edits
   * or resurrects deleted pets — Section 6.2).
   */
  public async retryFailedMigration(): Promise<LoadedProfile> {
    const db = await this.openDb();
    const meta = await this.readMeta(db);
    if (!meta) {
      return this.bootstrapAndMigrate();
    }
    const failedIds = new Set(meta.migrationStatus.failedPets.map((f) => f.id));
    if (failedIds.size === 0) {
      return this.buildLoadedProfile(db, meta);
    }

    const prepared = await this.prepareLegacyMigration(failedIds);

    const tx = db.transaction([PETS_STORE, META_STORE], "readwrite");
    const petsStore = tx.objectStore(PETS_STORE);
    const metaStore = tx.objectStore(META_STORE);

    const freshMeta = (await requestToPromise(
      metaStore.get(PROFILE_KEY)
    )) as StoredProfileMeta;

    for (const rec of prepared.records) {
      petsStore.put(rec);
    }

    const updatedMeta: StoredProfileMeta = {
      ...freshMeta,
      profileRevision: freshMeta.profileRevision + 1,
      migrationStatus: {
        completed: prepared.failedPets.length === 0,
        failedPets: prepared.failedPets,
        lastError:
          prepared.failedPets.length > 0
            ? `仍有 ${prepared.failedPets.length} 张旧宠物无法恢复`
            : null,
      },
    };
    metaStore.put(updatedMeta);
    await txDone(tx);
    return this.buildLoadedProfile(db, updatedMeta);
  }

  public async loadProfile(): Promise<LoadedProfile> {
    if (!this.idbFactory) {
      return this.bootstrapMemoryFallback();
    }
    const db = await this.openDb();
    const meta = await this.readMeta(db);
    if (!meta) {
      return this.bootstrapAndMigrate();
    }
    return this.buildLoadedProfile(db, meta);
  }

  public async loadActivePetOnly(): Promise<{
    profileRevision: number;
    settings: AppSettings;
    activePetId: string;
    activeCustomPet: PetProfile | null;
  }> {
    if (!this.idbFactory) {
      const loaded = this.bootstrapMemoryFallback();
      return {
        profileRevision: loaded.profileRevision,
        settings: loaded.settings,
        activePetId: loaded.activePetId,
        activeCustomPet:
          loaded.customPets.find((p) => p.id === loaded.activePetId) ?? null,
      };
    }

    const db = await this.openDb();
    let meta = await this.readMeta(db);
    if (!meta) {
      const bootstrapped = await this.bootstrapAndMigrate();
      return {
        profileRevision: bootstrapped.profileRevision,
        settings: bootstrapped.settings,
        activePetId: bootstrapped.activePetId,
        activeCustomPet:
          bootstrapped.customPets.find(
            (p) => p.id === bootstrapped.activePetId
          ) ?? null,
      };
    }

    const isBuiltin = BUILTIN_PETS.some((p) => p.id === meta!.activePetId);
    if (isBuiltin) {
      return {
        profileRevision: meta.profileRevision,
        settings: meta.settings,
        activePetId: meta.activePetId,
        activeCustomPet: null,
      };
    }

    const tx = db.transaction([PETS_STORE], "readonly");
    const rec = (await requestToPromise(
      tx.objectStore(PETS_STORE).get(meta.activePetId)
    )) as StoredCustomPetRecord | undefined;
    await txDone(tx);

    return {
      profileRevision: meta.profileRevision,
      settings: meta.settings,
      activePetId: rec ? rec.id : BUILTIN_PETS[0].id,
      activeCustomPet: rec ? this.toPetProfile(rec) : null,
    };
  }

  public async saveSettings(settings: AppSettings): Promise<LoadedProfile> {
    const clean = migrateAppSettings(settings);
    if (!this.idbFactory) {
      const base = this.ensureMemoryMeta();
      this.memMeta = {
        ...base,
        profileRevision: base.profileRevision + 1,
        settings: clean,
      };
      return this.bootstrapMemoryFallback();
    }

    const db = await this.openDb();
    await this.ensureInitialized(db);
    const tx = db.transaction([META_STORE], "readwrite");
    const metaStore = tx.objectStore(META_STORE);
    const curr = (await requestToPromise(
      metaStore.get(PROFILE_KEY)
    )) as StoredProfileMeta;
    const next: StoredProfileMeta = {
      ...curr,
      profileRevision: curr.profileRevision + 1,
      settings: clean,
    };
    metaStore.put(next);
    await txDone(tx);
    return this.buildLoadedProfile(db, next);
  }

  public async selectActivePet(petId: string): Promise<LoadedProfile> {
    if (!this.idbFactory) {
      const base = this.ensureMemoryMeta();
      const exists =
        BUILTIN_PETS.some((p) => p.id === petId) || this.memPets.has(petId);
      this.memMeta = {
        ...base,
        profileRevision: base.profileRevision + 1,
        activePetId: exists ? petId : BUILTIN_PETS[0].id,
      };
      return this.bootstrapMemoryFallback();
    }

    const db = await this.openDb();
    await this.ensureInitialized(db);
    const tx = db.transaction([PETS_STORE, META_STORE], "readwrite");
    const metaStore = tx.objectStore(META_STORE);
    const petsStore = tx.objectStore(PETS_STORE);
    const curr = (await requestToPromise(
      metaStore.get(PROFILE_KEY)
    )) as StoredProfileMeta;

    const isBuiltin = BUILTIN_PETS.some((p) => p.id === petId);
    const customExists = isBuiltin
      ? true
      : Boolean(await requestToPromise(petsStore.get(petId)));

    const next: StoredProfileMeta = {
      ...curr,
      profileRevision: curr.profileRevision + 1,
      activePetId: customExists ? petId : BUILTIN_PETS[0].id,
    };
    metaStore.put(next);
    await txDone(tx);
    return this.buildLoadedProfile(db, next);
  }

  /**
   * Atomically persists a single custom PNG Blob and switches activePetId in ONE transaction.
   * On storage/quota failure, activePetId stays unchanged.
   */
  public async addCustomPet(input: {
    id?: string;
    name: string;
    catchphrase: string;
    pngBlob: Blob;
    width: number;
    height: number;
    stickerOutline: boolean;
    accentColor?: string;
  }): Promise<{ profile: LoadedProfile; createdPet: PetProfile }> {
    const id =
      input.id ??
      `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const record: StoredCustomPetRecord = {
      id,
      name: input.name.trim() || "我的爱宠",
      catchphrase: input.catchphrase.trim() || "主人，该起身休息一下啦！",
      pngBlob: input.pngBlob,
      width: input.width,
      height: input.height,
      stickerOutline: input.stickerOutline,
      createdAt: Date.now(),
      accentColor: input.accentColor ?? "#f59e0b",
    };

    if (!this.idbFactory) {
      const base = this.ensureMemoryMeta();
      this.memPets.set(id, record);
      this.memMeta = {
        ...base,
        profileRevision: base.profileRevision + 1,
        activePetId: id,
      };
      this.urlRev += 1;
      const profile = this.bootstrapMemoryFallback();
      const createdPet = profile.customPets.find((p) => p.id === id)!;
      return { profile, createdPet };
    }

    const db = await this.openDb();
    await this.ensureInitialized(db);
    const tx = db.transaction([PETS_STORE, META_STORE], "readwrite");
    const petsStore = tx.objectStore(PETS_STORE);
    const metaStore = tx.objectStore(META_STORE);

    const curr = (await requestToPromise(
      metaStore.get(PROFILE_KEY)
    )) as StoredProfileMeta;
    petsStore.put(record);
    const next: StoredProfileMeta = {
      ...curr,
      profileRevision: curr.profileRevision + 1,
      activePetId: id,
    };
    metaStore.put(next);
    await txDone(tx);

    this.urlRev += 1;
    const profile = await this.buildLoadedProfile(db, next);
    const createdPet = profile.customPets.find((p) => p.id === id)!;
    return { profile, createdPet };
  }

  /**
   * Atomically deletes a custom pet; if it was the active pet, falls back to orange cat
   * in the SAME transaction (Section 6.2).
   */
  public async deleteCustomPet(petId: string): Promise<LoadedProfile> {
    const oldUrl = this.objectUrls.get(petId);
    if (oldUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(oldUrl);
      this.objectUrls.delete(petId);
    }

    if (!this.idbFactory) {
      const base = this.ensureMemoryMeta();
      this.memPets.delete(petId);
      this.memMeta = {
        ...base,
        profileRevision: base.profileRevision + 1,
        activePetId:
          base.activePetId === petId ? BUILTIN_PETS[0].id : base.activePetId,
      };
      return this.bootstrapMemoryFallback();
    }

    const db = await this.openDb();
    await this.ensureInitialized(db);
    const tx = db.transaction([PETS_STORE, META_STORE], "readwrite");
    const petsStore = tx.objectStore(PETS_STORE);
    const metaStore = tx.objectStore(META_STORE);

    const curr = (await requestToPromise(
      metaStore.get(PROFILE_KEY)
    )) as StoredProfileMeta;
    petsStore.delete(petId);

    const nextActive =
      curr.activePetId === petId ? BUILTIN_PETS[0].id : curr.activePetId;
    const next: StoredProfileMeta = {
      ...curr,
      profileRevision: curr.profileRevision + 1,
      activePetId: nextActive,
    };
    metaStore.put(next);
    await txDone(tx);

    return this.buildLoadedProfile(db, next);
  }

  private async readMeta(db: IDBDatabase): Promise<StoredProfileMeta | null> {
    const tx = db.transaction([META_STORE], "readonly");
    const meta = (await requestToPromise(
      tx.objectStore(META_STORE).get(PROFILE_KEY)
    )) as StoredProfileMeta | undefined;
    await txDone(tx);
    return meta ?? null;
  }

  private async ensureInitialized(db: IDBDatabase): Promise<void> {
    const meta = await this.readMeta(db);
    if (!meta) {
      await this.bootstrapAndMigrate();
    }
  }

  private async buildLoadedProfile(
    db: IDBDatabase,
    meta: StoredProfileMeta
  ): Promise<LoadedProfile> {
    const tx = db.transaction([PETS_STORE], "readonly");
    const records = (await requestToPromise(
      tx.objectStore(PETS_STORE).getAll()
    )) as StoredCustomPetRecord[];
    await txDone(tx);

    records.sort((a, b) => a.createdAt - b.createdAt);
    const customPets = records.map((r) => this.toPetProfile(r));
    const validActive =
      BUILTIN_PETS.some((p) => p.id === meta.activePetId) ||
      customPets.some((p) => p.id === meta.activePetId);

    return {
      profileRevision: meta.profileRevision,
      activePetId: validActive ? meta.activePetId : BUILTIN_PETS[0].id,
      settings: migrateAppSettings(meta.settings),
      customPets,
      migrationStatus: meta.migrationStatus,
    };
  }

  private async prepareLegacyMigration(
    onlyIds: Set<string> | null
  ): Promise<{
    settings: AppSettings;
    activePetId: string;
    records: StoredCustomPetRecord[];
    failedPets: MigrationFailureItem[];
  }> {
    let settings = { ...DEFAULT_SETTINGS };
    let activePetId = BUILTIN_PETS[0].id;
    const records: StoredCustomPetRecord[] = [];
    const failedPets: MigrationFailureItem[] = [];

    if (!this.legacyStorage) {
      return { settings, activePetId, records, failedPets };
    }

    try {
      const rawSettings = this.legacyStorage.getItem(LEGACY_SETTINGS_STORAGE_KEY);
      if (rawSettings) {
        settings = migrateAppSettings(
          JSON.parse(rawSettings) as Record<string, unknown>
        );
      }
    } catch {
      settings = { ...DEFAULT_SETTINGS };
    }

    try {
      const rawActive = this.legacyStorage.getItem(LEGACY_ACTIVE_PET_STORAGE_KEY);
      if (rawActive) {
        activePetId = rawActive;
      }
    } catch {
      activePetId = BUILTIN_PETS[0].id;
    }

    try {
      const rawPets = this.legacyStorage.getItem(LEGACY_CUSTOM_PETS_STORAGE_KEY);
      if (rawPets) {
        const parsed = JSON.parse(rawPets);
        if (Array.isArray(parsed)) {
          const seen = new Set<string>();
          for (const item of parsed as LegacyPetRaw[]) {
            if (!item || typeof item !== "object") continue;
            const id = typeof item.id === "string" ? item.id : "";
            if (!id || seen.has(id)) continue;
            seen.add(id);
            if (onlyIds && !onlyIds.has(id)) continue;

            const name =
              typeof item.name === "string" && item.name.trim()
                ? item.name.trim()
                : "我的爱宠";
            // Prefer imageDataUrl; takeoverImageUrl only as fallback (Section 6.2)
            const primaryUrl =
              typeof item.imageDataUrl === "string" && item.imageDataUrl
                ? item.imageDataUrl
                : typeof item.takeoverImageUrl === "string" &&
                    item.takeoverImageUrl
                  ? item.takeoverImageUrl
                  : "";

            if (!primaryUrl) {
              failedPets.push({ id, name, reason: "缺少图片数据" });
              continue;
            }

            try {
              const decoded = await this.decodeDataUrlToBlob(primaryUrl);
              records.push({
                id,
                name,
                catchphrase:
                  typeof item.catchphrase === "string" && item.catchphrase.trim()
                    ? item.catchphrase.trim()
                    : "主人，该休息啦！",
                pngBlob: decoded.blob,
                width: decoded.width,
                height: decoded.height,
                stickerOutline: Boolean(item.stickerOutline),
                createdAt:
                  typeof item.createdAt === "number"
                    ? item.createdAt
                    : Date.now(),
                accentColor:
                  typeof item.accentColor === "string"
                    ? item.accentColor
                    : "#f59e0b",
              });
            } catch (err) {
              failedPets.push({
                id,
                name,
                reason: err instanceof Error ? err.message : "图片解码失败",
              });
            }
          }
        }
      }
    } catch {
      // Malformed legacy pets JSON — keep defaults
    }

    return { settings, activePetId, records, failedPets };
  }

  private ensureMemoryMeta(): StoredProfileMeta {
    if (!this.memMeta) {
      this.memMeta = {
        key: PROFILE_KEY,
        schemaVersion: 2,
        profileRevision: 1,
        activePetId: BUILTIN_PETS[0].id,
        settings: { ...DEFAULT_SETTINGS },
        migrationStatus: { completed: true, failedPets: [], lastError: null },
      };
    }
    return this.memMeta;
  }

  private bootstrapMemoryFallback(): LoadedProfile {
    const meta = this.ensureMemoryMeta();
    const customPets = Array.from(this.memPets.values())
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => this.toPetProfile(r));
    return {
      profileRevision: meta.profileRevision,
      activePetId: meta.activePetId,
      settings: meta.settings,
      customPets,
      migrationStatus: meta.migrationStatus,
    };
  }
}

export const sharedPetRepository = new PetRepository();
