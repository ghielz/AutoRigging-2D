import { AspectRatioPreset, ProcessedImage, StageBgType, StageConfig } from '../types/rig';

export const ASPECT_RATIO_OPTIONS: {
  id: AspectRatioPreset;
  label: string;
  sub: string;
  ratio: number | null;
  baseWidth: number;
  baseHeight: number;
}[] = [
  { id: 'auto', label: 'Auto', sub: 'Karakter', ratio: null, baseWidth: 640, baseHeight: 640 },
  { id: '1:1', label: '1:1', sub: 'Feed', ratio: 1, baseWidth: 768, baseHeight: 768 },
  { id: '9:16', label: '9:16', sub: 'Reels / TikTok', ratio: 9 / 16, baseWidth: 540, baseHeight: 960 },
  { id: '16:9', label: '16:9', sub: 'YouTube', ratio: 16 / 9, baseWidth: 960, baseHeight: 540 },
];

export const STAGE_BG_OPTIONS: {
  id: StageBgType;
  label: string;
  previewCss: string;
}[] = [
  { id: 'transparent', label: 'Transparan', previewCss: 'repeating-conic-gradient(#1f2636 0% 25%, #11151e 0% 50%) 50% / 10px 10px' },
  { id: 'dark', label: 'Studio Gelap', previewCss: 'linear-gradient(180deg, #1E293B 0%, #0B0E14 100%)' },
  { id: 'sunset', label: 'Senja Hangat', previewCss: 'linear-gradient(160deg, #312E81 0%, #9D174D 55%, #F59E0B 100%)' },
  { id: 'cyber', label: 'Neon Studio', previewCss: 'linear-gradient(155deg, #0F172A 0%, #1E1B4B 52%, #0EA5E9 100%)' },
  { id: 'pastel', label: 'Langit Pastel', previewCss: 'linear-gradient(180deg, #BAE6FD 0%, #FCE7F3 68%, #FEF3C7 100%)' },
  { id: 'green', label: 'Chroma Hijau', previewCss: '#00B140' },
];

export function createDefaultStageConfig(): StageConfig {
  return {
    aspectRatio: 'auto',
    bgType: 'transparent',
    bgImageDataUrl: null,
    bgImageName: null,
    bgFit: 'cover',
    charScale: 1.0,
    charOffsetY: 0,
  };
}

/**
 * Renders the selected stage background (gradient, solid color, or uploaded photo) inside rect (x, y, w, h).
 */
export function drawStageBackground(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  stage: StageConfig,
  bgImageEl: HTMLImageElement | null
): void {
  if (stage.bgType === 'transparent') return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();

  if (stage.bgType === 'image' && bgImageEl && bgImageEl.naturalWidth > 0 && bgImageEl.naturalHeight > 0) {
    ctx.fillStyle = '#0B0E14';
    ctx.fillRect(x, y, width, height);
    const iw = bgImageEl.naturalWidth;
    const ih = bgImageEl.naturalHeight;
    const scale =
      stage.bgFit === 'contain'
        ? Math.min(width / iw, height / ih)
        : Math.max(width / iw, height / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = x + (width - dw) * 0.5;
    const dy = y + (height - dh) * 0.5;
    ctx.drawImage(bgImageEl, dx, dy, dw, dh);
    ctx.restore();
    return;
  }

  if (stage.bgType === 'green') {
    ctx.fillStyle = '#00B140';
    ctx.fillRect(x, y, width, height);
  } else if (stage.bgType === 'dark') {
    const g = ctx.createLinearGradient(x, y, x, y + height);
    g.addColorStop(0, '#1E293B');
    g.addColorStop(0.58, '#111827');
    g.addColorStop(1, '#070A10');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, width, height);
    // Subtle studio spotlight radial glow
    const rad = ctx.createRadialGradient(
      x + width * 0.5,
      y + height * 0.42,
      width * 0.05,
      x + width * 0.5,
      y + height * 0.48,
      Math.max(width, height) * 0.65
    );
    rad.addColorStop(0, 'rgba(59, 130, 246, 0.16)');
    rad.addColorStop(1, 'rgba(59, 130, 246, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(x, y, width, height);
  } else if (stage.bgType === 'sunset') {
    const g = ctx.createLinearGradient(x, y, x + width * 0.4, y + height);
    g.addColorStop(0, '#1E1B4B');
    g.addColorStop(0.5, '#9D174D');
    g.addColorStop(1, '#F59E0B');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, width, height);
  } else if (stage.bgType === 'cyber') {
    const g = ctx.createLinearGradient(x, y, x + width * 0.5, y + height);
    g.addColorStop(0, '#090D1A');
    g.addColorStop(0.5, '#1E1B4B');
    g.addColorStop(1, '#0284C7');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, width, height);
  } else if (stage.bgType === 'pastel') {
    const g = ctx.createLinearGradient(x, y, x, y + height);
    g.addColorStop(0, '#BAE6FD');
    g.addColorStop(0.65, '#FCE7F3');
    g.addColorStop(1, '#FEF3C7');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, width, height);
  }

  ctx.restore();
}

/**
 * Computes the export canvas dimensions and character placement for a given aspect ratio preset
 * and stage framing settings.
 */
export function computeStageExportLayout(
  image: ProcessedImage,
  scale: number,
  aspectRatio: AspectRatioPreset,
  charScale = 1.0,
  charOffsetY = 0
): {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  drawScale: number;
} {
  const charCenterX = image.bbox.minX + image.bbox.width * 0.5;
  const charCenterY = image.bbox.minY + image.bbox.height * 0.5;

  if (aspectRatio === 'auto') {
    const marginX = Math.round(image.bbox.width * 0.24);
    const marginY = Math.round(image.bbox.height * 0.24);
    const rawW = Math.max(120, Math.min(image.width + marginX * 2, image.bbox.width + marginX * 2));
    const rawH = Math.max(120, Math.min(image.height + marginY * 2, image.bbox.height + marginY * 2));

    const width = Math.max(64, Math.round((rawW * scale) / 2) * 2);
    const height = Math.max(64, Math.round((rawH * scale) / 2) * 2);
    const drawScale = scale * charScale;
    const offsetX = width * 0.5 - charCenterX * drawScale;
    const offsetY = height * (0.5 + charOffsetY) - charCenterY * drawScale;

    return { width, height, offsetX, offsetY, drawScale };
  }

  const preset = ASPECT_RATIO_OPTIONS.find((p) => p.id === aspectRatio) ?? ASPECT_RATIO_OPTIONS[1];
  const width = Math.max(64, Math.round((preset.baseWidth * scale) / 2) * 2);
  const height = Math.max(64, Math.round((preset.baseHeight * scale) / 2) * 2);

  // Fit character generously inside the framed stage (about 74% of shorter safe box)
  const fitScale = Math.min(
    (width * 0.78) / Math.max(32, image.bbox.width),
    (height * 0.78) / Math.max(32, image.bbox.height)
  );
  const drawScale = fitScale * charScale;
  const offsetX = width * 0.5 - charCenterX * drawScale;
  const offsetY = height * (0.52 + charOffsetY) - charCenterY * drawScale;

  return { width, height, offsetX, offsetY, drawScale };
}

/**
 * Computes the stage preview rectangle in viewport screen coordinates so users see their exact
 * 9:16, 16:9, or 1:1 framing + background live in the studio canvas.
 */
export function computeViewportStageFrame(
  viewW: number,
  viewH: number,
  image: ProcessedImage | null,
  camera: { scale: number; offsetX: number; offsetY: number },
  stage: StageConfig
): { x: number; y: number; width: number; height: number; active: boolean } {
  const active = stage.aspectRatio !== 'auto' || stage.bgType !== 'transparent';
  if (!active || !image) {
    return { x: 0, y: 0, width: viewW, height: viewH, active: false };
  }

  const charCenterX = image.bbox.minX + image.bbox.width * 0.5;
  const charCenterY = image.bbox.minY + image.bbox.height * 0.5;
  const screenCx = charCenterX * camera.scale + camera.offsetX;
  const screenCy = charCenterY * camera.scale + camera.offsetY;

  if (stage.aspectRatio === 'auto') {
    const fw = image.bbox.width * 1.48 * camera.scale;
    const fh = image.bbox.height * 1.48 * camera.scale;
    return {
      x: screenCx - fw * 0.5,
      y: screenCy - fh * 0.5,
      width: fw,
      height: fh,
      active: true,
    };
  }

  const preset = ASPECT_RATIO_OPTIONS.find((p) => p.id === stage.aspectRatio)!;
  const ratio = preset.ratio ?? 1;
  const charScreenW = Math.max(40, image.bbox.width * camera.scale);
  const charScreenH = Math.max(40, image.bbox.height * camera.scale);

  // Choose frame dimensions so character occupies ~74% of safe area, scaled inversely by charScale
  const invCharScale = 1 / Math.max(0.55, stage.charScale);
  let fh = (charScreenH / 0.76) * invCharScale;
  let fw = fh * ratio;
  if (fw < (charScreenW / 0.78) * invCharScale) {
    fw = (charScreenW / 0.78) * invCharScale;
    fh = fw / ratio;
  }

  return {
    x: screenCx - fw * 0.5,
    y: screenCy - fh * (0.52 + stage.charOffsetY),
    width: fw,
    height: fh,
    active: true,
  };
}
