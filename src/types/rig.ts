export type StudioMode = 'mesh' | 'rig' | 'weight' | 'animate';

export type MeshDensity = 'low' | 'medium' | 'high';

export type SkinningMethod = 'dqs' | 'lbs';

export type EasingType = 'linear' | 'easeInOut' | 'bounce';

export type FacialExpression = 'neutral' | 'happy' | 'angry' | 'sad' | 'surprised' | 'focused';

export type PromptEngineMode = 'offline' | 'gemini';

export type Viseme = 'closed' | 'A' | 'I' | 'U' | 'E' | 'O';

export type LipSyncSource = 'text' | 'audio' | 'mic';

export type MouthStyle = '3d_chibi' | 'fangs' | 'anime_2d' | 'cat';

export interface VisemeKey {
  time: number; // seconds
  viseme: Viseme;
  openness: number; // 0..1
}

export interface LipSyncConfig {
  enabled: boolean;
  source: LipSyncSource;
  mouthStyle?: MouthStyle;
  scriptText: string;
  speechRate: number; // 0.6..1.6
  mouthOffsetX: number; // fraction of head length (-0.25..0.25)
  mouthOffsetY: number; // fraction of head length (0.05..0.48)
  mouthScale: number; // 0.5..1.8
  coverOriginalMouth: boolean;
  skinColor: [number, number, number];
  audioFileName: string | null;
  visemes: VisemeKey[];
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface BgRemovalConfig {
  enabled: boolean;
  targetColor: [number, number, number];
  tolerance: number; // 0..100
  feather: number; // 0..10
  autoDetected: boolean;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface ProcessedImage {
  sourceUrl: string;
  fileName: string;
  width: number;
  height: number;
  sourceCanvas: HTMLCanvasElement;
  processedCanvas: HTMLCanvasElement;
  alphaData: Uint8Array; // width * height alpha 0..255
  bbox: BoundingBox;
}

export interface MeshVertex {
  x: number;
  y: number;
  u: number;
  v: number;
}

export interface VertexWeight {
  boneIndex: number;
  weight: number;
}

export interface RigMesh {
  vertices: MeshVertex[];
  triangles: number[]; // flat triplets [i0, i1, i2, ...]
  weights: VertexWeight[][]; // parallel to vertices, max 4 per vertex, normalized
}

export interface MeshSettings {
  density: MeshDensity;
  padding: number; // px outward dilation (2..12)
}

export interface BonePhysicsConfig {
  enabled: boolean;
  stiffness: number; // 15..160
  damping: number; // 1..20
  gravity: number; // 0..40
  maxAngleDeg: number; // 10..75
}

export interface Bone {
  id: string;
  name: string;
  parentId: string | null;
  head: Vec2; // rest pose world (image) coords
  tail: Vec2; // rest pose world (image) coords
  color: string;
  visible: boolean;
  locked: boolean;
  physics?: BonePhysicsConfig;
}

export interface IKChain {
  id: string;
  name: string;
  boneIds: string[]; // ordered from root of chain to end-effector
  bendDirection: 1 | -1;
  enabled: boolean;
  color: string;
}

export interface PoseState {
  rootOffset: Vec2; // translation applied to root bone(s) in image space
  rotations: Record<string, number>; // delta local rotation in radians per bone id
}

export interface ComputedBoneWorld {
  id: string;
  head: Vec2;
  tail: Vec2;
  worldAngle: number;
  totalDeltaAngle: number;
  length: number;
  m00: number;
  m01: number;
  m02: number;
  m10: number;
  m11: number;
  m12: number;
}

export interface Keyframe {
  id: string;
  time: number; // seconds
  pose: PoseState;
  easing: EasingType;
}

export interface AnimationClip {
  id: string;
  name: string;
  duration: number; // seconds
  fps: number;
  keyframes: Keyframe[];
  activePreset: string | null;
  expression: FacialExpression;
  prompt?: string;
  lipSync?: LipSyncConfig;
}

export interface WeightBrushSettings {
  mode: 'add' | 'subtract' | 'smooth';
  radius: number; // image space px
  strength: number; // 0.05..1
}

export interface ViewportOptions {
  showMesh: boolean;
  showBones: boolean;
  showIK: boolean;
  showHeatmap: boolean;
  onionSkin: boolean;
  zoom: number;
  pan: Vec2;
}

export type EyeBlinkStyle = 'auto' | 'natural' | 'happy';

export interface EyeBlinkConfig {
  enabled: boolean;
  interval: number; // seconds between blinks (1.6..6.0)
  doubleBlink: boolean;
  style: EyeBlinkStyle;
  eyeOffsetY: number; // fraction of head length (-0.28..0.16)
  eyeSpacing: number; // half distance between eyes in head length fraction (0.10..0.38)
  eyeScale: number; // 0.55..1.65
  skinColor: [number, number, number];
}

export interface StorySegment {
  id: string;
  clipId: string;
  transitionDuration: number; // seconds smooth blend into next segment (0..0.4)
}

export type TimelineMode = 'clip' | 'story';

export type AspectRatioPreset = 'auto' | '1:1' | '9:16' | '16:9';

export type StageBgType = 'transparent' | 'dark' | 'sunset' | 'cyber' | 'pastel' | 'green' | 'image';

export interface StageConfig {
  aspectRatio: AspectRatioPreset;
  bgType: StageBgType;
  bgImageDataUrl: string | null;
  bgImageName: string | null;
  bgFit: 'cover' | 'contain';
  charScale: number; // 0.55..1.45
  charOffsetY: number; // -0.35..0.35
}

export type ExportFormat =
  | 'gif'
  | 'webm'
  | 'mp4'
  | 'spritesheet'
  | 'png_sequence'
  | 'html_runtime'
  | 'rig_json';

export interface ExportSettings {
  format: ExportFormat;
  fps: number;
  scale: number; // 0.5 | 0.75 | 1
  background: 'transparent' | 'stage' | 'dark' | 'green' | 'custom';
  customColor: string;
  aspectRatio: AspectRatioPreset;
  exportScope: 'clip' | 'story';
  spriteColumns: number; // 0 = auto square grid, or fixed columns
  includeSpriteMeta: boolean;
}

export type SubtitleStyle = 'subtitle_cinematic' | 'comic_bubble' | 'pop_caption';

export interface SubtitleConfig {
  enabled: boolean;
  style: SubtitleStyle;
  syncWithLipSync: boolean;
  customText: string;
  fontScale: number; // 0.7..1.5
  positionY: number; // 0.12..0.92
  bubbleSide: 'right' | 'left';
  highlightColor: string;
}

export type CameraFxPreset = 'none' | 'zoom_in' | 'zoom_out' | 'pan_lr' | 'shake' | 'breathing';

export interface CameraFxConfig {
  preset: CameraFxPreset;
  intensity: number; // 0.2..2.0
  focusHead: boolean;
}

export type FacePickTarget = null | 'mouth' | 'eyes';

export interface SerializedProject {
  version: 2;
  savedAt: string;
  fileName: string;
  imageDataUrl: string;
  bgConfig: BgRemovalConfig;
  meshSettings: MeshSettings;
  skinningMethod: SkinningMethod;
  physicsEnabledGlobal: boolean;
  mesh: RigMesh;
  bones: Bone[];
  ikChains: IKChain[];
  clip: AnimationClip;
  clips?: AnimationClip[];
  eyeBlink?: EyeBlinkConfig;
  storySegments?: StorySegment[];
  stageConfig?: StageConfig;
  subtitleConfig?: SubtitleConfig;
  cameraFx?: CameraFxConfig;
}
