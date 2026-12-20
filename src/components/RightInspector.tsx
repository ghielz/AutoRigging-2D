import { useRef } from 'react';
import {
  Upload,
  Pipette,
  Sparkles,
  RotateCcw,
  Plus,
  Trash2,
  RefreshCw,
  KeyRound,
  Image as ImageIcon,
  Wind,
  Copy,
  ClipboardPaste,
  FlipHorizontal2,
  Mic,
  MicOff,
  Volume2,
  FileAudio,
  MessageSquareText,
  Eye,
  Monitor,
  Crosshair,
  Captions,
  Video,
} from 'lucide-react';
import {
  AnimationClip,
  BgRemovalConfig,
  Bone,
  BonePhysicsConfig,
  CameraFxConfig,
  EasingType,
  EyeBlinkConfig,
  EyeBlinkStyle,
  FacePickTarget,
  FacialExpression,
  IKChain,
  LipSyncConfig,
  LipSyncSource,
  MeshDensity,
  MeshSettings,
  PoseState,
  ProcessedImage,
  RigMesh,
  SkinningMethod,
  StageConfig,
  StudioMode,
  SubtitleConfig,
  Viseme,
  WeightBrushSettings,
} from '../types/rig';
import {
  CAMERA_FX_OPTIONS,
  SUBTITLE_HIGHLIGHT_SWATCHES,
  SUBTITLE_STYLE_OPTIONS,
} from '../engine/cinemaEffects';
import { EXPRESSION_LABELS } from '../engine/expressionRenderer';
import { MOUTH_STYLE_OPTIONS } from '../engine/lipSync';
import { DEFAULT_BONE_PHYSICS } from '../engine/physics';
import { ASPECT_RATIO_OPTIONS, STAGE_BG_OPTIONS } from '../engine/stageRenderer';
import { ANIMATION_PRESETS } from '../engine/timeline';

interface RightInspectorProps {
  mode: StudioMode;
  image: ProcessedImage | null;
  mesh: RigMesh | null;
  bgConfig: BgRemovalConfig;
  meshSettings: MeshSettings;
  skinningMethod: SkinningMethod;
  physicsEnabledGlobal: boolean;
  eyedropperActive: boolean;
  bones: Bone[];
  ikChains: IKChain[];
  selectedBoneId: string | null;
  pose: PoseState;
  hasCopiedPose: boolean;
  brush: WeightBrushSettings;
  clip: AnimationClip;
  lipSync: LipSyncConfig;
  activeViseme: Viseme;
  micActive: boolean;
  eyeBlink: EyeBlinkConfig;
  stageConfig: StageConfig;
  subtitleConfig: SubtitleConfig;
  cameraFx: CameraFxConfig;
  facePickTarget: FacePickTarget;
  currentTime: number;
  selectedKeyframeId: string | null;
  onUploadFile: (file: File) => void;
  onLoadSample: () => void;
  onUpdateBgConfig: (next: Partial<BgRemovalConfig>) => void;
  onToggleEyedropper: () => void;
  onUpdateMeshSettings: (next: Partial<MeshSettings>) => void;
  onChangeSkinningMethod: (method: SkinningMethod) => void;
  onToggleGlobalPhysics: () => void;
  onRegenerateMesh: () => void;
  onAutoFitHumanoid: () => void;
  onAddSecondaryPhysicsBones: () => void;
  onUpdateBonePhysics: (boneId: string, next: Partial<BonePhysicsConfig>) => void;
  onAddChildBone: () => void;
  onDeleteSelectedBone: () => void;
  onRenameBone: (id: string, name: string) => void;
  onRecomputeAutoWeights: () => void;
  onSelectBone: (id: string) => void;
  onUpdateBrush: (next: Partial<WeightBrushSettings>) => void;
  onSetBoneRotation: (boneId: string, radians: number) => void;
  onResetBonePose: (boneId: string) => void;
  onResetAllPose: () => void;
  onCopyPose: () => void;
  onPastePose: () => void;
  onMirrorPose: () => void;
  onFlipIKBend: (ikId: string) => void;
  onToggleIKEnabled: (ikId: string) => void;
  onCreateCustomIK: () => void;
  onAddKeyframeAtCurrent: () => void;
  onChangeClipDuration: (duration: number) => void;
  onChangeExpression: (expression: FacialExpression) => void;
  onUpdateLipSync: (next: Partial<LipSyncConfig>) => void;
  onApplyTextLipSync: () => void;
  onSpeakTextPreview: () => void;
  onUploadLipSyncAudio: (file: File) => void;
  onToggleMicLipSync: () => void;
  onResampleMouthSkin: () => void;
  onUpdateEyeBlink: (next: Partial<EyeBlinkConfig>) => void;
  onResampleEyeSkin: () => void;
  onTestBlink: () => void;
  onUpdateStageConfig: (next: Partial<StageConfig>) => void;
  onUploadStageBgImage: (file: File) => void;
  onClearStageBgImage: () => void;
  onUpdateSubtitleConfig: (next: Partial<SubtitleConfig>) => void;
  onUpdateCameraFx: (next: Partial<CameraFxConfig>) => void;
  onToggleFacePick: (target: 'mouth' | 'eyes') => void;
  onChangeSelectedKeyframeEasing: (easing: EasingType) => void;
  onApplyPreset: (presetId: string) => void;
}

const DENSITY_OPTIONS: { id: MeshDensity; label: string }[] = [
  { id: 'low', label: 'Rendah' },
  { id: 'medium', label: 'Sedang' },
  { id: 'high', label: 'Tinggi' },
];

const BRUSH_MODES: { id: WeightBrushSettings['mode']; label: string }[] = [
  { id: 'add', label: 'Tambah' },
  { id: 'subtract', label: 'Kurangi' },
  { id: 'smooth', label: 'Haluskan' },
];

const EASING_OPTIONS: { id: EasingType; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'easeInOut', label: 'Halus' },
  { id: 'bounce', label: 'Memantul' },
];

export function RightInspector({
  mode,
  image,
  mesh,
  bgConfig,
  meshSettings,
  skinningMethod,
  physicsEnabledGlobal,
  eyedropperActive,
  bones,
  ikChains,
  selectedBoneId,
  pose,
  hasCopiedPose,
  brush,
  clip,
  lipSync,
  activeViseme,
  micActive,
  eyeBlink,
  stageConfig,
  subtitleConfig,
  cameraFx,
  facePickTarget,
  selectedKeyframeId,
  onUploadFile,
  onLoadSample,
  onUpdateBgConfig,
  onToggleEyedropper,
  onUpdateMeshSettings,
  onChangeSkinningMethod,
  onToggleGlobalPhysics,
  onRegenerateMesh,
  onAutoFitHumanoid,
  onAddSecondaryPhysicsBones,
  onUpdateBonePhysics,
  onAddChildBone,
  onDeleteSelectedBone,
  onRenameBone,
  onRecomputeAutoWeights,
  onSelectBone,
  onUpdateBrush,
  onSetBoneRotation,
  onResetBonePose,
  onResetAllPose,
  onCopyPose,
  onPastePose,
  onMirrorPose,
  onFlipIKBend,
  onToggleIKEnabled,
  onCreateCustomIK,
  onAddKeyframeAtCurrent,
  onChangeClipDuration,
  onChangeExpression,
  onUpdateLipSync,
  onApplyTextLipSync,
  onSpeakTextPreview,
  onUploadLipSyncAudio,
  onToggleMicLipSync,
  onResampleMouthSkin,
  onUpdateEyeBlink,
  onResampleEyeSkin,
  onTestBlink,
  onUpdateStageConfig,
  onUploadStageBgImage,
  onClearStageBgImage,
  onUpdateSubtitleConfig,
  onUpdateCameraFx,
  onToggleFacePick,
  onChangeSelectedKeyframeEasing,
  onApplyPreset,
}: RightInspectorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const stageBgInputRef = useRef<HTMLInputElement | null>(null);
  const selectedBone = bones.find((b) => b.id === selectedBoneId) ?? bones[0] ?? null;
  const relatedIK = selectedBone
    ? ikChains.find((c) => c.boneIds.includes(selectedBone.id)) ?? null
    : null;
  const selectedKeyframe = clip.keyframes.find((k) => k.id === selectedKeyframeId) ?? null;

  const selectedRotDeg = selectedBone
    ? Math.round(((pose.rotations[selectedBone.id] ?? 0) * 180) / Math.PI)
    : 0;

  const bonePhysics = selectedBone?.physics ?? DEFAULT_BONE_PHYSICS;
  const rgbCss = `rgb(${bgConfig.targetColor[0]}, ${bgConfig.targetColor[1]}, ${bgConfig.targetColor[2]})`;

  return (
    <aside className="w-72 shrink-0 bg-[#171C28] border-l border-[#273043] flex flex-col overflow-y-auto select-none">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadLipSyncAudio(f);
          e.target.value = '';
        }}
      />
      <input
        ref={stageBgInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadStageBgImage(f);
          e.target.value = '';
        }}
      />

      {mode === 'mesh' && (
        <div className="p-4 space-y-5">
          <div>
            <h2
              className="text-sm font-semibold text-[#F1F5F9]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Sumber Karakter
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
              Unggah satu gambar PNG/WebP/JPG utuh tanpa perlu memotong bagian tubuh.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#3B82F6] text-white hover:bg-[#2563EB] transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah PNG</span>
              </button>
              <button
                type="button"
                onClick={onLoadSample}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043] transition-colors whitespace-nowrap"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Reset Contoh</span>
              </button>
            </div>
            {image && (
              <div className="mt-2.5 text-xs text-[#94A3B8] font-mono tabular-nums truncate">
                {image.fileName} · {image.width}×{image.height}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#273043] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F1F5F9]">Hapus Latar Otomatis</h3>
              <button
                type="button"
                onClick={() => onUpdateBgConfig({ enabled: !bgConfig.enabled })}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  bgConfig.enabled
                    ? 'bg-[#3B82F6]/20 text-[#60A5FA]'
                    : 'bg-[#11151E] text-[#64748B]'
                }`}
              >
                {bgConfig.enabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            {bgConfig.enabled && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#94A3B8]">Warna Latar</span>
                  <div className="flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded border border-[#475569] shrink-0"
                      style={{ backgroundColor: rgbCss }}
                    />
                    <button
                      type="button"
                      onClick={onToggleEyedropper}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                        eyedropperActive
                          ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                          : 'bg-[#1F2636] border-[#273043] text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      <Pipette className="w-3 h-3" />
                      <span>{eyedropperActive ? 'Klik Kanvas' : 'Pipet'}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-[#94A3B8]">Toleransi Warna</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {bgConfig.tolerance}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={90}
                    value={bgConfig.tolerance}
                    onChange={(e) => onUpdateBgConfig({ tolerance: Number(e.target.value) })}
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-[#94A3B8]">Kehalusan Tepi</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {bgConfig.feather} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    value={bgConfig.feather}
                    onChange={(e) => onUpdateBgConfig({ feather: Number(e.target.value) })}
                    className="w-full studio-slider"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#273043] space-y-3">
            <h3 className="text-xs font-semibold text-[#F1F5F9]">Automatic Mesh Generation</h3>

            <div>
              <span className="text-xs text-[#94A3B8] block mb-1.5">Kerapatan Jaring</span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#11151E] rounded-md">
                {DENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateMeshSettings({ density: opt.id })}
                    className={`py-1.5 text-xs font-medium rounded transition-colors ${
                      meshSettings.density === opt.id
                        ? 'bg-[#1F2636] text-[#F1F5F9]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-[#94A3B8]">Padding Tepi Siluet</span>
                <span className="font-mono tabular-nums text-[#F1F5F9]">
                  {meshSettings.padding} px
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={12}
                value={meshSettings.padding}
                onChange={(e) => onUpdateMeshSettings({ padding: Number(e.target.value) })}
                className="w-full studio-slider"
              />
            </div>

            {mesh && (
              <div className="flex items-center justify-between text-xs text-[#94A3B8] font-mono tabular-nums pt-1">
                <span>{mesh.vertices.length} simpul</span>
                <span aria-hidden="true">·</span>
                <span>{Math.floor(mesh.triangles.length / 3)} segitiga</span>
              </div>
            )}

            <button
              type="button"
              onClick={onRegenerateMesh}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1F2636] text-[#F1F5F9] hover:bg-[#273043] border border-[#273043] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Regenerasi Mesh & Binding</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'rig' && (
        <div className="p-4 space-y-5">
          <div>
            <h2
              className="text-sm font-semibold text-[#F1F5F9]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Pengaturan Skeleton
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
              Seret pangkal atau ujung sendi langsung di kanvas untuk menyesuaikan posisi tulang.
            </p>
            <div className="mt-3 space-y-2">
              <button
                type="button"
                onClick={onAutoFitHumanoid}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#3B82F6] text-white hover:bg-[#2563EB] transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Auto-Fit Rig Humanoid</span>
              </button>
              <button
                type="button"
                onClick={onAddSecondaryPhysicsBones}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1F2636] text-[#22D3EE] hover:bg-[#22D3EE]/15 border border-[#273043] transition-colors"
              >
                <Wind className="w-3.5 h-3.5" />
                <span>Tambah Fisika Rambut & Baju</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onAddChildBone}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Tulang</span>
                </button>
                <button
                  type="button"
                  onClick={onDeleteSelectedBone}
                  disabled={!selectedBone || selectedBone.parentId === null}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1F2636] text-[#F87171] hover:bg-[#EF4444]/15 border border-[#273043] disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              </div>
            </div>
          </div>

          {/* Skinning Engine Switcher (Dual-Quaternion vs LBS) */}
          <div className="pt-4 border-t border-[#273043] space-y-2">
            <h3 className="text-xs font-semibold text-[#F1F5F9]">Metode Deformasi Sendi</h3>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#11151E] rounded-md">
              <button
                type="button"
                onClick={() => onChangeSkinningMethod('dqs')}
                className={`py-1.5 text-xs font-medium rounded transition-colors ${
                  skinningMethod === 'dqs'
                    ? 'bg-[#3B82F6] text-white'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                Dual-Quaternion
              </button>
              <button
                type="button"
                onClick={() => onChangeSkinningMethod('lbs')}
                className={`py-1.5 text-xs font-medium rounded transition-colors ${
                  skinningMethod === 'lbs'
                    ? 'bg-[#1F2636] text-[#F1F5F9]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                Linear (LBS)
              </button>
            </div>
            <p className="text-[11px] text-[#64748B] leading-snug">
              Dual-Quaternion menjaga volume siku dan lutut tetap berisi tanpa gepeng saat ditekuk tajam.
            </p>
          </div>

          {selectedBone && (
            <div className="pt-4 border-t border-[#273043] space-y-3">
              <h3 className="text-xs font-semibold text-[#F1F5F9]">Tulang Terpilih</h3>
              <div>
                <label className="text-xs text-[#94A3B8] block mb-1">Nama Tulang</label>
                <input
                  type="text"
                  value={selectedBone.name}
                  onChange={(e) => onRenameBone(selectedBone.id, e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-[#11151E] border border-[#273043] rounded-md text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2 bg-[#11151E] rounded border border-[#273043]">
                  <span className="text-[#64748B] block text-[11px]">Pangkal (X, Y)</span>
                  <span className="font-mono tabular-nums text-[#F1F5F9]">
                    {Math.round(selectedBone.head.x)}, {Math.round(selectedBone.head.y)}
                  </span>
                </div>
                <div className="p-2 bg-[#11151E] rounded border border-[#273043]">
                  <span className="text-[#64748B] block text-[11px]">Panjang</span>
                  <span className="font-mono tabular-nums text-[#F1F5F9]">
                    {Math.round(
                      Math.hypot(
                        selectedBone.tail.x - selectedBone.head.x,
                        selectedBone.tail.y - selectedBone.head.y
                      )
                    )}{' '}
                    px
                  </span>
                </div>
              </div>

              {/* Per-bone Spring Physics Config */}
              {selectedBone.parentId !== null && (
                <div className="pt-3 border-t border-[#273043] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
                      <Wind className="w-3.5 h-3.5 text-[#22D3EE]" />
                      <span>Fisika Pegas</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBonePhysics(selectedBone.id, { enabled: !bonePhysics.enabled })
                      }
                      className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                        bonePhysics.enabled
                          ? 'bg-[#22D3EE]/20 text-[#22D3EE]'
                          : 'bg-[#11151E] text-[#64748B]'
                      }`}
                    >
                      {bonePhysics.enabled ? 'Aktif' : 'Mati'}
                    </button>
                  </div>

                  {bonePhysics.enabled && (
                    <div className="space-y-2.5">
                      <div>
                        <div className="flex justify-between text-[11px] mb-0.5">
                          <span className="text-[#94A3B8]">Kekakuan (Stiffness)</span>
                          <span className="font-mono tabular-nums text-[#F1F5F9]">
                            {Math.round(bonePhysics.stiffness)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={150}
                          value={bonePhysics.stiffness}
                          onChange={(e) =>
                            onUpdateBonePhysics(selectedBone.id, {
                              stiffness: Number(e.target.value),
                            })
                          }
                          className="w-full studio-slider"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] mb-0.5">
                          <span className="text-[#94A3B8]">Redaman (Damping)</span>
                          <span className="font-mono tabular-nums text-[#F1F5F9]">
                            {bonePhysics.damping.toFixed(1)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={180}
                          value={Math.round(bonePhysics.damping * 10)}
                          onChange={(e) =>
                            onUpdateBonePhysics(selectedBone.id, {
                              damping: Number(e.target.value) / 10,
                            })
                          }
                          className="w-full studio-slider"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] mb-0.5">
                          <span className="text-[#94A3B8]">Batas Ayunan</span>
                          <span className="font-mono tabular-nums text-[#F1F5F9]">
                            ±{bonePhysics.maxAngleDeg}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={70}
                          value={bonePhysics.maxAngleDeg}
                          onChange={(e) =>
                            onUpdateBonePhysics(selectedBone.id, {
                              maxAngleDeg: Number(e.target.value),
                            })
                          }
                          className="w-full studio-slider"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* IK Controls */}
          <div className="pt-4 border-t border-[#273043] space-y-2.5">
            <h3 className="text-xs font-semibold text-[#F1F5F9]">Inverse Kinematics (IK)</h3>
            {relatedIK ? (
              <div className="space-y-2">
                <div className="text-xs text-[#94A3B8]">
                  Terhubung ke <span className="text-[#FBBF24] font-medium">{relatedIK.name}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleIKEnabled(relatedIK.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      relatedIK.enabled
                        ? 'bg-[#F59E0B]/15 border-[#F59E0B]/50 text-[#FBBF24]'
                        : 'bg-[#11151E] border-[#273043] text-[#94A3B8]'
                    }`}
                  >
                    {relatedIK.enabled ? 'IK Aktif' : 'IK Nonaktif'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onFlipIKBend(relatedIK.id)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1F2636] text-[#F1F5F9] hover:bg-[#273043] border border-[#273043]"
                  >
                    Balik Tekukan
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={onCreateCustomIK}
                disabled={!selectedBone || !selectedBone.parentId}
                className="w-full px-3 py-2 text-xs font-medium rounded-md bg-[#1F2636] text-[#FBBF24] hover:bg-[#F59E0B]/15 border border-[#273043] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Buat Target IK dari Tulang Ini
              </button>
            )}
          </div>

          <div className="pt-4 border-t border-[#273043]">
            <button
              type="button"
              onClick={onRecomputeAutoWeights}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1F2636] text-[#F1F5F9] hover:bg-[#273043] border border-[#273043]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Hitung Ulang Bobot Geodesik</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'weight' && (
        <div className="p-4 space-y-5">
          <div>
            <h2
              className="text-sm font-semibold text-[#F1F5F9]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Brush Weight Painting
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
              Sapukan kuas di kanvas untuk menambah, mengurangi, atau menghaluskan pengaruh tulang pada area sendi.
            </p>
          </div>

          <div>
            <label className="text-xs text-[#94A3B8] block mb-1.5">Tulang Target</label>
            <select
              value={selectedBone?.id ?? ''}
              onChange={(e) => onSelectBone(e.target.value)}
              className="w-full px-2.5 py-2 text-xs bg-[#11151E] border border-[#273043] rounded-md text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
            >
              {bones.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="text-xs text-[#94A3B8] block mb-1.5">Mode Kuas</span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#11151E] rounded-md">
              {BRUSH_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateBrush({ mode: m.id })}
                  className={`py-1.5 text-xs font-medium rounded transition-colors ${
                    brush.mode === m.id
                      ? 'bg-[#3B82F6] text-white'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-[#94A3B8]">Radius Kuas</span>
                <span className="font-mono tabular-nums text-[#F1F5F9]">
                  {Math.round(brush.radius)} px
                </span>
              </div>
              <input
                type="range"
                min={14}
                max={160}
                value={brush.radius}
                onChange={(e) => onUpdateBrush({ radius: Number(e.target.value) })}
                className="w-full studio-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-[#94A3B8]">Kekuatan Sapuan</span>
                <span className="font-mono tabular-nums text-[#F1F5F9]">
                  {Math.round(brush.strength * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(brush.strength * 100)}
                onChange={(e) => onUpdateBrush({ strength: Number(e.target.value) / 100 })}
                className="w-full studio-slider"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#273043] space-y-1.5">
            <span className="text-xs text-[#94A3B8] block">Skala Pengaruh (Heatmap)</span>
            <div
              className="h-2.5 w-full rounded"
              style={{
                background:
                  'linear-gradient(90deg, #1E3A8A 0%, #06B6D4 30%, #22C55E 55%, #F59E0B 80%, #EF4444 100%)',
              }}
            />
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#64748B]">
              <span>0%</span>
              <span>50%</span>
              <span>100%</span>
            </div>
          </div>

          {selectedBone && (
            <div className="pt-4 border-t border-[#273043] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F1F5F9]">Uji Tekuk Sendi</span>
                <button
                  type="button"
                  onClick={() => onResetBonePose(selectedBone.id)}
                  className="text-[11px] text-[#3B82F6] hover:underline"
                >
                  Reset
                </button>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#94A3B8] truncate">{selectedBone.name}</span>
                <span className="font-mono tabular-nums text-[#F1F5F9]">{selectedRotDeg}°</span>
              </div>
              <input
                type="range"
                min={-140}
                max={140}
                value={selectedRotDeg}
                onChange={(e) =>
                  onSetBoneRotation(selectedBone.id, (Number(e.target.value) * Math.PI) / 180)
                }
                className="w-full studio-slider"
              />
            </div>
          )}

          <div className="pt-3 border-t border-[#273043]">
            <button
              type="button"
              onClick={onRecomputeAutoWeights}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1F2636] text-[#F1F5F9] hover:bg-[#273043] border border-[#273043]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset ke Auto-Weight Geodesik</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'animate' && (
        <div className="p-4 space-y-5">
          <div>
            <h2
              className="text-sm font-semibold text-[#F1F5F9]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Kontrol Pose & IK
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
              Tarik berlian kuning untuk IK, seret tulang untuk rotasi FK, atau geser Pinggul untuk memindah karakter.
            </p>

            {/* Copy / Paste / Mirror Pose Bar */}
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={onCopyPose}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium rounded bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043]"
                title="Salin pose saat ini"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin</span>
              </button>
              <button
                type="button"
                onClick={onPastePose}
                disabled={!hasCopiedPose}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium rounded bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043] disabled:opacity-35 disabled:cursor-not-allowed"
                title="Tempel pose tersalin"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Tempel</span>
              </button>
              <button
                type="button"
                onClick={onMirrorPose}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium rounded bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043]"
                title="Cerminkan pose kiri ↔ kanan"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                <span>Cermin</span>
              </button>
            </div>
          </div>

          {/* Facial Expression Selector */}
          <div className="pt-3 border-t border-[#273043] space-y-2">
            <h3 className="text-xs font-semibold text-[#F1F5F9]">Ekspresi Wajah</h3>
            <div className="grid grid-cols-3 gap-1">
              {(Object.keys(EXPRESSION_LABELS) as FacialExpression[]).map((expr) => (
                <button
                  key={expr}
                  type="button"
                  onClick={() => onChangeExpression(expr)}
                  className={`py-1.5 px-1 text-[11px] font-medium rounded border transition-colors truncate ${
                    clip.expression === expr
                      ? 'bg-[#3B82F6]/20 border-[#3B82F6] text-[#F1F5F9]'
                      : 'bg-[#11151E] border-[#273043] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {EXPRESSION_LABELS[expr].split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          {/* Lip-Sync Mulut Section */}
          <div className="pt-3 border-t border-[#273043] space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
                <MessageSquareText className="w-3.5 h-3.5 text-[#F472B6]" />
                <span>Lip-Sync Mulut</span>
              </h3>
              <button
                type="button"
                onClick={() => onUpdateLipSync({ enabled: !lipSync.enabled })}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  lipSync.enabled
                    ? 'bg-[#F472B6]/20 text-[#F472B6]'
                    : 'bg-[#11151E] text-[#64748B]'
                }`}
              >
                {lipSync.enabled ? 'Aktif' : 'Mati'}
              </button>
            </div>

            {lipSync.enabled && (
              <div className="space-y-3">
                {/* Source Mode Tabs */}
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#11151E] rounded-md">
                  {(
                    [
                      { id: 'text', label: 'Teks' },
                      { id: 'audio', label: 'Audio' },
                      { id: 'mic', label: 'Mic Live' },
                    ] as { id: LipSyncSource; label: string }[]
                  ).map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => onUpdateLipSync({ source: src.id })}
                      className={`py-1 text-[11px] font-medium rounded transition-colors ${
                        lipSync.source === src.id
                          ? 'bg-[#1F2636] text-[#F1F5F9]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>

                {/* Live Viseme Bar */}
                <div className="grid grid-cols-6 gap-1">
                  {(['closed', 'A', 'I', 'U', 'E', 'O'] as Viseme[]).map((v) => (
                    <div
                      key={v}
                      className={`py-1 text-center text-[10px] font-mono rounded border transition-colors ${
                        activeViseme === v
                          ? 'bg-[#F472B6]/25 border-[#F472B6] text-[#FBCFE8] font-semibold'
                          : 'bg-[#11151E] border-[#273043] text-[#64748B]'
                      }`}
                    >
                      {v === 'closed' ? '—' : v}
                    </div>
                  ))}
                </div>

                {/* Mouth Style Selector */}
                <div className="space-y-1.5">
                  <div className="text-[11px] text-[#94A3B8]">Gaya Mulut</div>
                  <div className="grid grid-cols-2 gap-1">
                    {MOUTH_STYLE_OPTIONS.map((opt) => {
                      const active = (lipSync.mouthStyle ?? '3d_chibi') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateLipSync({ mouthStyle: opt.id })}
                          className={`py-1.5 px-2 text-[11px] font-medium rounded border transition-colors truncate ${
                            active
                              ? 'bg-[#F472B6]/20 border-[#F472B6] text-[#FBCFE8]'
                              : 'bg-[#11151E] border-[#273043] text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Source-specific controls */}
                {lipSync.source === 'text' && (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={lipSync.scriptText}
                      onChange={(e) => onUpdateLipSync({ scriptText: e.target.value })}
                      placeholder="Ketik kalimat ucapan karakter..."
                      className="w-full px-2.5 py-1.5 text-xs bg-[#11151E] border border-[#273043] rounded-md text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6] resize-none"
                    />
                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-[#94A3B8]">Kecepatan Ucapan</span>
                        <span className="font-mono tabular-nums text-[#F1F5F9]">
                          {lipSync.speechRate.toFixed(1)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={16}
                        value={Math.round(lipSync.speechRate * 10)}
                        onChange={(e) =>
                          onUpdateLipSync({ speechRate: Number(e.target.value) / 10 })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={onApplyTextLipSync}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium rounded bg-[#3B82F6] text-white hover:bg-[#2563EB] transition-colors whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Terapkan</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSpeakTextPreview}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium rounded bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043] transition-colors whitespace-nowrap"
                        title="Putar suara TTS browser sambil menggerakkan mulut"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Tes Suara</span>
                      </button>
                    </div>
                  </div>
                )}

                {lipSync.source === 'audio' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#3B82F6] text-white hover:bg-[#2563EB] transition-colors"
                    >
                      <FileAudio className="w-3.5 h-3.5" />
                      <span>Unggah Audio (MP3 / WAV)</span>
                    </button>
                    {lipSync.audioFileName ? (
                      <div className="px-2.5 py-1.5 bg-[#11151E] border border-[#273043] rounded text-[11px] font-mono text-[#93C5FD] truncate">
                        {lipSync.audioFileName}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#64748B] leading-snug">
                        Unggah rekaman suara untuk sinkronisasi mulut otomatis & ikut terbawa saat ekspor video.
                      </p>
                    )}
                  </div>
                )}

                {lipSync.source === 'mic' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={onToggleMicLipSync}
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors ${
                        micActive
                          ? 'bg-[#EF4444] text-white hover:bg-[#DC2626]'
                          : 'bg-[#1F2636] text-[#F1F5F9] hover:bg-[#273043] border border-[#273043]'
                      }`}
                    >
                      {micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{micActive ? 'Hentikan Mikrofon' : 'Mulai Mic Live'}</span>
                    </button>
                    <p className="text-[11px] text-[#64748B] leading-snug">
                      Bicaralah ke mikrofon untuk menggerakkan mulut karakter secara langsung (real-time).
                    </p>
                  </div>
                )}

                {/* Mouth Position & Scale Calibration */}
                <div className="pt-2 border-t border-[#273043]/70 space-y-2">
                  <button
                    type="button"
                    onClick={() => onToggleFacePick('mouth')}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                      facePickTarget === 'mouth'
                        ? 'bg-[#F472B6]/20 border-[#F472B6] text-[#FBCFE8]'
                        : 'bg-[#1F2636] border-[#273043] text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>
                      {facePickTarget === 'mouth'
                        ? 'Klik Mulut di Kanvas...'
                        : 'Klik Posisi Mulut di Kanvas'}
                    </span>
                  </button>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="text-[#94A3B8]">Posisi Mulut (Y)</span>
                      <span className="font-mono tabular-nums text-[#F1F5F9]">
                        {Math.round(lipSync.mouthOffsetY * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={46}
                      value={Math.round(lipSync.mouthOffsetY * 100)}
                      onChange={(e) =>
                        onUpdateLipSync({ mouthOffsetY: Number(e.target.value) / 100 })
                      }
                      className="w-full studio-slider"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-[#94A3B8]">Geser X</span>
                        <span className="font-mono tabular-nums text-[#F1F5F9]">
                          {Math.round(lipSync.mouthOffsetX * 100)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-20}
                        max={20}
                        value={Math.round(lipSync.mouthOffsetX * 100)}
                        onChange={(e) =>
                          onUpdateLipSync({ mouthOffsetX: Number(e.target.value) / 100 })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-[#94A3B8]">Ukuran</span>
                        <span className="font-mono tabular-nums text-[#F1F5F9]">
                          {Math.round(lipSync.mouthScale * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={55}
                        max={165}
                        value={Math.round(lipSync.mouthScale * 100)}
                        onChange={(e) =>
                          onUpdateLipSync({ mouthScale: Number(e.target.value) / 100 })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lipSync.coverOriginalMouth}
                        onChange={(e) =>
                          onUpdateLipSync({ coverOriginalMouth: e.target.checked })
                        }
                        className="accent-[#F472B6]"
                      />
                      <span>Tutup mulut asli</span>
                    </label>
                    <button
                      type="button"
                      onClick={onResampleMouthSkin}
                      className="text-[11px] text-[#60A5FA] hover:underline whitespace-nowrap"
                      title="Ambil ulang warna kulit wajah di sekitar posisi mulut"
                    >
                      Auto warna kulit
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Kedip Mata Otomatis Section */}
          <div className="pt-3 border-t border-[#273043] space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Kedip Mata Otomatis</span>
              </h3>
              <button
                type="button"
                onClick={() => onUpdateEyeBlink({ enabled: !eyeBlink.enabled })}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  eyeBlink.enabled
                    ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                    : 'bg-[#11151E] text-[#64748B]'
                }`}
              >
                {eyeBlink.enabled ? 'Aktif' : 'Mati'}
              </button>
            </div>

            {eyeBlink.enabled && (
              <div className="space-y-2.5">
                {/* Blink Style */}
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#11151E] rounded-md">
                  {(
                    [
                      { id: 'auto', label: 'Ekspresi' },
                      { id: 'natural', label: 'Natural' },
                      { id: 'happy', label: 'Senyum ^ ^' },
                    ] as { id: EyeBlinkStyle; label: string }[]
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onUpdateEyeBlink({ style: st.id })}
                      className={`py-1 text-[11px] font-medium rounded transition-colors ${
                        eyeBlink.style === st.id
                          ? 'bg-[#1F2636] text-[#F1F5F9]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="text-[#94A3B8]">Interval Kedip</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {eyeBlink.interval.toFixed(1)} dtk
                    </span>
                  </div>
                  <input
                    type="range"
                    min={16}
                    max={60}
                    step={2}
                    value={Math.round(eyeBlink.interval * 10)}
                    onChange={(e) => onUpdateEyeBlink({ interval: Number(e.target.value) / 10 })}
                    className="w-full studio-slider"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => onToggleFacePick('eyes')}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                    facePickTarget === 'eyes'
                      ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#BAE6FD]'
                      : 'bg-[#1F2636] border-[#273043] text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>
                    {facePickTarget === 'eyes'
                      ? 'Klik Salah Satu Mata di Kanvas...'
                      : 'Klik Posisi Mata di Kanvas'}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="text-[#94A3B8]">Posisi Y</span>
                      <span className="font-mono tabular-nums text-[#F1F5F9]">
                        {Math.round(eyeBlink.eyeOffsetY * 100)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-24}
                      max={14}
                      value={Math.round(eyeBlink.eyeOffsetY * 100)}
                      onChange={(e) =>
                        onUpdateEyeBlink({ eyeOffsetY: Number(e.target.value) / 100 })
                      }
                      className="w-full studio-slider"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="text-[#94A3B8]">Jarak Mata</span>
                      <span className="font-mono tabular-nums text-[#F1F5F9]">
                        {Math.round(eyeBlink.eyeSpacing * 100)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={34}
                      value={Math.round(eyeBlink.eyeSpacing * 100)}
                      onChange={(e) =>
                        onUpdateEyeBlink({ eyeSpacing: Number(e.target.value) / 100 })
                      }
                      className="w-full studio-slider"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="text-[#94A3B8]">Ukuran Kelopak</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {Math.round(eyeBlink.eyeScale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={155}
                    value={Math.round(eyeBlink.eyeScale * 100)}
                    onChange={(e) => onUpdateEyeBlink({ eyeScale: Number(e.target.value) / 100 })}
                    className="w-full studio-slider"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={eyeBlink.doubleBlink}
                      onChange={(e) => onUpdateEyeBlink({ doubleBlink: e.target.checked })}
                      className="accent-[#38BDF8]"
                    />
                    <span>Kedip ganda</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onTestBlink}
                      className="text-[11px] text-[#38BDF8] hover:underline whitespace-nowrap"
                    >
                      Tes Kedip
                    </button>
                    <button
                      type="button"
                      onClick={onResampleEyeSkin}
                      className="text-[11px] text-[#60A5FA] hover:underline whitespace-nowrap"
                      title="Ambil ulang warna kulit wajah di sekitar area mata"
                    >
                      Auto kulit
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Panggung & Rasio Layar Section */}
          <div className="pt-3 border-t border-[#273043] space-y-2.5">
            <h3 className="text-xs font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-[#A78BFA]" />
              <span>Panggung & Rasio Layar</span>
            </h3>

            {/* Aspect Ratio Presets */}
            <div className="grid grid-cols-4 gap-1">
              {ASPECT_RATIO_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateStageConfig({ aspectRatio: opt.id })}
                  className={`py-1.5 px-1 rounded border text-center transition-colors ${
                    stageConfig.aspectRatio === opt.id
                      ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F1F5F9]'
                      : 'bg-[#11151E] border-[#273043] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                  title={`${opt.label} (${opt.sub})`}
                >
                  <div className="text-[11px] font-mono font-semibold">{opt.label}</div>
                  <div className="text-[9px] text-[#64748B] truncate">{opt.sub}</div>
                </button>
              ))}
            </div>

            {/* Stage Backdrop Swatches */}
            <div className="space-y-1.5">
              <span className="text-[11px] text-[#94A3B8] block">Latar Belakang Panggung</span>
              <div className="grid grid-cols-6 gap-1.5">
                {STAGE_BG_OPTIONS.map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => onUpdateStageConfig({ bgType: bg.id })}
                    title={bg.label}
                    className={`h-7 rounded border transition-all ${
                      stageConfig.bgType === bg.id
                        ? 'border-[#F1F5F9] ring-1 ring-[#8B5CF6]'
                        : 'border-[#273043] hover:border-[#64748B]'
                    }`}
                    style={{ background: bg.previewCss }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => stageBgInputRef.current?.click()}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                    stageConfig.bgType === 'image'
                      ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F1F5F9]'
                      : 'bg-[#1F2636] border-[#273043] text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{stageConfig.bgImageName ? 'Ganti Latar' : 'Unggah Latar'}</span>
                </button>
                {stageConfig.bgImageDataUrl && (
                  <button
                    type="button"
                    onClick={onClearStageBgImage}
                    className="p-1.5 rounded bg-[#11151E] border border-[#273043] text-[#94A3B8] hover:text-[#F87171]"
                    title="Hapus gambar latar"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {stageConfig.bgImageName && stageConfig.bgType === 'image' && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                  <span className="truncate font-mono text-[#C4B5FD]">{stageConfig.bgImageName}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateStageConfig({
                        bgFit: stageConfig.bgFit === 'cover' ? 'contain' : 'cover',
                      })
                    }
                    className="text-[#60A5FA] hover:underline whitespace-nowrap"
                  >
                    {stageConfig.bgFit === 'cover' ? 'Isi Penuh' : 'Muat Utuh'}
                  </button>
                </div>
              )}
            </div>

            {/* Character Scale & Vertical Framing inside Stage */}
            {(stageConfig.aspectRatio !== 'auto' || stageConfig.bgType !== 'transparent') && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="text-[#94A3B8]">Skala Char</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {Math.round(stageConfig.charScale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={140}
                    value={Math.round(stageConfig.charScale * 100)}
                    onChange={(e) =>
                      onUpdateStageConfig({ charScale: Number(e.target.value) / 100 })
                    }
                    className="w-full studio-slider"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="text-[#94A3B8]">Posisi Y</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {Math.round(stageConfig.charOffsetY * 100)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    value={Math.round(stageConfig.charOffsetY * 100)}
                    onChange={(e) =>
                      onUpdateStageConfig({ charOffsetY: Number(e.target.value) / 100 })
                    }
                    className="w-full studio-slider"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Subtitle & Balon Dialog Section */}
          <div className="pt-3 border-t border-[#273043] space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
                <Captions className="w-3.5 h-3.5 text-[#FBBF24]" />
                <span>Subtitle &amp; Balon Dialog</span>
              </h3>
              <button
                type="button"
                onClick={() => onUpdateSubtitleConfig({ enabled: !subtitleConfig.enabled })}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  subtitleConfig.enabled
                    ? 'bg-[#FBBF24]/20 text-[#FBBF24]'
                    : 'bg-[#11151E] text-[#64748B]'
                }`}
              >
                {subtitleConfig.enabled ? 'Aktif' : 'Mati'}
              </button>
            </div>

            {subtitleConfig.enabled && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#11151E] rounded-md">
                  {SUBTITLE_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSubtitleConfig({ style: opt.id })}
                      className={`py-1 text-[11px] font-medium rounded transition-colors truncate ${
                        subtitleConfig.style === opt.id
                          ? 'bg-[#1F2636] text-[#F1F5F9]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subtitleConfig.syncWithLipSync}
                    onChange={(e) =>
                      onUpdateSubtitleConfig({ syncWithLipSync: e.target.checked })
                    }
                    className="accent-[#FBBF24]"
                  />
                  <span>Sinkron otomatis dengan teks Lip-Sync</span>
                </label>

                {!subtitleConfig.syncWithLipSync && (
                  <textarea
                    rows={2}
                    value={subtitleConfig.customText}
                    onChange={(e) => onUpdateSubtitleConfig({ customText: e.target.value })}
                    placeholder="Ketik teks subtitle atau balon ucapan..."
                    className="w-full px-2.5 py-1.5 text-xs bg-[#11151E] border border-[#273043] rounded-md text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6] resize-none"
                  />
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="text-[#94A3B8]">Ukuran Teks</span>
                      <span className="font-mono tabular-nums text-[#F1F5F9]">
                        {Math.round(subtitleConfig.fontScale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={70}
                      max={150}
                      value={Math.round(subtitleConfig.fontScale * 100)}
                      onChange={(e) =>
                        onUpdateSubtitleConfig({ fontScale: Number(e.target.value) / 100 })
                      }
                      className="w-full studio-slider"
                    />
                  </div>
                  {subtitleConfig.style === 'comic_bubble' ? (
                    <div>
                      <div className="text-[11px] text-[#94A3B8] mb-0.5">Sisi Balon</div>
                      <div className="grid grid-cols-2 gap-1">
                        {(['left', 'right'] as const).map((side) => (
                          <button
                            key={side}
                            type="button"
                            onClick={() => onUpdateSubtitleConfig({ bubbleSide: side })}
                            className={`py-1 text-[11px] font-medium rounded border transition-colors ${
                              subtitleConfig.bubbleSide === side
                                ? 'bg-[#FBBF24]/20 border-[#FBBF24] text-[#FDE68A]'
                                : 'bg-[#11151E] border-[#273043] text-[#94A3B8]'
                            }`}
                          >
                            {side === 'left' ? 'Kiri' : 'Kanan'}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-[#94A3B8]">Posisi Y</span>
                        <span className="font-mono tabular-nums text-[#F1F5F9]">
                          {Math.round(subtitleConfig.positionY * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={14}
                        max={92}
                        value={Math.round(subtitleConfig.positionY * 100)}
                        onChange={(e) =>
                          onUpdateSubtitleConfig({ positionY: Number(e.target.value) / 100 })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                  )}
                </div>

                {subtitleConfig.style !== 'comic_bubble' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#94A3B8]">Warna Kata Aktif</span>
                    <div className="flex items-center gap-1.5">
                      {SUBTITLE_HIGHLIGHT_SWATCHES.map((sw) => (
                        <button
                          key={sw.color}
                          type="button"
                          title={sw.label}
                          onClick={() => onUpdateSubtitleConfig({ highlightColor: sw.color })}
                          className={`w-5 h-5 rounded border transition-all ${
                            subtitleConfig.highlightColor === sw.color
                              ? 'border-white scale-110'
                              : 'border-[#273043] opacity-75 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: sw.color }}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Efek Kamera Sinematik Section */}
          <div className="pt-3 border-t border-[#273043] space-y-2.5">
            <h3 className="text-xs font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
              <Video className="w-3.5 h-3.5 text-[#34D399]" />
              <span>Efek Kamera Sinematik</span>
            </h3>
            <div className="grid grid-cols-3 gap-1">
              {CAMERA_FX_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateCameraFx({ preset: opt.id })}
                  className={`py-1.5 px-1 text-[11px] font-medium rounded border transition-colors truncate ${
                    cameraFx.preset === opt.id
                      ? 'bg-[#10B981]/20 border-[#10B981] text-[#A7F3D0]'
                      : 'bg-[#11151E] border-[#273043] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {cameraFx.preset !== 'none' && (
              <div className="space-y-2 pt-0.5">
                <div>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="text-[#94A3B8]">Intensitas Kamera</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {Math.round(cameraFx.intensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={200}
                    step={5}
                    value={Math.round(cameraFx.intensity * 100)}
                    onChange={(e) =>
                      onUpdateCameraFx({ intensity: Number(e.target.value) / 100 })
                    }
                    className="w-full studio-slider"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cameraFx.focusHead}
                    onChange={(e) => onUpdateCameraFx({ focusHead: e.target.checked })}
                    className="accent-[#10B981]"
                  />
                  <span>Fokus zoom ke area wajah</span>
                </label>
              </div>
            )}
          </div>

          {/* Global Physics Toggle */}
          <div className="pt-3 border-t border-[#273043] flex items-center justify-between">
            <span className="text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>Simulasi Fisika Pegas</span>
            </span>
            <button
              type="button"
              onClick={onToggleGlobalPhysics}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                physicsEnabledGlobal
                  ? 'bg-[#22D3EE]/20 text-[#22D3EE]'
                  : 'bg-[#11151E] text-[#64748B]'
              }`}
            >
              {physicsEnabledGlobal ? 'Aktif' : 'Mati'}
            </button>
          </div>

          {selectedBone && (
            <div className="pt-3 border-t border-[#273043] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F1F5F9] truncate">
                  {selectedBone.name}
                </span>
                <span className="text-xs font-mono tabular-nums text-[#60A5FA]">
                  {selectedRotDeg}°
                </span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                value={selectedRotDeg}
                onChange={(e) =>
                  onSetBoneRotation(selectedBone.id, (Number(e.target.value) * Math.PI) / 180)
                }
                className="w-full studio-slider"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onResetBonePose(selectedBone.id)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043]"
                >
                  Reset Tulang
                </button>
                <button
                  type="button"
                  onClick={onResetAllPose}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043]"
                >
                  Reset Pose
                </button>
              </div>
            </div>
          )}

          {/* Keyframe & Clip Controls */}
          <div className="pt-4 border-t border-[#273043] space-y-3">
            <h3 className="text-xs font-semibold text-[#F1F5F9]">Klip & Keyframe</h3>
            <button
              type="button"
              onClick={onAddKeyframeAtCurrent}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#F59E0B] text-[#0B0E14] hover:bg-[#D97706] font-semibold transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Simpan Keyframe di Playhead</span>
            </button>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-[#94A3B8]">Durasi Klip</span>
                <span className="font-mono tabular-nums text-[#F1F5F9]">
                  {clip.duration.toFixed(1)} dtk
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={60}
                step={2}
                value={Math.round(clip.duration * 10)}
                onChange={(e) => onChangeClipDuration(Number(e.target.value) / 10)}
                className="w-full studio-slider"
              />
            </div>

            {selectedKeyframe && (
              <div>
                <span className="text-xs text-[#94A3B8] block mb-1.5">
                  Kurva Easing (Keyframe {selectedKeyframe.time.toFixed(2)} dtk)
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#11151E] rounded-md">
                  {EASING_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeSelectedKeyframeEasing(opt.id)}
                      className={`py-1.5 text-xs font-medium rounded transition-colors ${
                        selectedKeyframe.easing === opt.id
                          ? 'bg-[#1F2636] text-[#F1F5F9]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#273043] space-y-2">
            <h3 className="text-xs font-semibold text-[#F1F5F9]">Preset Gerakan Cepat</h3>
            <div className="grid grid-cols-1 gap-1.5">
              {ANIMATION_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onApplyPreset(p.id)}
                  className={`flex items-center justify-between px-3 py-2 text-xs font-medium rounded-md border transition-colors ${
                    clip.activePreset === p.id
                      ? 'bg-[#3B82F6]/15 border-[#3B82F6] text-[#F1F5F9]'
                      : 'bg-[#11151E] border-[#273043] text-[#CBD5E1] hover:border-[#3B4761]'
                  }`}
                >
                  <span>{p.name}</span>
                  <span className="font-mono tabular-nums text-[11px] text-[#64748B]">
                    {p.duration.toFixed(1)}s
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
