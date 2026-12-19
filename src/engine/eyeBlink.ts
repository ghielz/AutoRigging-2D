import {
  Bone,
  ComputedBoneWorld,
  EyeBlinkConfig,
  FacialExpression,
  ProcessedImage,
} from '../types/rig';

export function createDefaultEyeBlinkConfig(
  skinColor: [number, number, number] = [242, 205, 182]
): EyeBlinkConfig {
  return {
    enabled: true,
    interval: 3.1,
    doubleBlink: true,
    style: 'auto',
    eyeOffsetY: -0.02,
    eyeSpacing: 0.21,
    eyeScale: 1.0,
    skinColor,
  };
}

/**
 * Samples the character's upper-cheek / nose-bridge / forehead skin color near the eye line
 * so animated eyelids blend seamlessly into the character's face.
 */
export function sampleEyeSkinColor(
  image: ProcessedImage | null,
  headBone: Bone | undefined,
  eyeOffsetY = -0.02,
  eyeSpacing = 0.21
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

  // Sample bridge of nose, just below eyes (upper cheeks), and above brow — avoiding dark irises/eyelashes
  const offsets: [number, number][] = [
    [0, eyeOffsetY],
    [0, eyeOffsetY + 0.08],
    [0, eyeOffsetY - 0.11],
    [-eyeSpacing * 0.55, eyeOffsetY + 0.14],
    [eyeSpacing * 0.55, eyeOffsetY + 0.14],
    [-eyeSpacing * 0.95, eyeOffsetY + 0.16],
    [eyeSpacing * 0.95, eyeOffsetY + 0.16],
    [-eyeSpacing * 0.5, eyeOffsetY - 0.15],
    [eyeSpacing * 0.5, eyeOffsetY - 0.15],
  ];

  const samples: { r: number; g: number; b: number; lum: number }[] = [];
  for (const [ox, oy] of offsets) {
    const px = Math.round(midX + ox * L);
    const py = Math.round(midY + oy * L);
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
    const d = ctx.getImageData(px, py, 1, 1).data;
    if (d[3] < 180) continue;
    const lum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
    // Skip dark irises/outlines and pure-white eye sclera highlights
    if (lum < 110 || lum > 246) continue;
    samples.push({ r: d[0], g: d[1], b: d[2], lum });
  }

  if (samples.length === 0) return fallback;
  samples.sort((a, b) => a.lum - b.lum);
  const pick = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.62))];
  return [pick.r, pick.g, pick.b];
}

function singleBlinkPulse(localT: number): number {
  // Total blink ~0.205s: 65ms fast close, 35ms brief closed hold, 105ms smooth open
  if (localT <= 0 || localT >= 0.205) return 0;
  if (localT < 0.065) {
    const u = localT / 0.065;
    return u * u * (3 - 2 * u);
  }
  if (localT < 0.10) {
    return 1;
  }
  const u = (localT - 0.10) / 0.105;
  return 1 - u * u * (3 - 2 * u);
}

/**
 * Deterministic natural eye-blink closure (0 = fully open, 1 = fully closed) at time t (seconds).
 * Works identically in real-time playback and offline frame-by-frame exports.
 */
export function evaluateBlinkClosure(config: EyeBlinkConfig | undefined, timeSec: number): number {
  if (!config || !config.enabled) return 0;
  const interval = Math.max(1.4, Math.min(7.0, config.interval));
  const t = Math.max(0, timeSec);
  const cycle = Math.floor(t / interval);
  const inCycle = t - cycle * interval;

  // Deterministic organic offset inside each interval so blinks feel natural rather than metronomic
  const jitter = ((cycle * 0.6180339) % 1) * Math.min(0.45, interval * 0.18);
  const startA = Math.min(interval - 0.35, 0.55 + jitter);
  let closure = singleBlinkPulse(inCycle - startA);

  // Occasional natural double-blink every 3rd cycle
  if (config.doubleBlink && cycle % 3 === 1) {
    const startB = startA + 0.27;
    if (startB + 0.21 < interval) {
      closure = Math.max(closure, singleBlinkPulse(inCycle - startB) * 0.96);
    }
  }

  return Math.max(0, Math.min(1, closure));
}

/**
 * Draws natural, head-bone-tracked chibi/anime animated eyelids & curved eyelashes.
 */
export function drawEyeBlink(
  ctx: CanvasRenderingContext2D,
  headBone: ComputedBoneWorld | undefined,
  config: EyeBlinkConfig | undefined,
  closure: number,
  expression: FacialExpression,
  offsetX: number,
  offsetY: number,
  scale: number
): void {
  if (!headBone || !config || !config.enabled || closure <= 0.015) return;

  const midImgX = (headBone.head.x + headBone.tail.x) * 0.5;
  const midImgY = (headBone.head.y + headBone.tail.y) * 0.5;
  const sx = midImgX * scale + offsetX;
  const sy = midImgY * scale + offsetY;
  const L = Math.max(24, headBone.length * scale);
  const rot = headBone.worldAngle + Math.PI * 0.5;
  const es = Math.max(0.55, Math.min(1.65, config.eyeScale));
  const spacing = config.eyeSpacing * L;
  const eyeY = config.eyeOffsetY * L;

  const rx = L * 0.125 * es;
  const ry = L * 0.115 * es;
  const [r, g, b] = config.skinColor;
  const c = Math.max(0, Math.min(1, closure));

  const useHappyArc =
    config.style === 'happy' || (config.style === 'auto' && expression === 'happy');
  const isAngry = config.style === 'auto' && expression === 'angry';
  const isSad = config.style === 'auto' && expression === 'sad';

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rot);

  for (const side of [-1, 1] as const) {
    const ex = side * spacing;

    ctx.save();
    ctx.translate(ex, eyeY);

    // 1. Soft skin-toned eyelid curtain sweeping down from upper brow to cover iris/sclera
    const lidClip = new Path2D();
    lidClip.ellipse(0, 0, rx * 1.18, ry * 1.24, 0, 0, Math.PI * 2);

    ctx.save();
    ctx.clip(lidClip);

    // Curtain descends from -ry*1.25 down to +ry*1.25 proportional to closure
    const sweepTop = -ry * 1.3;
    const sweepBottom = -ry * 1.15 + ry * 2.45 * c;
    const lidH = Math.max(1, sweepBottom - sweepTop);

    // Soft vertical gradient so the lower eyelid margin blends naturally over the eye
    const grad = ctx.createLinearGradient(0, sweepTop, 0, sweepBottom + ry * 0.16);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.96)`);
    grad.addColorStop(0.84, `rgba(${r}, ${g}, ${b}, 0.99)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(-rx * 1.35, sweepTop, rx * 2.7, lidH + ry * 0.18);

    // Subtle upper eyelid crease shadow during mid-to-full blink
    if (c > 0.35) {
      ctx.strokeStyle = `rgba(${Math.max(0, r - 48)}, ${Math.max(0, g - 56)}, ${Math.max(0, b - 54)}, ${(c - 0.35) * 0.45})`;
      ctx.lineWidth = Math.max(1, L * 0.011 * es);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-rx * 0.72, sweepBottom - ry * 0.45);
      ctx.quadraticCurveTo(0, sweepBottom - ry * 0.65, rx * 0.72, sweepBottom - ry * 0.45);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Crisp anime/chibi eyelash line sliding with the eyelid
    const lashY = -ry * 0.85 + ry * 1.28 * c;
    const lashAlpha = Math.min(1, 0.25 + c * 0.85);
    const lashW = Math.max(1.8, L * 0.022 * es);

    ctx.strokeStyle = `rgba(48, 28, 28, ${lashAlpha.toFixed(3)})`;
    ctx.lineWidth = lashW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const w = rx * 0.96;
    ctx.beginPath();
    if (useHappyArc && c > 0.45) {
      // Smiling "^ ^" arched closed eye
      const arch = ry * 0.58 * ((c - 0.45) / 0.55);
      ctx.moveTo(-w, lashY + ry * 0.12);
      ctx.quadraticCurveTo(0, lashY - arch, w, lashY + ry * 0.12);
    } else if (isAngry) {
      // Slight inward downward slant for fierce blink
      const innerY = lashY + ry * 0.18 * c;
      const outerY = lashY - ry * 0.16 * c;
      const leftY = side === -1 ? outerY : innerY;
      const rightY = side === -1 ? innerY : outerY;
      ctx.moveTo(-w, leftY);
      ctx.quadraticCurveTo(0, lashY + ry * 0.22 * c, w, rightY);
    } else if (isSad) {
      const innerY = lashY - ry * 0.12 * c;
      const outerY = lashY + ry * 0.20 * c;
      const leftY = side === -1 ? outerY : innerY;
      const rightY = side === -1 ? innerY : outerY;
      ctx.moveTo(-w, leftY);
      ctx.quadraticCurveTo(0, lashY + ry * 0.14 * c, w, rightY);
    } else {
      // Natural gentle downward lash curve
      const dip = ry * (0.34 * c - 0.12 * (1 - c));
      ctx.moveTo(-w, lashY);
      ctx.quadraticCurveTo(0, lashY + dip, w, lashY);
    }
    ctx.stroke();

    // Small outer eyelash flick for extra chibi polish
    if (c > 0.3) {
      ctx.lineWidth = Math.max(1.2, lashW * 0.62);
      ctx.beginPath();
      const outerX = side * w;
      ctx.moveTo(outerX, lashY + (useHappyArc ? ry * 0.08 : 0));
      ctx.lineTo(outerX + side * rx * 0.18, lashY - ry * 0.14);
      ctx.stroke();
    }

    ctx.restore();
  }

  ctx.restore();
}
