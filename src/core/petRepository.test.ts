import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { LEGACY_SETTINGS_STORAGE_KEY } from "./appSettings";
import {
  BUILTIN_PETS,
  LEGACY_ACTIVE_PET_STORAGE_KEY,
  LEGACY_CUSTOM_PETS_STORAGE_KEY,
} from "./petLibrary";
import { PetRepository } from "./petRepository";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

// Tiny valid 1x1 PNG base64
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("PetRepository IndexedDB v2 & migration (TC-PET-04, Section 8.1)", () => {
  it("persists single PNG Blob, selects custom pet atomically, and falls back to orange cat on delete", async () => {
    const idb = new IDBFactory();
    const storage = makeMemoryStorage();
    const repo = new PetRepository({
      indexedDBFactory: idb,
      legacyStorage: storage,
      dbName: "test-repo-crud",
    });

    await repo.bootstrapAndMigrate();
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    });

    const { profile, createdPet } = await repo.addCustomPet({
      name: "我家煤球",
      catchphrase: "快休息！",
      pngBlob,
      width: 300,
      height: 280,
      stickerOutline: true,
    });
    expect(profile.activePetId).toBe(createdPet.id);
    expect(profile.customPets).toHaveLength(1);
    expect(profile.profileRevision).toBe(2);

    // Reload from a fresh repository instance sharing the same IndexedDB
    repo.close();
    const repo2 = new PetRepository({
      indexedDBFactory: idb,
      legacyStorage: storage,
      dbName: "test-repo-crud",
    });
    const reloaded = await repo2.loadProfile();
    expect(reloaded.activePetId).toBe(createdPet.id);
    expect(reloaded.customPets).toHaveLength(1);
    expect(reloaded.customPets[0].name).toBe("我家煤球");
    expect(reloaded.customPets[0].width).toBe(300);

    // Deleting active custom pet switches back to builtin-orange-cat in same transaction
    const afterDelete = await repo2.deleteCustomPet(createdPet.id);
    expect(afterDelete.customPets).toHaveLength(0);
    expect(afterDelete.activePetId).toBe(BUILTIN_PETS[0].id);
    repo2.close();
  });

  it("migrates legacy v1 localStorage idempotently, restores demo preset to classic, and retries only failed IDs", async () => {
    const idb = new IDBFactory();
    const storage = makeMemoryStorage();

    // Seed legacy v1 keys: demo preset (8/3/6/4), 1 valid pet, 1 corrupted pet, missing activePetId
    storage.setItem(
      LEGACY_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        presetId: "demo",
        focusSeconds: 8,
        warnSeconds: 3,
        breakSeconds: 6,
        snoozeSeconds: 4,
        maxSnoozes: 1,
        breakModeId: "mischief-grab",
        petScale: 1.15,
      })
    );
    storage.setItem(
      LEGACY_CUSTOM_PETS_STORAGE_KEY,
      JSON.stringify([
        {
          id: "legacy-good",
          name: "旧橘猫贴纸",
          source: "custom",
          imageDataUrl: TINY_PNG_DATA_URL,
          takeoverImageUrl: TINY_PNG_DATA_URL,
          stickerOutline: true,
        },
        {
          id: "legacy-bad",
          name: "损坏旧图",
          source: "custom",
          imageDataUrl: "not-a-valid-data-url",
        },
      ])
    );
    storage.setItem(LEGACY_ACTIVE_PET_STORAGE_KEY, "nonexistent-pet-id");

    const repo = new PetRepository({
      indexedDBFactory: idb,
      legacyStorage: storage,
      dbName: "test-repo-migration",
    });

    const first = await repo.bootstrapAndMigrate();
    // Demo preset restored to classic 25/5, petScale kept
    expect(first.settings.presetId).toBe("classic");
    expect(first.settings.focusSeconds).toBe(1500);
    expect(first.settings.breakModeId).toBe("giant-takeover");
    expect(first.settings.petScale).toBe(1.15);

    // Missing activePetId falls back to orange cat
    expect(first.activePetId).toBe(BUILTIN_PETS[0].id);

    // Good pet migrated, bad pet recorded in migrationStatus.failedPets
    expect(first.customPets.map((p) => p.id)).toEqual(["legacy-good"]);
    expect(first.migrationStatus.completed).toBe(false);
    expect(first.migrationStatus.failedPets.map((f) => f.id)).toEqual([
      "legacy-bad",
    ]);

    // User deletes legacy-good after migration -> repeated bootstrap MUST NOT resurrect it!
    await repo.deleteCustomPet("legacy-good");
    const afterRebootstrap = await repo.bootstrapAndMigrate();
    expect(afterRebootstrap.customPets).toHaveLength(0);

    // Fix legacy-bad in storage and retry migration -> ONLY legacy-bad is imported, legacy-good stays deleted!
    storage.setItem(
      LEGACY_CUSTOM_PETS_STORAGE_KEY,
      JSON.stringify([
        {
          id: "legacy-good",
          name: "旧橘猫贴纸",
          source: "custom",
          imageDataUrl: TINY_PNG_DATA_URL,
        },
        {
          id: "legacy-bad",
          name: "损坏旧图",
          source: "custom",
          imageDataUrl: TINY_PNG_DATA_URL,
        },
      ])
    );
    const retried = await repo.retryFailedMigration();
    expect(retried.migrationStatus.completed).toBe(true);
    expect(retried.customPets.map((p) => p.id)).toEqual(["legacy-bad"]);
    repo.close();
  });

  it("keeps existing selection intact when storage write transaction fails", async () => {
    const idb = new IDBFactory();
    const storage = makeMemoryStorage();
    const repo = new PetRepository({
      indexedDBFactory: idb,
      legacyStorage: storage,
      dbName: "test-repo-failure",
    });

    await repo.bootstrapAndMigrate();
    await repo.selectActivePet("builtin-chaos-goose");

    // Simulate a broken IDB factory throwing on open for a write attempt
    const failingFactory = {
      open() {
        const req: Partial<IDBOpenDBRequest> = {};
        queueMicrotask(() => {
          Object.defineProperty(req, "error", {
            value: new DOMException("QuotaExceededError", "QuotaExceededError"),
          });
          const typed = req as IDBOpenDBRequest;
          typed.onerror?.(new Event("error"));
        });
        return req as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const badRepo = new PetRepository({
      indexedDBFactory: failingFactory,
      legacyStorage: storage,
      dbName: "test-repo-failure",
    });
    await expect(
      badRepo.addCustomPet({
        name: "溢出图",
        catchphrase: "hi",
        pngBlob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
        width: 10,
        height: 10,
        stickerOutline: true,
      })
    ).rejects.toThrow();

    // Original healthy repo selection is untouched
    const healthy = await repo.loadProfile();
    expect(healthy.activePetId).toBe("builtin-chaos-goose");
    repo.close();
  });
});
