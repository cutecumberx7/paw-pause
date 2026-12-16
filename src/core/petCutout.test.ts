import { describe, expect, it } from "vitest";
import {
  applyBorderFloodFillRemoval,
  computeOpaqueBounds,
} from "./petCutout";

describe("petCutout algorithms", () => {
  it("computes tight opaque bounding box ignoring transparent margins", () => {
    const w = 10;
    const h = 10;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Draw a 3x4 opaque pet block at x=[3..5], y=[2..5]
    for (let y = 2; y <= 5; y++) {
      for (let x = 3; x <= 5; x++) {
        const idx = (y * w + x) * 4;
        rgba[idx] = 240;
        rgba[idx + 1] = 160;
        rgba[idx + 2] = 60;
        rgba[idx + 3] = 255;
      }
    }

    const box = computeOpaqueBounds(rgba, w, h);
    expect(box).toEqual({
      minX: 3,
      minY: 2,
      maxX: 5,
      maxY: 5,
      width: 3,
      height: 4,
    });
  });

  it("border flood-fill removes outer white background while preserving inner white belly", () => {
    const w = 7;
    const h = 7;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Fill entire image white (background)
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 255;
      rgba[i * 4 + 1] = 255;
      rgba[i * 4 + 2] = 255;
      rgba[i * 4 + 3] = 255;
    }
    // Draw a dark pet ring at [2..4, 2..4] with a white center at (3,3)
    for (let y = 2; y <= 4; y++) {
      for (let x = 2; x <= 4; x++) {
        if (x === 3 && y === 3) continue; // enclosed white belly!
        const idx = (y * w + x) * 4;
        rgba[idx] = 40;
        rgba[idx + 1] = 30;
        rgba[idx + 2] = 20;
        rgba[idx + 3] = 255;
      }
    }

    const res = applyBorderFloodFillRemoval(rgba, w, h, 30);
    // Corner (0,0) must be transparent
    expect(res[3]).toBe(0);
    // Pet ring (2,2) must remain opaque
    expect(res[(2 * w + 2) * 4 + 3]).toBe(255);
    // Enclosed white belly (3,3) MUST NOT be poked through!
    expect(res[(3 * w + 3) * 4 + 3]).toBe(255);
  });
});
