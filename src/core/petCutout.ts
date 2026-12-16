export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface CutoutProgress {
  stage: "loading-model" | "segmenting" | "postprocess";
  percent: number;
  label: string;
}

/**
 * Pure algorithm: find tight non-transparent bounding box of an RGBA buffer.
 * Exported for unit testing.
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
 * Pure algorithm: border-connected BFS flood-fill background removal.
 * Removes background pixels connected to the image edges without poking holes
 * inside enclosed regions of the pet (eyes, belly fur, collar, etc.).
 */
export function applyBorderFloodFillRemoval(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (tolerance <= 0 || width <= 0 || height <= 0) return out;

  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  // Sample average edge color from the 4 corners as initial reference
  const cornerCoords = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  let refR = 0;
  let refG = 0;
  let refB = 0;
  let refCount = 0;
  for (const [cx, cy] of cornerCoords) {
    const idx = (cy * width + cx) * 4;
    if (out[idx + 3] > 20) {
      refR += out[idx];
      refG += out[idx + 1];
      refB += out[idx + 2];
      refCount += 1;
    }
  }
  if (refCount === 0) return out;
  refR /= refCount;
  refG /= refCount;
  refB /= refCount;

  const tolSq = tolerance * tolerance * 3;
  const localDiffSq = Math.max(18, tolerance * 0.7) ** 2 * 3;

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

export function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法解码该图片，请换一张尝试"));
    img.src = src;
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取本地图片失败"));
    reader.readAsDataURL(file);
  });
}

/**
 * Draw an image scaled into a working canvas (max dimension `maxSide`).
 */
export function imageToCanvas(
  img: HTMLImageElement,
  maxSide = 768
): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.drawImage(img, 0, 0, w, h);
  }
  return canvas;
}

/**
 * Run neural-network subject segmentation (@imgly/background-removal, IS-Net)
 * completely locally inside the WebView/browser to extract ONLY the pet subject.
 */
export async function extractPetWithAI(
  sourceBlob: Blob,
  onProgress?: (progress: CutoutProgress) => void
): Promise<HTMLCanvasElement> {
  onProgress?.({
    stage: "loading-model",
    percent: 8,
    label: "正在初始化本地 AI 宠物识别模型...",
  });

  const { removeBackground } = await import("@imgly/background-removal");

  const resultBlob = await removeBackground(sourceBlob, {
    model: "isnet_quint8",
    device: "cpu",
    output: {
      format: "image/png",
      quality: 0.95,
    },
    progress: (key: string, current: number, total: number) => {
      const ratio = total > 0 ? Math.min(1, current / total) : 0;
      if (key.includes("fetch")) {
        onProgress?.({
          stage: "loading-model",
          percent: Math.max(10, Math.round(10 + ratio * 65)),
          label: `首次下载 AI 抠图模型（后续离线秒开）${Math.round(ratio * 100)}%`,
        });
      } else {
        onProgress?.({
          stage: "segmenting",
          percent: Math.max(76, Math.round(76 + ratio * 20)),
          label: "AI 正在精准识别宠物轮廓并剥离背景...",
        });
      }
    },
  });

  onProgress?.({
    stage: "postprocess",
    percent: 96,
    label: "正在优化边缘并裁切多余空白...",
  });

  const objectUrl = URL.createObjectURL(resultBlob);
  try {
    const img = await loadImageFromSrc(objectUrl);
    return imageToCanvas(img, 768);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Offline border-flood-fill cutout for solid/clean backgrounds.
 */
export function extractPetWithFloodFill(
  sourceCanvas: HTMLCanvasElement,
  tolerance: number
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext("2d");
  const srcCtx = sourceCanvas.getContext("2d");
  if (!ctx || !srcCtx) return out;

  const imgData = srcCtx.getImageData(
    0,
    0,
    sourceCanvas.width,
    sourceCanvas.height
  );
  const processed = applyBorderFloodFillRemoval(
    imgData.data,
    sourceCanvas.width,
    sourceCanvas.height,
    tolerance
  );
  ctx.putImageData(
    new ImageData(
      new Uint8ClampedArray(processed),
      sourceCanvas.width,
      sourceCanvas.height
    ),
    0,
    0
  );
  return out;
}

/**
 * Finalize a segmented/refined pet canvas into a tight-cropped,
 * sticker-ready desktop pet PNG DataURL (max 420px).
 */
export function finalizePetSprite(
  cutoutCanvas: HTMLCanvasElement,
  options: { stickerOutline: boolean; outlineWidth?: number; maxSide?: number }
): string {
  const ctx = cutoutCanvas.getContext("2d");
  if (!ctx) return cutoutCanvas.toDataURL("image/png");

  const imgData = ctx.getImageData(
    0,
    0,
    cutoutCanvas.width,
    cutoutCanvas.height
  );
  const bounds = computeOpaqueBounds(
    imgData.data,
    cutoutCanvas.width,
    cutoutCanvas.height,
    18
  );

  // If user erased everything, fall back safely
  if (!bounds) {
    return cutoutCanvas.toDataURL("image/png");
  }

  const maxSide = options.maxSide ?? 420;
  const outlineRadius = options.stickerOutline ? (options.outlineWidth ?? 7) : 0;
  const pad = outlineRadius + 8;

  const innerMax = maxSide - pad * 2;
  const scale = Math.min(1, innerMax / Math.max(bounds.width, bounds.height));
  const drawW = Math.max(1, Math.round(bounds.width * scale));
  const drawH = Math.max(1, Math.round(bounds.height * scale));

  // Tightly cropped scaled pet
  const cropped = document.createElement("canvas");
  cropped.width = drawW;
  cropped.height = drawH;
  const cctx = cropped.getContext("2d");
  if (!cctx) return cutoutCanvas.toDataURL("image/png");
  cctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingQuality = "high";
  cctx.drawImage(
    cutoutCanvas,
    bounds.minX,
    bounds.minY,
    bounds.width,
    bounds.height,
    0,
    0,
    drawW,
    drawH
  );

  // Final canvas with optional sticker outline
  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = drawW + pad * 2;
  finalCanvas.height = drawH + pad * 2;
  const fctx = finalCanvas.getContext("2d");
  if (!fctx) return cropped.toDataURL("image/png");

  if (options.stickerOutline && outlineRadius > 0) {
    const sil = document.createElement("canvas");
    sil.width = drawW;
    sil.height = drawH;
    const sctx = sil.getContext("2d");
    if (sctx) {
      sctx.drawImage(cropped, 0, 0);
      sctx.globalCompositeOperation = "source-in";
      sctx.fillStyle = "#ffffff";
      sctx.fillRect(0, 0, drawW, drawH);

      const steps = 24;
      for (let i = 0; i < steps; i++) {
        const angle = (i / steps) * Math.PI * 2;
        fctx.drawImage(
          sil,
          pad + Math.cos(angle) * outlineRadius,
          pad + Math.sin(angle) * outlineRadius
        );
      }
    }
  }

  fctx.drawImage(cropped, pad, pad);
  return finalCanvas.toDataURL("image/png");
}
