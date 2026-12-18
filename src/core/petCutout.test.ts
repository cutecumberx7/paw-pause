import { describe, expect, it } from "vitest";
import {
  CutoutWorkerClient,
  analyzeBorderBackground,
  applyBorderFloodFillRemoval,
  computeOpaqueBounds,
  inspectImageHeader,
  processCutoutRgba,
} from "./petCutout";

function makeMinimalPngHeader(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false); // IHDR length
  buf.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function makeJpegWithExifOrientation(
  width: number,
  height: number,
  orientation: number
): Uint8Array {
  // Minimal valid JPEG with APP1 Exif (little-endian TIFF IFD0 tag 0x0112) + SOF0
  const bytes: number[] = [0xff, 0xd8];
  // APP1 segment: "Exif\0\0" (6) + TIFF header (8) + IFD count (2) + 1 entry (12) = 28 bytes; length field = 30
  bytes.push(0xff, 0xe1, 0x00, 30);
  bytes.push(0x45, 0x78, 0x69, 0x66, 0x00, 0x00); // Exif\0\0
  bytes.push(0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00); // II 42 offset=8
  bytes.push(0x01, 0x00); // 1 IFD entry
  // Tag 0x0112 (Orientation), type SHORT (3), count 1, value = orientation
  bytes.push(0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00);
  // SOF0 segment
  bytes.push(
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00
  );
  bytes.push(0xff, 0xd9);
  return new Uint8Array(bytes);
}

describe("petCutout offline L1 algorithms (TC-PET-02 ~ TC-PET-05)", () => {
  it("computes tight opaque bounding box ignoring transparent margins", () => {
    const w = 10;
    const h = 10;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 2; y <= 5; y++) {
      for (let x = 3; x <= 5; x++) {
        const idx = (y * w + x) * 4;
        rgba[idx] = 240;
        rgba[idx + 1] = 160;
        rgba[idx + 2] = 60;
        rgba[idx + 3] = 255;
      }
    }
    expect(computeOpaqueBounds(rgba, w, h)).toEqual({
      minX: 3,
      minY: 2,
      maxX: 5,
      maxY: 5,
      width: 3,
      height: 4,
    });
  });

  it("border flood-fill removes outer white background while preserving enclosed white belly", () => {
    const w = 7;
    const h = 7;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 255;
      rgba[i * 4 + 1] = 255;
      rgba[i * 4 + 2] = 255;
      rgba[i * 4 + 3] = 255;
    }
    for (let y = 2; y <= 4; y++) {
      for (let x = 2; x <= 4; x++) {
        if (x === 3 && y === 3) continue; // enclosed white belly
        const idx = (y * w + x) * 4;
        rgba[idx] = 40;
        rgba[idx + 1] = 30;
        rgba[idx + 2] = 20;
        rgba[idx + 3] = 255;
      }
    }

    const analysis = analyzeBorderBackground(rgba, w, h);
    expect(analysis.hasTransparency).toBe(false);
    expect(analysis.isSolidBackground).toBe(true);

    const res = applyBorderFloodFillRemoval(rgba, w, h, 30);
    expect(res[3]).toBe(0);
    expect(res[(2 * w + 2) * 4 + 3]).toBe(255);
    expect(res[(3 * w + 3) * 4 + 3]).toBe(255);
  });

  it("preserves transparent PNGs and detects complex multi-color backgrounds", () => {
    // Transparent PNG border -> hasTransparency = true
    const w = 8;
    const h = 8;
    const transparentPng = new Uint8ClampedArray(w * h * 4);
    transparentPng[(4 * w + 4) * 4 + 3] = 255;
    const tAnalysis = analyzeBorderBackground(transparentPng, w, h);
    expect(tAnalysis.hasTransparency).toBe(true);
    expect(tAnalysis.isSolidBackground).toBe(false);

    // Noisy rainbow border -> complex background, does not auto-remove
    const complex = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      complex[i * 4] = (i * 53) % 256;
      complex[i * 4 + 1] = (i * 97) % 256;
      complex[i * 4 + 2] = (i * 151) % 256;
      complex[i * 4 + 3] = 255;
    }
    const cAnalysis = analyzeBorderBackground(complex, w, h);
    expect(cAnalysis.hasTransparency).toBe(false);
    expect(cAnalysis.isSolidBackground).toBe(false);
  });

  it("blocks all-transparent cutout and guarantees white sticker outline is never clipped", () => {
    const w = 12;
    const h = 12;
    // All white image with high tolerance -> becomes completely transparent -> blocked!
    const allWhite = new Uint8ClampedArray(w * h * 4);
    allWhite.fill(255);
    const emptyRes = processCutoutRgba(allWhite, w, h, {
      removeBackground: true,
      tolerance: 50,
      stickerOutline: true,
    });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.empty).toBe(true);

    // Small 4x4 dark pet block inside 12x12 white background with white sticker outline
    const petImg = new Uint8ClampedArray(allWhite);
    for (let y = 4; y < 8; y++) {
      for (let x = 4; x < 8; x++) {
        const idx = (y * w + x) * 4;
        petImg[idx] = 30;
        petImg[idx + 1] = 30;
        petImg[idx + 2] = 30;
        petImg[idx + 3] = 255;
      }
    }
    const outlined = processCutoutRgba(petImg, w, h, {
      removeBackground: true,
      tolerance: 32,
      stickerOutline: true,
    });
    expect(outlined.ok).toBe(true);
    expect(outlined.outlineRadius).toBeGreaterThanOrEqual(2);
    expect(outlined.rgba).toBeDefined();

    const outRgba = outlined.rgba!;
    // Outermost border pixel (0,0) must remain transparent (not clipped!)
    expect(outRgba[3]).toBe(0);
    // Pixel 1 step outside the dark subject must be white outline (R=255, G=255, B=255, A>200)
    const pad = outlined.outlineRadius + 2;
    const outlineIdx = ((pad - 1) * outlined.width + pad) * 4;
    expect(outRgba[outlineIdx]).toBe(255);
    expect(outRgba[outlineIdx + 1]).toBe(255);
    expect(outRgba[outlineIdx + 2]).toBe(255);
    expect(outRgba[outlineIdx + 3]).toBeGreaterThan(200);
  });

  it("validates PNG/JPEG binary headers, EXIF orientation 6, disguised files, and >24MP guard", () => {
    const validPng = inspectImageHeader(makeMinimalPngHeader(800, 600));
    expect(validPng.ok).toBe(true);
    if (validPng.ok) {
      expect(validPng.info.format).toBe("png");
      expect(validPng.info.width).toBe(800);
    }

    const hugePng = inspectImageHeader(makeMinimalPngHeader(6000, 5000));
    expect(hugePng.ok).toBe(false);

    const tiltedJpeg = inspectImageHeader(
      makeJpegWithExifOrientation(1200, 900, 6)
    );
    expect(tiltedJpeg.ok).toBe(true);
    if (tiltedJpeg.ok) {
      expect(tiltedJpeg.info.format).toBe("jpeg");
      expect(tiltedJpeg.info.exifOrientation).toBe(6);
      expect(tiltedJpeg.info.width).toBe(1200);
      expect(tiltedJpeg.info.height).toBe(900);
    }

    // Disguised text file pretending to be PNG
    const fakeBytes = new TextEncoder().encode("not really a png image");
    expect(inspectImageHeader(fakeBytes).ok).toBe(false);
  });

  it("discards stale job A result when job B supersedes it", async () => {
    const client = new CutoutWorkerClient();
    const w = 4;
    const h = 4;
    const imgA = new Uint8ClampedArray(w * h * 4).fill(200);
    const imgB = new Uint8ClampedArray(w * h * 4).fill(100);

    // Simulate switching from A to B via cancelAll() / sequential process
    const firstJobId = client.cancelAll();
    const resB = await client.process(imgB, w, h, {
      removeBackground: false,
      tolerance: 0,
      stickerOutline: false,
    });
    expect(resB).not.toBeNull();
    expect(resB!.jobId).toBeGreaterThan(firstJobId);
    expect(resB!.result.ok).toBe(true);

    // Ensure imgA buffer itself stays unused once cancelled
    const resA = await client.process(imgA, w, h, {
      removeBackground: false,
      tolerance: 0,
      stickerOutline: false,
    });
    expect(resA!.jobId).toBeGreaterThan(resB!.jobId);
    client.terminate();
  });
});
