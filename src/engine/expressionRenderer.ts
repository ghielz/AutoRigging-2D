import { ComputedBoneWorld, FacialExpression } from '../types/rig';

export const EXPRESSION_LABELS: Record<FacialExpression, string> = {
  neutral: 'Netral (Asli)',
  happy: 'Gembira',
  angry: 'Marah',
  sad: 'Sedih',
  surprised: 'Kaget',
  focused: 'Fokus',
};

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const angle = (i * Math.PI) / 4;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Draws head-tracked anime/chibi facial emotion accents synchronized with the head bone transform.
 * Used identically in the live 60 FPS viewport AND inside all exported GIF/Video/PNG/HTML frames.
 */
export function drawFacialExpression(
  ctx: CanvasRenderingContext2D,
  headBone: ComputedBoneWorld | undefined,
  expression: FacialExpression,
  phase: number,
  offsetX: number,
  offsetY: number,
  scale: number
): void {
  if (!headBone || expression === 'neutral') return;

  const midImgX = (headBone.head.x + headBone.tail.x) * 0.5;
  const midImgY = (headBone.head.y + headBone.tail.y) * 0.5;
  const sx = midImgX * scale + offsetX;
  const sy = midImgY * scale + offsetY;
  const L = Math.max(24, headBone.length * scale);
  // Rest head points straight up (-PI/2), so adding +PI/2 gives local tilt angle (0 at rest)
  const rot = headBone.worldAngle + Math.PI * 0.5;
  const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rot);

  if (expression === 'happy') {
    // Soft rosy cheeks positioned cleanly beneath the eyes
    const blushR = L * 0.105;
    ctx.fillStyle = 'rgba(251, 113, 133, 0.26)';
    ctx.beginPath();
    ctx.ellipse(-L * 0.25, L * 0.22, blushR * 1.1, blushR * 0.58, 0, 0, Math.PI * 2);
    ctx.ellipse(L * 0.25, L * 0.22, blushR * 1.1, blushR * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();

    // Twinkling eye/temple stars
    const starScale = 0.8 + 0.35 * pulse;
    ctx.fillStyle = '#FEF08A';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.lineWidth = Math.max(1, L * 0.015);

    drawFourPointStar(ctx, -L * 0.45, -L * 0.18, L * 0.11 * starScale, L * 0.032 * starScale);
    ctx.fill();
    ctx.stroke();

    const starScale2 = 0.8 + 0.35 * (1 - pulse);
    drawFourPointStar(ctx, L * 0.46, -L * 0.24, L * 0.125 * starScale2, L * 0.035 * starScale2);
    ctx.fill();
    ctx.stroke();

    // Small joyful sparkle dot
    drawFourPointStar(ctx, L * 0.36, -L * 0.42, L * 0.065 * starScale, L * 0.02 * starScale);
    ctx.fill();
  } else if (expression === 'angry') {
    // Angled furrowed eyebrows
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = Math.max(2.2, L * 0.042);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-L * 0.30, -L * 0.16);
    ctx.lineTo(-L * 0.07, -L * 0.07);
    ctx.moveTo(L * 0.30, -L * 0.16);
    ctx.lineTo(L * 0.07, -L * 0.07);
    ctx.stroke();

    // Classic anime pulsing anger cross mark at upper-right temple
    const ax = L * 0.38;
    const ay = -L * 0.34;
    const s = L * (0.09 + 0.02 * pulse);
    const drawVein = (stroke: string, width: number) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      // 4 curved inward corners
      ctx.moveTo(ax - s, ay - s * 0.22);
      ctx.quadraticCurveTo(ax - s * 0.22, ay - s * 0.22, ax - s * 0.22, ay - s);
      ctx.moveTo(ax + s, ay - s * 0.22);
      ctx.quadraticCurveTo(ax + s * 0.22, ay - s * 0.22, ax + s * 0.22, ay - s);
      ctx.moveTo(ax - s, ay + s * 0.22);
      ctx.quadraticCurveTo(ax - s * 0.22, ay + s * 0.22, ax - s * 0.22, ay + s);
      ctx.moveTo(ax + s, ay + s * 0.22);
      ctx.quadraticCurveTo(ax + s * 0.22, ay + s * 0.22, ax + s * 0.22, ay + s);
      ctx.stroke();
    };
    drawVein('rgba(255, 255, 255, 0.92)', Math.max(3.5, L * 0.055));
    drawVein('#EF4444', Math.max(2, L * 0.032));
  } else if (expression === 'sad') {
    // Soft worried/sad tilted brows
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(2, L * 0.034);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-L * 0.30, -L * 0.09);
    ctx.lineTo(-L * 0.09, -L * 0.16);
    ctx.moveTo(L * 0.30, -L * 0.09);
    ctx.lineTo(L * 0.09, -L * 0.16);
    ctx.stroke();

    // Animated glistening teardrop sliding down below eye
    const dropY = L * (0.14 + 0.12 * ((phase * 1.5) % 1));
    const tx = L * 0.25;
    const tr = L * 0.055;
    ctx.beginPath();
    ctx.moveTo(tx, dropY - tr * 1.45);
    ctx.quadraticCurveTo(tx + tr, dropY, tx, dropY + tr);
    ctx.quadraticCurveTo(tx - tr, dropY, tx, dropY - tr * 1.45);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.9)';
    ctx.lineWidth = Math.max(1, L * 0.014);
    ctx.stroke();

    // Subtle gloom vertical lines on upper-left temple
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.55)';
    ctx.lineWidth = Math.max(1.5, L * 0.022);
    for (let i = 0; i < 3; i++) {
      const gx = -L * (0.34 + i * 0.065);
      ctx.beginPath();
      ctx.moveTo(gx, -L * 0.42);
      ctx.lineTo(gx, -L * (0.24 - i * 0.03));
      ctx.stroke();
    }
  } else if (expression === 'surprised') {
    // Expressive "O" mouth highlight aligned on lower chibi face
    const mouthR = L * (0.056 + 0.012 * pulse);
    ctx.beginPath();
    ctx.ellipse(0, L * 0.30, mouthR * 0.82, mouthR * 1.05, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(127, 29, 29, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = Math.max(1.2, L * 0.016);
    ctx.stroke();

    // Radial shock lines around top sides of head
    const burst = 0.88 + 0.22 * pulse;
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = Math.max(2, L * 0.034);
    ctx.lineCap = 'round';
    const rays = [
      [-0.46, -0.34, -0.60, -0.46],
      [-0.50, -0.18, -0.66, -0.22],
      [0.46, -0.34, 0.60, -0.46],
      [0.50, -0.18, 0.66, -0.22],
    ];
    for (const [x1, y1, x2, y2] of rays) {
      ctx.beginPath();
      ctx.moveTo(x1 * L, y1 * L);
      ctx.lineTo(x2 * L * burst, y2 * L * burst);
      ctx.stroke();
    }
  } else if (expression === 'focused') {
    // Subtle determined brow accent + action glint
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
    ctx.lineWidth = Math.max(1.5, L * 0.025);
    ctx.lineCap = 'round';
    const gx = L * 0.42;
    const gy = -L * 0.22;
    const s = L * (0.07 + 0.02 * pulse);
    ctx.beginPath();
    ctx.moveTo(gx - s, gy);
    ctx.lineTo(gx + s, gy);
    ctx.moveTo(gx, gy - s);
    ctx.lineTo(gx, gy + s);
    ctx.stroke();
  }

  ctx.restore();
}
