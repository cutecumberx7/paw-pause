import {
  MAX_IMAGE_PIXELS,
  detectImageMagicFormat,
  isAnimatedPng,
} from "./petLibrary";

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface ImageHeaderInfo {
  format: "png" | "jpeg";
  width: number;
  height: number;
  exifOrientation: number;
}

export interface BackgroundAnalysis {
  hasTransparency: boolean;
  isSolidBackground: boolean;
  dominantColor: [number, number, number];
  matchRatio: number;
  recommendedTolerance: number;
}

export interface CutoutProcessOptions {
  removeBackground: boolean;
  tolerance: number; // 0..100
  stickerOutline: boolean;
  alphaThreshold?: number;
}

export interface CutoutProcessResult {
  ok: boolean;
  empty?: boolean;
  error?: string;
  rgba?: Uint8ClampedArray;
  width: number;
  height: number;
  bounds?: BoundingBox;
  outlineRadius: number;
}

/**
 * Pure algorithm: find tight non-transparent bounding box of an RGBA buffer.
 */
export function computeOpaqueBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 18
): BoundingBox | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const alpha = rgba[rowOffset + x * 4 + 3];
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Inspects PNG/JPEG binary headers BEFORE decoding to reject disguised files,
 * animated PNGs, and >24MP oversized images safely (Section 6.1.1).
 */
export function inspectImageHeader(
  bytes: Uint8Array
): { ok: true; info: ImageHeaderInfo } | { ok: false; error: string } {
  const format = detectImageMagicFormat(bytes);
  if (!format) {
    return {
      ok: false,
      error: "文件头校验失败：请上传真实的静态 PNG 或 JPG 图片",
    };
  }

  if (format === "png") {
    if (isAnimatedPng(bytes)) {
      return {
        ok: false,
        error: "暂不支持动态 APNG，请上传静态 PNG 或 JPG 图片",
      };
    }
    if (bytes.length < 24) {
      return { ok: false, error: "PNG 文件已损坏或尺寸信息不完整" };
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width <= 0 || height <= 0) {
      return { ok: false, error: "PNG 尺寸无效" };
    }
    if (width * height > MAX_IMAGE_PIXELS) {
      return {
        ok: false,
        error: "图片分辨率超过 2400 万像素，请先缩小后再导入",
      };
    }
    return { ok: true, info: { format: "png", width, height, exifOrientation: 1 } };
  }

  // JPEG: scan markers for SOF0/SOF1/SOF2 dimensions and APP1 EXIF orientation
  const parsed = parseJpegDimensionsAndOrientation(bytes);
  if (!parsed) {
    return { ok: false, error: "无法解析 JPEG 尺寸，请换一张图片尝试" };
  }
  if (parsed.width * parsed.height > MAX_IMAGE_PIXELS) {
    return {
      ok: false,
      error: "图片分辨率超过 2400 万像素，请先缩小后再导入",
    };
  }
  return {
    ok: true,
    info: {
      format: "jpeg",
      width: parsed.width,
      height: parsed.height,
      exifOrientation: parsed.orientation,
    },
  };
}

export function parseJpegDimensionsAndOrientation(
  bytes: Uint8Array
): { width: number; height: number; orientation: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  let width = 0;
  let height = 0;
  let orientation = 1;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker >= 0xd0 && marker <= 0xd7) continue; // RSTn
    if (offset + 2 > bytes.length) break;
    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > bytes.length) break;

    if (marker === 0xe1 && segLen >= 16) {
      // APP1 Exif
      orientation = parseExifOrientation(
        bytes.subarray(offset + 2, offset + segLen)
      );
    } else if (
      marker === 0xc0 ||
      marker === 0xc1 ||
      marker === 0xc2 ||
      marker === 0xc3
    ) {
      if (offset + 7 <= bytes.length) {
        height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      }
    }

    offset += segLen;
  }

  if (width <= 0 || height <= 0) return null;
  return { width, height, orientation };
}

function parseExifOrientation(segment: Uint8Array): number {
  if (segment.length < 14) return 1;
  // "Exif\0\0"
  if (
    segment[0] !== 0x45 ||
    segment[1] !== 0x78 ||
    segment[2] !== 0x69 ||
    segment[3] !== 0x66 ||
    segment[4] !== 0x00 ||
    segment[5] !== 0x00
  ) {
    return 1;
  }
  const tiffStart = 6;
  const view = new DataView(
    segment.buffer,
    segment.byteOffset + tiffStart,
    segment.byteLength - tiffStart
  );
  if (view.byteLength < 8) return 1;
  const littleEndian = view.getUint16(0, false) === 0x4949;
  if (!littleEndian && view.getUint16(0, false) !== 0x4d4d) return 1;
  if (view.getUint16(2, littleEndian) !== 0x002a) return 1;
  const ifdOffset = view.getUint32(4, littleEndian);
  if (ifdOffset + 2 > view.byteLength) return 1;
  const count = view.getUint16(ifdOffset, littleEndian);
  for (let i = 0; i < count; i++) {
    const entryOff = ifdOffset + 2 + i * 12;
    if (entryOff + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOff, littleEndian);
    if (tag === 0x0112) {
      const value = view.getUint16(entryOff + 8, littleEndian);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/**
 * Pure algorithm: analyzes the 4 borders of an RGBA image to decide whether it
 * already has transparent margins or a concentrated solid background (Section 6.1.3).
 */
export function analyzeBorderBackground(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): BackgroundAnalysis {
  if (width <= 0 || height <= 0) {
    return {
      hasTransparency: false,
      isSolidBackground: false,
      dominantColor: [255, 255, 255],
      matchRatio: 0,
      recommendedTolerance: 0,
    };
  }

  const samples: Array<[number, number, number]> = [];
  let borderTotal = 0;
  let borderTransparent = 0;

  const stepX = Math.max(1, Math.floor(width / 80));
  const stepY = Math.max(1, Math.floor(height / 80));

  const visit = (x: number, y: number) => {
    borderTotal += 1;
    const idx = (y * width + x) * 4;
    if (rgba[idx + 3] <= 18) {
      borderTransparent += 1;
    } else {
      samples.push([rgba[idx], rgba[idx + 1], rgba[idx + 2]]);
    }
  };

  for (let x = 0; x < width; x += stepX) {
    visit(x, 0);
    if (height > 1) visit(x, height - 1);
  }
  for (let y = stepY; y < height - 1; y += stepY) {
    visit(0, y);
    if (width > 1) visit(width - 1, y);
  }

  const hasTransparency =
    borderTotal > 0 && borderTransparent / borderTotal >= 0.25;
  if (hasTransparency || samples.length === 0) {
    return {
      hasTransparency: true,
      isSolidBackground: false,
      dominantColor: [255, 255, 255],
      matchRatio: 0,
      recommendedTolerance: 0,
    };
  }

  // Bucket samples in 16-level RGB bins to find dominant color cluster
  const buckets = new Map<
    string,
    { count: number; sumR: number; sumG: number; sumB: number }
  >();
  for (const [r, g, b] of samples) {
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const entry = buckets.get(key) ?? { count: 0, sumR: 0, sumG: 0, sumB: 0 };
    entry.count += 1;
    entry.sumR += r;
    entry.sumG += g;
    entry.sumB += b;
    buckets.set(key, entry);
  }

  let best = { count: 0, sumR: 0, sumG: 0, sumB: 0 };
  for (const b of buckets.values()) {
    if (b.count > best.count) best = b;
  }

  const domR = Math.round(best.sumR / best.count);
  const domG = Math.round(best.sumG / best.count);
  const domB = Math.round(best.sumB / best.count);

  // Measure fraction of border pixels within RGB distance tolerance 36 (Section 6.1.3)
  const tolSq = 36 * 36 * 3;
  let matching = 0;
  for (const [r, g, b] of samples) {
    const dr = r - domR;
    const dg = g - domG;
    const db = b - domB;
    if (dr * dr + dg * dg + db * db <= tolSq) {
      matching += 1;
    }
  }
  const matchRatio = matching / samples.length;
  const isSolidBackground = matchRatio >= 0.7;

  return {
    hasTransparency: false,
    isSolidBackground,
    dominantColor: [domR, domG, domB],
    matchRatio,
    recommendedTolerance: isSolidBackground ? 32 : 0,
  };
}

/**
 * Pure 4-connected border flood-fill background removal.
 * Removes only pixels connected to image borders, preserving enclosed regions
 * such as a pet's white belly or eye highlights.
 */
export function applyBorderFloodFillRemoval(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance: number,
  referenceColor?: [number, number, number]
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (tolerance <= 0 || width <= 0 || height <= 0) return out;

  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  let refR: number;
  let refG: number;
  let refB: number;

  if (referenceColor) {
    [refR, refG, refB] = referenceColor;
  } else {
    const analysis = analyzeBorderBackground(rgba, width, height);
    [refR, refG, refB] = analysis.dominantColor;
  }

  const tolSq = tolerance * tolerance * 3;
  const localDiffSq = Math.max(18, tolerance * 0.75) ** 2 * 3;

  const tryEnqueueEdge = (x: number, y: number) => {
    const pos = y * width + x;
    if (visited[pos]) return;
    const idx = pos * 4;
    if (out[idx + 3] <= 12) {
      visited[pos] = 1;
      queue[tail++] = pos;
      return;
    }
    const dr = out[idx] - refR;
    const dg = out[idx + 1] - refG;
    const db = out[idx + 2] - refB;
    if (dr * dr + dg * dg + db * db <= tolSq) {
      visited[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < width; x++) {
    tryEnqueueEdge(x, 0);
    tryEnqueueEdge(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueueEdge(0, y);
    tryEnqueueEdge(width - 1, y);
  }

  const dirs = [-1, 1, -width, width];

  while (head < tail) {
    const pos = queue[head++];
    const idx = pos * 4;
    const curR = out[idx];
    const curG = out[idx + 1];
    const curB = out[idx + 2];
    out[idx + 3] = 0;

    const x = pos % width;
    const y = (pos - x) / width;

    for (let d = 0; d < 4; d++) {
      if (d === 0 && x === 0) continue;
      if (d === 1 && x === width - 1) continue;
      if (d === 2 && y === 0) continue;
      if (d === 3 && y === height - 1) continue;
      const npos = pos + dirs[d];
      if (visited[npos]) continue;

      const nidx = npos * 4;
      if (out[nidx + 3] <= 12) {
        visited[npos] = 1;
        queue[tail++] = npos;
        continue;
      }

      const drRef = out[nidx] - refR;
      const dgRef = out[nidx + 1] - refG;
      const dbRef = out[nidx + 2] - refB;
      const distRef = drRef * drRef + dgRef * dgRef + dbRef * dbRef;

      const drCur = out[nidx] - curR;
      const dgCur = out[nidx + 1] - curG;
      const dbCur = out[nidx + 2] - curB;
      const distCur = drCur * drCur + dgCur * dgCur + dbCur * dbCur;

      if (distRef <= tolSq && distCur <= localDiffSq) {
        visited[npos] = 1;
        queue[tail++] = npos;
      }
    }
  }

  return out;
}

/**
 * Pure pixel pipeline shared between Worker preview and final export (Section 6.1.4):
 * 1. Optional 4-connected border flood-fill removal
 * 2. Tight opaque bounding box check (rejects empty/all-transparent cutouts!)
 * 3. Optional white sticker outline dilated from Alpha mask with ~1px edge feathering
 *    and guaranteed padding so the outline is never clipped.
 */
export function processCutoutRgba(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: CutoutProcessOptions
): CutoutProcessResult {
  const alphaThreshold = options.alphaThreshold ?? 18;
  const processed =
    options.removeBackground && options.tolerance > 0
      ? applyBorderFloodFillRemoval(sourceRgba, width, height, options.tolerance)
      : new Uint8ClampedArray(sourceRgba);

  const bounds = computeOpaqueBounds(processed, width, height, alphaThreshold);
  if (!bounds) {
    return {
      ok: false,
      empty: true,
      error: "主体已被去掉，请降低容差或恢复原图",
      width: 0,
      height: 0,
      outlineRadius: 0,
    };
  }

  const longSide = Math.max(bounds.width, bounds.height);
  // Width scales to ~2px at 140px preview (Section 6.1.4)
  const outlineRadius = options.stickerOutline
    ? Math.max(2, Math.round((longSide / 140) * 2.1))
    : 0;
  // Reserve full stroke radius + 2px antialias margin on all 4 sides
  const pad = outlineRadius > 0 ? outlineRadius + 2 : 2;
  const outW = bounds.width + pad * 2;
  const outH = bounds.height + pad * 2;

  const out = new Uint8ClampedArray(outW * outH * 4);

  // Copy cropped foreground into padded target buffer
  const fgAlpha = new Uint8Array(outW * outH);
  for (let y = 0; y < bounds.height; y++) {
    const srcRow = (bounds.minY + y) * width * 4;
    const dstRow = (y + pad) * outW * 4;
    const maskRow = (y + pad) * outW;
    for (let x = 0; x < bounds.width; x++) {
      const sIdx = srcRow + (bounds.minX + x) * 4;
      const dIdx = dstRow + (x + pad) * 4;
      const a = processed[sIdx + 3];
      out[dIdx] = processed[sIdx];
      out[dIdx + 1] = processed[sIdx + 1];
      out[dIdx + 2] = processed[sIdx + 2];
      out[dIdx + 3] = a;
      fgAlpha[maskRow + x + pad] = a;
    }
  }

  if (outlineRadius > 0) {
    // Euclidean distance dilation via precomputed circular kernel offsets
    const featherRadius = outlineRadius + 1;
    const offsets: Array<{ dx: number; dy: number; weight: number }> = [];
    for (let dy = -featherRadius; dy <= featherRadius; dy++) {
      for (let dx = -featherRadius; dx <= featherRadius; dx++) {
        const dist = Math.hypot(dx, dy);
        if (dist <= outlineRadius) {
          offsets.push({ dx, dy, weight: 1 });
        } else if (dist <= featherRadius) {
          // 1px outer antialias feather
          offsets.push({ dx, dy, weight: Math.max(0, featherRadius - dist) });
        }
      }
    }

    const outlineAlpha = new Float32Array(outW * outH);
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const srcA = fgAlpha[y * outW + x];
        if (srcA <= alphaThreshold) continue;
        const normA = srcA / 255;
        for (let k = 0; k < offsets.length; k++) {
          const { dx, dy, weight } = offsets[k];
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= outW || ny < 0 || ny >= outH) continue;
          const pos = ny * outW + nx;
          const candidate = normA * weight;
          if (candidate > outlineAlpha[pos]) {
            outlineAlpha[pos] = candidate;
          }
        }
      }
    }

    // Porter-Duff source-over: draw foreground OVER white outline
    for (let i = 0; i < outW * outH; i++) {
      const bgA = outlineAlpha[i];
      if (bgA <= 0) continue;
      const idx = i * 4;
      const srcA = out[idx + 3] / 255;
      const outA = srcA + bgA * (1 - srcA);
      if (outA <= 0) continue;
      out[idx] = Math.round((out[idx] * srcA + 255 * bgA * (1 - srcA)) / outA);
      out[idx + 1] = Math.round(
        (out[idx + 1] * srcA + 255 * bgA * (1 - srcA)) / outA
      );
      out[idx + 2] = Math.round(
        (out[idx + 2] * srcA + 255 * bgA * (1 - srcA)) / outA
      );
      out[idx + 3] = Math.round(outA * 255);
    }
  }

  return {
    ok: true,
    rgba: out,
    width: outW,
    height: outH,
    bounds,
    outlineRadius,
  };
}

/**
 * Pure EXIF orientation transform helper (1..8) for canvas rendering.
 */
export function applyExifOrientationTransform(
  ctx: CanvasRenderingContext2D,
  orientation: number,
  width: number,
  height: number
): { targetWidth: number; targetHeight: number } {
  const swapped = orientation >= 5 && orientation <= 8;
  const targetWidth = swapped ? height : width;
  const targetHeight = swapped ? width : height;

  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, targetWidth, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, targetWidth, targetHeight);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, targetHeight);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, targetWidth, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, targetWidth, targetHeight);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, targetHeight);
      break;
    default:
      break;
  }
  return { targetWidth, targetHeight };
}

/**
 * Decodes an image Blob with EXIF orientation normalization and scales it down
 * proportionally to at most `maxSide` (never upscaling small images).
 */
export async function decodeBlobToWorkingRgba(
  blob: Blob,
  exifOrientation = 1,
  maxSide = 1280
): Promise<{
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
}> {
  let bitmap: ImageBitmap | null = null;
  let img: HTMLImageElement | null = null;
  let objectUrl: string | null = null;

  try {
    let rawW = 0;
    let rawH = 0;
    if (typeof createImageBitmap === "function") {
      // imageOrientation: "none" so we control EXIF transform deterministically across engines
      bitmap = await createImageBitmap(blob, { imageOrientation: "none" });
      rawW = bitmap.width;
      rawH = bitmap.height;
    } else {
      objectUrl = URL.createObjectURL(blob);
      img = await loadImageFromSrc(objectUrl);
      rawW = img.naturalWidth || img.width;
      rawH = img.naturalHeight || img.height;
    }

    const swapped = exifOrientation >= 5 && exifOrientation <= 8;
    const orientedW = swapped ? rawH : rawW;
    const orientedH = swapped ? rawW : rawH;

    const scale = Math.min(1, maxSide / Math.max(orientedW, orientedH));
    const drawRawW = Math.max(1, Math.round(rawW * scale));
    const drawRawH = Math.max(1, Math.round(rawH * scale));
    const outW = swapped ? drawRawH : drawRawW;
    const outH = swapped ? drawRawW : drawRawH;

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建画布上下文");

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    applyExifOrientationTransform(ctx, exifOrientation, drawRawW, drawRawH);
    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, drawRawW, drawRawH);
    } else if (img) {
      ctx.drawImage(img, 0, 0, drawRawW, drawRawH);
    }

    const imgData = ctx.getImageData(0, 0, outW, outH);
    return {
      rgba: new Uint8ClampedArray(imgData.data),
      width: outW,
      height: outH,
      naturalWidth: orientedW,
      naturalHeight: orientedH,
    };
  } finally {
    bitmap?.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export function downscaleRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maxSide: number
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const longSide = Math.max(width, height);
  if (longSide <= maxSide) {
    return { rgba: new Uint8ClampedArray(rgba), width, height };
  }
  const scale = maxSide / longSide;
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = width;
  srcCanvas.height = height;
  const sctx = srcCanvas.getContext("2d");
  if (!sctx) return { rgba: new Uint8ClampedArray(rgba), width, height };
  sctx.putImageData(
    new ImageData(new Uint8ClampedArray(rgba), width, height),
    0,
    0
  );

  const dstCanvas = document.createElement("canvas");
  dstCanvas.width = outW;
  dstCanvas.height = outH;
  const dctx = dstCanvas.getContext("2d");
  if (!dctx) return { rgba: new Uint8ClampedArray(rgba), width, height };
  dctx.imageSmoothingEnabled = true;
  dctx.imageSmoothingQuality = "high";
  dctx.drawImage(srcCanvas, 0, 0, outW, outH);
  const outData = dctx.getImageData(0, 0, outW, outH);
  return {
    rgba: new Uint8ClampedArray(outData.data),
    width: outW,
    height: outH,
  };
}

export async function rgbaToPngBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法导出 PNG 图像");
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(rgba), width, height),
    0,
    0
  );
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG 编码失败"));
    }, "image/png");
  });
}

export function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法解码该图片，请换一张尝试"));
    img.src = src;
  });
}

/**
 * Job-isolated cutout runner backed by a Web Worker (with direct fallback in test environments).
 * Switching images increments `jobId`, guaranteeing stale results from Image A never overwrite Image B.
 */
export class CutoutWorkerClient {
  private worker: Worker | null = null;
  private latestJobId = 0;
  private pending = new Map<
    number,
    { resolve: (res: CutoutProcessResult | null) => void }
  >();

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (typeof Worker === "undefined") return null;
    try {
      const worker = new Worker(
        new URL("./petCutoutWorker.ts", import.meta.url),
        { type: "module" }
      );
      worker.onmessage = (event: MessageEvent<{ jobId: number; result: CutoutProcessResult }>) => {
        const { jobId, result } = event.data;
        const entry = this.pending.get(jobId);
        this.pending.delete(jobId);
        if (!entry) return;
        if (jobId !== this.latestJobId) {
          entry.resolve(null);
          return;
        }
        entry.resolve(result);
      };
      worker.onerror = () => {
        for (const entry of this.pending.values()) {
          entry.resolve(null);
        }
        this.pending.clear();
      };
      this.worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  public cancelAll(): number {
    this.latestJobId += 1;
    for (const entry of this.pending.values()) {
      entry.resolve(null);
    }
    this.pending.clear();
    return this.latestJobId;
  }

  public async process(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    options: CutoutProcessOptions
  ): Promise<{ jobId: number; result: CutoutProcessResult } | null> {
    const jobId = ++this.latestJobId;
    const worker = this.ensureWorker();
    if (!worker) {
      const result = processCutoutRgba(rgba, width, height, options);
      if (jobId !== this.latestJobId) return null;
      return { jobId, result };
    }

    // Clone buffer so caller's original working RGBA stays intact across slider edits
    const copy = new Uint8ClampedArray(rgba);
    const result = await new Promise<CutoutProcessResult | null>((resolve) => {
      this.pending.set(jobId, { resolve });
      worker.postMessage(
        { jobId, rgba: copy.buffer, width, height, options },
        [copy.buffer]
      );
    });
    if (!result || jobId !== this.latestJobId) return null;
    return { jobId, result };
  }

  public terminate(): void {
    this.cancelAll();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
