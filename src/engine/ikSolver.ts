import { Bone, IKChain, PoseState, Vec2 } from '../types/rig';
import { clonePose, computeWorldBones, normalizeAngle } from './skeleton';

/**
 * Returns the cumulative world delta rotation of a bone's parent chain.
 */
function getParentWorldDelta(
  boneId: string,
  boneMap: Map<string, Bone>,
  pose: PoseState
): number {
  let acc = 0;
  let curr = boneMap.get(boneId);
  const visited = new Set<string>();
  while (curr && curr.parentId && boneMap.has(curr.parentId) && !visited.has(curr.parentId)) {
    visited.add(curr.id);
    const p = boneMap.get(curr.parentId)!;
    acc += pose.rotations[p.id] ?? 0;
    curr = p;
  }
  return acc;
}

function getBindAngle(bone: Bone): number {
  return Math.atan2(bone.tail.y - bone.head.y, bone.tail.x - bone.head.x);
}

/**
 * Analytical 2-Bone Inverse Kinematics solver with deterministic bend direction (pole).
 */
function solveTwoBoneIK(
  bones: Bone[],
  pose: PoseState,
  chain: IKChain,
  target: Vec2
): PoseState {
  const boneMap = new Map(bones.map((b) => [b.id, b]));
  const b0 = boneMap.get(chain.boneIds[0]);
  const b1 = boneMap.get(chain.boneIds[1]);
  if (!b0 || !b1) return pose;

  const world = computeWorldBones(bones, pose);
  const w0 = world.get(b0.id);
  const w1 = world.get(b1.id);
  if (!w0 || !w1) return pose;

  const rootPos = w0.head;
  const L1 = w0.length;
  const L2 = w1.length;

  const dx = target.x - rootPos.x;
  const dy = target.y - rootPos.y;
  const rawDist = Math.hypot(dx, dy);

  const minDist = Math.abs(L1 - L2) + 0.5;
  const maxDist = L1 + L2 - 0.5;
  const dist = Math.max(minDist, Math.min(maxDist, rawDist));

  const targetAngle = Math.atan2(dy, dx);

  // Law of cosines for angle at shoulder/hip joint
  const cosAlpha = Math.max(
    -1,
    Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))
  );
  const alpha = Math.acos(cosAlpha);

  const desiredWorldAngle0 = targetAngle + chain.bendDirection * alpha;
  const elbowPos: Vec2 = {
    x: rootPos.x + Math.cos(desiredWorldAngle0) * L1,
    y: rootPos.y + Math.sin(desiredWorldAngle0) * L1,
  };

  // Second bone aims directly from computed elbow to clamped target
  const clampedTarget: Vec2 = {
    x: rootPos.x + Math.cos(targetAngle) * dist,
    y: rootPos.y + Math.sin(targetAngle) * dist,
  };
  const desiredWorldAngle1 = Math.atan2(
    clampedTarget.y - elbowPos.y,
    clampedTarget.x - elbowPos.x
  );

  const nextPose = clonePose(pose);
  const parentDelta0 = getParentWorldDelta(b0.id, boneMap, nextPose);
  const bindAngle0 = getBindAngle(b0);
  const totalDelta0 = normalizeAngle(desiredWorldAngle0 - bindAngle0);
  const localDelta0 = normalizeAngle(totalDelta0 - parentDelta0);

  nextPose.rotations[b0.id] = localDelta0;

  const bindAngle1 = getBindAngle(b1);
  const parentDelta1 = parentDelta0 + localDelta0;
  const totalDelta1 = normalizeAngle(desiredWorldAngle1 - bindAngle1);
  const localDelta1 = normalizeAngle(totalDelta1 - parentDelta1);

  nextPose.rotations[b1.id] = localDelta1;

  return nextPose;
}

/**
 * FABRIK (Forward And Backward Reaching Inverse Kinematics) for chains of 3+ bones.
 */
function solveFabrikIK(
  bones: Bone[],
  pose: PoseState,
  chain: IKChain,
  target: Vec2
): PoseState {
  const boneMap = new Map(bones.map((b) => [b.id, b]));
  const chainBones: Bone[] = [];
  for (const id of chain.boneIds) {
    const b = boneMap.get(id);
    if (b) chainBones.push(b);
  }
  if (chainBones.length === 0) return pose;

  const world = computeWorldBones(bones, pose);
  const joints: Vec2[] = [];
  const lengths: number[] = [];

  for (let i = 0; i < chainBones.length; i++) {
    const wb = world.get(chainBones[i].id)!;
    if (i === 0) joints.push({ ...wb.head });
    joints.push({ ...wb.tail });
    lengths.push(wb.length);
  }

  const rootAnchor = { ...joints[0] };
  const totalLen = lengths.reduce((a, b) => a + b, 0);
  const distToTarget = Math.hypot(target.x - rootAnchor.x, target.y - rootAnchor.y);

  if (distToTarget >= totalLen - 0.5) {
    // Fully stretch towards target
    const dirX = (target.x - rootAnchor.x) / Math.max(1e-5, distToTarget);
    const dirY = (target.y - rootAnchor.y) / Math.max(1e-5, distToTarget);
    for (let i = 0; i < lengths.length; i++) {
      joints[i + 1] = {
        x: joints[i].x + dirX * lengths[i],
        y: joints[i].y + dirY * lengths[i],
      };
    }
  } else {
    const n = joints.length;
    for (let iter = 0; iter < 12; iter++) {
      // Backward reaching from end-effector
      joints[n - 1] = { ...target };
      for (let i = n - 2; i >= 0; i--) {
        const dx = joints[i].x - joints[i + 1].x;
        const dy = joints[i].y - joints[i + 1].y;
        const d = Math.max(1e-5, Math.hypot(dx, dy));
        joints[i] = {
          x: joints[i + 1].x + (dx / d) * lengths[i],
          y: joints[i + 1].y + (dy / d) * lengths[i],
        };
      }
      // Forward reaching from anchored root
      joints[0] = { ...rootAnchor };
      for (let i = 0; i < n - 1; i++) {
        const dx = joints[i + 1].x - joints[i].x;
        const dy = joints[i + 1].y - joints[i].y;
        const d = Math.max(1e-5, Math.hypot(dx, dy));
        joints[i + 1] = {
          x: joints[i].x + (dx / d) * lengths[i],
          y: joints[i].y + (dy / d) * lengths[i],
        };
      }
      if (Math.hypot(joints[n - 1].x - target.x, joints[n - 1].y - target.y) < 0.4) {
        break;
      }
    }
  }

  const nextPose = clonePose(pose);
  let parentWorldDelta = getParentWorldDelta(chainBones[0].id, boneMap, nextPose);

  for (let i = 0; i < chainBones.length; i++) {
    const b = chainBones[i];
    const desiredWorldAngle = Math.atan2(
      joints[i + 1].y - joints[i].y,
      joints[i + 1].x - joints[i].x
    );
    const bindAngle = getBindAngle(b);
    const totalDelta = normalizeAngle(desiredWorldAngle - bindAngle);
    const localDelta = normalizeAngle(totalDelta - parentWorldDelta);
    nextPose.rotations[b.id] = localDelta;
    parentWorldDelta += localDelta;
  }

  return nextPose;
}

/**
 * Solves IK for a given chain and desired end-effector world target.
 */
export function solveChainIK(
  bones: Bone[],
  pose: PoseState,
  chain: IKChain,
  target: Vec2
): PoseState {
  if (!chain.enabled || chain.boneIds.length === 0) return pose;
  if (chain.boneIds.length === 2) {
    return solveTwoBoneIK(bones, pose, chain, target);
  }
  return solveFabrikIK(bones, pose, chain, target);
}

/**
 * Helper to get the current world position of an IK chain's end-effector handle.
 */
export function getIKHandleWorldPos(
  chain: IKChain,
  worldBones: Map<string, { head: Vec2; tail: Vec2 }>
): Vec2 | null {
  if (chain.boneIds.length === 0) return null;
  const endId = chain.boneIds[chain.boneIds.length - 1];
  const wb = worldBones.get(endId);
  return wb ? wb.tail : null;
}
