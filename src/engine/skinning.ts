import {
  Bone,
  ComputedBoneWorld,
  RigMesh,
  SkinningMethod,
  Vec2,
  VertexWeight,
  WeightBrushSettings,
} from '../types/rig';

function pointToSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = wx * vx + wy * vy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

interface AdjEdge {
  to: number;
  len: number;
}

function buildMeshAdjacency(mesh: RigMesh): AdjEdge[][] {
  const n = mesh.vertices.length;
  const adj: AdjEdge[][] = Array.from({ length: n }, () => []);
  const edgeSet = new Set<string>();

  const add = (a: number, b: number) => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = `${lo}_${hi}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    const va = mesh.vertices[a];
    const vb = mesh.vertices[b];
    const len = Math.hypot(vb.x - va.x, vb.y - va.y);
    adj[a].push({ to: b, len });
    adj[b].push({ to: a, len });
  };

  const tris = mesh.triangles;
  for (let i = 0; i < tris.length; i += 3) {
    add(tris[i], tris[i + 1]);
    add(tris[i + 1], tris[i + 2]);
    add(tris[i + 2], tris[i]);
  }
  return adj;
}

/**
 * Simple binary min-heap for fast geodesic Dijkstra over mesh vertices.
 */
class MinHeap {
  private nodes: number[] = [];
  private dists: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: number, dist: number): void {
    this.nodes.push(node);
    this.dists.push(dist);
    this.bubbleUp(this.nodes.length - 1);
  }

  pop(): { node: number; dist: number } {
    const node = this.nodes[0];
    const dist = this.dists[0];
    const lastN = this.nodes.pop()!;
    const lastD = this.dists.pop()!;
    if (this.nodes.length > 0) {
      this.nodes[0] = lastN;
      this.dists[0] = lastD;
      this.sinkDown(0);
    }
    return { node, dist };
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.dists[idx] >= this.dists[parent]) break;
      [this.nodes[idx], this.nodes[parent]] = [this.nodes[parent], this.nodes[idx]];
      [this.dists[idx], this.dists[parent]] = [this.dists[parent], this.dists[idx]];
      idx = parent;
    }
  }

  private sinkDown(idx: number): void {
    const n = this.nodes.length;
    while (true) {
      let smallest = idx;
      const l = (idx << 1) + 1;
      const r = l + 1;
      if (l < n && this.dists[l] < this.dists[smallest]) smallest = l;
      if (r < n && this.dists[r] < this.dists[smallest]) smallest = r;
      if (smallest === idx) break;
      [this.nodes[idx], this.nodes[smallest]] = [this.nodes[smallest], this.nodes[idx]];
      [this.dists[idx], this.dists[smallest]] = [this.dists[smallest], this.dists[idx]];
      idx = smallest;
    }
  }
}

export function normalizeVertexWeights(weights: VertexWeight[], maxBones = 4): VertexWeight[] {
  const filtered = weights
    .filter((w) => w.weight > 1e-4)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, maxBones);

  if (filtered.length === 0) {
    return [{ boneIndex: 0, weight: 1 }];
  }

  const sum = filtered.reduce((acc, w) => acc + w.weight, 0);
  if (sum <= 1e-6) {
    return [{ boneIndex: filtered[0].boneIndex, weight: 1 }];
  }

  return filtered.map((w) => ({
    boneIndex: w.boneIndex,
    weight: w.weight / sum,
  }));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Automatic Bone Binding using Anatomical Zone-Aware Geodesic Distance + Protected Smoothing.
 * Key guarantees for 2D Chibi & Humanoid 1-piece sprites:
 * 1. Rigid Head/Face Protection: cheeks, eyes, forehead, and upper hair never get pinched/stretched by arm bones.
 * 2. Clean Neck Transition: smooth head <-> torso transition strictly at the neck seam.
 * 3. Limb Isolation: left/right arms cannot bleed across torso or into legs; left/right legs stay cleanly separated.
 */
export function computeAutoWeights(mesh: RigMesh, bones: Bone[]): VertexWeight[][] {
  const n = mesh.vertices.length;
  const boneCount = bones.length;
  if (n === 0 || boneCount === 0) {
    return mesh.vertices.map(() => [{ boneIndex: 0, weight: 1 }]);
  }

  const adj = buildMeshAdjacency(mesh);

  // Estimate average mesh edge length to calibrate seed radius
  let edgeSum = 0;
  let edgeCnt = 0;
  for (let i = 0; i < n; i++) {
    for (const e of adj[i]) {
      edgeSum += e.len;
      edgeCnt++;
    }
  }
  const avgEdge = edgeCnt > 0 ? edgeSum / edgeCnt : 20;
  const seedThreshold = avgEdge * 1.1;

  // Locate standard humanoid landmark bones for anatomical region gating
  const boneIndexById = new Map<string, number>();
  for (let b = 0; b < boneCount; b++) {
    boneIndexById.set(bones[b].id, b);
  }

  const headIdx = boneIndexById.get('head') ?? -1;
  const torsoIdx = boneIndexById.get('torso') ?? -1;
  const hipIdx = boneIndexById.get('hip') ?? -1;
  const armLUIdx = boneIndexById.get('arm_l_upper') ?? -1;
  const armLLIdx = boneIndexById.get('arm_l_lower') ?? -1;
  const armRUIdx = boneIndexById.get('arm_r_upper') ?? -1;
  const armRLIdx = boneIndexById.get('arm_r_lower') ?? -1;
  const legLUIdx = boneIndexById.get('leg_l_upper') ?? -1;
  const legLLIdx = boneIndexById.get('leg_l_lower') ?? -1;
  const legRUIdx = boneIndexById.get('leg_r_upper') ?? -1;
  const legRLIdx = boneIndexById.get('leg_r_lower') ?? -1;

  const isHumanoidRig = headIdx !== -1 && torsoIdx !== -1 && hipIdx !== -1;

  const headBone = headIdx !== -1 ? bones[headIdx] : null;
  const torsoBone = torsoIdx !== -1 ? bones[torsoIdx] : null;
  const hipBone = hipIdx !== -1 ? bones[hipIdx] : null;
  const armLUBone = armLUIdx !== -1 ? bones[armLUIdx] : null;
  const armRUBone = armRUIdx !== -1 ? bones[armRUIdx] : null;
  const legLUBone = legLUIdx !== -1 ? bones[legLUIdx] : null;
  const legRUBone = legRUIdx !== -1 ? bones[legRUIdx] : null;

  const headLen = headBone
    ? Math.max(40, Math.hypot(headBone.tail.x - headBone.head.x, headBone.tail.y - headBone.head.y))
    : 100;
  const torsoLen = torsoBone
    ? Math.max(30, Math.hypot(torsoBone.tail.x - torsoBone.head.x, torsoBone.tail.y - torsoBone.head.y))
    : 80;
  const neckY = headBone ? headBone.head.y : 0;
  const cx = headBone ? headBone.head.x : hipBone ? hipBone.head.x : 0;
  const hipY = hipBone ? hipBone.head.y : neckY + torsoLen * 1.5;
  const shoulderY =
    armLUBone && armRUBone
      ? (armLUBone.head.y + armRUBone.head.y) * 0.5
      : neckY + torsoLen * 0.2;
  const lShoulderX = armLUBone ? armLUBone.head.x : cx - headLen * 0.45;
  const rShoulderX = armRUBone ? armRUBone.head.x : cx + headLen * 0.45;
  const shoulderHalfSpan = Math.max(20, (rShoulderX - lShoulderX) * 0.5);
  const kneeY =
    legLUBone && legRUBone
      ? (legLUBone.tail.y + legRUBone.tail.y) * 0.5
      : hipY + torsoLen * 0.8;

  // Identify rigid head vertices (above chin/neck line and not sitting directly on a raised arm segment)
  const isPureHeadVert = new Uint8Array(n);
  if (isHumanoidRig && headBone) {
    const headCutoffY = neckY - headLen * 0.025;
    for (let v = 0; v < n; v++) {
      const vert = mesh.vertices[v];
      if (vert.y <= headCutoffY) {
        // Guard against Y-pose characters whose hands are already raised above the head in the rest PNG
        let onArm = false;
        const armIndices = [armLUIdx, armLLIdx, armRUIdx, armRLIdx];
        for (const ai of armIndices) {
          if (ai === -1) continue;
          const ab = bones[ai];
          const dArm = pointToSegmentDistance(
            vert.x,
            vert.y,
            ab.head.x,
            ab.head.y,
            ab.tail.x,
            ab.tail.y
          );
          if (dArm < avgEdge * 1.65) {
            onArm = true;
            break;
          }
        }
        if (!onArm) {
          isPureHeadVert[v] = 1;
        }
      }
    }
  }

  // Compute geodesic distance field from each bone along mesh edges
  const geoDist: Float32Array[] = [];

  for (let b = 0; b < boneCount; b++) {
    const bone = bones[b];
    const dist = new Float32Array(n).fill(Infinity);
    const heap = new MinHeap();

    const isArmBone = bone.id.startsWith('arm_');
    const isLeftArm = bone.id.startsWith('arm_l_');
    const isRightArm = bone.id.startsWith('arm_r_');
    const isLeftLeg = bone.id.startsWith('leg_l_');
    const isRightLeg = bone.id.startsWith('leg_r_');

    let closestV = 0;
    let closestD = Infinity;

    for (let v = 0; v < n; v++) {
      const vert = mesh.vertices[v];
      const d = pointToSegmentDistance(
        vert.x,
        vert.y,
        bone.head.x,
        bone.head.y,
        bone.tail.x,
        bone.tail.y
      );
      if (d < closestD) {
        closestD = d;
        closestV = v;
      }
      if (d <= seedThreshold) {
        dist[v] = d;
        heap.push(v, d);
      }
    }

    if (heap.size === 0) {
      dist[closestV] = closestD;
      heap.push(closestV, closestD);
    }

    while (heap.size > 0) {
      const { node: u, dist: du } = heap.pop();
      if (du > dist[u] + 1e-4) continue;
      const neighbors = adj[u];
      for (let k = 0; k < neighbors.length; k++) {
        const { to, len } = neighbors[k];
        let stepCost = len;

        // Anatomical barrier penalties prevent geodesic leaks across touching hair-to-arm or leg-to-leg pixels
        if (isHumanoidRig) {
          const vt = mesh.vertices[to];
          if (isArmBone && isPureHeadVert[to]) {
            stepCost *= 14;
          } else if (isLeftArm && vt.x > lShoulderX + shoulderHalfSpan * 0.4) {
            stepCost *= 8;
          } else if (isRightArm && vt.x < rShoulderX - shoulderHalfSpan * 0.4) {
            stepCost *= 8;
          } else if (isLeftLeg && vt.x > cx + avgEdge * 0.35) {
            stepCost *= 10;
          } else if (isRightLeg && vt.x < cx - avgEdge * 0.35) {
            stepCost *= 10;
          }
        }

        const nd = du + stepCost;
        if (nd < dist[to]) {
          dist[to] = nd;
          heap.push(to, nd);
        }
      }
    }

    // Fallback for any disconnected mesh island
    for (let v = 0; v < n; v++) {
      if (!Number.isFinite(dist[v])) {
        const vert = mesh.vertices[v];
        dist[v] =
          pointToSegmentDistance(
            vert.x,
            vert.y,
            bone.head.x,
            bone.head.y,
            bone.tail.x,
            bone.tail.y
          ) * 2.5;
      }
    }

    geoDist.push(dist);
  }

  // Convert geodesic distances to dense weight matrix with crisp anatomical zone masks
  const dense: Float32Array[] = Array.from({ length: n }, () => new Float32Array(boneCount));
  const power = 4.5;
  const eps = Math.max(3, avgEdge * 0.22);

  for (let v = 0; v < n; v++) {
    const vert = mesh.vertices[v];

    // 1. RIGID HEAD ZONE: Lock face, eyes, cheeks, and skull strictly to Head (+ optional Hair Physics)
    if (isHumanoidRig && isPureHeadVert[v]) {
      let hasHairPhys = false;
      for (let b = 0; b < boneCount; b++) {
        const bone = bones[b];
        if (bone.id.startsWith('phys_hair_')) {
          const d = pointToSegmentDistance(
            vert.x,
            vert.y,
            bone.head.x,
            bone.head.y,
            bone.tail.x,
            bone.tail.y
          );
          const physReach = headLen * 0.35;
          if (d < physReach && Math.abs(vert.x - cx) > headLen * 0.32) {
            const w = Math.pow(1 - d / physReach, 2.2) * 0.72;
            dense[v][b] = w;
            hasHairPhys = true;
          }
        }
      }
      const hairSum = hasHairPhys
        ? dense[v].reduce((acc, val) => acc + val, 0)
        : 0;
      dense[v][headIdx] = Math.max(0.28, 1 - hairSum);
      const norm = dense[v].reduce((acc, val) => acc + val, 0);
      for (let b = 0; b < boneCount; b++) dense[v][b] /= norm;
      continue;
    }

    // 2. BODY, LIMBS & NECK SEAM: Geodesic inverse-distance modulated by anatomical zone masks
    let sum = 0;
    for (let b = 0; b < boneCount; b++) {
      const bone = bones[b];
      const d = geoDist[b][v];
      let w = 1 / Math.pow(d + eps, power);

      if (isHumanoidRig) {
        const id = bone.id;

        if (id === 'head') {
          // Head influence fades out cleanly across the collar and is 0 below upper chest
          const headFade = 1 - smoothstep(neckY - headLen * 0.02, Math.max(neckY + avgEdge, shoulderY + torsoLen * 0.12), vert.y);
          w *= headFade;
        } else if (id === 'arm_l_upper' || id === 'arm_l_lower') {
          // Left arm stays on the left side, below the chin, and above the lower hip/skirt
          const armTopStart = neckY;
          const armTopEnd = Math.max(neckY + avgEdge * 0.75, shoulderY);
          const yGate =
            smoothstep(armTopStart, armTopEnd, vert.y) *
            (1 - smoothstep(hipY - torsoLen * 0.15, hipY + torsoLen * 0.25, vert.y));
          const xGate =
            id === 'arm_l_lower'
              ? 1 - smoothstep(lShoulderX - shoulderHalfSpan * 0.25, lShoulderX + shoulderHalfSpan * 0.15, vert.x)
              : 1 - smoothstep(lShoulderX - shoulderHalfSpan * 0.08, cx - shoulderHalfSpan * 0.12, vert.x);
          w *= yGate * xGate;
        } else if (id === 'arm_r_upper' || id === 'arm_r_lower') {
          // Right arm stays on the right side, below the chin, and above the lower hip/skirt
          const armTopStart = neckY;
          const armTopEnd = Math.max(neckY + avgEdge * 0.75, shoulderY);
          const yGate =
            smoothstep(armTopStart, armTopEnd, vert.y) *
            (1 - smoothstep(hipY - torsoLen * 0.15, hipY + torsoLen * 0.25, vert.y));
          const xGate =
            id === 'arm_r_lower'
              ? smoothstep(rShoulderX - shoulderHalfSpan * 0.15, rShoulderX + shoulderHalfSpan * 0.25, vert.x)
              : smoothstep(cx + shoulderHalfSpan * 0.12, rShoulderX + shoulderHalfSpan * 0.08, vert.x);
          w *= yGate * xGate;
        } else if (id === 'leg_l_upper' || id === 'leg_l_lower') {
          const yGate =
            id === 'leg_l_lower'
              ? smoothstep(hipY + (kneeY - hipY) * 0.35, kneeY, vert.y)
              : smoothstep(hipY - torsoLen * 0.22, hipY + torsoLen * 0.08, vert.y);
          const xGate = 1 - smoothstep(cx - avgEdge * 0.3, cx + avgEdge * 0.9, vert.x);
          w *= yGate * xGate;
        } else if (id === 'leg_r_upper' || id === 'leg_r_lower') {
          const yGate =
            id === 'leg_r_lower'
              ? smoothstep(hipY + (kneeY - hipY) * 0.35, kneeY, vert.y)
              : smoothstep(hipY - torsoLen * 0.22, hipY + torsoLen * 0.08, vert.y);
          const xGate = smoothstep(cx - avgEdge * 0.9, cx + avgEdge * 0.3, vert.x);
          w *= yGate * xGate;
        } else if (id === 'torso') {
          // Keep torso from dragging outer forearms/hands or lower calves
          const xGate = 1 - smoothstep(shoulderHalfSpan * 1.15, shoulderHalfSpan * 1.95, Math.abs(vert.x - cx));
          const yGate = 1 - smoothstep(hipY + torsoLen * 0.15, kneeY, vert.y);
          w *= xGate * yGate;
        } else if (id === 'hip') {
          // Keep hip anchored to waist/pelvis, not outer arms
          const xGate = 1 - smoothstep(shoulderHalfSpan * 1.25, shoulderHalfSpan * 2.0, Math.abs(vert.x - cx));
          w *= xGate;
        }
      }

      dense[v][b] = w;
      sum += w;
    }

    if (sum > 1e-12) {
      for (let b = 0; b < boneCount; b++) {
        dense[v][b] /= sum;
      }
    } else {
      // Safe fallback to nearest bone by raw geodesic distance
      let bestB = torsoIdx !== -1 ? torsoIdx : 0;
      let bestD = Infinity;
      for (let b = 0; b < boneCount; b++) {
        if (geoDist[b][v] < bestD) {
          bestD = geoDist[b][v];
          bestB = b;
        }
      }
      dense[v][bestB] = 1;
    }
  }

  // 1 gentle Laplacian smoothing pass strictly OUTSIDE the rigid head zone so joint bends stay silky
  // without ever bleeding arm/torso weights back onto the face or cheeks!
  const nextDense: Float32Array[] = Array.from({ length: n }, () => new Float32Array(boneCount));
  for (let v = 0; v < n; v++) {
    if (isPureHeadVert[v]) {
      nextDense[v].set(dense[v]);
      continue;
    }
    const neighbors = adj[v];
    if (neighbors.length === 0) {
      nextDense[v].set(dense[v]);
      continue;
    }
    const alpha = 0.24;
    const invN = 1 / neighbors.length;
    for (let b = 0; b < boneCount; b++) {
      let avgN = 0;
      for (let k = 0; k < neighbors.length; k++) {
        avgN += dense[neighbors[k].to][b];
      }
      avgN *= invN;
      nextDense[v][b] = dense[v][b] * (1 - alpha) + avgN * alpha;
    }
  }
  for (let v = 0; v < n; v++) {
    dense[v].set(nextDense[v]);
  }

  // Extract top 4 normalized weights per vertex
  const out: VertexWeight[][] = new Array(n);
  for (let v = 0; v < n; v++) {
    const list: VertexWeight[] = [];
    for (let b = 0; b < boneCount; b++) {
      if (dense[v][b] > 0.008) {
        list.push({ boneIndex: b, weight: dense[v][b] });
      }
    }
    out[v] = normalizeVertexWeights(list, 4);
  }

  return out;
}

/**
 * Interactive brush weight painting (Add, Subtract, Smooth) applied directly to mesh vertices.
 */
export function applyWeightBrush(
  mesh: RigMesh,
  deformedVerts: Vec2[],
  boneIndex: number,
  boneCount: number,
  cursorImgPos: Vec2,
  brush: WeightBrushSettings
): VertexWeight[][] {
  const n = mesh.vertices.length;
  const r2 = brush.radius * brush.radius;
  const nextWeights = mesh.weights.map((wl) => wl.map((w) => ({ ...w })));

  const adj = brush.mode === 'smooth' ? buildMeshAdjacency(mesh) : null;

  const getWeightForBone = (wl: VertexWeight[], bIdx: number): number => {
    const found = wl.find((w) => w.boneIndex === bIdx);
    return found ? found.weight : 0;
  };

  for (let v = 0; v < n; v++) {
    const p = deformedVerts[v] ?? mesh.vertices[v];
    const dx = p.x - cursorImgPos.x;
    const dy = p.y - cursorImgPos.y;
    const distSq = dx * dx + dy * dy;
    if (distSq > r2) continue;

    const falloff = Math.pow(1 - Math.sqrt(distSq) / brush.radius, 1.6);
    const delta = falloff * brush.strength * 0.38;

    if (brush.mode === 'add') {
      const current = getWeightForBone(nextWeights[v], boneIndex);
      const target = Math.min(1, current + delta * (1 - current * 0.45));
      const remaining = Math.max(0, 1 - target);
      const others = nextWeights[v].filter((w) => w.boneIndex !== boneIndex);
      const otherSum = others.reduce((acc, w) => acc + w.weight, 0);

      const rebuilt: VertexWeight[] = [{ boneIndex, weight: target }];
      if (remaining > 1e-4 && otherSum > 1e-4) {
        for (const o of others) {
          rebuilt.push({ boneIndex: o.boneIndex, weight: (o.weight / otherSum) * remaining });
        }
      }
      nextWeights[v] = normalizeVertexWeights(rebuilt, 4);
    } else if (brush.mode === 'subtract') {
      const current = getWeightForBone(nextWeights[v], boneIndex);
      if (current <= 1e-4) continue;
      const target = Math.max(0, current - delta);
      const others = nextWeights[v].filter((w) => w.boneIndex !== boneIndex);
      const otherSum = others.reduce((acc, w) => acc + w.weight, 0);

      const rebuilt: VertexWeight[] = [];
      if (target > 1e-4) rebuilt.push({ boneIndex, weight: target });

      const remaining = 1 - target;
      if (otherSum > 1e-4) {
        for (const o of others) {
          rebuilt.push({ boneIndex: o.boneIndex, weight: (o.weight / otherSum) * remaining });
        }
      } else if (boneCount > 1) {
        const fallbackBone = boneIndex === 0 ? 1 : 0;
        rebuilt.push({ boneIndex: fallbackBone, weight: remaining });
      } else {
        rebuilt.push({ boneIndex, weight: 1 });
      }
      nextWeights[v] = normalizeVertexWeights(rebuilt, 4);
    } else if (brush.mode === 'smooth' && adj) {
      const neighbors = adj[v];
      if (neighbors.length === 0) continue;
      const avgMap = new Map<number, number>();
      for (const e of neighbors) {
        for (const nw of mesh.weights[e.to]) {
          avgMap.set(nw.boneIndex, (avgMap.get(nw.boneIndex) ?? 0) + nw.weight / neighbors.length);
        }
      }
      const curMap = new Map<number, number>();
      for (const cw of nextWeights[v]) {
        curMap.set(cw.boneIndex, cw.weight);
      }
      const allBones = new Set<number>([...avgMap.keys(), ...curMap.keys()]);
      const blended: VertexWeight[] = [];
      const mix = Math.min(0.85, delta * 1.6);
      for (const bi of allBones) {
        const cVal = curMap.get(bi) ?? 0;
        const nVal = avgMap.get(bi) ?? 0;
        const val = cVal * (1 - mix) + nVal * mix;
        if (val > 0.005) blended.push({ boneIndex: bi, weight: val });
      }
      nextWeights[v] = normalizeVertexWeights(blended, 4);
    }
  }

  return nextWeights;
}

/**
 * Evaluates 2D Dual-Quaternion Skinning (DQS — volume-preserving at extreme joint bends)
 * or Linear Blend Skinning (LBS) on CPU for all mesh vertices.
 */
export function deformMeshVertices(
  mesh: RigMesh,
  bones: Bone[],
  worldBones: Map<string, ComputedBoneWorld>,
  method: SkinningMethod = 'dqs'
): Vec2[] {
  const n = mesh.vertices.length;
  const out: Vec2[] = new Array(n);
  const mats: (ComputedBoneWorld | undefined)[] = bones.map((b) => worldBones.get(b.id));

  if (method === 'lbs') {
    for (let i = 0; i < n; i++) {
      const v = mesh.vertices[i];
      const wl = mesh.weights[i];
      if (!wl || wl.length === 0) {
        out[i] = { x: v.x, y: v.y };
        continue;
      }

      let dx = 0;
      let dy = 0;
      let wSum = 0;

      for (let k = 0; k < wl.length; k++) {
        const inf = wl[k];
        const m = mats[inf.boneIndex];
        if (!m) continue;
        dx += (m.m00 * v.x + m.m01 * v.y + m.m02) * inf.weight;
        dy += (m.m10 * v.x + m.m11 * v.y + m.m12) * inf.weight;
        wSum += inf.weight;
      }

      out[i] = wSum > 1e-4 ? { x: dx / wSum, y: dy / wSum } : { x: v.x, y: v.y };
    }
    return out;
  }

  // Precompute unit 2D dual quaternions per bone:
  // qr = (w, z) = (cos(theta/2), sin(theta/2))
  // qd = (dx, dy) = 0.5 * (tx*w + ty*z, ty*w - tx*z)
  const bCount = bones.length;
  const qW = new Float64Array(bCount);
  const qZ = new Float64Array(bCount);
  const qDx = new Float64Array(bCount);
  const qDy = new Float64Array(bCount);

  for (let b = 0; b < bCount; b++) {
    const m = mats[b];
    if (!m) {
      qW[b] = 1;
      continue;
    }
    const half = m.totalDeltaAngle * 0.5;
    const w = Math.cos(half);
    const z = Math.sin(half);
    const tx = m.m02;
    const ty = m.m12;
    qW[b] = w;
    qZ[b] = z;
    qDx[b] = 0.5 * (tx * w + ty * z);
    qDy[b] = 0.5 * (ty * w - tx * z);
  }

  for (let i = 0; i < n; i++) {
    const v = mesh.vertices[i];
    const wl = mesh.weights[i];
    if (!wl || wl.length === 0) {
      out[i] = { x: v.x, y: v.y };
      continue;
    }

    // Fast path for single-bone influence
    if (wl.length === 1) {
      const m = mats[wl[0].boneIndex];
      if (!m) {
        out[i] = { x: v.x, y: v.y };
      } else {
        out[i] = {
          x: m.m00 * v.x + m.m01 * v.y + m.m02,
          y: m.m10 * v.x + m.m11 * v.y + m.m12,
        };
      }
      continue;
    }

    let sumW = 0;
    let sumZ = 0;
    let sumDx = 0;
    let sumDy = 0;
    let refW = 0;
    let refZ = 0;
    let hasRef = false;

    for (let k = 0; k < wl.length; k++) {
      const inf = wl[k];
      const bi = inf.boneIndex;
      if (bi < 0 || bi >= bCount || !mats[bi]) continue;

      let bw = qW[bi];
      let bz = qZ[bi];
      let bdx = qDx[bi];
      let bdy = qDy[bi];

      if (!hasRef) {
        refW = bw;
        refZ = bz;
        hasRef = true;
      } else if (refW * bw + refZ * bz < 0) {
        // Hemisphere alignment for shortest-arc quaternion blending
        bw = -bw;
        bz = -bz;
        bdx = -bdx;
        bdy = -bdy;
      }

      const wt = inf.weight;
      sumW += bw * wt;
      sumZ += bz * wt;
      sumDx += bdx * wt;
      sumDy += bdy * wt;
    }

    const norm = Math.hypot(sumW, sumZ);
    if (norm < 1e-6) {
      out[i] = { x: v.x, y: v.y };
      continue;
    }

    const invN = 1 / norm;
    const nw = sumW * invN;
    const nz = sumZ * invN;
    const ndx = sumDx * invN;
    const ndy = sumDy * invN;

    const cosT = nw * nw - nz * nz;
    const sinT = 2 * nw * nz;
    const tx = 2 * (ndx * nw - ndy * nz);
    const ty = 2 * (ndy * nw + ndx * nz);

    out[i] = {
      x: cosT * v.x - sinT * v.y + tx,
      y: sinT * v.x + cosT * v.y + ty,
    };
  }

  return out;
}

export function getVertexWeightForBone(weights: VertexWeight[], boneIndex: number): number {
  for (let i = 0; i < weights.length; i++) {
    if (weights[i].boneIndex === boneIndex) return weights[i].weight;
  }
  return 0;
}
