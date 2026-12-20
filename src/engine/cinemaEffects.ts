import {
  CameraFxConfig,
  CameraFxPreset,
  ComputedBoneWorld,
  SubtitleConfig,
  SubtitleStyle,
  Vec2,
} from '../types/rig';

export interface StageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EvaluatedCameraTransform {
  zoom: number;
  dx: number;
  dy: number;
  anchorX: number;
  anchorY: number;
  active: boolean;
}

export const SUBTITLE_STYLE_OPTIONS: { id: SubtitleStyle; label: string }[] = [
  { id: 'subtitle_cinematic', label: 'Subtitle' },
  { id: 'comic_bubble', label: 'Balon Komik' },
  { id: 'pop_caption', label: 'Teks Pop' },
];

export const SUBTITLE_HIGHLIGHT_SWATCHES: { color: string; label: string }[] = [
  { color: '#FBBF24', label: 'Kuning Emas' },
  { color: '#F472B6', label: 'Pink Cerah' },
  { color: '#38BDF8', label: 'Biru Neon' },
  { color: '#4ADE80', label: 'Hijau Segar' },
];

export const CAMERA_FX_OPTIONS: { id: CameraFxPreset; label: string }[] = [
  { id: 'none', label: 'Statis' },
  { id: 'zoom_in', label: 'Zoom In' },
  { id: 'zoom_out', label: 'Zoom Out' },
  { id: 'pan_lr', label: 'Pan Geser' },
  { id: 'shake', label: 'Guncangan' },
  { id: 'breathing', label: 'Handheld' },
];

export function createDefaultSubtitleConfig(): SubtitleConfig {
  return {
    enabled: false,
    style: 'subtitle_cinematic',
    syncWithLipSync: true,
    customText: '',
    fontScale: 1.0,
    positionY: 0.87,
    bubbleSide: 'right',
    highlightColor: '#FBBF24',
  };
}

export function createDefaultCameraFxConfig(): CameraFxConfig {
  return {
    preset: 'none',
    intensity: 1.0,
    focusHead: true,
  };
}

/**
 * Evaluates deterministic cinematic camera motion (zoom, pan, impact shake, handheld drift)
 * for both real-time viewport preview and offline exports.
 */
export function evaluateCameraTransform(
  config: CameraFxConfig | undefined,
  phase: number,
  timeSec: number,
  frame: StageRect,
  headScreenPos: Vec2 | null
): EvaluatedCameraTransform {
  const cx = frame.x + frame.width * 0.5;
  const cy = frame.y + frame.height * 0.5;

  if (!config || config.preset === 'none') {
    return { zoom: 1, dx: 0, dy: 0, anchorX: cx, anchorY: cy, active: false };
  }

  const p = Math.max(0, Math.min(1, phase));
  // Smooth ease-in-out curve for cinematic pushes
  const smooth = p * p * (3 - 2 * p);
  const k = Math.max(0.2, Math.min(2.0, config.intensity));

  // Blend anchor smoothly toward head when focusHead is enabled
  let anchorX = cx;
  let anchorY = cy;
  if (config.focusHead && headScreenPos) {
    anchorX = cx + (headScreenPos.x - cx) * 0.72;
    anchorY = cy + (headScreenPos.y - cy) * 0.78;
  }

  let zoom = 1;
  let dx = 0;
  let dy = 0;

  if (config.preset === 'zoom_in') {
    zoom = 1 + 0.16 * k * smooth;
  } else if (config.preset === 'zoom_out') {
    zoom = 1 + 0.16 * k * (1 - smooth);
  } else if (config.preset === 'pan_lr') {
    zoom = 1 + 0.08 * k;
    dx = (0.5 - smooth) * frame.width * 0.095 * k;
  } else if (config.preset === 'shake') {
    zoom = 1 + 0.045 * k;
    const amp = Math.min(frame.width, frame.height) * 0.015 * k;
    const envelope = 0.45 + 0.55 * Math.abs(Math.sin(p * Math.PI * 2));
    dx =
      (Math.sin(timeSec * 41.3) * 0.65 + Math.cos(timeSec * 67.1) * 0.35) * amp * envelope;
    dy =
      (Math.cos(timeSec * 47.9) * 0.65 + Math.sin(timeSec * 73.7) * 0.35) * amp * envelope;
  } else if (config.preset === 'breathing') {
    zoom = 1 + 0.03 * k * (0.5 + 0.5 * Math.sin(timeSec * 1.65));
    const amp = Math.min(frame.width, frame.height) * 0.012 * k;
    dx = Math.sin(timeSec * 1.45) * amp + Math.cos(timeSec * 2.8) * amp * 0.35;
    dy = Math.cos(timeSec * 1.15) * amp * 0.85 + Math.sin(timeSec * 2.3) * amp * 0.25;
  }

  return { zoom, dx, dy, anchorX, anchorY, active: true };
}

/**
 * Applies an evaluated cinematic camera transform to base (offsetX, offsetY, scale) so WebGL mesh
 * and 2D facial overlays remain 100% locked together.
 */
export function applyCameraToView(
  baseOffsetX: number,
  baseOffsetY: number,
  baseScale: number,
  cam: EvaluatedCameraTransform
): { offsetX: number; offsetY: number; scale: number } {
  if (!cam.active) {
    return { offsetX: baseOffsetX, offsetY: baseOffsetY, scale: baseScale };
  }
  return {
    scale: baseScale * cam.zoom,
    offsetX: cam.anchorX + (baseOffsetX - cam.anchorX) * cam.zoom + cam.dx,
    offsetY: cam.anchorY + (baseOffsetY - cam.anchorY) * cam.zoom + cam.dy,
  };
}

/**
 * Helper to draw a rounded rectangle path cleanly across all browser Canvas2D implementations.
 */
function buildRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

interface WordToken {
  text: string;
  index: number;
}

function wrapWordsToLines(
  ctx: CanvasRenderingContext2D,
  words: WordToken[],
  maxWidth: number
): WordToken[][] {
  const lines: WordToken[][] = [];
  let current: WordToken[] = [];
  let currentWidth = 0;
  const spaceW = ctx.measureText(' ').width;

  for (const word of words) {
    const w = ctx.measureText(word.text).width;
    if (current.length > 0 && currentWidth + spaceW + w > maxWidth) {
      lines.push(current);
      current = [word];
      currentWidth = w;
    } else {
      current.push(word);
      currentWidth = current.length === 1 ? w : currentWidth + spaceW + w;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

/**
 * Computes which word index is currently spoken at localTime, weighted by word length
 * so timing aligns closely with Indonesian lip-sync viseme cadence.
 */
function getActiveWordIndex(
  words: string[],
  localTime: number,
  duration: number,
  speechRate = 1.0
): number {
  if (words.length === 0) return -1;
  const startLead = 0.06;
  const rate = Math.max(0.6, Math.min(1.6, speechRate));
  const totalSpeechSpan = Math.max(0.25, (duration - 0.14) / Math.max(0.75, rate * 0.92));
  const elapsed = Math.max(0, localTime - startLead);
  const progress = Math.max(0, Math.min(0.9999, elapsed / Math.min(duration, totalSpeechSpan)));

  const weights = words.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length + 1.5));
  const sum = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  const target = progress * sum;
  for (let i = 0; i < words.length; i++) {
    acc += weights[i];
    if (target <= acc) return i;
  }
  return words.length - 1;
}

/**
 * Renders live-synced subtitles, comic speech bubbles, or TikTok-style pop captions
 * inside the stage frame rectangle.
 */
export function drawDialogOverlay(
  ctx: CanvasRenderingContext2D,
  frame: StageRect,
  subtitle: SubtitleConfig | undefined,
  resolvedText: string,
  localTime: number,
  duration: number,
  speechRate: number,
  headBone: ComputedBoneWorld | undefined,
  renderOffsetX: number,
  renderOffsetY: number,
  renderScale: number
): void {
  if (!subtitle || !subtitle.enabled) return;
  const cleanText = resolvedText.trim().replace(/\s+/g, ' ');
  if (!cleanText) return;

  const rawWords = cleanText.split(' ').filter(Boolean);
  if (rawWords.length === 0) return;

  const activeWordIdx = getActiveWordIndex(rawWords, localTime, Math.max(0.2, duration), speechRate);
  const tokens: WordToken[] = rawWords.map((text, index) => ({ text, index }));

  const minSide = Math.min(frame.width, frame.height);
  const fs = Math.max(0.7, Math.min(1.5, subtitle.fontScale || 1.0));
  const highlight = subtitle.highlightColor || '#FBBF24';

  ctx.save();
  // Clip cleanly inside the stage frame
  ctx.beginPath();
  ctx.rect(frame.x, frame.y, frame.width, frame.height);
  ctx.clip();

  if (subtitle.style === 'subtitle_cinematic') {
    const fontSize = Math.max(12, Math.round(minSide * 0.044 * fs));
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    const maxLineW = Math.max(120, frame.width * 0.84);
    const allLines = wrapWordsToLines(ctx, tokens, maxLineW);

    // Show a rolling 2-line window around the active word if script is long
    let visibleLines = allLines;
    if (allLines.length > 2) {
      const activeLineIdx = Math.max(
        0,
        allLines.findIndex((ln) => ln.some((w) => w.index === activeWordIdx))
      );
      const windowStart = Math.max(0, Math.min(allLines.length - 2, activeLineIdx - (activeLineIdx % 2)));
      visibleLines = allLines.slice(windowStart, windowStart + 2);
    }

    const lineHeight = fontSize * 1.36;
    const padX = Math.round(fontSize * 0.78);
    const padY = Math.round(fontSize * 0.44);
    const spaceW = ctx.measureText(' ').width;

    const lineWidths = visibleLines.map((ln) =>
      ln.reduce((acc, w, idx) => acc + ctx.measureText(w.text).width + (idx > 0 ? spaceW : 0), 0)
    );
    const boxW = Math.min(frame.width * 0.92, Math.max(...lineWidths) + padX * 2);
    const boxH = visibleLines.length * lineHeight + padY * 2;
    const centerX = frame.x + frame.width * 0.5;
    const rawCenterY = frame.y + frame.height * Math.max(0.1, Math.min(0.92, subtitle.positionY));
    const boxX = centerX - boxW * 0.5;
    const boxY = Math.max(
      frame.y + 8,
      Math.min(frame.y + frame.height - boxH - 8, rawCenterY - boxH * 0.5)
    );

    // Sleek dark cinematic backdrop
    buildRoundedRectPath(ctx, boxX, boxY, boxW, boxH, Math.min(10, fontSize * 0.48));
    ctx.fillStyle = 'rgba(10, 14, 22, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    visibleLines.forEach((ln, li) => {
      const lw = lineWidths[li];
      let cursorX = centerX - lw * 0.5;
      const lineY = boxY + padY + lineHeight * (li + 0.5);
      ln.forEach((w, wi) => {
        if (wi > 0) cursorX += spaceW;
        const isCurrent = w.index === activeWordIdx;
        const isPast = w.index < activeWordIdx;
        ctx.fillStyle = isCurrent ? highlight : isPast ? '#F8FAFC' : 'rgba(226, 232, 240, 0.78)';
        ctx.fillText(w.text, cursorX, lineY);
        cursorX += ctx.measureText(w.text).width;
      });
    });
  } else if (subtitle.style === 'pop_caption') {
    const fontSize = Math.max(15, Math.round(minSide * 0.058 * fs));
    ctx.font = `800 ${fontSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';

    // Show crisp 4-word chunks around active word for viral Reels/TikTok readability
    const chunkSize = 4;
    const chunkIdx = Math.floor(Math.max(0, activeWordIdx) / chunkSize);
    const chunkTokens = tokens.slice(chunkIdx * chunkSize, (chunkIdx + 1) * chunkSize);
    const maxLineW = Math.max(120, frame.width * 0.86);
    const lines = wrapWordsToLines(ctx, chunkTokens, maxLineW);

    const lineHeight = fontSize * 1.28;
    const totalH = lines.length * lineHeight;
    const centerX = frame.x + frame.width * 0.5;
    const rawCenterY = frame.y + frame.height * Math.max(0.14, Math.min(0.9, subtitle.positionY));
    const startY = Math.max(
      frame.y + fontSize,
      Math.min(frame.y + frame.height - totalH - fontSize * 0.4, rawCenterY - totalH * 0.5)
    );
    const spaceW = ctx.measureText(' ').width;

    lines.forEach((ln, li) => {
      const lw = ln.reduce(
        (acc, w, idx) => acc + ctx.measureText(w.text).width + (idx > 0 ? spaceW : 0),
        0
      );
      let cursorX = centerX - lw * 0.5;
      const lineY = startY + lineHeight * (li + 0.5);

      ln.forEach((w, wi) => {
        if (wi > 0) cursorX += spaceW;
        const wordW = ctx.measureText(w.text).width;
        const isCurrent = w.index === activeWordIdx;

        ctx.save();
        ctx.translate(cursorX + wordW * 0.5, lineY);
        if (isCurrent) {
          ctx.scale(1.12, 1.12);
        }
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(4, fontSize * 0.22);
        ctx.strokeStyle = '#090D16';
        ctx.strokeText(w.text, -wordW * 0.5, 0);

        ctx.fillStyle = isCurrent ? highlight : '#FFFFFF';
        ctx.fillText(w.text, -wordW * 0.5, 0);
        ctx.restore();

        cursorX += wordW;
      });
    });
  } else {
    // comic_bubble — floating speech bubble anchored cleanly near the head bone
    const fontSize = Math.max(11, Math.round(minSide * 0.037 * fs));
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';

    const maxBubbleW = Math.max(120, Math.min(frame.width * 0.62, 320 * fs));
    const padX = Math.round(fontSize * 0.85);
    const padY = Math.round(fontSize * 0.55);
    const allLines = wrapWordsToLines(ctx, tokens, maxBubbleW - padX * 2);

    // Show up to 3 lines around active word
    let visibleLines = allLines;
    if (allLines.length > 3) {
      const activeLineIdx = Math.max(
        0,
        allLines.findIndex((ln) => ln.some((w) => w.index === activeWordIdx))
      );
      const start = Math.max(0, Math.min(allLines.length - 3, Math.floor(activeLineIdx / 3) * 3));
      visibleLines = allLines.slice(start, start + 3);
    }

    const lineHeight = fontSize * 1.32;
    const spaceW = ctx.measureText(' ').width;
    const lineWidths = visibleLines.map((ln) =>
      ln.reduce((acc, w, idx) => acc + ctx.measureText(w.text).width + (idx > 0 ? spaceW : 0), 0)
    );
    const boxW = Math.max(fontSize * 4.5, Math.max(...lineWidths) + padX * 2);
    const boxH = visibleLines.length * lineHeight + padY * 2;

    // Anchor relative to head bone screen coordinates
    const headMidX = headBone
      ? ((headBone.head.x + headBone.tail.x) * 0.5) * renderScale + renderOffsetX
      : frame.x + frame.width * 0.5;
    const headTopY = headBone
      ? Math.min(headBone.head.y, headBone.tail.y) * renderScale + renderOffsetY
      : frame.y + frame.height * 0.3;
    const headLenPx = headBone ? Math.max(36, headBone.length * renderScale) : minSide * 0.2;

    const sideSign = subtitle.bubbleSide === 'left' ? -1 : 1;
    const desiredX =
      sideSign > 0
        ? headMidX + headLenPx * 0.36
        : headMidX - headLenPx * 0.36 - boxW;
    const desiredY = headTopY - boxH - headLenPx * 0.14;

    const margin = Math.max(10, minSide * 0.03);
    const boxX = Math.max(
      frame.x + margin,
      Math.min(frame.x + frame.width - boxW - margin, desiredX)
    );
    const boxY = Math.max(
      frame.y + margin,
      Math.min(frame.y + frame.height - boxH - margin * 2.2, desiredY)
    );

    const radius = Math.min(18, boxH * 0.42);
    const tailTipX = Math.max(
      frame.x + margin,
      Math.min(frame.x + frame.width - margin, headMidX + sideSign * headLenPx * 0.18)
    );
    const tailTipY = Math.max(
      boxY + boxH + 6,
      Math.min(frame.y + frame.height - margin, headTopY + headLenPx * 0.18)
    );
    const tailBaseX = Math.max(
      boxX + radius + 8,
      Math.min(boxX + boxW - radius - 8, sideSign > 0 ? boxX + boxW * 0.24 : boxX + boxW * 0.76)
    );

    // Subtle soft shadow behind bubble
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;

    // Bubble body + tail silhouette
    buildRoundedRectPath(ctx, boxX, boxY, boxW, boxH, radius);
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();
    ctx.restore();

    // Pointer tail
    ctx.beginPath();
    ctx.moveTo(tailBaseX - 8, boxY + boxH - 1.5);
    ctx.quadraticCurveTo(tailBaseX - 4, boxY + boxH + (tailTipY - (boxY + boxH)) * 0.55, tailTipX, tailTipY);
    ctx.quadraticCurveTo(tailBaseX + 9, boxY + boxH + (tailTipY - (boxY + boxH)) * 0.45, tailBaseX + 10, boxY + boxH - 1.5);
    ctx.closePath();
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();

    // Crisp comic ink outline
    buildRoundedRectPath(ctx, boxX, boxY, boxW, boxH, radius);
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = Math.max(1.8, fontSize * 0.12);
    ctx.stroke();

    // Re-cover seam between bubble and tail & stroke tail edges
    ctx.beginPath();
    ctx.moveTo(tailBaseX - 8, boxY + boxH - 2);
    ctx.lineTo(tailBaseX + 10, boxY + boxH - 2);
    ctx.strokeStyle = '#FFFDF8';
    ctx.lineWidth = Math.max(3, fontSize * 0.2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(tailBaseX - 8, boxY + boxH - 0.5);
    ctx.quadraticCurveTo(tailBaseX - 4, boxY + boxH + (tailTipY - (boxY + boxH)) * 0.55, tailTipX, tailTipY);
    ctx.quadraticCurveTo(tailBaseX + 9, boxY + boxH + (tailTipY - (boxY + boxH)) * 0.45, tailBaseX + 10, boxY + boxH - 0.5);
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = Math.max(1.8, fontSize * 0.12);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Comic text with active word accent
    visibleLines.forEach((ln, li) => {
      const lw = lineWidths[li];
      let cursorX = boxX + (boxW - lw) * 0.5;
      const lineY = boxY + padY + lineHeight * (li + 0.5);
      ln.forEach((w, wi) => {
        if (wi > 0) cursorX += spaceW;
        const isCurrent = w.index === activeWordIdx;
        ctx.fillStyle = isCurrent ? '#2563EB' : '#1E293B';
        ctx.fillText(w.text, cursorX, lineY);
        cursorX += ctx.measureText(w.text).width;
      });
    });
  }

  ctx.restore();
}
