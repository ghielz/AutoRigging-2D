import {
  Bone,
  ComputedBoneWorld,
  FacialExpression,
  LipSyncConfig,
  ProcessedImage,
  Viseme,
  VisemeKey,
} from '../types/rig';

export const VISEME_LABELS: Record<Viseme, string> = {
  closed: 'Tutup',
  A: 'A (Terbuka)',
  I: 'I (Senyum)',
  U: 'U (Bulat Kecil)',
  E: 'E (Sedang)',
  O: 'O (Bulat)',
};

export const DEFAULT_LIPSYNC_TEXT = 'Halo semuanya! Selamat datang di studio animasi ini!';

export function createDefaultLipSyncConfig(
  skinColor: [number, number, number] = [242, 205, 182],
  duration = 2.0
): LipSyncConfig {
  return {
    enabled: false,
    source: 'text',
    scriptText: DEFAULT_LIPSYNC_TEXT,
    speechRate: 1.0,
    mouthOffsetX: 0,
    mouthOffsetY: 0.30,
    mouthScale: 1.0,
    coverOriginalMouth: true,
    skinColor,
    audioFileName: null,
    visemes: buildVisemesFromIndonesianText(DEFAULT_LIPSYNC_TEXT, duration, 1.0),
  };
}

/**
 * Samples the character's facial skin color right around the mouth area from the processed PNG
 * so the animated mouth can cleanly cover a static painted mouth without harsh edges.
 */
export function sampleMouthSkinColor(
  image: ProcessedImage | null,
  headBone: Bone | undefined,
  mouthOffsetX = 0,
  mouthOffsetY = 0.30
): [number, number, number] {
  const fallback: [number, number, number] = [242, 205, 182];
  if (!image || !headBone) return fallback;

  const ctx = image.processedCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return fallback;

  const dx = headBone.tail.x - headBone.head.x;
  const dy = headBone.tail.y - headBone.head.y;
  const L = Math.max(30, Math.hypot(dx, dy));
  const midX = (headBone.head.x + headBone.tail.x) * 0.5;
  const midY = (headBone.head.y + headBone.tail.y) * 0.5;
  const cx = midX + mouthOffsetX * L;
  const cy = midY + mouthOffsetY * L;

  // Sample a ring slightly outside the mouth center (cheeks / chin / upper lip) to avoid dark mouth interior
  const sampleOffsets: [number, number][] = [
    [-0.12, -0.05],
    [0.12, -0.05],
    [-0.14, 0.02],
    [0.14, 0.02],
    [0, -0.075],
    [0, 0.085],
    [-0.08, 0.07],
    [0.08, 0.07],
  ];

  const samples: { r: number; g: number; b: number; lum: number }[] = [];
  for (const [ox, oy] of sampleOffsets) {
    const px = Math.round(cx + ox * L);
    const py = Math.round(cy + oy * L);
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
    const d = ctx.getImageData(px, py, 1, 1).data;
    if (d[3] < 180) continue;
    const lum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
    // Skip very dark pixels (outlines, mouth cavity, dark eyes)
    if (lum < 95) continue;
    samples.push({ r: d[0], g: d[1], b: d[2], lum });
  }

  if (samples.length === 0) return fallback;

  // Pick upper-median luminance sample (clean lit cheek/chin skin tone)
  samples.sort((a, b) => a.lum - b.lum);
  const pick = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.65))];
  return [pick.r, pick.g, pick.b];
}

/**
 * Maps Indonesian text into a timed sequence of mouth visemes (A, I, U, E, O, closed)
 * that loops smoothly across the clip duration.
 */
export function buildVisemesFromIndonesianText(
  rawText: string,
  duration: number,
  speechRate = 1.0
): VisemeKey[] {
  const text = rawText.trim().toLowerCase();
  if (!text) {
    return [{ time: 0, viseme: 'closed', openness: 0 }];
  }

  const tokens: { viseme: Viseme; openness: number; weight: number }[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] ?? '';

    if (ch === 'a') {
      tokens.push({ viseme: 'A', openness: 0.92, weight: 1.25 });
    } else if (ch === 'i' || ch === 'y') {
      tokens.push({ viseme: 'I', openness: 0.62, weight: 1.0 });
    } else if (ch === 'u' || ch === 'w') {
      tokens.push({ viseme: 'U', openness: 0.65, weight: 1.05 });
    } else if (ch === 'e') {
      tokens.push({ viseme: 'E', openness: 0.72, weight: 1.05 });
    } else if (ch === 'o') {
      tokens.push({ viseme: 'O', openness: 0.88, weight: 1.2 });
    } else if (ch === 'p' || ch === 'b' || ch === 'm') {
      // Bilabial consonants close lips briefly before the following vowel
      tokens.push({ viseme: 'closed', openness: 0.04, weight: 0.55 });
    } else if (ch === 'f' || ch === 'v') {
      tokens.push({ viseme: 'I', openness: 0.25, weight: 0.5 });
    } else if (ch === ' ' || ch === '-') {
      // Short breath / lip transition between words
      if (tokens.length > 0 && tokens[tokens.length - 1].viseme !== 'closed') {
        tokens.push({ viseme: 'closed', openness: 0.08, weight: 0.6 });
      }
    } else if (ch === ',' || ch === ';' || ch === ':') {
      tokens.push({ viseme: 'closed', openness: 0, weight: 1.35 });
    } else if (ch === '.' || ch === '!' || ch === '?') {
      tokens.push({ viseme: 'closed', openness: 0, weight: 1.8 });
    } else if (/[a-z]/.test(ch)) {
      // Other consonants: insert a quick subtle semi-closure between consecutive vowels/syllables
      if (
        tokens.length > 0 &&
        tokens[tokens.length - 1].viseme !== 'closed' &&
        'aiueo'.includes(next)
      ) {
        tokens.push({ viseme: 'E', openness: 0.28, weight: 0.42 });
      }
    }
  }

  if (tokens.length === 0) {
    return [{ time: 0, viseme: 'closed', openness: 0 }];
  }

  // Ensure clean closed mouth at the end of the phrase
  if (tokens[tokens.length - 1].viseme !== 'closed') {
    tokens.push({ viseme: 'closed', openness: 0, weight: 0.9 });
  }

  const rate = Math.max(0.5, Math.min(2.0, speechRate));
  const totalWeight = tokens.reduce((acc, t) => acc + t.weight, 0);
  // Fit phrase naturally inside clip duration (faster speech finishes slightly earlier or loops cleanly)
  const effectiveSpan = Math.max(0.35, Math.min(duration, (totalWeight * 0.105) / rate));
  const scaleToFit = duration / Math.max(0.35, effectiveSpan);
  const useDuration = scaleToFit < 1 ? duration : Math.min(duration, effectiveSpan);

  const out: VisemeKey[] = [];
  let accW = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = (accW / totalWeight) * useDuration;
    out.push({
      time: Number(t.toFixed(3)),
      viseme: tokens[i].viseme,
      openness: tokens[i].openness,
    });
    accW += tokens[i].weight;
  }

  // Close mouth for any trailing silence at end of clip
  if (useDuration < duration - 0.05) {
    out.push({
      time: Number(useDuration.toFixed(3)),
      viseme: 'closed',
      openness: 0,
    });
  }

  return out;
}

/**
 * Extracts timed mouth visemes from a decoded Web Audio API AudioBuffer
 * using RMS amplitude + Zero-Crossing Rate (ZCR) spectral estimation at 24 slices/sec.
 */
export function extractVisemesFromAudioBuffer(buffer: AudioBuffer): VisemeKey[] {
  const channel = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const sliceFps = 24;
  const hop = Math.max(256, Math.floor(sampleRate / sliceFps));
  const totalSlices = Math.max(1, Math.floor(channel.length / hop));

  // Find peak RMS for adaptive normalization so quiet or loud voice clips both animate crisply
  let peakRms = 0.02;
  const sliceStats: { rms: number; zcr: number }[] = [];

  for (let s = 0; s < totalSlices; s++) {
    const start = s * hop;
    const end = Math.min(channel.length, start + hop);
    let sqSum = 0;
    let crossings = 0;
    let prev = channel[start] ?? 0;

    for (let i = start; i < end; i++) {
      const sample = channel[i];
      sqSum += sample * sample;
      if ((sample >= 0 && prev < 0) || (sample < 0 && prev >= 0)) {
        crossings++;
      }
      prev = sample;
    }

    const len = Math.max(1, end - start);
    const rms = Math.sqrt(sqSum / len);
    const zcr = crossings / len;
    if (rms > peakRms) peakRms = rms;
    sliceStats.push({ rms, zcr });
  }

  const out: VisemeKey[] = [];
  for (let s = 0; s < sliceStats.length; s++) {
    const { rms, zcr } = sliceStats[s];
    const level = Math.min(1, rms / Math.max(0.02, peakRms * 0.72));
    const time = Number((s / sliceFps).toFixed(3));

    if (level < 0.11) {
      out.push({ time, viseme: 'closed', openness: 0 });
    } else if (zcr > 0.145) {
      // High-frequency fricatives / "i" / "s"
      out.push({ time, viseme: 'I', openness: Math.min(0.8, 0.35 + level * 0.45) });
    } else if (zcr > 0.095) {
      out.push({ time, viseme: 'E', openness: Math.min(0.88, 0.35 + level * 0.55) });
    } else if (level > 0.62) {
      // Strong open vowel "A"
      out.push({ time, viseme: 'A', openness: Math.min(1, 0.55 + level * 0.45) });
    } else if (zcr < 0.052) {
      // Low resonant vowel "U" / "O"
      out.push({ time, viseme: level > 0.36 ? 'O' : 'U', openness: Math.min(0.9, 0.42 + level * 0.5) });
    } else {
      out.push({ time, viseme: 'O', openness: Math.min(0.85, 0.38 + level * 0.48) });
    }
  }

  return out;
}

/**
 * Classifies live microphone audio frames into a real-time viseme & openness value.
 */
export function analyzeMicAudioFrame(
  timeDomain: Uint8Array,
  freqData: Uint8Array
): { viseme: Viseme; openness: number } {
  let sqSum = 0;
  let crossings = 0;
  let prev = (timeDomain[0] - 128) / 128;

  for (let i = 0; i < timeDomain.length; i++) {
    const v = (timeDomain[i] - 128) / 128;
    sqSum += v * v;
    if ((v >= 0 && prev < 0) || (v < 0 && prev >= 0)) crossings++;
    prev = v;
  }

  const rms = Math.sqrt(sqSum / Math.max(1, timeDomain.length));
  const zcr = crossings / Math.max(1, timeDomain.length);
  const level = Math.min(1, rms * 5.2);

  if (level < 0.10) {
    return { viseme: 'closed', openness: 0 };
  }

  // Compare low-band vs mid-high band energy for sharper vowel discrimination
  let lowE = 0;
  let highE = 0;
  const midSplit = Math.min(freqData.length, 24);
  for (let i = 1; i < midSplit; i++) lowE += freqData[i];
  for (let i = midSplit; i < Math.min(freqData.length, 96); i++) highE += freqData[i];

  const brightness = highE / Math.max(1, lowE + highE);

  if (brightness > 0.48 || zcr > 0.14) {
    return { viseme: 'I', openness: Math.min(0.82, 0.35 + level * 0.5) };
  }
  if (level > 0.62) {
    return { viseme: 'A', openness: Math.min(1, 0.55 + level * 0.45) };
  }
  if (brightness < 0.24) {
    return { viseme: level > 0.38 ? 'O' : 'U', openness: Math.min(0.88, 0.42 + level * 0.48) };
  }
  return { viseme: 'E', openness: Math.min(0.85, 0.4 + level * 0.45) };
}

/**
 * Evaluates the active viseme and smooth openness at playback time t.
 */
export function evaluateVisemeAtTime(
  lipSync: LipSyncConfig | undefined,
  time: number,
  clipDuration: number
): { viseme: Viseme; openness: number } {
  if (!lipSync || !lipSync.enabled || lipSync.visemes.length === 0) {
    return { viseme: 'closed', openness: 0 };
  }

  const keys = lipSync.visemes;
  const span = Math.max(0.1, clipDuration);
  const t = ((time % span) + span) % span;

  if (t <= keys[0].time) {
    return { viseme: keys[0].viseme, openness: keys[0].openness };
  }

  let idx = 0;
  for (let i = 0; i < keys.length - 1; i++) {
    if (t >= keys[i].time && t < keys[i + 1].time) {
      idx = i;
      break;
    }
    if (i === keys.length - 2) {
      idx = keys.length - 1;
    }
  }

  const curr = keys[idx];
  const next = keys[idx + 1];
  if (!next) {
    return { viseme: curr.viseme, openness: curr.openness };
  }

  const seg = Math.max(0.01, next.time - curr.time);
  const f = Math.max(0, Math.min(1, (t - curr.time) / seg));
  // Smooth openness interpolation between adjacent visemes for natural lip elasticity
  const openness = curr.openness + (next.openness - curr.openness) * (f * f * (3 - 2 * f));

  return {
    viseme: f > 0.85 ? next.viseme : curr.viseme,
    openness,
  };
}

/**
 * Draws an animated, head-bone-tracked chibi/anime mouth with automatic skin-matched base patch
 * and expressive viseme shapes (closed, A, I, U, E, O).
 */
export function drawLipSyncMouth(
  ctx: CanvasRenderingContext2D,
  headBone: ComputedBoneWorld | undefined,
  lipSync: LipSyncConfig | undefined,
  viseme: Viseme,
  openness: number,
  expression: FacialExpression,
  offsetX: number,
  offsetY: number,
  scale: number
): void {
  if (!headBone || !lipSync || !lipSync.enabled) return;

  const midImgX = (headBone.head.x + headBone.tail.x) * 0.5;
  const midImgY = (headBone.head.y + headBone.tail.y) * 0.5;
  const sx = midImgX * scale + offsetX;
  const sy = midImgY * scale + offsetY;
  const L = Math.max(24, headBone.length * scale);
  const rot = headBone.worldAngle + Math.PI * 0.5;
  const ms = Math.max(0.45, Math.min(2.0, lipSync.mouthScale));

  const mx = lipSync.mouthOffsetX * L;
  const my = lipSync.mouthOffsetY * L;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rot);
  ctx.translate(mx, my);

  // 1. Soft radially-feathered skin patch to cleanly hide the static PNG mouth underneath
  if (lipSync.coverOriginalMouth) {
    const [r, g, b] = lipSync.skinColor;
    const patchRx = L * 0.145 * ms;
    const patchRy = L * 0.095 * ms;
    ctx.save();
    ctx.scale(patchRx, patchRy);
    const grad = ctx.createRadialGradient(0, 0, 0.32, 0, 0, 1.0);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.98)`);
    grad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, 0.92)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Render expressive chibi viseme shape using Path2D so inner tongue/teeth never overwrite the mouth outline path
  const op = Math.max(0, Math.min(1, openness));
  const outlineCol = '#4A2525';
  const cavityCol = '#6B212A';
  const tongueCol = '#EA7B8B';
  const teethCol = '#FFFDF9';
  const lineW = Math.max(1.2, L * 0.013 * ms);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (viseme === 'closed' || op < 0.08) {
    const w = L * 0.072 * ms;
    const curve =
      expression === 'sad' || expression === 'angry'
        ? -L * 0.016 * ms
        : L * 0.024 * ms;
    ctx.strokeStyle = outlineCol;
    ctx.lineWidth = lineW * 1.15;
    ctx.beginPath();
    ctx.moveTo(-w, 0);
    ctx.quadraticCurveTo(0, curve, w, 0);
    ctx.stroke();
  } else if (viseme === 'A') {
    const w = L * (0.082 + 0.018 * op) * ms;
    const h = L * (0.048 + 0.042 * op) * ms;
    const mouthPath = new Path2D();
    mouthPath.moveTo(-w, -h * 0.35);
    mouthPath.quadraticCurveTo(0, -h * 0.52, w, -h * 0.35);
    mouthPath.quadraticCurveTo(w * 0.85, h * 0.95, 0, h * 0.95);
    mouthPath.quadraticCurveTo(-w * 0.85, h * 0.95, -w, -h * 0.35);
    mouthPath.closePath();

    ctx.save();
    ctx.fillStyle = cavityCol;
    ctx.fill(mouthPath);
    ctx.clip(mouthPath);

    // Soft pink tongue at bottom
    ctx.fillStyle = tongueCol;
    ctx.beginPath();
    ctx.ellipse(0, h * 0.82, w * 0.72, h * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();

    // Clean upper teeth strip
    ctx.fillStyle = teethCol;
    ctx.fillRect(-w, -h * 0.55, w * 2, h * 0.40);
    ctx.restore();

    ctx.strokeStyle = outlineCol;
    ctx.lineWidth = lineW;
    ctx.stroke(mouthPath);
  } else if (viseme === 'I') {
    const w = L * (0.095 + 0.015 * op) * ms;
    const h = L * (0.025 + 0.026 * op) * ms;
    const mouthPath = new Path2D();
    mouthPath.moveTo(-w, -h * 0.25);
    mouthPath.quadraticCurveTo(0, -h * 0.45, w, -h * 0.25);
    mouthPath.quadraticCurveTo(w * 0.68, h * 0.92, 0, h * 0.92);
    mouthPath.quadraticCurveTo(-w * 0.68, h * 0.92, -w, -h * 0.25);
    mouthPath.closePath();

    ctx.save();
    ctx.fillStyle = teethCol;
    ctx.fill(mouthPath);
    ctx.clip(mouthPath);
    ctx.fillStyle = cavityCol;
    ctx.fillRect(-w, h * 0.38, w * 2, h);
    ctx.restore();

    ctx.strokeStyle = outlineCol;
    ctx.lineWidth = lineW;
    ctx.stroke(mouthPath);
  } else if (viseme === 'E') {
    const w = L * (0.088 + 0.014 * op) * ms;
    const h = L * (0.036 + 0.030 * op) * ms;
    const mouthPath = new Path2D();
    mouthPath.moveTo(-w, -h * 0.3);
    mouthPath.quadraticCurveTo(0, -h * 0.48, w, -h * 0.3);
    mouthPath.quadraticCurveTo(w * 0.78, h * 0.88, 0, h * 0.88);
    mouthPath.quadraticCurveTo(-w * 0.78, h * 0.88, -w, -h * 0.3);
    mouthPath.closePath();

    ctx.save();
    ctx.fillStyle = cavityCol;
    ctx.fill(mouthPath);
    ctx.clip(mouthPath);
    ctx.fillStyle = tongueCol;
    ctx.beginPath();
    ctx.ellipse(0, h * 0.78, w * 0.66, h * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = teethCol;
    ctx.fillRect(-w, -h * 0.52, w * 2, h * 0.42);
    ctx.restore();

    ctx.strokeStyle = outlineCol;
    ctx.lineWidth = lineW;
    ctx.stroke(mouthPath);
  } else if (viseme === 'O') {
    const rx = L * (0.044 + 0.018 * op) * ms;
    const ry = L * (0.052 + 0.026 * op) * ms;
    const mouthPath = new Path2D();
    mouthPath.ellipse(0, ry * 0.08, rx, ry, 0, 0, Math.PI * 2);

    ctx.save();
    ctx.fillStyle = cavityCol;
    ctx.fill(mouthPath);
    ctx.clip(mouthPath);
    ctx.fillStyle = tongueCol;
    ctx.beginPath();
    ctx.ellipse(0, ry * 0.82, rx * 0.76, ry * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = outlineCol;
    ctx.lineWidth = lineW;
    ctx.stroke(mouthPath);
  } else if (viseme === 'U') {
    const rx = L * (0.032 + 0.012 * op) * ms;
    const ry = L * (0.032 + 0.014 * op) * ms;
    const mouthPath = new Path2D();
    mouthPath.ellipse(0, ry * 0.06, rx, ry, 0, 0, Math.PI * 2);

    ctx.fillStyle = cavityCol;
    ctx.fill(mouthPath);
    ctx.strokeStyle = outlineCol;
    ctx.lineWidth = lineW;
    ctx.stroke(mouthPath);
  }

  ctx.restore();
}
