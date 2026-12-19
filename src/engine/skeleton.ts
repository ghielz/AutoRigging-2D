import { Bone, ComputedBoneWorld, IKChain, PoseState, ProcessedImage, Vec2 } from '../types/rig';

export const BONE_COLORS = [
  '#3B82F6', // Pinggul
  '#60A5FA', // Torso
  '#A78BFA', // Kepala
  '#34D399', // Lengan Atas Kiri
  '#10B981', // Lengan Bawah Kiri
  '#F472B6', // Lengan Atas Kanan
  '#EC4899', // Lengan Bawah Kanan
  '#FBBF24', // Paha Kiri
  '#F59E0B', // Betis Kiri
  '#FB923C', // Paha Kanan
  '#F97316', // Betis Kanan
  '#22D3EE', // Extra
];

export function createEmptyPose(bones: Bone[]): PoseState {
  const rotations: Record<string, number> = {};
  for (const b of bones) {
    rotations[b.id] = 0;
  }
  return {
    rootOffset: { x: 0, y: 0 },
    rotations,
  };
}

export function clonePose(pose: PoseState): PoseState {
  return {
    rootOffset: { x: pose.rootOffset.x, y: pose.rootOffset.y },
    rotations: { ...pose.rotations },
  };
}

export function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Analyzes silhouette horizontal spans & vertical slices to auto-fit a humanoid skeleton
 * accurately to both Chibi and standard-proportion T-pose / A-pose characters.
 */
export function createAutoFitHumanoidRig(image: ProcessedImage): {
  bones: Bone[];
  ikChains: IKChain[];
} {
  const { width, height, alphaData, bbox } = image;
  const H = bbox.height;
  const W = bbox.width;

  const getRowSpan = (yNorm: number): { minX: number; maxX: number; count: number } => {
    const y = Math.min(height - 1, Math.max(0, Math.round(bbox.minY + yNorm * H)));
    const row = y * width;
    let minX = width;
    let maxX = -1;
    let count = 0;
    for (let x = bbox.minX; x <= bbox.maxX; x++) {
      if (alphaData[row + x] > 30) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        count++;
      }
    }
    return { minX, maxX, count };
  };

  // Compute global horizontal center of mass
  let sumX = 0;
  let totalPx = 0;
  for (let y = bbox.minY; y <= bbox.maxY; y += 2) {
    const row = y * width;
    for (let x = bbox.minX; x <= bbox.maxX; x += 2) {
      if (alphaData[row + x] > 30) {
        sumX += x;
        totalPx++;
      }
    }
  }
  const cx = totalPx > 0 ? sumX / totalPx : bbox.minX + W * 0.5;

  // Detect arm elevation by locating the widest horizontal span between 18% and 62% of character height
  let bestArmYNorm = 0.45;
  let bestArmSpan = 0;
  let armLeftX = bbox.minX + W * 0.06;
  let armRightX = bbox.maxX - W * 0.06;

  for (let yn = 0.18; yn <= 0.62; yn += 0.015) {
    const span = getRowSpan(yn);
    if (span.count > 0) {
      const sWidth = span.maxX - span.minX;
      if (sWidth > bestArmSpan) {
        bestArmSpan = sWidth;
        bestArmYNorm = yn;
        armLeftX = span.minX;
        armRightX = span.maxX;
      }
    }
  }

  // Clamp armYNorm to sane anatomical range
  const armYNorm = Math.max(0.22, Math.min(0.56, bestArmYNorm));

  // Detect true neck pinch (narrowest horizontal width just above the arm span)
  let detectedNeckYNorm = Math.max(0.14, armYNorm - 0.055);
  let minNeckWidth = Infinity;
  const neckScanStart = Math.max(0.16, armYNorm - 0.16);
  const neckScanEnd = Math.max(neckScanStart + 0.03, armYNorm - 0.015);
  for (let yn = neckScanStart; yn <= neckScanEnd; yn += 0.01) {
    const span = getRowSpan(yn);
    if (span.count > 8) {
      const w = span.maxX - span.minX;
      if (w < minNeckWidth) {
        minNeckWidth = w;
        detectedNeckYNorm = yn;
      }
    }
  }

  const neckYNorm = Math.max(0.14, Math.min(armYNorm - 0.025, detectedNeckYNorm));
  const headTopYNorm = 0.08;
  const hipYNorm = Math.min(0.76, armYNorm + 0.34 * (1 - armYNorm));
  const kneeYNorm = hipYNorm + (0.95 - hipYNorm) * 0.52;
  const footYNorm = 0.95;

  // Detect vertical arm centroids at elbow and hand columns to adapt to both T-pose and A-pose
  const findColCenterY = (xPos: number, minYNorm: number, maxYNorm: number, fallbackY: number): number => {
    const x = Math.min(width - 1, Math.max(0, Math.round(xPos)));
    const yStart = Math.max(0, Math.round(bbox.minY + minYNorm * H));
    const yEnd = Math.min(height - 1, Math.round(bbox.minY + maxYNorm * H));
    let sy = 0;
    let cnt = 0;
    for (let y = yStart; y <= yEnd; y++) {
      if (alphaData[y * width + x] > 30) {
        sy += y;
        cnt++;
      }
    }
    return cnt > 3 ? sy / cnt : fallbackY;
  };

  // Detect left & right leg centers around bottom 22% of silhouette
  const findLegCenterX = (side: -1 | 1): number => {
    const yStart = Math.round(bbox.minY + (hipYNorm + 0.12) * H);
    const yEnd = Math.round(bbox.minY + 0.96 * H);
    let sx = 0;
    let cnt = 0;
    for (let y = yStart; y <= yEnd; y += 2) {
      const row = y * width;
      const xStart = side < 0 ? bbox.minX : Math.round(cx + 2);
      const xEnd = side < 0 ? Math.round(cx - 2) : bbox.maxX;
      for (let x = xStart; x <= xEnd; x += 2) {
        if (alphaData[row + x] > 35) {
          sx += x;
          cnt++;
        }
      }
    }
    if (cnt > 10) {
      // Pull slightly inward from outer coat flares toward actual ankle/leg column
      const raw = sx / cnt;
      const maxLegOffset = W * 0.16;
      return cx + Math.max(-maxLegOffset, Math.min(maxLegOffset, raw - cx));
    }
    return cx + side * W * 0.095;
  };

  const hipY = bbox.minY + hipYNorm * H;
  const neckY = bbox.minY + neckYNorm * H;
  const shoulderY = Math.max(bbox.minY + armYNorm * H, neckY + H * 0.032);
  const headTopY = bbox.minY + headTopYNorm * H;
  const kneeY = bbox.minY + kneeYNorm * H;
  const footY = bbox.minY + footYNorm * H;

  const halfArmSpanL = Math.max(W * 0.25, cx - armLeftX);
  const halfArmSpanR = Math.max(W * 0.25, armRightX - cx);

  // Place shoulder sockets slightly wider outside the collar so arm rotation never pinches the chest/chin
  const shoulderOffsetL = Math.min(W * 0.165, halfArmSpanL * 0.34);
  const shoulderOffsetR = Math.min(W * 0.165, halfArmSpanR * 0.34);

  const lShoulderX = cx - shoulderOffsetL;
  const lHandX = Math.max(bbox.minX + W * 0.05, armLeftX + W * 0.055);
  const lElbowX = (lShoulderX + lHandX) * 0.52;

  const rShoulderX = cx + shoulderOffsetR;
  const rHandX = Math.min(bbox.maxX - W * 0.05, armRightX - W * 0.055);
  const rElbowX = (rShoulderX + rHandX) * 0.52;

  const lElbowY = findColCenterY(lElbowX, armYNorm - 0.10, armYNorm + 0.22, shoulderY);
  const lHandY = findColCenterY(lHandX, armYNorm - 0.12, armYNorm + 0.28, lElbowY);

  const rElbowY = findColCenterY(rElbowX, armYNorm - 0.10, armYNorm + 0.22, shoulderY);
  const rHandY = findColCenterY(rHandX, armYNorm - 0.12, armYNorm + 0.28, rElbowY);

  const lLegX = findLegCenterX(-1);
  const rLegX = findLegCenterX(1);

  const bones: Bone[] = [
    {
      id: 'hip',
      name: 'Pinggul (Root)',
      parentId: null,
      head: { x: cx, y: hipY },
      tail: { x: cx, y: (hipY + shoulderY) * 0.52 },
      color: BONE_COLORS[0],
      visible: true,
      locked: false,
    },
    {
      id: 'torso',
      name: 'Torso',
      parentId: 'hip',
      head: { x: cx, y: (hipY + shoulderY) * 0.52 },
      tail: { x: cx, y: neckY },
      color: BONE_COLORS[1],
      visible: true,
      locked: false,
    },
    {
      id: 'head',
      name: 'Kepala',
      parentId: 'torso',
      head: { x: cx, y: neckY },
      tail: { x: cx, y: headTopY },
      color: BONE_COLORS[2],
      visible: true,
      locked: false,
    },
    {
      id: 'arm_l_upper',
      name: 'Lengan Atas Kiri',
      parentId: 'torso',
      head: { x: lShoulderX, y: shoulderY },
      tail: { x: lElbowX, y: lElbowY },
      color: BONE_COLORS[3],
      visible: true,
      locked: false,
    },
    {
      id: 'arm_l_lower',
      name: 'Lengan Bawah Kiri',
      parentId: 'arm_l_upper',
      head: { x: lElbowX, y: lElbowY },
      tail: { x: lHandX, y: lHandY },
      color: BONE_COLORS[4],
      visible: true,
      locked: false,
    },
    {
      id: 'arm_r_upper',
      name: 'Lengan Atas Kanan',
      parentId: 'torso',
      head: { x: rShoulderX, y: shoulderY },
      tail: { x: rElbowX, y: rElbowY },
      color: BONE_COLORS[5],
      visible: true,
      locked: false,
    },
    {
      id: 'arm_r_lower',
      name: 'Lengan Bawah Kanan',
      parentId: 'arm_r_upper',
      head: { x: rElbowX, y: rElbowY },
      tail: { x: rHandX, y: rHandY },
      color: BONE_COLORS[6],
      visible: true,
      locked: false,
    },
    {
      id: 'leg_l_upper',
      name: 'Paha Kiri',
      parentId: 'hip',
      head: { x: lLegX, y: hipY + H * 0.03 },
      tail: { x: lLegX, y: kneeY },
      color: BONE_COLORS[7],
      visible: true,
      locked: false,
    },
    {
      id: 'leg_l_lower',
      name: 'Betis Kiri',
      parentId: 'leg_l_upper',
      head: { x: lLegX, y: kneeY },
      tail: { x: lLegX, y: footY },
      color: BONE_COLORS[8],
      visible: true,
      locked: false,
    },
    {
      id: 'leg_r_upper',
      name: 'Paha Kanan',
      parentId: 'hip',
      head: { x: rLegX, y: hipY + H * 0.03 },
      tail: { x: rLegX, y: kneeY },
      color: BONE_COLORS[9],
      visible: true,
      locked: false,
    },
    {
      id: 'leg_r_lower',
      name: 'Betis Kanan',
      parentId: 'leg_r_upper',
      head: { x: rLegX, y: kneeY },
      tail: { x: rLegX, y: footY },
      color: BONE_COLORS[10],
      visible: true,
      locked: false,
    },
  ];

  const ikChains: IKChain[] = [
    {
      id: 'ik_hand_l',
      name: 'IK Tangan Kiri',
      boneIds: ['arm_l_upper', 'arm_l_lower'],
      bendDirection: -1,
      enabled: true,
      color: '#F59E0B',
    },
    {
      id: 'ik_hand_r',
      name: 'IK Tangan Kanan',
      boneIds: ['arm_r_upper', 'arm_r_lower'],
      bendDirection: 1,
      enabled: true,
      color: '#F59E0B',
    },
    {
      id: 'ik_foot_l',
      name: 'IK Kaki Kiri',
      boneIds: ['leg_l_upper', 'leg_l_lower'],
      bendDirection: 1,
      enabled: true,
      color: '#F59E0B',
    },
    {
      id: 'ik_foot_r',
      name: 'IK Kaki Kanan',
      boneIds: ['leg_r_upper', 'leg_r_lower'],
      bendDirection: -1,
      enabled: true,
      color: '#F59E0B',
    },
  ];

  return { bones, ikChains };
}

/**
 * Computes posed world transforms and 2x3 LBS skinning matrices for all bones in topological order.
 */
export function computeWorldBones(bones: Bone[], pose: PoseState): Map<string, ComputedBoneWorld> {
  const byId = new Map<string, Bone>();
  for (const b of bones) byId.set(b.id, b);

  const computed = new Map<string, ComputedBoneWorld>();
  const deltaAngleMap = new Map<string, number>();

  const evalBone = (bone: Bone): ComputedBoneWorld => {
    const existing = computed.get(bone.id);
    if (existing) return existing;

    const restDx = bone.tail.x - bone.head.x;
    const restDy = bone.tail.y - bone.head.y;
    const length = Math.max(1, Math.hypot(restDx, restDy));
    const bindAngle = Math.atan2(restDy, restDx);
    const localDelta = pose.rotations[bone.id] ?? 0;

    let head: Vec2;
    let totalDeltaAngle: number;

    if (bone.parentId && byId.has(bone.parentId)) {
      const parent = byId.get(bone.parentId)!;
      const pWorld = evalBone(parent);
      const pDelta = deltaAngleMap.get(parent.id) ?? 0;

      // Transform this bone's rest head using parent's 2x3 world skinning matrix
      head = {
        x: pWorld.m00 * bone.head.x + pWorld.m01 * bone.head.y + pWorld.m02,
        y: pWorld.m10 * bone.head.x + pWorld.m11 * bone.head.y + pWorld.m12,
      };
      totalDeltaAngle = pDelta + localDelta;
    } else {
      head = {
        x: bone.head.x + pose.rootOffset.x,
        y: bone.head.y + pose.rootOffset.y,
      };
      totalDeltaAngle = localDelta;
    }

    const worldAngle = bindAngle + totalDeltaAngle;
    const tail: Vec2 = {
      x: head.x + Math.cos(worldAngle) * length,
      y: head.y + Math.sin(worldAngle) * length,
    };

    const c = Math.cos(totalDeltaAngle);
    const s = Math.sin(totalDeltaAngle);
    const hx = bone.head.x;
    const hy = bone.head.y;

    const res: ComputedBoneWorld = {
      id: bone.id,
      head,
      tail,
      worldAngle,
      totalDeltaAngle,
      length,
      m00: c,
      m01: -s,
      m02: head.x - c * hx + s * hy,
      m10: s,
      m11: c,
      m12: head.y - s * hx - c * hy,
    };

    computed.set(bone.id, res);
    deltaAngleMap.set(bone.id, totalDeltaAngle);
    return res;
  };

  for (const b of bones) {
    evalBone(b);
  }

  return computed;
}

export function getBoneHierarchyDepth(bone: Bone, boneMap: Map<string, Bone>): number {
  let depth = 0;
  let curr: Bone | undefined = bone;
  const seen = new Set<string>();
  while (curr && curr.parentId && boneMap.has(curr.parentId) && !seen.has(curr.parentId)) {
    seen.add(curr.id);
    curr = boneMap.get(curr.parentId);
    depth++;
  }
  return depth;
}

/**
 * Mirrors a character pose horizontally (Left <-> Right limbs swap + negate angles, spine & root X flip).
 */
export function mirrorPoseLeftRight(pose: PoseState, bones: Bone[]): PoseState {
  const next: PoseState = {
    rootOffset: { x: -pose.rootOffset.x, y: pose.rootOffset.y },
    rotations: { ...pose.rotations },
  };

  const boneIds = new Set(bones.map((b) => b.id));
  const processed = new Set<string>();

  for (const bone of bones) {
    if (processed.has(bone.id)) continue;

    // Detect _l_ / _r_ or trailing _l / _r pairs
    let mirrorId: string | null = null;
    if (bone.id.includes('_l_')) {
      const candidate = bone.id.replace('_l_', '_r_');
      if (boneIds.has(candidate)) mirrorId = candidate;
    } else if (bone.id.includes('_r_')) {
      const candidate = bone.id.replace('_r_', '_l_');
      if (boneIds.has(candidate)) mirrorId = candidate;
    } else if (bone.id.endsWith('_l')) {
      const candidate = `${bone.id.slice(0, -2)}_r`;
      if (boneIds.has(candidate)) mirrorId = candidate;
    } else if (bone.id.endsWith('_r')) {
      const candidate = `${bone.id.slice(0, -2)}_l`;
      if (boneIds.has(candidate)) mirrorId = candidate;
    }

    if (mirrorId) {
      const rA = pose.rotations[bone.id] ?? 0;
      const rB = pose.rotations[mirrorId] ?? 0;
      next.rotations[bone.id] = normalizeAngle(-rB);
      next.rotations[mirrorId] = normalizeAngle(-rA);
      processed.add(bone.id);
      processed.add(mirrorId);
    } else {
      // Central bone (hip, torso, head, or unpaired custom bone)
      next.rotations[bone.id] = normalizeAngle(-(pose.rotations[bone.id] ?? 0));
      processed.add(bone.id);
    }
  }

  return next;
}

/**
 * Creates paired spring-physics bones for side hair / ribbons and lower coat tails adapted to the character rig.
 */
export function createSecondaryPhysicsBones(bones: Bone[], image: ProcessedImage): Bone[] {
  const headBone = bones.find((b) => b.id === 'head') ?? bones[0];
  const hipBone = bones.find((b) => b.id === 'hip') ?? bones[0];
  if (!headBone || !hipBone) return [];

  const { bbox } = image;
  const cx = headBone.head.x;
  const hairY = headBone.head.y - bbox.height * 0.08;
  const hairOffsetX = Math.max(24, bbox.width * 0.16);
  const hairLen = Math.max(36, bbox.height * 0.17);

  const coatY = hipBone.head.y + bbox.height * 0.02;
  const coatOffsetX = Math.max(24, bbox.width * 0.14);
  const coatLen = Math.max(36, bbox.height * 0.18);

  const existingIds = new Set(bones.map((b) => b.id));
  const candidates: Bone[] = [
    {
      id: 'phys_hair_l',
      name: 'Fisika Rambut Kiri',
      parentId: headBone.id,
      head: { x: cx - hairOffsetX, y: hairY },
      tail: { x: cx - hairOffsetX * 1.12, y: hairY + hairLen },
      color: '#22D3EE',
      visible: true,
      locked: false,
      physics: { enabled: true, stiffness: 58, damping: 6.5, gravity: 18, maxAngleDeg: 38 },
    },
    {
      id: 'phys_hair_r',
      name: 'Fisika Rambut Kanan',
      parentId: headBone.id,
      head: { x: cx + hairOffsetX, y: hairY },
      tail: { x: cx + hairOffsetX * 1.12, y: hairY + hairLen },
      color: '#22D3EE',
      visible: true,
      locked: false,
      physics: { enabled: true, stiffness: 58, damping: 6.5, gravity: 18, maxAngleDeg: 38 },
    },
    {
      id: 'phys_coat_l',
      name: 'Fisika Baju Kiri',
      parentId: hipBone.id,
      head: { x: cx - coatOffsetX, y: coatY },
      tail: { x: cx - coatOffsetX * 1.18, y: coatY + coatLen },
      color: '#818CF8',
      visible: true,
      locked: false,
      physics: { enabled: true, stiffness: 75, damping: 8.5, gravity: 16, maxAngleDeg: 28 },
    },
    {
      id: 'phys_coat_r',
      name: 'Fisika Baju Kanan',
      parentId: hipBone.id,
      head: { x: cx + coatOffsetX, y: coatY },
      tail: { x: cx + coatOffsetX * 1.18, y: coatY + coatLen },
      color: '#818CF8',
      visible: true,
      locked: false,
      physics: { enabled: true, stiffness: 75, damping: 8.5, gravity: 16, maxAngleDeg: 28 },
    },
  ];

  return candidates.filter((c) => !existingIds.has(c.id));
}
