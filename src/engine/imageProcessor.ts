import { BgRemovalConfig, BoundingBox, ProcessedImage } from '../types/rig';

const MAX_WORKING_DIM = 900;

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat berkas gambar.'));
    img.src = src;
  });
}

export function createSourceCanvas(img: HTMLImageElement): HTMLCanvasElement {
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > MAX_WORKING_DIM || h > MAX_WORKING_DIM) {
    const scale = MAX_WORKING_DIM / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.drawImage(img, 0, 0, w, h);
  }
  return canvas;
}

/**
 * Inspects image border pixels to detect whether the image has a solid opaque background.
 */
export function detectInitialBgConfig(sourceCanvas: HTMLCanvasElement): BgRemovalConfig {
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      enabled: false,
      targetColor: [0, 0, 0],
      tolerance: 24,
      feather: 3,
      autoDetected: false,
    };
  }

  const { width, height } = sourceCanvas;
  const data = ctx.getImageData(0, 0, width, height).data;

  const sampleCoords: [number, number][] = [];
  const steps = 16;
  for (let i = 0; i < steps; i++) {
    const x = Math.min(width - 1, Math.floor((i / (steps - 1)) * (width - 1)));
    const y = Math.min(height - 1, Math.floor((i / (steps - 1)) * (height - 1)));
    sampleCoords.push([x, 0], [x, height - 1], [0, y], [width - 1, y]);
  }

  let opaqueCount = 0;
  const rVals: number[] = [];
  const gVals: number[] = [];
  const bVals: number[] = [];

  for (const [x, y] of sampleCoords) {
    const idx = (y * width + x) * 4;
    const a = data[idx + 3];
    if (a > 230) {
      opaqueCount++;
      rVals.push(data[idx]);
      gVals.push(data[idx + 1]);
      bVals.push(data[idx + 2]);
    }
  }

  const opaqueRatio = opaqueCount / sampleCoords.length;
  if (opaqueRatio < 0.65) {
    // Already transparent PNG
    return {
      enabled: false,
      targetColor: [0, 0, 0],
      tolerance: 24,
      feather: 3,
      autoDetected: false,
    };
  }

  rVals.sort((a, b) => a - b);
  gVals.sort((a, b) => a - b);
  bVals.sort((a, b) => a - b);
  const mid = Math.floor(rVals.length / 2);
  const targetColor: [number, number, number] = [
    rVals[mid] ?? 0,
    gVals[mid] ?? 0,
    bVals[mid] ?? 0,
  ];

  // Verify border pixels are reasonably uniform around the median color
  let matching = 0;
  for (let i = 0; i < rVals.length; i++) {
    const dr = rVals[i] - targetColor[0];
    const dg = gVals[i] - targetColor[1];
    const db = bVals[i] - targetColor[2];
    if (Math.sqrt(dr * dr + dg * dg + db * db) < 42) {
      matching++;
    }
  }

  const isUniformBg = matching / Math.max(1, rVals.length) > 0.65;

  return {
    enabled: isUniformBg,
    targetColor,
    tolerance: 14,
    feather: 2,
    autoDetected: isUniformBg,
  };
}

/**
 * Applies edge-connected flood-fill background removal with soft anti-aliased edge feathering.
 */
export function processImageWithBgConfig(
  sourceCanvas: HTMLCanvasElement,
  sourceUrl: string,
  fileName: string,
  bgConfig: BgRemovalConfig
): ProcessedImage {
  const { width, height } = sourceCanvas;
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })!;
  const srcImgData = srcCtx.getImageData(0, 0, width, height);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!;
  const outImgData = new ImageData(new Uint8ClampedArray(srcImgData.data), width, height);
  const data = outImgData.data;

  if (bgConfig.enabled) {
    const [tr, tg, tb] = bgConfig.targetColor;
    // Map tolerance 0..100 -> RGB Euclidean distance 4..210
    const hardThresh = 4 + bgConfig.tolerance * 2.06;
    const hardThreshSq = hardThresh * hardThresh;
    const softMargin = Math.max(8, bgConfig.feather * 14);
    const softThresh = hardThresh + softMargin;
    const softThreshSq = softThresh * softThresh;

    const total = width * height;
    const bgMask = new Uint8Array(total); // 1 = background flooded
    const queue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;

    const trySeed = (x: number, y: number) => {
      const p = y * width + x;
      if (bgMask[p]) return;
      const idx = p * 4;
      if (data[idx + 3] < 20) {
        bgMask[p] = 1;
        queue[qTail++] = p;
        return;
      }
      const dr = data[idx] - tr;
      const dg = data[idx + 1] - tg;
      const db = data[idx + 2] - tb;
      if (dr * dr + dg * dg + db * db <= hardThreshSq) {
        bgMask[p] = 1;
        queue[qTail++] = p;
      }
    };

    for (let x = 0; x < width; x++) {
      trySeed(x, 0);
      trySeed(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      trySeed(0, y);
      trySeed(width - 1, y);
    }

    // BFS 4-connected flood fill from image border
    while (qHead < qTail) {
      const p = queue[qHead++];
      const x = p % width;
      const y = (p - x) / width;

      if (x > 0) {
        const np = p - 1;
        if (!bgMask[np]) {
          const i = np * 4;
          const dr = data[i] - tr;
          const dg = data[i + 1] - tg;
          const db = data[i + 2] - tb;
          if (data[i + 3] < 20 || dr * dr + dg * dg + db * db <= hardThreshSq) {
            bgMask[np] = 1;
            queue[qTail++] = np;
          }
        }
      }
      if (x < width - 1) {
        const np = p + 1;
        if (!bgMask[np]) {
          const i = np * 4;
          const dr = data[i] - tr;
          const dg = data[i + 1] - tg;
          const db = data[i + 2] - tb;
          if (data[i + 3] < 20 || dr * dr + dg * dg + db * db <= hardThreshSq) {
            bgMask[np] = 1;
            queue[qTail++] = np;
          }
        }
      }
      if (y > 0) {
        const np = p - width;
        if (!bgMask[np]) {
          const i = np * 4;
          const dr = data[i] - tr;
          const dg = data[i + 1] - tg;
          const db = data[i + 2] - tb;
          if (data[i + 3] < 20 || dr * dr + dg * dg + db * db <= hardThreshSq) {
            bgMask[np] = 1;
            queue[qTail++] = np;
          }
        }
      }
      if (y < height - 1) {
        const np = p + width;
        if (!bgMask[np]) {
          const i = np * 4;
          const dr = data[i] - tr;
          const dg = data[i + 1] - tg;
          const db = data[i + 2] - tb;
          if (data[i + 3] < 20 || dr * dr + dg * dg + db * db <= hardThreshSq) {
            bgMask[np] = 1;
            queue[qTail++] = np;
          }
        }
      }
    }

    // Clear background pixels & apply feathering on immediate fringe rings
    const fringePasses = Math.max(1, Math.min(4, Math.ceil(bgConfig.feather / 2.5)));
    let currentEdge = new Uint8Array(bgMask);

    for (let p = 0; p < total; p++) {
      if (bgMask[p]) {
        data[p * 4 + 3] = 0;
      }
    }

    if (bgConfig.feather > 0) {
      for (let pass = 0; pass < fringePasses; pass++) {
        const nextEdge = new Uint8Array(currentEdge);
        const passFactor = (pass + 1) / (fringePasses + 1);
        for (let y = 1; y < height - 1; y++) {
          const row = y * width;
          for (let x = 1; x < width - 1; x++) {
            const p = row + x;
            if (currentEdge[p]) continue;
            if (
              currentEdge[p - 1] ||
              currentEdge[p + 1] ||
              currentEdge[p - width] ||
              currentEdge[p + width]
            ) {
              const i = p * 4;
              const dr = data[i] - tr;
              const dg = data[i + 1] - tg;
              const db = data[i + 2] - tb;
              const distSq = dr * dr + dg * dg + db * db;
              if (distSq <= softThreshSq) {
                const dist = Math.sqrt(distSq);
                const t = Math.max(0, Math.min(1, (dist - hardThresh) / softMargin));
                const smoothAlpha = Math.round(data[i + 3] * (t * (1 - 0.35 * (1 - passFactor))));
                data[i + 3] = smoothAlpha;
                if (smoothAlpha < 120) {
                  nextEdge[p] = 1;
                }
              }
            }
          }
        }
        currentEdge = nextEdge;
      }
    }
  }

  outCtx.putImageData(outImgData, 0, 0);

  // Build alpha array & tight bounding box
  const alphaData = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let hasOpaque = false;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const a = data[(row + x) * 4 + 3];
      alphaData[row + x] = a;
      if (a > 24) {
        hasOpaque = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const bbox: BoundingBox = hasOpaque
    ? {
        minX,
        minY,
        maxX,
        maxY,
        width: Math.max(1, maxX - minX + 1),
        height: Math.max(1, maxY - minY + 1),
      }
    : {
        minX: 0,
        minY: 0,
        maxX: width - 1,
        maxY: height - 1,
        width,
        height,
      };

  return {
    sourceUrl,
    fileName,
    width,
    height,
    sourceCanvas,
    processedCanvas: outCanvas,
    alphaData,
    bbox,
  };
}

export function samplePixelColor(
  sourceCanvas: HTMLCanvasElement,
  x: number,
  y: number
): [number, number, number] | null {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= sourceCanvas.width || iy >= sourceCanvas.height) {
    return null;
  }
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const p = ctx.getImageData(ix, iy, 1, 1).data;
  return [p[0], p[1], p[2]];
}
