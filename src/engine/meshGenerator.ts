import { MeshDensity, MeshSettings, MeshVertex, ProcessedImage, RigMesh } from '../types/rig';

function getDensitySubdivisions(density: MeshDensity): number {
  switch (density) {
    case 'low':
      return 20;
    case 'high':
      return 44;
    case 'medium':
    default:
      return 30;
  }
}

/**
 * Generates a 100%-watertight alternating-diagonal triangular mesh tightly hugging the
 * character silhouette. Every single opaque pixel is guaranteed to lie inside a kept triangle
 * (zero clipped edges or triangular notches), while empty gaps between arms, torso, and legs
 * remain cleanly separated for accurate geodesic bone binding.
 */
export function generateAutoMesh(image: ProcessedImage, settings: MeshSettings): RigMesh {
  const { width, height, alphaData, bbox } = image;
  const subdiv = getDensitySubdivisions(settings.density);
  const maxSpan = Math.max(bbox.width, bbox.height, 64);
  const cellSize = Math.max(8, maxSpan / subdiv);
  const pad = Math.max(1, settings.padding);

  // Align grid around tight silhouette bounding box with slight outer padding
  const originX = Math.max(0, Math.floor(bbox.minX - pad));
  const originY = Math.max(0, Math.floor(bbox.minY - pad));
  const maxGridX = Math.min(width, Math.ceil(bbox.maxX + pad));
  const maxGridY = Math.min(height, Math.ceil(bbox.maxY + pad));

  const cols = Math.max(2, Math.ceil((maxGridX - originX) / cellSize));
  const rows = Math.max(2, Math.ceil((maxGridY - originY) / cellSize));

  const vCols = cols + 1;
  const vRows = rows + 1;

  // Map grid vertex index -> compacted vertex index
  const vertIndexMap = new Int32Array(vCols * vRows).fill(-1);
  const vertices: MeshVertex[] = [];
  const triangles: number[] = [];

  const getOrCreateVertex = (gx: number, gy: number): number => {
    const key = gy * vCols + gx;
    const existing = vertIndexMap[key];
    if (existing !== -1) return existing;

    const x = Math.min(width, Math.max(0, originX + gx * cellSize));
    const y = Math.min(height, Math.max(0, originY + gy * cellSize));
    const idx = vertices.length;
    vertices.push({
      x,
      y,
      u: x / width,
      v: y / height,
    });
    vertIndexMap[key] = idx;
    return idx;
  };

  // Extra pixel margin for anti-aliased edge coverage without bridging wide limb gaps
  const padMargin = Math.min(pad * 0.45, cellSize * 0.28);
  const diagMargin = Math.max(0.08, padMargin / cellSize);

  for (let gy = 0; gy < rows; gy++) {
    const y0 = originY + gy * cellSize;
    const y1 = y0 + cellSize;
    const pyMin = Math.max(0, Math.floor(y0 - padMargin));
    const pyMax = Math.min(height - 1, Math.ceil(y1 + padMargin));

    for (let gx = 0; gx < cols; gx++) {
      const x0 = originX + gx * cellSize;
      const x1 = x0 + cellSize;
      const pxMin = Math.max(0, Math.floor(x0 - padMargin));
      const pxMax = Math.min(width - 1, Math.ceil(x1 + padMargin));

      const evenDiag = ((gx + gy) & 1) === 0;
      let keepT1 = false;
      let keepT2 = false;

      // Scan every pixel inside the cell (+ edge margin) so NO opaque pixel can ever be clipped
      for (let py = pyMin; py <= pyMax && !(keepT1 && keepT2); py++) {
        const rowOffset = py * width;
        const v = (py + 0.5 - y0) / cellSize;

        for (let px = pxMin; px <= pxMax; px++) {
          if (alphaData[rowOffset + px] <= 6) continue;

          const u = (px + 0.5 - x0) / cellSize;

          if (evenDiag) {
            // Diagonal TL(0,0) -> BR(1,1)
            // T1 = (TL, TR, BR): upper-right (u >= v)
            // T2 = (TL, BR, BL): lower-left  (v >= u)
            if (u >= v - diagMargin) keepT1 = true;
            if (v >= u - diagMargin) keepT2 = true;
          } else {
            // Diagonal BL(0,1) -> TR(1,0)
            // T1 = (TL, TR, BL): upper-left  (u + v <= 1)
            // T2 = (TR, BR, BL): lower-right (u + v >= 1)
            const s = u + v;
            if (s <= 1 + diagMargin) keepT1 = true;
            if (s >= 1 - diagMargin) keepT2 = true;
          }

          if (keepT1 && keepT2) break;
        }
      }

      if (!keepT1 && !keepT2) continue;

      if (evenDiag) {
        const tl = getOrCreateVertex(gx, gy);
        const br = getOrCreateVertex(gx + 1, gy + 1);
        if (keepT1) {
          const tr = getOrCreateVertex(gx + 1, gy);
          triangles.push(tl, tr, br);
        }
        if (keepT2) {
          const bl = getOrCreateVertex(gx, gy + 1);
          triangles.push(tl, br, bl);
        }
      } else {
        const tr = getOrCreateVertex(gx + 1, gy);
        const bl = getOrCreateVertex(gx, gy + 1);
        if (keepT1) {
          const tl = getOrCreateVertex(gx, gy);
          triangles.push(tl, tr, bl);
        }
        if (keepT2) {
          const br = getOrCreateVertex(gx + 1, gy + 1);
          triangles.push(tr, br, bl);
        }
      }
    }
  }

  // Fallback for completely blank/degenerate image
  if (triangles.length === 0) {
    const i0 = getOrCreateVertex(0, 0);
    const i1 = getOrCreateVertex(cols, 0);
    const i2 = getOrCreateVertex(cols, rows);
    const i3 = getOrCreateVertex(0, rows);
    triangles.push(i0, i1, i2, i0, i2, i3);
  }

  return {
    vertices,
    triangles,
    weights: vertices.map(() => [{ boneIndex: 0, weight: 1 }]),
  };
}
