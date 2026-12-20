import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimationClip,
  BgRemovalConfig,
  Bone,
  BonePhysicsConfig,
  CameraFxConfig,
  EasingType,
  EyeBlinkConfig,
  FacePickTarget,
  FacialExpression,
  IKChain,
  LipSyncConfig,
  MeshSettings,
  PoseState,
  ProcessedImage,
  PromptEngineMode,
  RigMesh,
  SerializedProject,
  SkinningMethod,
  StageConfig,
  StorySegment,
  StudioMode,
  SubtitleConfig,
  TimelineMode,
  Vec2,
  VertexWeight,
  ViewportOptions,
  Viseme,
  WeightBrushSettings,
} from './types/rig';
import {
  createSourceCanvas,
  detectInitialBgConfig,
  loadImageElement,
  processImageWithBgConfig,
  samplePixelColor,
} from './engine/imageProcessor';
import { generateAutoMesh } from './engine/meshGenerator';
import {
  BONE_COLORS,
  clonePose,
  computeWorldBones,
  createAutoFitHumanoidRig,
  createEmptyPose,
  createSecondaryPhysicsBones,
  mirrorPoseLeftRight,
  normalizeAngle,
} from './engine/skeleton';
import { solveChainIK } from './engine/ikSolver';
import {
  applyWeightBrush,
  computeAutoWeights,
  deformMeshVertices,
} from './engine/skinning';
import { BonePhysicsSimulator, DEFAULT_BONE_PHYSICS } from './engine/physics';
import { buildPresetClip, evaluateClipAtTime } from './engine/timeline';
import {
  generateGeminiPromptAnimation,
  generateOfflinePromptAnimation,
} from './engine/promptAnimator';
import {
  analyzeMicAudioFrame,
  buildVisemesFromIndonesianText,
  createDefaultLipSyncConfig,
  evaluateVisemeAtTime,
  extractVisemesFromAudioBuffer,
  sampleMouthSkinColor,
} from './engine/lipSync';
import {
  createDefaultEyeBlinkConfig,
  evaluateBlinkClosure,
  sampleEyeSkinColor,
} from './engine/eyeBlink';
import {
  evaluateStoryAtTime,
  resolveStoryTimeline,
} from './engine/storySequencer';
import { createDefaultStageConfig } from './engine/stageRenderer';
import {
  createDefaultCameraFxConfig,
  createDefaultSubtitleConfig,
} from './engine/cinemaEffects';
import {
  clearAutosaveProject,
  downloadProjectFile,
  loadAutosaveProject,
  readProjectFile,
  saveAutosaveProject,
} from './engine/projectStorage';
import { TopBar } from './components/TopBar';
import { LeftSidebar } from './components/LeftSidebar';
import { PromptBar } from './components/PromptBar';
import { ViewportCanvas } from './components/ViewportCanvas';
import { RightInspector } from './components/RightInspector';
import { TimelineDock } from './components/TimelineDock';
import { ExportModal } from './components/ExportModal';

const DEFAULT_SAMPLE_URL = '/assets/aistudio/image_47e02d8c.png';
const DEFAULT_SAMPLE_NAME = 'karakter-contoh.png';
const MAX_HISTORY = 40;

interface HistorySnapshot {
  bones: Bone[];
  ikChains: IKChain[];
  weights: VertexWeight[][] | null;
  pose: PoseState;
  clip: AnimationClip;
}

function cloneSnapshot(s: HistorySnapshot): HistorySnapshot {
  return {
    bones: s.bones.map((b) => ({
      ...b,
      head: { ...b.head },
      tail: { ...b.tail },
      physics: b.physics ? { ...b.physics } : undefined,
    })),
    ikChains: s.ikChains.map((c) => ({ ...c, boneIds: [...c.boneIds] })),
    weights: s.weights ? s.weights.map((wl) => wl.map((w) => ({ ...w }))) : null,
    pose: clonePose(s.pose),
    clip: {
      ...s.clip,
      keyframes: s.clip.keyframes.map((k) => ({ ...k, pose: clonePose(k.pose) })),
    },
  };
}

export default function App() {
  const [mode, setMode] = useState<StudioMode>('animate');
  const [isLoading, setIsLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [lastSavedText, setLastSavedText] = useState<string | null>(null);

  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceMetaRef = useRef<{ url: string; fileName: string }>({
    url: DEFAULT_SAMPLE_URL,
    fileName: DEFAULT_SAMPLE_NAME,
  });
  const hydratedRef = useRef(false);

  const [bgConfig, setBgConfig] = useState<BgRemovalConfig>({
    enabled: true,
    targetColor: [0, 0, 0],
    tolerance: 14,
    feather: 2,
    autoDetected: true,
  });
  const [eyedropperActive, setEyedropperActive] = useState(false);

  const [processedImage, setProcessedImage] = useState<ProcessedImage | null>(null);
  const [meshSettings, setMeshSettings] = useState<MeshSettings>({
    density: 'medium',
    padding: 5,
  });
  const [skinningMethod, setSkinningMethod] = useState<SkinningMethod>('dqs');
  const [physicsEnabledGlobal, setPhysicsEnabledGlobal] = useState(true);
  const [mesh, setMesh] = useState<RigMesh | null>(null);

  // Rig & IK state
  const [bones, setBones] = useState<Bone[]>([]);
  const [ikChains, setIkChains] = useState<IKChain[]>([]);
  const [selectedBoneId, setSelectedBoneId] = useState<string | null>('arm_r_lower');
  const [selectedIKId, setSelectedIKId] = useState<string | null>('ik_hand_r');

  // Pose, Clipboard & Animation state
  const [pose, setPose] = useState<PoseState>({ rootOffset: { x: 0, y: 0 }, rotations: {} });
  const [simulatedPose, setSimulatedPose] = useState<PoseState | null>(null);
  const copiedPoseRef = useRef<PoseState | null>(null);
  const [hasCopiedPose, setHasCopiedPose] = useState(false);

  const [clip, setClip] = useState<AnimationClip>({
    id: 'clip_init',
    name: 'Lambaikan Tangan',
    duration: 2.0,
    fps: 30,
    keyframes: [],
    activePreset: 'wave',
    expression: 'happy',
  });
  const [clips, setClips] = useState<AnimationClip[]>([]);
  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState(false);
  const [promptSummary, setPromptSummary] = useState<string | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [autoKey, setAutoKey] = useState(true);
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(null);

  // Undo / Redo history stacks
  const [past, setPast] = useState<HistorySnapshot[]>([]);
  const [future, setFuture] = useState<HistorySnapshot[]>([]);

  // Weight paint brush & viewport options
  const [brush, setBrush] = useState<WeightBrushSettings>({
    mode: 'add',
    radius: 55,
    strength: 0.65,
  });
  const [viewport, setViewport] = useState<ViewportOptions>({
    showMesh: false,
    showBones: true,
    showIK: true,
    showHeatmap: false,
    onionSkin: false,
    zoom: 1,
    pan: { x: 0, y: 0 },
  });

  const [exportOpen, setExportOpen] = useState(false);

  // Lip-sync Audio & Live Microphone runtime refs/state
  const lipSyncAudioBufferRef = useRef<AudioBuffer | null>(null);
  const playbackAudioCtxRef = useRef<AudioContext | null>(null);
  const playbackAudioSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [micViseme, setMicViseme] = useState<{ viseme: Viseme; openness: number }>({
    viseme: 'closed',
    openness: 0,
  });

  // Eye-blink, Multi-clip Story Sequencer, and Stage/Aspect-Ratio state
  const [eyeBlink, setEyeBlink] = useState<EyeBlinkConfig>(() => createDefaultEyeBlinkConfig());
  const [blinkElapsed, setBlinkElapsed] = useState(0);
  const [testBlinkClosure, setTestBlinkClosure] = useState(0);
  const testBlinkRafRef = useRef<number | null>(null);

  const [timelineMode, setTimelineMode] = useState<TimelineMode>('clip');
  const [storySegments, setStorySegments] = useState<StorySegment[]>([]);

  const [stageConfig, setStageConfig] = useState<StageConfig>(() => createDefaultStageConfig());
  const [stageBgImageEl, setStageBgImageEl] = useState<HTMLImageElement | null>(null);
  const [subtitleConfig, setSubtitleConfig] = useState<SubtitleConfig>(() =>
    createDefaultSubtitleConfig()
  );
  const [cameraFx, setCameraFx] = useState<CameraFxConfig>(() => createDefaultCameraFxConfig());
  const [facePickTarget, setFacePickTarget] = useState<FacePickTarget>(null);

  const physicsSimRef = useRef(new BonePhysicsSimulator());
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Capture current editable state for Undo/Redo
  const getCurrentSnapshot = useCallback((): HistorySnapshot => {
    return cloneSnapshot({
      bones,
      ikChains,
      weights: mesh ? mesh.weights : null,
      pose,
      clip,
    });
  }, [bones, ikChains, mesh, pose, clip]);

  const pushHistory = useCallback(() => {
    const snap = getCurrentSnapshot();
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
    setFuture([]);
  }, [getCurrentSnapshot]);

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      const current = getCurrentSnapshot();
      setFuture((prevFut) => [...prevFut.slice(-(MAX_HISTORY - 1)), current]);

      setIsPlaying(false);
      setBones(previous.bones);
      setIkChains(previous.ikChains);
      if (previous.weights) {
        setMesh((m) => (m && m.vertices.length === previous.weights!.length ? { ...m, weights: previous.weights! } : m));
      }
      setPose(previous.pose);
      setClip(previous.clip);
      showToast('Aksi diurungkan (Undo).');
      return prevPast.slice(0, -1);
    });
  }, [getCurrentSnapshot, showToast]);

  const handleRedo = useCallback(() => {
    setFuture((prevFut) => {
      if (prevFut.length === 0) return prevFut;
      const next = prevFut[prevFut.length - 1];
      const current = getCurrentSnapshot();
      setPast((prevPast) => [...prevPast.slice(-(MAX_HISTORY - 1)), current]);

      setIsPlaying(false);
      setBones(next.bones);
      setIkChains(next.ikChains);
      if (next.weights) {
        setMesh((m) => (m && m.vertices.length === next.weights!.length ? { ...m, weights: next.weights! } : m));
      }
      setPose(next.pose);
      setClip(next.clip);
      showToast('Aksi diulangi (Redo).');
      return prevFut.slice(0, -1);
    });
  }, [getCurrentSnapshot, showToast]);

  // Restore a full SerializedProject (from IndexedDB autosave or .kinerig.json upload)
  const restoreProject = useCallback(
    async (proj: SerializedProject, toastMsg: string) => {
      setIsLoading(true);
      setIsPlaying(false);
      try {
        const img = await loadImageElement(proj.imageDataUrl);
        const srcCanvas = createSourceCanvas(img);
        sourceCanvasRef.current = srcCanvas;
        sourceMetaRef.current = { url: proj.imageDataUrl, fileName: proj.fileName };

        setBgConfig(proj.bgConfig);
        setMeshSettings(proj.meshSettings);
        setSkinningMethod(proj.skinningMethod ?? 'dqs');
        setPhysicsEnabledGlobal(proj.physicsEnabledGlobal ?? true);

        const proc = processImageWithBgConfig(
          srcCanvas,
          proj.imageDataUrl,
          proj.fileName,
          proj.bgConfig
        );
        setProcessedImage(proc);

        // Validate saved mesh matches current image, otherwise regenerate cleanly
        const validMesh =
          proj.mesh && proj.mesh.vertices?.length >= 3 && proj.mesh.triangles?.length >= 3
            ? proj.mesh
            : {
                ...generateAutoMesh(proc, proj.meshSettings),
                weights: [],
              };
        if (validMesh.weights.length !== validMesh.vertices.length) {
          validMesh.weights = computeAutoWeights(validMesh, proj.bones);
        }

        setMesh(validMesh);
        setBones(proj.bones);
        setIkChains(proj.ikChains);
        const restoredClips =
          proj.clips && proj.clips.length > 0 ? proj.clips : [proj.clip];
        setClips(restoredClips);
        setClip(proj.clip);
        setEyeBlink(
          proj.eyeBlink ??
            createDefaultEyeBlinkConfig(
              sampleEyeSkinColor(proc, proj.bones.find((b) => b.id === 'head'))
            )
        );
        setStorySegments(
          proj.storySegments && proj.storySegments.length > 0
            ? proj.storySegments
            : [{ id: `seg_${Date.now().toString(36)}`, clipId: proj.clip.id, transitionDuration: 0.18 }]
        );
        setStageConfig(proj.stageConfig ?? createDefaultStageConfig());
        setSubtitleConfig(proj.subtitleConfig ?? createDefaultSubtitleConfig());
        setCameraFx(proj.cameraFx ?? createDefaultCameraFxConfig());
        setFacePickTarget(null);
        setTimelineMode('clip');
        setCurrentTime(0);
        setSelectedBoneId(proj.bones[0]?.id ?? null);
        setSelectedIKId(proj.ikChains[0]?.id ?? null);
        setSelectedKeyframeId(proj.clip.keyframes[0]?.id ?? null);
        setPose(evaluateClipAtTime(proj.clip, 0, proj.bones));
        setPast([]);
        setFuture([]);
        physicsSimRef.current.reset();
        setViewport((v) => ({ ...v, zoom: 1, pan: { x: 0, y: 0 } }));
        hydratedRef.current = true;
        showToast(toastMsg);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat proyek.');
      } finally {
        setIsLoading(false);
      }
    },
    [showToast]
  );

  const initializeCharacterFromUrl = useCallback(
    async (url: string, fileName: string, autoStartWave = true) => {
      setIsLoading(true);
      setIsPlaying(false);
      try {
        const img = await loadImageElement(url);
        const srcCanvas = createSourceCanvas(img);
        sourceCanvasRef.current = srcCanvas;
        sourceMetaRef.current = { url, fileName };

        const detectedBg = detectInitialBgConfig(srcCanvas);
        setBgConfig(detectedBg);

        const proc = processImageWithBgConfig(srcCanvas, url, fileName, detectedBg);
        setProcessedImage(proc);

        const generatedMesh = generateAutoMesh(proc, { density: 'medium', padding: 5 });
        const { bones: rigBones, ikChains: rigIK } = createAutoFitHumanoidRig(proc);
        const autoWeights = computeAutoWeights(generatedMesh, rigBones);
        const boundMesh: RigMesh = { ...generatedMesh, weights: autoWeights };

        setMesh(boundMesh);
        setBones(rigBones);
        setIkChains(rigIK);
        setSelectedBoneId('arm_r_lower');
        setSelectedIKId('ik_hand_r');
        setPast([]);
        setFuture([]);
        physicsSimRef.current.reset();
        setViewport((v) => ({ ...v, zoom: 1, pan: { x: 0, y: 0 } }));

        const initialClip = buildPresetClip('wave', rigBones, proc.bbox.height, 30);
        const headBone = rigBones.find((b) => b.id === 'head');
        const sampledSkin = sampleMouthSkinColor(proc, headBone);
        const sampledEyeSkin = sampleEyeSkinColor(proc, headBone);
        initialClip.lipSync = createDefaultLipSyncConfig(sampledSkin, initialClip.duration);
        setEyeBlink(createDefaultEyeBlinkConfig(sampledEyeSkin));
        setClips([initialClip]);
        setClip(initialClip);
        setStorySegments([
          { id: `seg_${Date.now().toString(36)}`, clipId: initialClip.id, transitionDuration: 0.18 },
        ]);
        setTimelineMode('clip');
        setCurrentTime(0);
        setSelectedKeyframeId(initialClip.keyframes[0]?.id ?? null);
        setPose(
          autoStartWave
            ? evaluateClipAtTime(initialClip, 0, rigBones)
            : createEmptyPose(rigBones)
        );
        hydratedRef.current = true;
        if (autoStartWave) {
          setIsPlaying(true);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memproses gambar.');
      } finally {
        setIsLoading(false);
      }
    },
    [showToast]
  );

  // Boot: restore autosaved project from IndexedDB if available, else load default sample PNG
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await loadAutosaveProject();
      if (cancelled) return;
      if (saved) {
        await restoreProject(saved, 'Proyek terakhir dipulihkan otomatis.');
      } else {
        await initializeCharacterFromUrl(DEFAULT_SAMPLE_URL, DEFAULT_SAMPLE_NAME, true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initializeCharacterFromUrl, restoreProject]);

  // Build serialized project snapshot for export & IndexedDB auto-save
  const buildSerializedProject = useCallback((): SerializedProject | null => {
    const srcCanvas = sourceCanvasRef.current;
    if (!srcCanvas || !processedImage || !mesh || bones.length === 0) return null;
    const imageDataUrl = srcCanvas.toDataURL('image/png');
    return {
      version: 2,
      savedAt: new Date().toISOString(),
      fileName: processedImage.fileName,
      imageDataUrl,
      bgConfig,
      meshSettings,
      skinningMethod,
      physicsEnabledGlobal,
      mesh,
      bones,
      ikChains,
      clip,
      clips: clips.length > 0 ? clips : [clip],
      eyeBlink,
      storySegments,
      stageConfig,
      subtitleConfig,
      cameraFx,
    };
  }, [
    processedImage,
    mesh,
    bones,
    bgConfig,
    meshSettings,
    skinningMethod,
    physicsEnabledGlobal,
    ikChains,
    clip,
    clips,
    eyeBlink,
    storySegments,
    stageConfig,
    subtitleConfig,
    cameraFx,
  ]);

  // Keep active clip edits synchronized inside the clips list
  useEffect(() => {
    setClips((prev) => {
      if (prev.length === 0) return [clip];
      const idx = prev.findIndex((c) => c.id === clip.id);
      if (idx === -1) return [...prev, clip];
      if (prev[idx] === clip) return prev;
      const next = [...prev];
      next[idx] = clip;
      return next;
    });
  }, [clip]);

  // Debounced auto-save to IndexedDB whenever project state changes
  useEffect(() => {
    if (!hydratedRef.current || isLoading || !processedImage || !mesh) return;
    const timer = window.setTimeout(() => {
      const serialized = buildSerializedProject();
      if (!serialized) return;
      saveAutosaveProject(serialized).then(() => {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        setLastSavedText(`Tersimpan otomatis · ${hh}:${mm}`);
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [buildSerializedProject, isLoading, processedImage, mesh]);

  // Decode stage background image whenever bgImageDataUrl changes
  useEffect(() => {
    if (!stageConfig.bgImageDataUrl) {
      setStageBgImageEl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setStageBgImageEl(img);
    };
    img.onerror = () => {
      if (!cancelled) setStageBgImageEl(null);
    };
    img.src = stageConfig.bgImageDataUrl;
    return () => {
      cancelled = true;
    };
  }, [stageConfig.bgImageDataUrl]);

  // Resolve multi-clip Story Sequence
  const resolvedStory = useMemo(
    () => resolveStoryTimeline(storySegments, clips.length > 0 ? clips : [clip], clip),
    [storySegments, clips, clip]
  );

  // Real-time playback + live spring-physics + natural blink loop
  const playTimeRef = useRef(currentTime);
  playTimeRef.current = currentTime;
  const blinkElapsedRef = useRef(blinkElapsed);
  blinkElapsedRef.current = blinkElapsed;
  const latestPoseRef = useRef(pose);
  latestPoseRef.current = pose;

  const hasAnyPhysicsBone = useMemo(
    () => bones.some((b) => b.physics?.enabled),
    [bones]
  );

  useEffect(() => {
    if (bones.length === 0) return;
    const needsPhysicsLoop = mode === 'animate' && physicsEnabledGlobal && hasAnyPhysicsBone;
    if (!isPlaying && !needsPhysicsLoop) {
      setSimulatedPose(null);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    const activeTotalDur = timelineMode === 'story' ? resolvedStory.totalDuration : clip.duration;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      let activeBasePose = latestPoseRef.current;

      if (isPlaying) {
        let nextT = playTimeRef.current + dt;
        if (nextT >= activeTotalDur) {
          if (loop) {
            nextT = nextT % Math.max(0.1, activeTotalDur);
          } else {
            nextT = activeTotalDur;
            setIsPlaying(false);
          }
        }
        playTimeRef.current = nextT;
        setCurrentTime(nextT);

        // Continuous monotonic blink clock so natural blinks don't cut off on short loop boundaries
        const nextBlinkT = blinkElapsedRef.current + dt;
        blinkElapsedRef.current = nextBlinkT;
        setBlinkElapsed(nextBlinkT);

        activeBasePose =
          timelineMode === 'story'
            ? evaluateStoryAtTime(resolvedStory, nextT, bones).pose
            : evaluateClipAtTime(clip, nextT, bones);
        latestPoseRef.current = activeBasePose;
        setPose(activeBasePose);
      }

      if (needsPhysicsLoop) {
        const physPose = physicsSimRef.current.step(bones, activeBasePose, dt);
        setSimulatedPose(physPose);
      } else {
        setSimulatedPose(null);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    clip,
    timelineMode,
    resolvedStory,
    loop,
    bones,
    mode,
    physicsEnabledGlobal,
    hasAnyPhysicsBone,
  ]);

  // Synchronized playback of uploaded lip-sync audio with timeline Play/Pause
  useEffect(() => {
    const stopAudio = () => {
      if (playbackAudioSrcRef.current) {
        try {
          playbackAudioSrcRef.current.stop();
        } catch {
          // ignore
        }
        playbackAudioSrcRef.current = null;
      }
    };

    const ls = clip.lipSync;
    const buf = lipSyncAudioBufferRef.current;
    if (!isPlaying || !ls?.enabled || ls.source !== 'audio' || !buf) {
      stopAudio();
      return;
    }

    try {
      if (!playbackAudioCtxRef.current || playbackAudioCtxRef.current.state === 'closed') {
        playbackAudioCtxRef.current = new AudioContext();
      }
      const ctx = playbackAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = loop;
      src.connect(ctx.destination);
      const offset = playTimeRef.current % Math.max(0.1, buf.duration);
      src.start(0, offset);
      playbackAudioSrcRef.current = src;
    } catch {
      // ignore autoplay blocks
    }

    return stopAudio;
  }, [isPlaying, clip.lipSync?.enabled, clip.lipSync?.source, clip.lipSync?.audioFileName, loop]);

  // Clean up microphone, blink animation, & audio contexts on unmount
  useEffect(() => {
    return () => {
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      if (testBlinkRafRef.current) cancelAnimationFrame(testBlinkRafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micCtxRef.current?.close().catch(() => {});
      playbackAudioCtxRef.current?.close().catch(() => {});
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Resolve active display clip (switches automatically per segment in Story Mode)
  const storyEvalAtNow = useMemo(() => {
    if (timelineMode !== 'story') return null;
    return evaluateStoryAtTime(resolvedStory, currentTime, bones);
  }, [timelineMode, resolvedStory, currentTime, bones]);

  const displayClip = storyEvalAtNow ? storyEvalAtNow.activeClip : clip;
  const displayLocalTime = storyEvalAtNow ? storyEvalAtNow.localTime : currentTime;

  // Resolve active Lip-Sync config & current frame viseme
  const activeLipSync: LipSyncConfig = useMemo(() => {
    if (displayClip.lipSync) return displayClip.lipSync;
    const skin = sampleMouthSkinColor(processedImage, bones.find((b) => b.id === 'head'));
    return createDefaultLipSyncConfig(skin, displayClip.duration);
  }, [displayClip.lipSync, displayClip.duration, processedImage, bones]);

  const activeVisemeState = useMemo(() => {
    if (!activeLipSync.enabled) return { viseme: 'closed' as Viseme, openness: 0 };
    if (activeLipSync.source === 'mic' && micActive) {
      return micViseme;
    }
    return evaluateVisemeAtTime(activeLipSync, displayLocalTime, displayClip.duration);
  }, [activeLipSync, micActive, micViseme, displayLocalTime, displayClip.duration]);

  const activeBlinkClosure = useMemo(() => {
    const autoClosure = eyeBlink.enabled
      ? evaluateBlinkClosure(eyeBlink, isPlaying ? blinkElapsed : currentTime)
      : 0;
    return Math.max(autoClosure, testBlinkClosure);
  }, [eyeBlink, isPlaying, blinkElapsed, currentTime, testBlinkClosure]);

  // Compute deformed world bones & mesh vertices (using Dual-Quaternion or LBS)
  const activeRenderPose = useMemo(() => {
    if (mode === 'rig' || mode === 'mesh') {
      return createEmptyPose(bones);
    }
    if (mode === 'animate' && physicsEnabledGlobal && hasAnyPhysicsBone && simulatedPose) {
      return simulatedPose;
    }
    return pose;
  }, [mode, bones, pose, simulatedPose, physicsEnabledGlobal, hasAnyPhysicsBone]);

  const worldBones = useMemo(
    () => computeWorldBones(bones, activeRenderPose),
    [bones, activeRenderPose]
  );

  const deformedVerts = useMemo(() => {
    if (!mesh) return [];
    return deformMeshVertices(mesh, bones, worldBones, skinningMethod);
  }, [mesh, bones, worldBones, skinningMethod]);

  // Compute Onion Skin previous & next ghost poses when active in Animate mode
  const { onionPrevVerts, onionNextVerts } = useMemo(() => {
    if (!viewport.onionSkin || mode !== 'animate' || !mesh || bones.length === 0 || clip.keyframes.length < 2) {
      return { onionPrevVerts: null, onionNextVerts: null };
    }
    const stepT = Math.max(0.12, clip.duration / 10);
    const prevT = Math.max(0, currentTime - stepT);
    const nextT = Math.min(clip.duration, currentTime + stepT);

    const prevPose = evaluateClipAtTime(clip, prevT, bones);
    const nextPose = evaluateClipAtTime(clip, nextT, bones);

    const prevVerts =
      Math.abs(prevT - currentTime) > 0.01
        ? deformMeshVertices(mesh, bones, computeWorldBones(bones, prevPose), skinningMethod)
        : null;
    const nextVerts =
      Math.abs(nextT - currentTime) > 0.01
        ? deformMeshVertices(mesh, bones, computeWorldBones(bones, nextPose), skinningMethod)
        : null;

    return { onionPrevVerts: prevVerts, onionNextVerts: nextVerts };
  }, [viewport.onionSkin, mode, mesh, bones, clip, currentTime, skinningMethod]);

  // Global keyboard shortcuts (Space, 1-4, Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === '1') {
        setMode('mesh');
      } else if (e.key === '2') {
        setMode('rig');
      } else if (e.key === '3') {
        setMode('weight');
      } else if (e.key === '4') {
        setMode('animate');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleUploadFile = (file: File) => {
    const objUrl = URL.createObjectURL(file);
    initializeCharacterFromUrl(objUrl, file.name, false).then(() => {
      setMode('mesh');
      showToast(`Gambar "${file.name}" dimuat dengan auto-mesh & rig humanoid.`);
    });
  };

  const applyBgAndRebuildMesh = useCallback(
    (nextBg: BgRemovalConfig, nextMeshSettings: MeshSettings) => {
      const src = sourceCanvasRef.current;
      if (!src) return;
      const proc = processImageWithBgConfig(
        src,
        sourceMetaRef.current.url,
        sourceMetaRef.current.fileName,
        nextBg
      );
      setProcessedImage(proc);
      const nextMesh = generateAutoMesh(proc, nextMeshSettings);
      const weights = computeAutoWeights(nextMesh, bones);
      setMesh({ ...nextMesh, weights });
    },
    [bones]
  );

  const handleUpdateBgConfig = (partial: Partial<BgRemovalConfig>) => {
    const next = { ...bgConfig, ...partial };
    setBgConfig(next);
    applyBgAndRebuildMesh(next, meshSettings);
  };

  const handlePickBgColor = (imgPos: Vec2) => {
    const src = sourceCanvasRef.current;
    if (!src) return;
    const picked = samplePixelColor(src, imgPos.x, imgPos.y);
    setEyedropperActive(false);
    if (picked) {
      const next: BgRemovalConfig = { ...bgConfig, enabled: true, targetColor: picked };
      setBgConfig(next);
      applyBgAndRebuildMesh(next, meshSettings);
      showToast(`Warna latar dipilih: RGB(${picked.join(', ')})`);
    }
  };

  const handleUpdateMeshSettings = (partial: Partial<MeshSettings>) => {
    const next = { ...meshSettings, ...partial };
    setMeshSettings(next);
    if (processedImage) {
      const nextMesh = generateAutoMesh(processedImage, next);
      const weights = computeAutoWeights(nextMesh, bones);
      setMesh({ ...nextMesh, weights });
    }
  };

  const handleRegenerateMesh = () => {
    if (!processedImage) return;
    const nextMesh = generateAutoMesh(processedImage, meshSettings);
    const weights = computeAutoWeights(nextMesh, bones);
    setMesh({ ...nextMesh, weights });
    showToast(
      `Mesh diperbarui: ${nextMesh.vertices.length} simpul, ${Math.floor(nextMesh.triangles.length / 3)} segitiga.`
    );
  };

  const handleAutoFitHumanoid = () => {
    if (!processedImage || !mesh) return;
    pushHistory();
    const { bones: rigBones, ikChains: rigIK } = createAutoFitHumanoidRig(processedImage);
    const weights = computeAutoWeights(mesh, rigBones);
    setBones(rigBones);
    setIkChains(rigIK);
    setMesh({ ...mesh, weights });
    setPose(createEmptyPose(rigBones));
    physicsSimRef.current.reset();
    showToast('Rig humanoid otomatis dicocokkan ke siluet karakter.');
  };

  const handleAddSecondaryPhysicsBones = () => {
    if (!processedImage || !mesh) return;
    const additions = createSecondaryPhysicsBones(bones, processedImage);
    if (additions.length === 0) {
      showToast('Tulang fisika rambut & baju sudah terpasang pada rig ini.');
      return;
    }
    pushHistory();
    const nextBones = [...bones, ...additions];
    const weights = computeAutoWeights(mesh, nextBones);
    setBones(nextBones);
    setMesh({ ...mesh, weights });
    setSelectedBoneId(additions[0].id);
    setPhysicsEnabledGlobal(true);
    physicsSimRef.current.reset();
    showToast(`Menambahkan ${additions.length} tulang fisika pegas (rambut & baju).`);
  };

  const handleUpdateBonePhysics = (boneId: string, partial: Partial<BonePhysicsConfig>) => {
    pushHistory();
    setBones((prev) =>
      prev.map((b) =>
        b.id === boneId
          ? { ...b, physics: { ...(b.physics ?? DEFAULT_BONE_PHYSICS), ...partial } }
          : b
      )
    );
    physicsSimRef.current.reset();
  };

  const handleDragRigJoint = (boneId: string, endpoint: 'head' | 'tail', imgPos: Vec2) => {
    setBones((prev) => {
      const target = prev.find((b) => b.id === boneId);
      if (!target) return prev;
      const oldPt = endpoint === 'head' ? target.head : target.tail;

      return prev.map((b) => {
        if (b.id === boneId) {
          return endpoint === 'head'
            ? { ...b, head: { x: imgPos.x, y: imgPos.y } }
            : { ...b, tail: { x: imgPos.x, y: imgPos.y } };
        }
        if (endpoint === 'tail' && b.parentId === boneId) {
          if (Math.hypot(b.head.x - oldPt.x, b.head.y - oldPt.y) < 10) {
            return { ...b, head: { x: imgPos.x, y: imgPos.y } };
          }
        }
        if (endpoint === 'head' && target.parentId === b.id) {
          if (Math.hypot(b.tail.x - oldPt.x, b.tail.y - oldPt.y) < 10) {
            return { ...b, tail: { x: imgPos.x, y: imgPos.y } };
          }
        }
        return b;
      });
    });
  };

  const handleRecomputeAutoWeights = useCallback(() => {
    if (!mesh || bones.length === 0) return;
    const weights = computeAutoWeights(mesh, bones);
    setMesh((m) => (m ? { ...m, weights } : m));
    showToast('Bobot tulang geodesik dihitung ulang.');
  }, [mesh, bones, showToast]);

  const handleAddChildBone = () => {
    const parent = bones.find((b) => b.id === selectedBoneId) ?? bones[0];
    if (!parent) return;
    pushHistory();
    const dx = parent.tail.x - parent.head.x;
    const dy = parent.tail.y - parent.head.y;
    const len = Math.max(28, Math.hypot(dx, dy) * 0.7);
    const angle = Math.atan2(dy, dx);
    const newId = `bone_${Date.now().toString(36)}`;
    const newBone: Bone = {
      id: newId,
      name: `Tulang ${bones.length + 1}`,
      parentId: parent.id,
      head: { ...parent.tail },
      tail: {
        x: parent.tail.x + Math.cos(angle) * len,
        y: parent.tail.y + Math.sin(angle) * len,
      },
      color: BONE_COLORS[bones.length % BONE_COLORS.length],
      visible: true,
      locked: false,
    };
    const nextBones = [...bones, newBone];
    setBones(nextBones);
    setSelectedBoneId(newId);
    if (mesh) {
      setMesh({ ...mesh, weights: computeAutoWeights(mesh, nextBones) });
    }
    showToast(`Menambahkan ${newBone.name}`);
  };

  const handleDeleteSelectedBone = () => {
    if (!selectedBoneId) return;
    const target = bones.find((b) => b.id === selectedBoneId);
    if (!target || target.parentId === null) return;
    pushHistory();

    const toRemove = new Set<string>([selectedBoneId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const b of bones) {
        if (b.parentId && toRemove.has(b.parentId) && !toRemove.has(b.id)) {
          toRemove.add(b.id);
          changed = true;
        }
      }
    }

    const nextBones = bones.filter((b) => !toRemove.has(b.id));
    const nextIK = ikChains.filter((c) => c.boneIds.every((id) => !toRemove.has(id)));
    setBones(nextBones);
    setIkChains(nextIK);
    setSelectedBoneId(nextBones[0]?.id ?? null);
    if (mesh) {
      setMesh({ ...mesh, weights: computeAutoWeights(mesh, nextBones) });
    }
    showToast(`Menghapus tulang "${target.name}".`);
  };

  const handleCreateCustomIK = () => {
    const endBone = bones.find((b) => b.id === selectedBoneId);
    if (!endBone || !endBone.parentId) return;
    pushHistory();
    const parentBone = bones.find((b) => b.id === endBone.parentId);
    const chainIds = parentBone ? [parentBone.id, endBone.id] : [endBone.id];
    const newIK: IKChain = {
      id: `ik_${Date.now().toString(36)}`,
      name: `IK ${endBone.name}`,
      boneIds: chainIds,
      bendDirection: 1,
      enabled: true,
      color: '#F59E0B',
    };
    setIkChains((prev) => [...prev, newIK]);
    setSelectedIKId(newIK.id);
    showToast(`Target ${newIK.name} dibuat.`);
  };

  const handlePaintWeight = (imgPos: Vec2) => {
    if (!mesh || bones.length === 0) return;
    const boneIdx = Math.max(
      0,
      bones.findIndex((b) => b.id === selectedBoneId)
    );
    const nextWeights = applyWeightBrush(
      mesh,
      deformedVerts,
      boneIdx,
      bones.length,
      imgPos,
      brush
    );
    setMesh((m) => (m ? { ...m, weights: nextWeights } : m));
  };

  const upsertKeyframeAtTime = useCallback((poseToSave: PoseState, time: number) => {
    setClip((prev) => {
      const existingIdx = prev.keyframes.findIndex((k) => Math.abs(k.time - time) < 0.04);
      if (existingIdx !== -1) {
        const updated = prev.keyframes.map((k, idx) =>
          idx === existingIdx ? { ...k, pose: clonePose(poseToSave) } : k
        );
        setSelectedKeyframeId(updated[existingIdx].id);
        return { ...prev, keyframes: updated, activePreset: null };
      }
      const newKf = {
        id: `kf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        time: Number(time.toFixed(3)),
        pose: clonePose(poseToSave),
        easing: 'easeInOut' as EasingType,
      };
      const nextKfs = [...prev.keyframes, newKf].sort((a, b) => a.time - b.time);
      setSelectedKeyframeId(newKf.id);
      return { ...prev, keyframes: nextKfs, activePreset: null };
    });
  }, []);

  const handleDragIKTarget = (ikId: string, imgPos: Vec2) => {
    if (isPlaying) setIsPlaying(false);
    const chain = ikChains.find((c) => c.id === ikId);
    if (!chain) return;
    setPose((prev) => {
      const next = solveChainIK(bones, prev, chain, imgPos);
      latestPoseRef.current = next;
      return next;
    });
  };

  const handleDragRootOffset = (offset: Vec2) => {
    if (isPlaying) setIsPlaying(false);
    setPose((prev) => {
      const next = { ...prev, rootOffset: offset };
      latestPoseRef.current = next;
      return next;
    });
  };

  const handleDragBoneFK = (boneId: string, newLocalRot: number) => {
    if (isPlaying) setIsPlaying(false);
    setPose((prev) => {
      const next: PoseState = {
        ...prev,
        rotations: { ...prev.rotations, [boneId]: normalizeAngle(newLocalRot) },
      };
      latestPoseRef.current = next;
      return next;
    });
  };

  const handleFinishPoseDrag = () => {
    if (autoKey && mode === 'animate') {
      upsertKeyframeAtTime(latestPoseRef.current, currentTime);
    }
  };

  const handleSetBoneRotation = (boneId: string, radians: number) => {
    if (isPlaying) setIsPlaying(false);
    const next: PoseState = {
      ...pose,
      rotations: { ...pose.rotations, [boneId]: normalizeAngle(radians) },
    };
    setPose(next);
    if (autoKey && mode === 'animate') {
      upsertKeyframeAtTime(next, currentTime);
    }
  };

  const handleResetBonePose = (boneId: string) => {
    pushHistory();
    handleSetBoneRotation(boneId, 0);
  };

  const handleResetAllPose = () => {
    pushHistory();
    setIsPlaying(false);
    const empty = createEmptyPose(bones);
    setPose(empty);
    if (autoKey && mode === 'animate') {
      upsertKeyframeAtTime(empty, currentTime);
    }
  };

  const handleCopyPose = () => {
    copiedPoseRef.current = clonePose(pose);
    setHasCopiedPose(true);
    showToast('Pose disalin ke clipboard.');
  };

  const handlePastePose = () => {
    if (!copiedPoseRef.current) return;
    pushHistory();
    setIsPlaying(false);
    const pasted = clonePose(copiedPoseRef.current);
    setPose(pasted);
    if (autoKey && mode === 'animate') {
      upsertKeyframeAtTime(pasted, currentTime);
    }
    showToast('Pose ditempel ke playhead.');
  };

  const handleMirrorPose = () => {
    pushHistory();
    setIsPlaying(false);
    const mirrored = mirrorPoseLeftRight(pose, bones);
    setPose(mirrored);
    if (autoKey && mode === 'animate') {
      upsertKeyframeAtTime(mirrored, currentTime);
    }
    showToast('Pose dicerminkan kiri ↔ kanan.');
  };

  const handleSeek = (t: number) => {
    setIsPlaying(false);
    if (timelineMode === 'story') {
      const clamped = Math.max(0, Math.min(resolvedStory.totalDuration, t));
      setCurrentTime(clamped);
      setPose(evaluateStoryAtTime(resolvedStory, clamped, bones).pose);
      return;
    }
    const clamped = Math.max(0, Math.min(clip.duration, t));
    setCurrentTime(clamped);
    setPose(evaluateClipAtTime(clip, clamped, bones));
  };

  const handleApplyPreset = (presetId: string) => {
    if (!processedImage || bones.length === 0) return;
    pushHistory();
    const nextClip = buildPresetClip(presetId, bones, processedImage.bbox.height, clip.fps);
    // Preserve current lip-sync settings/calibration seamlessly across presets
    if (clip.lipSync) {
      nextClip.lipSync = {
        ...clip.lipSync,
        visemes:
          clip.lipSync.source === 'text'
            ? buildVisemesFromIndonesianText(
                clip.lipSync.scriptText,
                nextClip.duration,
                clip.lipSync.speechRate
              )
            : clip.lipSync.visemes,
      };
    }
    setClips((prev) => {
      const idx = prev.findIndex((c) => c.id === nextClip.id);
      if (idx !== -1) {
        const copy = [...prev];
        copy[idx] = nextClip;
        return copy;
      }
      return [...prev, nextClip];
    });
    setClip(nextClip);
    setCurrentTime(0);
    setSelectedKeyframeId(nextClip.keyframes[0]?.id ?? null);
    setPose(evaluateClipAtTime(nextClip, 0, bones));
    physicsSimRef.current.reset();
    setMode('animate');
    setIsPlaying(true);
    setPromptSummary(null);
    showToast(`Preset "${nextClip.name}" diterapkan.`);
  };

  const handleGenerateFromPrompt = async (promptText: string, engineMode: PromptEngineMode) => {
    if (!processedImage) return;
    setPromptError(null);
    setIsGeneratingPrompt(true);

    try {
      // 1-Click Auto-Rig: if mesh or bones aren't built yet, auto-create humanoid rig + weights first
      let activeBones = bones;
      let activeMesh = mesh;
      if (!activeMesh || activeBones.length === 0) {
        const builtMesh = activeMesh ?? generateAutoMesh(processedImage, meshSettings);
        const { bones: rigBones, ikChains: rigIK } = createAutoFitHumanoidRig(processedImage);
        const autoWeights = computeAutoWeights(builtMesh, rigBones);
        activeMesh = { ...builtMesh, weights: autoWeights };
        activeBones = rigBones;
        setMesh(activeMesh);
        setBones(rigBones);
        setIkChains(rigIK);
        setSelectedBoneId('arm_r_lower');
        setSelectedIKId('ik_hand_r');
      }

      const result =
        engineMode === 'gemini'
          ? await generateGeminiPromptAnimation(
              promptText,
              activeBones,
              processedImage.bbox.height,
              clip.fps
            )
          : generateOfflinePromptAnimation(
              promptText,
              activeBones,
              processedImage.bbox.height,
              clip.fps
            );

      // Carry over lip-sync calibration & enabled state if user turned lip-sync on
      if (clip.lipSync) {
        result.clip.lipSync = {
          ...clip.lipSync,
          visemes:
            clip.lipSync.source === 'text'
              ? buildVisemesFromIndonesianText(
                  clip.lipSync.scriptText,
                  result.clip.duration,
                  clip.lipSync.speechRate
                )
              : clip.lipSync.visemes,
        };
      }

      pushHistory();
      setClips((prev) => [...prev, result.clip]);
      setClip(result.clip);
      setCurrentTime(0);
      setSelectedKeyframeId(result.clip.keyframes[0]?.id ?? null);
      setPose(evaluateClipAtTime(result.clip, 0, activeBones));
      physicsSimRef.current.reset();
      setMode('animate');
      setIsPlaying(true);
      setPromptSummary(result.summary);
      showToast(`Animasi "${result.clip.name}" dibuat dan langsung diputar.`);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal membuat animasi dari teks. Coba lagi atau pilih Offline Smart Motion.';
      setPromptError(msg);
      showToast(msg);
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const handleSelectClip = (clipId: string) => {
    const target = clips.find((c) => c.id === clipId);
    if (!target) return;
    setClip(target);
    setCurrentTime(0);
    setSelectedKeyframeId(target.keyframes[0]?.id ?? null);
    setPose(evaluateClipAtTime(target, 0, bones));
    physicsSimRef.current.reset();
    setMode('animate');
    setIsPlaying(true);
  };

  const handleDeleteClip = (clipId: string) => {
    if (clips.length <= 1) return;
    pushHistory();
    const remaining = clips.filter((c) => c.id !== clipId);
    setClips(remaining);
    setStorySegments((prev) => {
      const kept = prev.filter((s) => s.clipId !== clipId);
      return kept.length > 0
        ? kept
        : [{ id: `seg_${Date.now().toString(36)}`, clipId: remaining[0].id, transitionDuration: 0.18 }];
    });
    if (clip.id === clipId && remaining[0]) {
      setClip(remaining[0]);
      setCurrentTime(0);
      setSelectedKeyframeId(remaining[0].keyframes[0]?.id ?? null);
      setPose(evaluateClipAtTime(remaining[0], 0, bones));
    }
    showToast('Klip animasi dihapus.');
  };

  const handleChangeTimelineMode = (nextMode: TimelineMode) => {
    setIsPlaying(false);
    setTimelineMode(nextMode);
    setCurrentTime(0);
    if (nextMode === 'story') {
      setPose(evaluateStoryAtTime(resolvedStory, 0, bones).pose);
    } else {
      setPose(evaluateClipAtTime(clip, 0, bones));
    }
  };

  const handleAddStorySegment = (clipId: string) => {
    const target = clips.find((c) => c.id === clipId) ?? clip;
    const newSeg: StorySegment = {
      id: `seg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      clipId: target.id,
      transitionDuration: 0.18,
    };
    setStorySegments((prev) => [...prev, newSeg]);
    showToast(`"${target.name}" ditambahkan ke rangkaian cerita.`);
  };

  const handleRemoveStorySegment = (segmentId: string) => {
    setStorySegments((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((s) => s.id !== segmentId);
    });
    setCurrentTime(0);
  };

  const handleMoveStorySegment = (segmentId: string, direction: -1 | 1) => {
    setStorySegments((prev) => {
      const idx = prev.findIndex((s) => s.id === segmentId);
      if (idx === -1) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
  };

  const handleChainAllClipsToStory = () => {
    const allClips = clips.length > 0 ? clips : [clip];
    const chained: StorySegment[] = allClips.map((c, idx) => ({
      id: `seg_all_${Date.now().toString(36)}_${idx}`,
      clipId: c.id,
      transitionDuration: 0.18,
    }));
    setStorySegments(chained);
    setTimelineMode('story');
    setCurrentTime(0);
    setMode('animate');
    setIsPlaying(true);
    showToast(`${chained.length} klip dirangkai menjadi satu cerita utuh.`);
  };

  const handleChangeExpression = (expression: FacialExpression) => {
    setClip((prev) => ({ ...prev, expression }));
  };

  const stopMicLipSync = useCallback(() => {
    if (micRafRef.current) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    micCtxRef.current?.close().catch(() => {});
    micCtxRef.current = null;
    setMicActive(false);
    setMicViseme({ viseme: 'closed', openness: 0 });
  }, []);

  const handleUpdateLipSync = (partial: Partial<LipSyncConfig>) => {
    if (partial.enabled === false || (partial.source && partial.source !== 'mic')) {
      if (micActive) stopMicLipSync();
    }
    setClip((prev) => {
      const base =
        prev.lipSync ??
        createDefaultLipSyncConfig(
          sampleMouthSkinColor(processedImage, bones.find((b) => b.id === 'head')),
          prev.duration
        );
      const merged: LipSyncConfig = { ...base, ...partial };
      // Re-sample skin automatically when turning lip-sync ON for the first time
      if (partial.enabled === true && !prev.lipSync) {
        merged.skinColor = sampleMouthSkinColor(
          processedImage,
          bones.find((b) => b.id === 'head'),
          merged.mouthOffsetX,
          merged.mouthOffsetY
        );
      }
      if (
        merged.source === 'text' &&
        (partial.scriptText !== undefined || partial.speechRate !== undefined)
      ) {
        merged.visemes = buildVisemesFromIndonesianText(
          merged.scriptText,
          prev.duration,
          merged.speechRate
        );
      }
      return { ...prev, lipSync: merged };
    });
  };

  const handleApplyTextLipSync = () => {
    const ls = activeLipSync;
    const visemes = buildVisemesFromIndonesianText(ls.scriptText, clip.duration, ls.speechRate);
    setClip((prev) => ({
      ...prev,
      lipSync: { ...ls, enabled: true, source: 'text', visemes },
    }));
    setCurrentTime(0);
    setMode('animate');
    setIsPlaying(true);
    showToast(`Lip-Sync teks diterapkan (${visemes.length} bentuk mulut).`);
  };

  const handleSpeakTextPreview = () => {
    const text = activeLipSync.scriptText.trim();
    if (!text) return;
    handleApplyTextLipSync();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'id-ID';
      utter.rate = activeLipSync.speechRate;
      window.speechSynthesis.speak(utter);
    } else {
      showToast('Browser tidak mendukung TTS suara; animasi mulut tetap berjalan.');
    }
  };

  const handleUploadLipSyncAudio = async (file: File) => {
    try {
      const arrayBuf = await file.arrayBuffer();
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      await ctx.close();

      lipSyncAudioBufferRef.current = decoded;
      const visemes = extractVisemesFromAudioBuffer(decoded);
      const nextDuration = Number(Math.max(1.0, Math.min(12.0, decoded.duration)).toFixed(2));

      setClip((prev) => {
        const ratio = nextDuration / Math.max(0.1, prev.duration);
        const scaledKfs = prev.keyframes.map((k) => ({
          ...k,
          time: Number((k.time * ratio).toFixed(3)),
        }));
        return {
          ...prev,
          duration: nextDuration,
          keyframes: scaledKfs,
          lipSync: {
            ...activeLipSync,
            enabled: true,
            source: 'audio',
            audioFileName: file.name,
            visemes,
          },
        };
      });
      setCurrentTime(0);
      setMode('animate');
      setIsPlaying(true);
      showToast(`Audio "${file.name}" dianalisis (${nextDuration.toFixed(1)} dtk) & siap diputar.`);
    } catch {
      showToast('Gagal membaca berkas audio. Gunakan format MP3, WAV, atau OGG.');
    }
  };

  const handleToggleMicLipSync = async () => {
    if (micActive) {
      stopMicLipSync();
      showToast('Mikrofon live dihentikan.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Browser tidak mendukung akses mikrofon.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.55;
      source.connect(analyser);

      micStreamRef.current = stream;
      micCtxRef.current = ctx;
      setMicActive(true);
      setMode('animate');
      handleUpdateLipSync({ enabled: true, source: 'mic' });

      const timeDomain = new Uint8Array(analyser.fftSize);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const pump = () => {
        analyser.getByteTimeDomainData(timeDomain);
        analyser.getByteFrequencyData(freqData);
        const res = analyzeMicAudioFrame(timeDomain, freqData);
        setMicViseme(res);
        micRafRef.current = requestAnimationFrame(pump);
      };
      micRafRef.current = requestAnimationFrame(pump);
      showToast('Mikrofon live aktif — bicaralah untuk menggerakkan mulut karakter.');
    } catch {
      showToast('Izin mikrofon ditolak atau perangkat mikrofon tidak ditemukan.');
    }
  };

  const handleResampleMouthSkin = () => {
    const skin = sampleMouthSkinColor(
      processedImage,
      bones.find((b) => b.id === 'head'),
      activeLipSync.mouthOffsetX,
      activeLipSync.mouthOffsetY
    );
    handleUpdateLipSync({ skinColor: skin });
    showToast(`Warna kulit mulut diambil: RGB(${skin.join(', ')})`);
  };

  const handleUpdateEyeBlink = (partial: Partial<EyeBlinkConfig>) => {
    setEyeBlink((prev) => ({ ...prev, ...partial }));
  };

  const handleResampleEyeSkin = () => {
    const skin = sampleEyeSkinColor(
      processedImage,
      bones.find((b) => b.id === 'head'),
      eyeBlink.eyeOffsetY,
      eyeBlink.eyeSpacing
    );
    setEyeBlink((prev) => ({ ...prev, skinColor: skin }));
    showToast(`Warna kulit kelopak mata diambil: RGB(${skin.join(', ')})`);
  };

  const handleTestBlink = () => {
    if (testBlinkRafRef.current) cancelAnimationFrame(testBlinkRafRef.current);
    setMode('animate');
    const start = performance.now();
    const dur = 260;
    const step = (now: number) => {
      const elapsed = now - start;
      if (elapsed >= dur) {
        setTestBlinkClosure(0);
        testBlinkRafRef.current = null;
        return;
      }
      const p = elapsed / dur;
      const val = p < 0.3 ? p / 0.3 : p < 0.52 ? 1 : 1 - (p - 0.52) / 0.48;
      setTestBlinkClosure(Math.max(0, Math.min(1, val)));
      testBlinkRafRef.current = requestAnimationFrame(step);
    };
    testBlinkRafRef.current = requestAnimationFrame(step);
  };

  const handleUpdateStageConfig = (partial: Partial<StageConfig>) => {
    setStageConfig((prev) => ({ ...prev, ...partial }));
  };

  const handleUploadStageBgImage = async (file: File) => {
    try {
      const objUrl = URL.createObjectURL(file);
      const img = await loadImageElement(objUrl);
      URL.revokeObjectURL(objUrl);

      // Resize large backdrops cleanly to max 1440px so auto-save & exports stay snappy
      const maxDim = 1440;
      const sc = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(2, Math.round(img.naturalWidth * sc));
      c.height = Math.max(2, Math.round(img.naturalHeight * sc));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', 0.88);

      setStageConfig((prev) => ({
        ...prev,
        bgType: 'image',
        bgImageDataUrl: dataUrl,
        bgImageName: file.name,
      }));
      setMode('animate');
      showToast(`Gambar latar "${file.name}" dipasang ke panggung.`);
    } catch {
      showToast('Gagal memuat gambar latar belakang.');
    }
  };

  const handleClearStageBgImage = () => {
    setStageConfig((prev) => ({
      ...prev,
      bgType: prev.bgType === 'image' ? 'transparent' : prev.bgType,
      bgImageDataUrl: null,
      bgImageName: null,
    }));
    showToast('Gambar latar panggung dihapus.');
  };

  const handleUpdateSubtitleConfig = (partial: Partial<SubtitleConfig>) => {
    setSubtitleConfig((prev) => ({ ...prev, ...partial }));
  };

  const handleUpdateCameraFx = (partial: Partial<CameraFxConfig>) => {
    setCameraFx((prev) => ({ ...prev, ...partial }));
  };

  const handleToggleFacePick = (target: 'mouth' | 'eyes') => {
    setFacePickTarget((prev) => {
      const next = prev === target ? null : target;
      if (next) {
        setMode('animate');
        setIsPlaying(false);
        showToast(
          next === 'mouth'
            ? 'Klik langsung posisi mulut pada karakter di kanvas.'
            : 'Klik salah satu mata pada karakter di kanvas.'
        );
      }
      return next;
    });
  };

  const handlePickFacePoint = (target: 'mouth' | 'eyes', imgPos: Vec2) => {
    const headWorld = worldBones.get('head');
    const headRest = bones.find((b) => b.id === 'head');
    if (!headWorld || headWorld.length < 10) {
      setFacePickTarget(null);
      showToast('Tulang kepala tidak ditemukan. Jalankan Auto-Rig terlebih dahulu.');
      return;
    }

    const midX = (headWorld.head.x + headWorld.tail.x) * 0.5;
    const midY = (headWorld.head.y + headWorld.tail.y) * 0.5;
    const rot = headWorld.worldAngle + Math.PI * 0.5;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const vx = imgPos.x - midX;
    const vy = imgPos.y - midY;
    const localX = (vx * cosR + vy * sinR) / headWorld.length;
    const localY = (-vx * sinR + vy * cosR) / headWorld.length;

    if (target === 'mouth') {
      const nextX = Math.max(-0.22, Math.min(0.22, Number(localX.toFixed(3))));
      const nextY = Math.max(0.06, Math.min(0.48, Number(localY.toFixed(3))));
      const skin = sampleMouthSkinColor(processedImage, headRest, nextX, nextY);
      handleUpdateLipSync({
        enabled: true,
        mouthOffsetX: nextX,
        mouthOffsetY: nextY,
        skinColor: skin,
      });
      setFacePickTarget(null);
      showToast('Posisi mulut & warna kulit otomatis diperbarui dari klik kanvas.');
    } else {
      const nextY = Math.max(-0.26, Math.min(0.16, Number(localY.toFixed(3))));
      const nextSpacing = Math.max(0.1, Math.min(0.36, Number(Math.abs(localX).toFixed(3))));
      const skin = sampleEyeSkinColor(processedImage, headRest, nextY, nextSpacing);
      setEyeBlink((prev) => ({
        ...prev,
        enabled: true,
        eyeOffsetY: nextY,
        eyeSpacing: nextSpacing,
        skinColor: skin,
      }));
      setFacePickTarget(null);
      handleTestBlink();
      showToast('Posisi mata kiri-kanan & warna kelopak diperbarui dari klik kanvas.');
    }
  };

  const handleDeleteSelectedKeyframe = () => {
    if (!selectedKeyframeId || clip.keyframes.length <= 1) return;
    pushHistory();
    setClip((prev) => {
      const nextKfs = prev.keyframes.filter((k) => k.id !== selectedKeyframeId);
      return { ...prev, keyframes: nextKfs, activePreset: null };
    });
    setSelectedKeyframeId(null);
  };

  const handleMoveKeyframe = (id: string, newTime: number) => {
    setClip((prev) => {
      const updated = prev.keyframes
        .map((k) => (k.id === id ? { ...k, time: Math.max(0, Math.min(prev.duration, newTime)) } : k))
        .sort((a, b) => a.time - b.time);
      return { ...prev, keyframes: updated, activePreset: null };
    });
  };

  const handleChangeClipDuration = (duration: number) => {
    setClip((prev) => {
      const ratio = duration / Math.max(0.1, prev.duration);
      const scaled = prev.keyframes.map((k) => ({
        ...k,
        time: Number((k.time * ratio).toFixed(3)),
      }));
      return { ...prev, duration, keyframes: scaled };
    });
    setCurrentTime((t) => Math.min(duration, t));
  };

  const handleChangeSelectedKeyframeEasing = (easing: EasingType) => {
    if (!selectedKeyframeId) return;
    pushHistory();
    setClip((prev) => ({
      ...prev,
      keyframes: prev.keyframes.map((k) => (k.id === selectedKeyframeId ? { ...k, easing } : k)),
    }));
  };

  const handleModeChange = (nextMode: StudioMode) => {
    setMode(nextMode);
    setEyedropperActive(false);
    setFacePickTarget(null);
    if (nextMode !== 'animate' && isPlaying) {
      setIsPlaying(false);
    }
  };

  const handleSaveProjectFile = () => {
    const serialized = buildSerializedProject();
    if (!serialized) return;
    downloadProjectFile(serialized);
    showToast('Berkas proyek (.kinerig.json) berhasil diunduh.');
  };

  const handleImportProjectFile = async (file: File) => {
    try {
      const proj = await readProjectFile(file);
      await restoreProject(proj, `Proyek "${file.name}" berhasil dibuka.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membaca berkas proyek.');
    }
  };

  return (
    <div className="h-screen w-screen bg-[#11151E] text-[#F1F5F9] flex flex-col overflow-hidden">
      <TopBar
        mode={mode}
        onModeChange={handleModeChange}
        onOpenExport={() => {
          setIsPlaying(false);
          setExportOpen(true);
        }}
        hasImage={Boolean(processedImage && mesh)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftSidebar
          mode={mode}
          bones={bones}
          ikChains={ikChains}
          selectedBoneId={selectedBoneId}
          selectedIKId={selectedIKId}
          activePreset={clip.activePreset}
          lastSavedText={lastSavedText}
          onSelectBone={(id) => {
            setSelectedBoneId(id);
            const rel = ikChains.find((c) => c.boneIds.includes(id));
            setSelectedIKId(rel ? rel.id : null);
          }}
          onSelectIK={(id) => {
            setSelectedIKId(id);
            const chain = ikChains.find((c) => c.id === id);
            if (chain && chain.boneIds.length > 0) {
              setSelectedBoneId(chain.boneIds[chain.boneIds.length - 1]);
            }
          }}
          onToggleBoneVisible={(id) =>
            setBones((prev) => prev.map((b) => (b.id === id ? { ...b, visible: !b.visible } : b)))
          }
          onToggleBoneLocked={(id) =>
            setBones((prev) => prev.map((b) => (b.id === id ? { ...b, locked: !b.locked } : b)))
          }
          onAddChildBone={handleAddChildBone}
          onToggleIKEnabled={(id) =>
            setIkChains((prev) =>
              prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c))
            )
          }
          onFlipIKBend={(id) => {
            pushHistory();
            setIkChains((prev) =>
              prev.map((c) =>
                c.id === id ? { ...c, bendDirection: c.bendDirection === 1 ? -1 : 1 } : c
              )
            );
            showToast('Arah tekukan sendi IK dibalik.');
          }}
          onApplyPreset={handleApplyPreset}
          onSaveProjectFile={handleSaveProjectFile}
          onImportProjectFile={handleImportProjectFile}
        />

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <PromptBar
            isGenerating={isGeneratingPrompt}
            hasImage={Boolean(processedImage)}
            lastSummary={promptSummary}
            errorMessage={promptError}
            onClearError={() => setPromptError(null)}
            onGenerate={handleGenerateFromPrompt}
          />

          <ViewportCanvas
            mode={mode}
            image={processedImage}
            mesh={mesh}
            deformedVerts={deformedVerts}
            onionPrevVerts={onionPrevVerts}
            onionNextVerts={onionNextVerts}
            bones={bones}
            worldBones={worldBones}
            ikChains={ikChains}
            pose={activeRenderPose}
            selectedBoneId={selectedBoneId}
            selectedIKId={selectedIKId}
            viewport={viewport}
            brush={brush}
            expression={displayClip.expression}
            animationPhase={displayLocalTime / Math.max(0.1, displayClip.duration)}
            globalTime={currentTime}
            lipSync={activeLipSync}
            activeViseme={activeVisemeState}
            eyeBlink={eyeBlink}
            blinkClosure={activeBlinkClosure}
            stageConfig={stageConfig}
            stageBgImageEl={stageBgImageEl}
            subtitleConfig={subtitleConfig}
            dialogText={
              subtitleConfig.syncWithLipSync
                ? activeLipSync.scriptText.trim() || subtitleConfig.customText
                : subtitleConfig.customText || activeLipSync.scriptText
            }
            dialogLocalTime={displayLocalTime}
            dialogDuration={displayClip.duration}
            dialogSpeechRate={activeLipSync.speechRate}
            cameraFx={cameraFx}
            eyedropperActive={eyedropperActive}
            facePickTarget={facePickTarget}
            isLoading={isLoading}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onUpdateViewport={(next) => setViewport((v) => ({ ...v, ...next }))}
            onSelectBone={(id) => setSelectedBoneId(id)}
            onSelectIK={(id) => setSelectedIKId(id)}
            onStartRigEdit={pushHistory}
            onDragRigJoint={handleDragRigJoint}
            onFinishRigEdit={handleRecomputeAutoWeights}
            onStartPoseDrag={pushHistory}
            onDragIKTarget={handleDragIKTarget}
            onDragRootOffset={handleDragRootOffset}
            onDragBoneFK={handleDragBoneFK}
            onFinishPoseDrag={handleFinishPoseDrag}
            onStartWeightStroke={pushHistory}
            onPaintWeight={handlePaintWeight}
            onPickBgColor={handlePickBgColor}
            onPickFacePoint={handlePickFacePoint}
            onCancelFacePick={() => setFacePickTarget(null)}
            onDropFile={handleUploadFile}
          />
        </div>

        <RightInspector
          mode={mode}
          image={processedImage}
          mesh={mesh}
          bgConfig={bgConfig}
          meshSettings={meshSettings}
          skinningMethod={skinningMethod}
          physicsEnabledGlobal={physicsEnabledGlobal}
          eyedropperActive={eyedropperActive}
          bones={bones}
          ikChains={ikChains}
          selectedBoneId={selectedBoneId}
          pose={pose}
          hasCopiedPose={hasCopiedPose}
          brush={brush}
          clip={clip}
          lipSync={activeLipSync}
          activeViseme={activeVisemeState.viseme}
          micActive={micActive}
          eyeBlink={eyeBlink}
          stageConfig={stageConfig}
          subtitleConfig={subtitleConfig}
          cameraFx={cameraFx}
          facePickTarget={facePickTarget}
          currentTime={currentTime}
          selectedKeyframeId={selectedKeyframeId}
          onUploadFile={handleUploadFile}
          onLoadSample={async () => {
            await clearAutosaveProject();
            await initializeCharacterFromUrl(DEFAULT_SAMPLE_URL, DEFAULT_SAMPLE_NAME, true);
            showToast('Karakter contoh dimuat ulang.');
          }}
          onUpdateBgConfig={handleUpdateBgConfig}
          onToggleEyedropper={() => setEyedropperActive((v) => !v)}
          onUpdateMeshSettings={handleUpdateMeshSettings}
          onChangeSkinningMethod={(method) => {
            setSkinningMethod(method);
            showToast(
              method === 'dqs'
                ? 'Skinning Dual-Quaternion aktif (volume sendi terjaga).'
                : 'Skinning Linear (LBS) aktif.'
            );
          }}
          onToggleGlobalPhysics={() => {
            setPhysicsEnabledGlobal((p) => !p);
            physicsSimRef.current.reset();
          }}
          onRegenerateMesh={handleRegenerateMesh}
          onAutoFitHumanoid={handleAutoFitHumanoid}
          onAddSecondaryPhysicsBones={handleAddSecondaryPhysicsBones}
          onUpdateBonePhysics={handleUpdateBonePhysics}
          onAddChildBone={handleAddChildBone}
          onDeleteSelectedBone={handleDeleteSelectedBone}
          onRenameBone={(id, name) =>
            setBones((prev) => prev.map((b) => (b.id === id ? { ...b, name } : b)))
          }
          onRecomputeAutoWeights={() => {
            pushHistory();
            handleRecomputeAutoWeights();
          }}
          onSelectBone={(id) => setSelectedBoneId(id)}
          onUpdateBrush={(next) => setBrush((b) => ({ ...b, ...next }))}
          onSetBoneRotation={handleSetBoneRotation}
          onResetBonePose={handleResetBonePose}
          onResetAllPose={handleResetAllPose}
          onCopyPose={handleCopyPose}
          onPastePose={handlePastePose}
          onMirrorPose={handleMirrorPose}
          onFlipIKBend={(id) => {
            pushHistory();
            setIkChains((prev) =>
              prev.map((c) =>
                c.id === id ? { ...c, bendDirection: c.bendDirection === 1 ? -1 : 1 } : c
              )
            );
            showToast('Arah tekukan sendi IK dibalik.');
          }}
          onToggleIKEnabled={(id) =>
            setIkChains((prev) =>
              prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c))
            )
          }
          onCreateCustomIK={handleCreateCustomIK}
          onAddKeyframeAtCurrent={() => {
            pushHistory();
            upsertKeyframeAtTime(pose, currentTime);
            showToast(`Keyframe disimpan pada ${currentTime.toFixed(2)} dtk.`);
          }}
          onChangeClipDuration={handleChangeClipDuration}
          onChangeExpression={handleChangeExpression}
          onUpdateLipSync={handleUpdateLipSync}
          onApplyTextLipSync={handleApplyTextLipSync}
          onSpeakTextPreview={handleSpeakTextPreview}
          onUploadLipSyncAudio={handleUploadLipSyncAudio}
          onToggleMicLipSync={handleToggleMicLipSync}
          onResampleMouthSkin={handleResampleMouthSkin}
          onUpdateEyeBlink={handleUpdateEyeBlink}
          onResampleEyeSkin={handleResampleEyeSkin}
          onTestBlink={handleTestBlink}
          onUpdateStageConfig={handleUpdateStageConfig}
          onUploadStageBgImage={handleUploadStageBgImage}
          onClearStageBgImage={handleClearStageBgImage}
          onUpdateSubtitleConfig={handleUpdateSubtitleConfig}
          onUpdateCameraFx={handleUpdateCameraFx}
          onToggleFacePick={handleToggleFacePick}
          onChangeSelectedKeyframeEasing={handleChangeSelectedKeyframeEasing}
          onApplyPreset={handleApplyPreset}
        />
      </div>

      <TimelineDock
        timelineMode={timelineMode}
        clip={clip}
        clips={clips.length > 0 ? clips : [clip]}
        storySegments={storySegments}
        resolvedStory={resolvedStory}
        activeStorySegmentId={storyEvalAtNow?.activeSegmentId ?? null}
        currentTime={currentTime}
        isPlaying={isPlaying}
        loop={loop}
        autoKey={autoKey}
        onionSkin={viewport.onionSkin}
        selectedKeyframeId={selectedKeyframeId}
        onChangeTimelineMode={handleChangeTimelineMode}
        onTogglePlay={() => {
          if (mode !== 'animate') setMode('animate');
          setIsPlaying((p) => !p);
        }}
        onStopToStart={() => handleSeek(0)}
        onToggleLoop={() => setLoop((l) => !l)}
        onToggleAutoKey={() => setAutoKey((a) => !a)}
        onToggleOnionSkin={() =>
          setViewport((v) => ({ ...v, onionSkin: !v.onionSkin }))
        }
        onChangeFps={(fps) => setClip((c) => ({ ...c, fps }))}
        onSeek={handleSeek}
        onAddKeyframe={() => {
          pushHistory();
          upsertKeyframeAtTime(pose, currentTime);
          showToast(`Keyframe disimpan pada ${currentTime.toFixed(2)} dtk.`);
        }}
        onDeleteSelectedKeyframe={handleDeleteSelectedKeyframe}
        onSelectKeyframe={(id, time) => {
          setSelectedKeyframeId(id);
          handleSeek(time);
        }}
        onMoveKeyframe={handleMoveKeyframe}
        onApplyPreset={handleApplyPreset}
        onSelectClip={handleSelectClip}
        onDeleteClip={handleDeleteClip}
        onAddStorySegment={handleAddStorySegment}
        onRemoveStorySegment={handleRemoveStorySegment}
        onMoveStorySegment={handleMoveStorySegment}
        onChainAllClipsToStory={handleChainAllClipsToStory}
      />

      {processedImage && mesh && (
        <ExportModal
          isOpen={exportOpen}
          onClose={() => setExportOpen(false)}
          image={processedImage}
          mesh={mesh}
          bones={bones}
          ikChains={ikChains}
          clip={clip}
          resolvedStory={resolvedStory}
          timelineMode={timelineMode}
          skinningMethod={skinningMethod}
          physicsEnabledGlobal={physicsEnabledGlobal}
          eyeBlink={eyeBlink}
          stageConfig={stageConfig}
          stageBgImageEl={stageBgImageEl}
          subtitleConfig={subtitleConfig}
          cameraFx={cameraFx}
          audioBuffer={lipSyncAudioBufferRef.current}
          onExportComplete={(msg) => showToast(msg)}
        />
      )}

      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-[#1F2636] border border-[#3B82F6]/50 text-xs font-medium text-[#F1F5F9] rounded-md shadow-lg pointer-events-none">
          {toast}
        </div>
      )}
    </div>
  );
}
