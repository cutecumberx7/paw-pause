import { beforeEach, describe, expect, it } from "vitest";
import {
  BUILTIN_PETS,
  MAX_UPLOAD_BYTES,
  loadActivePetId,
  loadCustomPets,
  saveActivePetId,
  saveCustomPets,
  validatePetImageFile,
  type PetProfile,
} from "./petLibrary";

describe("petLibrary (TC-PET-01, TC-PET-04, TC-PET-05)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("TC-PET-01: ships with 4 distinct builtin starter pets", () => {
    expect(BUILTIN_PETS.length).toBe(4);
    const ids = new Set(BUILTIN_PETS.map((p) => p.id));
    expect(ids.size).toBe(4);
  });

  it("TC-PET-04: persists custom pets and active pet selection in storage", () => {
    const custom: PetProfile = {
      id: "custom-1",
      name: "我家煤球",
      source: "custom",
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      stickerOutline: true,
      accentColor: "#38bdf8",
      catchphrase: "铲屎的该休息了！",
      personality: "自定义爱宠",
    };

    saveCustomPets([BUILTIN_PETS[0], custom]);
    const loaded = loadCustomPets();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe("我家煤球");

    saveActivePetId("custom-1");
    expect(loadActivePetId()).toBe("custom-1");
  });

  it("TC-PET-05: rejects unsupported file types and oversized files", () => {
    expect(validatePetImageFile({ type: "image/png", size: 1024 }).ok).toBe(
      true
    );
    expect(validatePetImageFile({ type: "application/pdf", size: 1024 }).ok).toBe(
      false
    );
    expect(validatePetImageFile({ type: "image/jpeg", size: 0 }).ok).toBe(
      false
    );
    expect(
      validatePetImageFile({ type: "image/png", size: MAX_UPLOAD_BYTES + 1 }).ok
    ).toBe(false);
  });
});
