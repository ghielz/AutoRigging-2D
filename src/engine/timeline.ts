import { AnimationClip, Bone, EasingType, Keyframe, PoseState } from '../types/rig';
import { clonePose, createEmptyPose, normalizeAngle } from './skeleton';

export interface PresetDefinition {
  id: string;
  name: string;
  description: string;
  duration: number;
}

export const ANIMATION_PRESETS: PresetDefinition[] = [
  {
    id: 'wave',
    name: 'Lambaikan Tangan',
    description: 'Menyapa ceria dengan lambaian tangan kanan dan miring kepala',
    duration: 2.0,
  },
  {
    id: 'idle',
    name: 'Idle (Napas)',
    description: 'Gerakan bernapas lembut dengan ayunan tangan santai',
    duration: 2.4,
  },
  {
    id: 'walk',
    name: 'Jalan (Walk Cycle)',
    description: 'Siklus berjalan penuh dengan ayunan lengan dan langkah kaki',
    duration: 1.6,
  },
  {
    id: 'jump',
    name: 'Lompat',
    description: 'Ancang-ancang jongkok, melompat ke atas, lalu mendarat elastis',
    duration: 1.5,
  },
  {
    id: 'greet',
    name: 'Sapa & Angguk',
    description: 'Membungkuk ramah sambil mengangguk dan mengangkat kedua tangan',
    duration: 2.2,
  },
];

export function applyEasing(t: number, easing: EasingType): number {
  const x = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'bounce': {
      // Smooth spring-like overshoot for lively 2D character feel
      const c1 = 1.70158;
      const c2 = c1 * 1.525;
      return x < 0.5
        ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
        : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
    }
    case 'linear':
    default:
      return x;
  }
}

export function interpolatePose(a: PoseState, b: PoseState, rawT: number, easing: EasingType): PoseState {
  const u = applyEasing(rawT, easing);
  const rotations: Record<string, number> = {};
  const keys = new Set([...Object.keys(a.rotations), ...Object.keys(b.rotations)]);
  for (const id of keys) {
    const rA = a.rotations[id] ?? 0;
    const rB = b.rotations[id] ?? 0;
    const diff = normalizeAngle(rB - rA);
    rotations[id] = rA + diff * u;
  }
  return {
    rootOffset: {
      x: a.rootOffset.x + (b.rootOffset.x - a.rootOffset.x) * u,
      y: a.rootOffset.y + (b.rootOffset.y - a.rootOffset.y) * u,
    },
    rotations,
  };
}

export function evaluateClipAtTime(clip: AnimationClip, time: number, bones: Bone[]): PoseState {
  if (clip.keyframes.length === 0) {
    return createEmptyPose(bones);
  }
  const sorted = [...clip.keyframes].sort((a, b) => a.time - b.time);
  if (sorted.length === 1 || time <= sorted[0].time) {
    return clonePose(sorted[0].pose);
  }
  const last = sorted[sorted.length - 1];
  if (time >= last.time) {
    return clonePose(last.pose);
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (time >= k0.time && time <= k1.time) {
      const span = Math.max(1e-5, k1.time - k0.time);
      const t = (time - k0.time) / span;
      return interpolatePose(k0.pose, k1.pose, t, k1.easing);
    }
  }
  return clonePose(last.pose);
}

/**
 * Generates proportional keyframes for a chosen animation preset scaled to the character height.
 */
export function buildPresetClip(
  presetId: string,
  bones: Bone[],
  charHeight: number,
  fps = 30
): AnimationClip {
  const makePose = (
    offset: { x: number; y: number },
    rots: Record<string, number>
  ): PoseState => {
    const base = createEmptyPose(bones);
    base.rootOffset = { x: offset.x, y: offset.y };
    for (const [k, v] of Object.entries(rots)) {
      if (k in base.rotations) {
        base.rotations[k] = v;
      }
    }
    return base;
  };

  const H = Math.max(120, charHeight);
  const keyframes: Keyframe[] = [];
  let duration = 2.0;

  if (presetId === 'wave') {
    duration = 2.0;
    const baseWave = {
      hip: 0.03,
      torso: -0.05,
      head: -0.1,
      arm_l_upper: -0.68,
      arm_l_lower: -0.18,
      arm_r_upper: -0.64,
      arm_r_lower: -0.78,
      leg_l_upper: 0.04,
      leg_l_lower: -0.04,
      leg_r_upper: -0.04,
      leg_r_lower: 0.04,
    };

    const poseA = makePose({ x: 0, y: 0 }, { ...baseWave, arm_r_lower: -0.65, head: -0.08 });
    const poseB = makePose(
      { x: 0, y: -H * 0.012 },
      { ...baseWave, torso: -0.08, head: -0.15, arm_r_upper: -0.72, arm_r_lower: -1.32, arm_l_upper: -0.62 }
    );
    const poseC = makePose(
      { x: 0, y: H * 0.005 },
      { ...baseWave, torso: -0.03, head: -0.05, arm_r_upper: -0.58, arm_r_lower: -0.58, arm_l_upper: -0.72 }
    );

    keyframes.push(
      { id: 'kf_0', time: 0.0, pose: poseA, easing: 'easeInOut' },
      { id: 'kf_1', time: 0.45, pose: poseB, easing: 'easeInOut' },
      { id: 'kf_2', time: 0.95, pose: poseC, easing: 'easeInOut' },
      { id: 'kf_3', time: 1.45, pose: poseB, easing: 'easeInOut' },
      { id: 'kf_4', time: 2.0, pose: clonePose(poseA), easing: 'easeInOut' }
    );
  } else if (presetId === 'idle') {
    duration = 2.4;
    const breathDown = makePose(
      { x: 0, y: H * 0.01 },
      {
        hip: 0.0,
        torso: 0.02,
        head: 0.04,
        arm_l_upper: -0.72,
        arm_l_lower: -0.18,
        arm_r_upper: 0.72,
        arm_r_lower: 0.18,
        leg_l_upper: 0.05,
        leg_l_lower: -0.05,
        leg_r_upper: -0.05,
        leg_r_lower: 0.05,
      }
    );
    const breathUp = makePose(
      { x: 0, y: -H * 0.014 },
      {
        hip: 0.0,
        torso: -0.02,
        head: -0.04,
        arm_l_upper: -0.58,
        arm_l_lower: -0.1,
        arm_r_upper: 0.58,
        arm_r_lower: 0.1,
        leg_l_upper: 0.02,
        leg_l_lower: -0.02,
        leg_r_upper: -0.02,
        leg_r_lower: 0.02,
      }
    );
    keyframes.push(
      { id: 'kf_0', time: 0.0, pose: breathDown, easing: 'easeInOut' },
      { id: 'kf_1', time: 1.2, pose: breathUp, easing: 'easeInOut' },
      { id: 'kf_2', time: 2.4, pose: clonePose(breathDown), easing: 'easeInOut' }
    );
  } else if (presetId === 'walk') {
    duration = 1.6;
    const stepL = makePose(
      { x: -H * 0.012, y: -H * 0.018 },
      {
        hip: 0.06,
        torso: -0.06,
        head: 0.04,
        arm_l_upper: -0.45,
        arm_l_lower: -0.35,
        arm_r_upper: 0.92,
        arm_r_lower: 0.25,
        leg_l_upper: -0.32,
        leg_l_lower: 0.42,
        leg_r_upper: 0.28,
        leg_r_lower: 0.14,
      }
    );
    const passA = makePose(
      { x: 0, y: H * 0.01 },
      {
        hip: 0.0,
        torso: 0.0,
        head: -0.02,
        arm_l_upper: -0.7,
        arm_l_lower: -0.2,
        arm_r_upper: 0.7,
        arm_r_lower: 0.2,
        leg_l_upper: 0.02,
        leg_l_lower: 0.15,
        leg_r_upper: -0.02,
        leg_r_lower: -0.05,
      }
    );
    const stepR = makePose(
      { x: H * 0.012, y: -H * 0.018 },
      {
        hip: -0.06,
        torso: 0.06,
        head: -0.04,
        arm_l_upper: -0.92,
        arm_l_lower: -0.25,
        arm_r_upper: 0.45,
        arm_r_lower: 0.35,
        leg_l_upper: -0.28,
        leg_l_lower: -0.14,
        leg_r_upper: 0.32,
        leg_r_lower: -0.42,
      }
    );
    const passB = makePose(
      { x: 0, y: H * 0.01 },
      {
        hip: 0.0,
        torso: 0.0,
        head: 0.02,
        arm_l_upper: -0.7,
        arm_l_lower: -0.2,
        arm_r_upper: 0.7,
        arm_r_lower: 0.2,
        leg_l_upper: 0.02,
        leg_l_lower: 0.05,
        leg_r_upper: -0.02,
        leg_r_lower: -0.15,
      }
    );
    keyframes.push(
      { id: 'kf_0', time: 0.0, pose: stepL, easing: 'easeInOut' },
      { id: 'kf_1', time: 0.4, pose: passA, easing: 'easeInOut' },
      { id: 'kf_2', time: 0.8, pose: stepR, easing: 'easeInOut' },
      { id: 'kf_3', time: 1.2, pose: passB, easing: 'easeInOut' },
      { id: 'kf_4', time: 1.6, pose: clonePose(stepL), easing: 'easeInOut' }
    );
  } else if (presetId === 'jump') {
    duration = 1.5;
    const stand = makePose(
      { x: 0, y: 0 },
      {
        arm_l_upper: -0.68,
        arm_l_lower: -0.15,
        arm_r_upper: 0.68,
        arm_r_lower: 0.15,
      }
    );
    const crouch = makePose(
      { x: 0, y: H * 0.065 },
      {
        torso: 0.06,
        head: -0.06,
        arm_l_upper: -0.95,
        arm_l_lower: -0.35,
        arm_r_upper: 0.95,
        arm_r_lower: 0.35,
        leg_l_upper: 0.36,
        leg_l_lower: -0.62,
        leg_r_upper: -0.36,
        leg_r_lower: 0.62,
      }
    );
    const apex = makePose(
      { x: 0, y: -H * 0.14 },
      {
        torso: -0.04,
        head: -0.08,
        arm_l_upper: 0.52,
        arm_l_lower: 0.32,
        arm_r_upper: -0.52,
        arm_r_lower: -0.32,
        leg_l_upper: 0.18,
        leg_l_lower: -0.45,
        leg_r_upper: -0.18,
        leg_r_lower: 0.45,
      }
    );
    const land = makePose(
      { x: 0, y: H * 0.05 },
      {
        torso: 0.05,
        head: 0.08,
        arm_l_upper: -0.45,
        arm_l_lower: -0.25,
        arm_r_upper: 0.45,
        arm_r_lower: 0.25,
        leg_l_upper: 0.28,
        leg_l_lower: -0.48,
        leg_r_upper: -0.28,
        leg_r_lower: 0.48,
      }
    );
    keyframes.push(
      { id: 'kf_0', time: 0.0, pose: stand, easing: 'easeInOut' },
      { id: 'kf_1', time: 0.32, pose: crouch, easing: 'easeInOut' },
      { id: 'kf_2', time: 0.72, pose: apex, easing: 'easeInOut' },
      { id: 'kf_3', time: 1.15, pose: land, easing: 'easeInOut' },
      { id: 'kf_4', time: 1.5, pose: clonePose(stand), easing: 'bounce' }
    );
  } else {
    // 'greet' — Sapa & Angguk
    duration = 2.2;
    const ready = makePose(
      { x: 0, y: 0 },
      {
        arm_l_upper: -0.62,
        arm_l_lower: -0.2,
        arm_r_upper: 0.62,
        arm_r_lower: 0.2,
      }
    );
    const cheerUp = makePose(
      { x: 0, y: -H * 0.025 },
      {
        torso: -0.05,
        head: -0.1,
        arm_l_upper: 0.42,
        arm_l_lower: 0.55,
        arm_r_upper: -0.42,
        arm_r_lower: -0.55,
        leg_l_upper: 0.05,
        leg_r_upper: -0.05,
      }
    );
    const nodBow = makePose(
      { x: 0, y: H * 0.025 },
      {
        torso: 0.14,
        head: 0.22,
        arm_l_upper: -0.35,
        arm_l_lower: 0.25,
        arm_r_upper: 0.35,
        arm_r_lower: -0.25,
        leg_l_upper: 0.12,
        leg_l_lower: -0.18,
        leg_r_upper: -0.12,
        leg_r_lower: 0.18,
      }
    );
    keyframes.push(
      { id: 'kf_0', time: 0.0, pose: ready, easing: 'easeInOut' },
      { id: 'kf_1', time: 0.65, pose: cheerUp, easing: 'bounce' },
      { id: 'kf_2', time: 1.4, pose: nodBow, easing: 'easeInOut' },
      { id: 'kf_3', time: 2.2, pose: clonePose(ready), easing: 'easeInOut' }
    );
  }

  const presetMeta = ANIMATION_PRESETS.find((p) => p.id === presetId);
  const expression =
    presetId === 'wave' || presetId === 'greet' || presetId === 'jump'
      ? 'happy'
      : 'neutral';

  return {
    id: `preset_${presetId}_${Date.now().toString(36)}`,
    name: presetMeta?.name ?? presetId,
    duration,
    fps,
    keyframes,
    activePreset: presetId,
    expression,
  };
}
