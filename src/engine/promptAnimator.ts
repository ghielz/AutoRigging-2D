import {
  AnimationClip,
  Bone,
  EasingType,
  FacialExpression,
  Keyframe,
  PoseState,
} from '../types/rig';
import { clonePose, createEmptyPose } from './skeleton';

export interface PromptQuickExample {
  label: string;
  prompt: string;
}

export const QUICK_PROMPT_EXAMPLES: PromptQuickExample[] = [
  { label: 'Berjalan', prompt: 'berjalan santai' },
  { label: 'Gembira', prompt: 'gembira melompat sambil melambai' },
  { label: 'Melambai', prompt: 'melambai ramah semangat' },
  { label: 'Marah', prompt: 'marah menghentak meja' },
  { label: 'Kaget', prompt: 'kaget mundur' },
  { label: 'Joget', prompt: 'joget lucu' },
  { label: 'Stempel', prompt: 'mengetuk stempel cepat' },
];

export interface GeneratedAnimationResult {
  clip: AnimationClip;
  summary: string;
  source: 'offline' | 'gemini';
}

// Strict safe anatomical limits for chibi 2D mesh integrity (in radians)
const BONE_ROT_LIMITS: Record<string, [number, number]> = {
  hip: [-0.22, 0.22],
  torso: [-0.32, 0.32],
  head: [-0.45, 0.45],
  arm_l_upper: [-1.25, 1.05],
  arm_l_lower: [-1.2, 1.25],
  arm_r_upper: [-1.05, 1.25],
  arm_r_lower: [-1.25, 1.2],
  leg_l_upper: [-0.55, 0.55],
  leg_l_lower: [-0.75, 0.75],
  leg_r_upper: [-0.55, 0.55],
  leg_r_lower: [-0.75, 0.75],
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Enforces safe chibi anatomical rotation & root offset bounds so no pose twists 360° or tears the mesh.
 */
export function clampPoseToChibiAnatomy(
  pose: PoseState,
  bones: Bone[],
  charHeight: number
): PoseState {
  const H = Math.max(100, charHeight);
  const clamped: PoseState = {
    rootOffset: {
      x: clamp(pose.rootOffset.x, -H * 0.18, H * 0.18),
      y: clamp(pose.rootOffset.y, -H * 0.2, H * 0.12),
    },
    rotations: {},
  };

  for (const bone of bones) {
    const raw = pose.rotations[bone.id] ?? 0;
    const limits = BONE_ROT_LIMITS[bone.id] ?? [-0.75, 0.75];
    clamped.rotations[bone.id] = clamp(raw, limits[0], limits[1]);
  }
  return clamped;
}

interface ParsedIntent {
  lowerAction: 'walk' | 'jump' | 'backstep' | 'dance' | 'stomp' | 'bow' | 'idle';
  upperAction: 'wave' | 'cheer' | 'slam' | 'stamp' | 'shock' | 'droop' | 'dance_arms' | 'relax';
  expression: FacialExpression;
  tempoMultiplier: number; // 0.7 slow | 1.0 normal | 1.35 fast
  intensity: number; // 0.85 soft | 1.0 normal | 1.18 energetic
  detectedTags: string[];
}

function parseIndonesianPrompt(rawPrompt: string): ParsedIntent {
  const p = rawPrompt.toLowerCase();
  const has = (...words: string[]) => words.some((w) => p.includes(w));

  // Tempo & intensity modifiers
  let tempoMultiplier = 1.0;
  let intensity = 1.0;
  if (has('pelan', 'santai', 'lambat', 'lembut', 'tenang', 'slow', 'lesu', 'sedih')) {
    tempoMultiplier = 0.7;
    intensity = 0.86;
  }
  if (has('cepat', 'heboh', 'semangat', 'enerjik', 'lincah', 'keras', 'kuat', 'ngamuk', 'fast')) {
    tempoMultiplier = 1.35;
    intensity = 1.18;
  }

  // Facial emotion detection
  let expression: FacialExpression = 'neutral';
  if (has('marah', 'kesal', 'geram', 'ngamuk', 'emosi', 'bentak', 'angry')) {
    expression = 'angry';
  } else if (has('kaget', 'terkejut', 'syok', 'heran', 'aget', 'shock', 'surprised')) {
    expression = 'surprised';
  } else if (has('sedih', 'murung', 'lesu', 'menangis', 'nangis', 'kecewa', 'galau', 'sad')) {
    expression = 'sad';
  } else if (
    has('gembira', 'senang', 'ceria', 'bahagia', 'lucu', 'joget', 'hore', 'lambai', 'sapa', 'happy')
  ) {
    expression = 'happy';
  } else if (has('stempel', 'cap', 'ketuk', 'kerja', 'serius', 'fokus')) {
    expression = 'focused';
  }

  // Lower-body / root action
  let lowerAction: ParsedIntent['lowerAction'] = 'idle';
  if (has('lompat', 'melompat', 'loncat', 'meloncat', 'jump')) {
    lowerAction = 'jump';
  } else if (has('jalan', 'berjalan', 'melangkah', 'lari', 'walk', 'run')) {
    lowerAction = 'walk';
  } else if (has('mundur', 'kaget', 'terkejut', 'syok', 'jauh', 'back')) {
    lowerAction = 'backstep';
  } else if (has('joget', 'menari', 'tari', 'goyang', 'dance', 'lucu')) {
    lowerAction = 'dance';
  } else if (has('hentak', 'menghentak', 'meja', 'marah', 'kesal', 'pukul', 'stempel', 'cap')) {
    lowerAction = 'stomp';
  } else if (has('nunduk', 'menunduk', 'sedih', 'lesu', 'bungkuk', 'hormati', 'bow')) {
    lowerAction = 'bow';
  }

  // Upper-body / arm action (can freely combine with lowerAction!)
  let upperAction: ParsedIntent['upperAction'] = 'relax';
  if (has('lambai', 'melambai', 'dadah', 'sapa', 'halo', 'wave')) {
    upperAction = 'wave';
  } else if (has('stempel', 'cap', 'ketuk', 'tekan', 'dokumen', 'stamp')) {
    upperAction = 'stamp';
  } else if (has('meja', 'hentak', 'menghentak', 'marah', 'kesal', 'pukul', 'tinju', 'slam')) {
    upperAction = 'slam';
  } else if (has('kaget', 'terkejut', 'syok', 'shock')) {
    upperAction = 'shock';
  } else if (has('sedih', 'menunduk', 'nunduk', 'lesu', 'murung', 'sad')) {
    upperAction = 'droop';
  } else if (has('joget', 'menari', 'goyang', 'dance', 'lucu')) {
    upperAction = 'dance_arms';
  } else if (has('gembira', 'senang', 'hore', 'sorak', 'ceria', 'lompat', 'melompat', 'happy')) {
    upperAction = 'cheer';
  }

  const detectedTags: string[] = [];
  if (lowerAction !== 'idle') detectedTags.push(lowerAction);
  if (upperAction !== 'relax') detectedTags.push(upperAction);
  if (expression !== 'neutral') detectedTags.push(expression);

  return {
    lowerAction,
    upperAction,
    expression,
    tempoMultiplier,
    intensity,
    detectedTags,
  };
}

/**
 * Offline Smart Motion Engine: composes layered lower-body + upper-body + emotion keyframes
 * producing 9 smooth, seamless-looping, anatomically-safe keyframes instantaneously.
 */
export function generateOfflinePromptAnimation(
  prompt: string,
  bones: Bone[],
  charHeight: number,
  fps = 30
): GeneratedAnimationResult {
  const cleanPrompt = prompt.trim() || 'Gerakan Baru';
  const intent = parseIndonesianPrompt(cleanPrompt);
  const H = Math.max(120, charHeight);
  const amp = intent.intensity;

  const baseDuration =
    intent.lowerAction === 'jump'
      ? 1.5
      : intent.lowerAction === 'walk'
        ? 1.6
        : intent.lowerAction === 'dance'
          ? 2.0
          : intent.lowerAction === 'backstep'
            ? 1.5
            : intent.lowerAction === 'stomp'
              ? 1.4
              : intent.lowerAction === 'bow'
                ? 2.4
                : 2.0;

  const duration = Number(clamp(baseDuration / intent.tempoMultiplier, 0.9, 3.8).toFixed(2));
  const steps = 8; // 9 keyframes (0..8, with 8 === 0 for seamless loop)
  const keyframes: Keyframe[] = [];

  for (let i = 0; i <= steps; i++) {
    const phase = i / steps; // 0..1
    const tau = phase * Math.PI * 2;
    const s1 = Math.sin(tau);
    const c1 = Math.cos(tau);
    const s2 = Math.sin(tau * 2);

    const pose = createEmptyPose(bones);
    let rx = 0;
    let ry = 0;
    const rot: Record<string, number> = {
      hip: 0,
      torso: 0,
      head: 0,
      arm_l_upper: -0.68, // relaxed natural chibi arms down from T-pose
      arm_l_lower: -0.18,
      arm_r_upper: 0.68,
      arm_r_lower: 0.18,
      leg_l_upper: 0.03,
      leg_l_lower: -0.03,
      leg_r_upper: -0.03,
      leg_r_lower: 0.03,
    };

    let easing: EasingType = 'easeInOut';

    // --- LAYER 1: Lower Body & Root Motion ---
    if (intent.lowerAction === 'walk') {
      rx = s1 * H * 0.014 * amp;
      ry = -Math.abs(s1) * H * 0.022 * amp + H * 0.008;
      rot.hip = s1 * 0.07 * amp;
      rot.torso = -s1 * 0.06 * amp;
      rot.head = s1 * 0.05 * amp;
      rot.leg_l_upper = -s1 * 0.34 * amp;
      rot.leg_l_lower = Math.max(0, s1) * 0.45 * amp - 0.04;
      rot.leg_r_upper = s1 * 0.34 * amp;
      rot.leg_r_lower = -Math.max(0, -s1) * 0.45 * amp + 0.04;
      // Default counter-swinging arms (overridden below if upperAction is wave/stamp/etc.)
      rot.arm_l_upper = -0.68 + s1 * 0.28 * amp;
      rot.arm_l_lower = -0.22 - Math.abs(s1) * 0.14;
      rot.arm_r_upper = 0.68 + s1 * 0.28 * amp;
      rot.arm_r_lower = 0.22 + Math.abs(s1) * 0.14;
    } else if (intent.lowerAction === 'jump') {
      // Phase profile: 0 stand -> 0.25 crouch -> 0.50 apex -> 0.75 land squash -> 1.0 stand
      if (i === 1 || i === 2) {
        const k = i === 2 ? 1 : 0.65;
        ry = H * 0.065 * k * amp;
        rot.torso = 0.06 * k;
        rot.leg_l_upper = 0.34 * k * amp;
        rot.leg_l_lower = -0.58 * k * amp;
        rot.leg_r_upper = -0.34 * k * amp;
        rot.leg_r_lower = 0.58 * k * amp;
      } else if (i === 3 || i === 4 || i === 5) {
        const k = i === 4 ? 1 : 0.72;
        ry = -H * 0.15 * k * amp;
        rot.torso = -0.05 * k;
        rot.head = -0.08 * k;
        rot.leg_l_upper = 0.18 * k;
        rot.leg_l_lower = -0.44 * k;
        rot.leg_r_upper = -0.18 * k;
        rot.leg_r_lower = 0.44 * k;
      } else if (i === 6 || i === 7) {
        const k = i === 6 ? 0.85 : 0.35;
        ry = H * 0.05 * k * amp;
        rot.torso = 0.05 * k;
        rot.leg_l_upper = 0.26 * k;
        rot.leg_l_lower = -0.44 * k;
        rot.leg_r_upper = -0.26 * k;
        rot.leg_r_lower = 0.44 * k;
        easing = 'bounce';
      }
    } else if (intent.lowerAction === 'backstep') {
      // Sharp jolt backward then cautious recovery
      const jolt = i >= 1 && i <= 5 ? Math.sin(((i - 0.5) / 5.5) * Math.PI) : 0;
      rx = -H * 0.095 * jolt * amp;
      ry = i === 1 || i === 2 ? -H * 0.045 * amp : H * 0.02 * jolt;
      rot.hip = -0.08 * jolt;
      rot.torso = -0.16 * jolt * amp;
      rot.head = -0.22 * jolt * amp;
      rot.leg_l_upper = 0.28 * jolt * amp;
      rot.leg_l_lower = -0.35 * jolt * amp;
      rot.leg_r_upper = -0.22 * jolt * amp;
      rot.leg_r_lower = 0.25 * jolt * amp;
      if (i === 2) easing = 'bounce';
    } else if (intent.lowerAction === 'dance') {
      rx = s1 * H * 0.042 * amp;
      ry = (0.5 - 0.5 * Math.cos(tau * 2)) * H * 0.036 * amp;
      rot.hip = s1 * 0.13 * amp;
      rot.torso = -s1 * 0.16 * amp;
      rot.head = s1 * 0.24 * amp;
      rot.leg_l_upper = 0.15 + s1 * 0.18 * amp;
      rot.leg_l_lower = -0.22 - Math.abs(s1) * 0.16;
      rot.leg_r_upper = -0.15 + s1 * 0.18 * amp;
      rot.leg_r_lower = 0.22 + Math.abs(s1) * 0.16;
    } else if (intent.lowerAction === 'stomp') {
      // Wind-up rise then sharp downward stomp impact
      const impact = i === 4 || i === 5 ? 1 : i === 2 ? -0.75 : 0;
      ry = impact > 0 ? H * 0.055 * impact * amp : impact < 0 ? -H * 0.03 * amp : 0;
      rot.torso = impact > 0 ? 0.16 * amp : -0.08 * Math.abs(impact);
      rot.head = impact > 0 ? 0.14 * amp : -0.07;
      rot.leg_l_upper = impact > 0 ? 0.22 * amp : 0.06;
      rot.leg_l_lower = impact > 0 ? -0.32 * amp : -0.05;
      rot.leg_r_upper = impact > 0 ? -0.22 * amp : -0.06;
      rot.leg_r_lower = impact > 0 ? 0.32 * amp : 0.05;
      if (i === 4) easing = 'bounce';
    } else if (intent.lowerAction === 'bow') {
      const droop = 0.5 - 0.5 * c1;
      ry = H * 0.032 * droop * amp;
      rot.torso = 0.14 * droop * amp;
      rot.head = 0.28 * droop * amp;
      rot.leg_l_upper = 0.06 * droop;
      rot.leg_r_upper = -0.06 * droop;
    } else {
      // Gentle breathing idle base
      ry = -s1 * H * 0.012 * amp;
      rot.torso = s1 * 0.025;
      rot.head = -s1 * 0.04;
    }

    // --- LAYER 2: Upper Body & Arms (combines cleanly with Lower Layer!) ---
    if (intent.upperAction === 'wave') {
      // Raise right arm & wave cheerfully (2 crisp waves per loop!)
      rot.arm_r_upper = -0.68 - 0.1 * s2 * amp;
      rot.arm_r_lower = -0.88 - 0.34 * s2 * amp;
      rot.head += -0.1 + 0.07 * s2;
      if (intent.lowerAction === 'jump') {
        rot.arm_l_upper = 0.35 * (ry < 0 ? 1 : -1.5);
        rot.arm_l_lower = 0.25;
      }
    } else if (intent.upperAction === 'cheer') {
      const lift = intent.lowerAction === 'jump' ? (ry < 0 ? 1 : -0.4) : 0.5 + 0.5 * s2;
      rot.arm_l_upper = clamp(-0.2 + 0.78 * lift * amp, -0.85, 0.88);
      rot.arm_l_lower = 0.42 * lift * amp;
      rot.arm_r_upper = clamp(0.2 - 0.78 * lift * amp, -0.88, 0.85);
      rot.arm_r_lower = -0.42 * lift * amp;
      rot.head += -0.08 * lift;
    } else if (intent.upperAction === 'slam') {
      // Angry table slam: wind-up high at i=1..2 -> slam hard down at i=4..5 -> tremble/recover
      if (i === 1 || i === 2) {
        rot.arm_l_upper = 0.72 * amp;
        rot.arm_l_lower = 0.55 * amp;
        rot.arm_r_upper = -0.72 * amp;
        rot.arm_r_lower = -0.55 * amp;
        rot.head = -0.12;
      } else if (i === 4 || i === 5) {
        const shake = i === 5 ? 0.06 : 0;
        rot.arm_l_upper = -0.82 * amp + shake;
        rot.arm_l_lower = 0.36;
        rot.arm_r_upper = 0.82 * amp - shake;
        rot.arm_r_lower = -0.36;
        rot.head = 0.22 * amp;
        easing = 'bounce';
      } else if (i === 3) {
        rot.arm_l_upper = 0.15;
        rot.arm_r_upper = -0.15;
      } else {
        rot.arm_l_upper = -0.52;
        rot.arm_l_lower = 0.28;
        rot.arm_r_upper = 0.52;
        rot.arm_r_lower = -0.28;
      }
    } else if (intent.upperAction === 'stamp') {
      // Crisp document stamping motion with right hand (raise -> stamp down -> hold -> lift)
      rot.arm_l_upper = -0.76;
      rot.arm_l_lower = 0.15;
      if (i === 1 || i === 2) {
        rot.arm_r_upper = -0.58 * amp;
        rot.arm_r_lower = -0.72 * amp;
        rot.torso = -0.06;
      } else if (i === 4 || i === 5) {
        rot.arm_r_upper = 0.78 * amp;
        rot.arm_r_lower = -0.25;
        rot.torso = 0.14 * amp;
        rot.head = 0.16 * amp;
        if (i === 4) easing = 'bounce';
      } else if (i === 6) {
        rot.arm_r_upper = 0.35;
        rot.arm_r_lower = -0.45;
      } else {
        rot.arm_r_upper = 0.18;
        rot.arm_r_lower = -0.52;
      }
    } else if (intent.upperAction === 'shock') {
      const jolt = i >= 1 && i <= 5 ? Math.sin(((i - 0.5) / 5.5) * Math.PI) : 0;
      rot.arm_l_upper = -0.45 + 1.15 * jolt * amp;
      rot.arm_l_lower = 0.85 * jolt * amp;
      rot.arm_r_upper = 0.45 - 1.15 * jolt * amp;
      rot.arm_r_lower = -0.85 * jolt * amp;
    } else if (intent.upperAction === 'droop') {
      const droop = 0.5 - 0.5 * c1;
      rot.arm_l_upper = -0.88 - 0.12 * droop;
      rot.arm_l_lower = -0.26 - 0.1 * droop;
      rot.arm_r_upper = 0.88 + 0.12 * droop;
      rot.arm_r_lower = 0.26 + 0.1 * droop;
      rot.head = 0.22 + 0.18 * droop;
    } else if (intent.upperAction === 'dance_arms') {
      // Playful alternating cute dance arms
      rot.arm_l_upper = -0.15 + 0.72 * s1 * amp;
      rot.arm_l_lower = 0.52 + 0.32 * c1 * amp;
      rot.arm_r_upper = 0.15 + 0.72 * s1 * amp;
      rot.arm_r_lower = -0.52 + 0.32 * c1 * amp;
    }

    pose.rootOffset = { x: rx, y: ry };
    for (const [id, val] of Object.entries(rot)) {
      if (id in pose.rotations) {
        pose.rotations[id] = val;
      }
    }

    const safePose = clampPoseToChibiAnatomy(pose, bones, H);
    keyframes.push({
      id: `kf_p_${i}_${Date.now().toString(36)}`,
      time: Number((phase * duration).toFixed(3)),
      pose: safePose,
      easing,
    });
  }

  // Enforce exact seamless loop: last keyframe matches first keyframe
  if (keyframes.length >= 2) {
    keyframes[keyframes.length - 1].pose = clonePose(keyframes[0].pose);
  }

  const clip: AnimationClip = {
    id: `clip_${Date.now().toString(36)}`,
    name: cleanPrompt.length > 36 ? `${cleanPrompt.slice(0, 35)}…` : cleanPrompt,
    duration,
    fps,
    keyframes,
    activePreset: null,
    expression: intent.expression,
    prompt: cleanPrompt,
  };

  const tempoLabel =
    intent.tempoMultiplier < 0.9
      ? 'Tempo pelan (0.7×)'
      : intent.tempoMultiplier > 1.15
        ? 'Tempo cepat (1.35×)'
        : 'Tempo normal (1.0×)';

  return {
    clip,
    summary: `Offline Smart Motion · ${keyframes.length} keyframe · ${tempoLabel}`,
    source: 'offline',
  };
}

interface GeminiKeyframeDTO {
  timeNorm: number;
  easing?: EasingType;
  rootXNorm?: number;
  rootYNorm?: number;
  [boneId: string]: number | string | undefined;
}

interface GeminiAnimationDTO {
  clipName?: string;
  duration?: number;
  expression?: FacialExpression;
  tempoMultiplier?: number;
  summary?: string;
  keyframes?: GeminiKeyframeDTO[];
}

/**
 * Calls server-side /api/generate-animation (Gemini Interactions API) and safely clamps
 * the returned JSON keyframes into an anatomically valid AnimationClip.
 */
export async function generateGeminiPromptAnimation(
  prompt: string,
  bones: Bone[],
  charHeight: number,
  fps = 30
): Promise<GeneratedAnimationResult> {
  const cleanPrompt = prompt.trim();
  const res = await fetch('/api/generate-animation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: cleanPrompt }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    data?: GeminiAnimationDTO;
    error?: string;
  };

  if (!res.ok || !payload.data) {
    throw new Error(payload.error || 'Gagal menghasilkan keyframe dari Gemini API.');
  }

  const dto = payload.data;
  const rawKfs = Array.isArray(dto.keyframes) ? dto.keyframes : [];
  if (rawKfs.length < 4) {
    throw new Error('Respons Gemini JSON tidak memiliki cukup keyframe.');
  }

  const H = Math.max(120, charHeight);
  const duration = Number(clamp(Number(dto.duration) || 2.0, 0.8, 4.5).toFixed(2));
  const validExpressions: FacialExpression[] = [
    'neutral',
    'happy',
    'angry',
    'sad',
    'surprised',
    'focused',
  ];
  const expression: FacialExpression = validExpressions.includes(
    dto.expression as FacialExpression
  )
    ? (dto.expression as FacialExpression)
    : 'neutral';

  const sortedRaw = [...rawKfs]
    .slice(0, 14)
    .sort((a, b) => Number(a.timeNorm ?? 0) - Number(b.timeNorm ?? 0));

  const keyframes: Keyframe[] = sortedRaw.map((kf, idx) => {
    const tNorm =
      sortedRaw.length > 1
        ? clamp(Number(kf.timeNorm ?? idx / (sortedRaw.length - 1)), 0, 1)
        : 0;
    const pose = createEmptyPose(bones);
    pose.rootOffset = {
      x: (Number(kf.rootXNorm) || 0) * H,
      y: (Number(kf.rootYNorm) || 0) * H,
    };

    for (const bone of bones) {
      const val = kf[bone.id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        pose.rotations[bone.id] = val;
      }
    }

    const easing: EasingType =
      kf.easing === 'linear' || kf.easing === 'bounce' || kf.easing === 'easeInOut'
        ? kf.easing
        : 'easeInOut';

    return {
      id: `kf_ai_${idx}_${Date.now().toString(36)}`,
      time: Number((tNorm * duration).toFixed(3)),
      pose: clampPoseToChibiAnatomy(pose, bones, H),
      easing,
    };
  });

  // Ensure start at 0 and seamless loop end at duration
  keyframes[0].time = 0;
  keyframes[keyframes.length - 1].time = duration;
  keyframes[keyframes.length - 1].pose = clonePose(keyframes[0].pose);

  const clipName = (dto.clipName || cleanPrompt).trim();

  const clip: AnimationClip = {
    id: `clip_ai_${Date.now().toString(36)}`,
    name: clipName.length > 36 ? `${clipName.slice(0, 35)}…` : clipName,
    duration,
    fps,
    keyframes,
    activePreset: null,
    expression,
    prompt: cleanPrompt,
  };

  return {
    clip,
    summary: dto.summary
      ? `AI Gemini · ${keyframes.length} keyframe · ${dto.summary}`
      : `AI Gemini · ${keyframes.length} keyframe`,
    source: 'gemini',
  };
}
