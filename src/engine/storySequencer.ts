import { AnimationClip, Bone, PoseState, StorySegment } from '../types/rig';
import { createEmptyPose } from './skeleton';
import { evaluateClipAtTime } from './timeline';

export interface ResolvedStorySegment {
  segmentId: string;
  clipId: string;
  clip: AnimationClip;
  startTime: number;
  endTime: number;
  duration: number;
  transitionDuration: number;
}

export interface ResolvedStory {
  segments: ResolvedStorySegment[];
  totalDuration: number;
}

export interface StoryEvaluation {
  pose: PoseState;
  activeClip: AnimationClip;
  localTime: number;
  activeSegmentId: string;
  segmentIndex: number;
}

function smoothstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

function blendPoses(a: PoseState, b: PoseState, t: number, bones: Bone[]): PoseState {
  const f = smoothstep(t);
  const rotations: Record<string, number> = {};
  for (const bone of bones) {
    const ra = a.rotations[bone.id] ?? 0;
    const rb = b.rotations[bone.id] ?? 0;
    rotations[bone.id] = ra + (rb - ra) * f;
  }
  return {
    rootOffset: {
      x: a.rootOffset.x + (b.rootOffset.x - a.rootOffset.x) * f,
      y: a.rootOffset.y + (b.rootOffset.y - a.rootOffset.y) * f,
    },
    rotations,
  };
}

/**
 * Resolves ordered StorySegments against the available clip library into a continuous timeline.
 */
export function resolveStoryTimeline(
  segments: StorySegment[],
  clips: AnimationClip[],
  fallbackClip: AnimationClip
): ResolvedStory {
  const byId = new Map(clips.map((c) => [c.id, c]));
  const out: ResolvedStorySegment[] = [];
  let cursor = 0;

  for (const seg of segments) {
    const clip = byId.get(seg.clipId);
    if (!clip) continue;
    const dur = Math.max(0.2, clip.duration);
    const trans = Math.max(0, Math.min(0.45, seg.transitionDuration, dur * 0.35));
    out.push({
      segmentId: seg.id,
      clipId: clip.id,
      clip,
      startTime: Number(cursor.toFixed(3)),
      endTime: Number((cursor + dur).toFixed(3)),
      duration: dur,
      transitionDuration: trans,
    });
    cursor += dur;
  }

  if (out.length === 0) {
    const dur = Math.max(0.2, fallbackClip.duration);
    out.push({
      segmentId: 'seg_fallback',
      clipId: fallbackClip.id,
      clip: fallbackClip,
      startTime: 0,
      endTime: dur,
      duration: dur,
      transitionDuration: 0.18,
    });
    cursor = dur;
  }

  return {
    segments: out,
    totalDuration: Number(Math.max(0.2, cursor).toFixed(3)),
  };
}

/**
 * Evaluates a multi-clip story timeline at global time t, smoothly cross-blending poses
 * across segment boundaries so transitions between actions feel fluid without joint snapping.
 */
export function evaluateStoryAtTime(
  story: ResolvedStory,
  time: number,
  bones: Bone[]
): StoryEvaluation {
  const segs = story.segments;
  const clampedT = Math.max(0, Math.min(story.totalDuration, time));

  let idx = segs.length - 1;
  for (let i = 0; i < segs.length; i++) {
    if (clampedT < segs[i].endTime || i === segs.length - 1) {
      idx = i;
      break;
    }
  }

  const seg = segs[idx];
  const localTime = Math.max(0, Math.min(seg.duration, clampedT - seg.startTime));
  let pose =
    bones.length > 0 ? evaluateClipAtTime(seg.clip, localTime, bones) : createEmptyPose(bones);

  // Smooth cross-blend near end of segment into opening pose of the next segment
  const nextSeg = segs[idx + 1];
  if (nextSeg && seg.transitionDuration > 0.01) {
    const remaining = seg.endTime - clampedT;
    if (remaining < seg.transitionDuration) {
      const blendRatio = 1 - remaining / seg.transitionDuration;
      const nextStartPose = evaluateClipAtTime(nextSeg.clip, 0, bones);
      pose = blendPoses(pose, nextStartPose, blendRatio, bones);
    }
  }

  return {
    pose,
    activeClip: seg.clip,
    localTime,
    activeSegmentId: seg.segmentId,
    segmentIndex: idx,
  };
}

/**
 * Flattens a multi-clip story into a single sampled AnimationClip for formats that expect a single clip
 * (such as standalone HTML/JS Runtime), preserving all smooth inter-clip transitions.
 */
export function flattenStoryToSingleClip(
  story: ResolvedStory,
  bones: Bone[],
  fps = 24
): AnimationClip {
  const firstClip = story.segments[0]?.clip;
  const sampleStep = Math.max(0.08, 1 / Math.min(18, fps));
  const steps = Math.max(4, Math.round(story.totalDuration / sampleStep));
  const keyframes = [];

  for (let i = 0; i <= steps; i++) {
    const t = Math.min(story.totalDuration, (i / steps) * story.totalDuration);
    const ev = evaluateStoryAtTime(story, t, bones);
    keyframes.push({
      id: `story_kf_${i}`,
      time: Number(t.toFixed(3)),
      pose: ev.pose,
      easing: 'linear' as const,
    });
  }

  // Merge lip-sync visemes across segments when any segment uses lip-sync
  const anyLipSync = story.segments.find((s) => s.clip.lipSync?.enabled)?.clip.lipSync;
  let mergedLipSync = anyLipSync;
  if (anyLipSync) {
    const combinedVisemes = [];
    for (const seg of story.segments) {
      if (seg.clip.lipSync?.enabled && seg.clip.lipSync.visemes.length > 0) {
        for (const vk of seg.clip.lipSync.visemes) {
          if (vk.time <= seg.duration + 0.02) {
            combinedVisemes.push({
              ...vk,
              time: Number((seg.startTime + vk.time).toFixed(3)),
            });
          }
        }
      } else {
        combinedVisemes.push({
          time: Number(seg.startTime.toFixed(3)),
          viseme: 'closed' as const,
          openness: 0,
        });
      }
    }
    mergedLipSync = { ...anyLipSync, visemes: combinedVisemes };
  }

  return {
    id: `story_${Date.now().toString(36)}`,
    name: `Cerita (${story.segments.length} klip)`,
    duration: story.totalDuration,
    fps,
    keyframes,
    activePreset: null,
    expression: firstClip?.expression ?? 'neutral',
    lipSync: mergedLipSync,
  };
}
