import { Bone, BonePhysicsConfig, PoseState, Vec2 } from '../types/rig';
import { clonePose, computeWorldBones } from './skeleton';

export const DEFAULT_BONE_PHYSICS: BonePhysicsConfig = {
  enabled: false,
  stiffness: 65,
  damping: 7.5,
  gravity: 14,
  maxAngleDeg: 35,
};

interface DynamicBoneState {
  angleOffset: number;
  angularVel: number;
  prevHead: Vec2;
  prevParentAngle: number;
  initialized: boolean;
}

/**
 * Real-time spring-damper secondary motion simulator for hair, ribbons, capes, and coat tails.
 */
export class BonePhysicsSimulator {
  private states = new Map<string, DynamicBoneState>();

  reset(): void {
    this.states.clear();
  }

  /**
   * Advances physics state by dt seconds and returns a new PoseState with spring angles overlaid.
   */
  step(bones: Bone[], basePose: PoseState, dt: number): PoseState {
    const hasPhysics = bones.some((b) => b.physics?.enabled);
    if (!hasPhysics) return basePose;

    const clampedDt = Math.max(0.001, Math.min(0.04, dt));
    const baseWorld = computeWorldBones(bones, basePose);
    const outPose = clonePose(basePose);
    const boneMap = new Map(bones.map((b) => [b.id, b]));

    for (const bone of bones) {
      const cfg = bone.physics;
      if (!cfg || !cfg.enabled) continue;

      const wb = baseWorld.get(bone.id);
      if (!wb) continue;

      const parentWorld = bone.parentId ? baseWorld.get(bone.parentId) : undefined;
      const parentAngle = parentWorld ? parentWorld.worldAngle : 0;

      let st = this.states.get(bone.id);
      if (!st || !st.initialized) {
        st = {
          angleOffset: 0,
          angularVel: 0,
          prevHead: { ...wb.head },
          prevParentAngle: parentAngle,
          initialized: true,
        };
        this.states.set(bone.id, st);
      }

      // Compute linear velocity of the bone's attachment head
      const vx = (wb.head.x - st.prevHead.x) / clampedDt;
      const vy = (wb.head.y - st.prevHead.y) / clampedDt;

      // Angular velocity of parent
      let dParentAngle = parentAngle - st.prevParentAngle;
      while (dParentAngle > Math.PI) dParentAngle -= Math.PI * 2;
      while (dParentAngle < -Math.PI) dParentAngle += Math.PI * 2;
      const parentAngVel = dParentAngle / clampedDt;

      // Tangent vector perpendicular to current bone direction (for projecting linear motion into sway torque)
      const currentWorldAngle = wb.worldAngle + st.angleOffset;
      const tangX = -Math.sin(currentWorldAngle);
      const tangY = Math.cos(currentWorldAngle);

      const boneLen = Math.max(20, wb.length);
      // Inertial drag pushes the tip opposite to head movement
      const linearTorque = -((vx * tangX + vy * tangY) / boneLen) * 3.8;
      const rotationalLag = -parentAngVel * 2.2;

      // Gravity pulls tip gently toward straight down (+PI/2)
      let gravDiff = Math.PI * 0.5 - currentWorldAngle;
      while (gravDiff > Math.PI) gravDiff -= Math.PI * 2;
      while (gravDiff < -Math.PI) gravDiff += Math.PI * 2;
      const gravityTorque = Math.sin(gravDiff) * cfg.gravity * 0.65;

      // Hooke's law restoring spring + damping
      const springTorque = -cfg.stiffness * st.angleOffset;
      const dampTorque = -cfg.damping * st.angularVel;

      const angularAcc = linearTorque + rotationalLag + gravityTorque + springTorque + dampTorque;
      st.angularVel += angularAcc * clampedDt;
      st.angleOffset += st.angularVel * clampedDt;

      // Clamp maximum sway angle
      const maxRad = (cfg.maxAngleDeg * Math.PI) / 180;
      if (st.angleOffset > maxRad) {
        st.angleOffset = maxRad;
        if (st.angularVel > 0) st.angularVel *= -0.25;
      } else if (st.angleOffset < -maxRad) {
        st.angleOffset = -maxRad;
        if (st.angularVel < 0) st.angularVel *= -0.25;
      }

      st.prevHead = { ...wb.head };
      st.prevParentAngle = parentAngle;

      // Apply dynamic spring offset on top of base pose rotation
      const baseRot = outPose.rotations[bone.id] ?? 0;
      outPose.rotations[bone.id] = baseRot + st.angleOffset;
    }

    // Prune deleted bones from internal state map
    for (const id of this.states.keys()) {
      if (!boneMap.has(id)) this.states.delete(id);
    }

    return outPose;
  }
}
