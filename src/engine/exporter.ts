import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import {
  AnimationClip,
  AspectRatioPreset,
  Bone,
  CameraFxConfig,
  ExportSettings,
  EyeBlinkConfig,
  IKChain,
  PoseState,
  ProcessedImage,
  RigMesh,
  SkinningMethod,
  StageConfig,
  SubtitleConfig,
} from '../types/rig';
import {
  applyCameraToView,
  drawDialogOverlay,
  evaluateCameraTransform,
} from './cinemaEffects';
import { drawEyeBlink, evaluateBlinkClosure } from './eyeBlink';
import { drawFacialExpression } from './expressionRenderer';
import { drawLipSyncMouth, evaluateVisemeAtTime } from './lipSync';
import { BonePhysicsSimulator } from './physics';
import { computeWorldBones } from './skeleton';
import { deformMeshVertices } from './skinning';
import { computeStageExportLayout, drawStageBackground } from './stageRenderer';
import {
  evaluateStoryAtTime,
  flattenStoryToSingleClip,
  ResolvedStory,
} from './storySequencer';
import { evaluateClipAtTime } from './timeline';
import { WebGLMeshRenderer } from './webglRenderer';
import { buildZipBlob, ZipEntry } from './zipBuilder';

export interface ExportResult {
  blob: Blob;
  fileName: string;
  mimeType: string;
  extraFiles?: { blob: Blob; fileName: string }[];
}

export interface ExportContext {
  image: ProcessedImage;
  mesh: RigMesh;
  bones: Bone[];
  ikChains?: IKChain[];
  clip: AnimationClip;
  story?: ResolvedStory | null;
  skinningMethod: SkinningMethod;
  physicsEnabledGlobal: boolean;
  eyeBlink?: EyeBlinkConfig;
  stageConfig?: StageConfig;
  stageBgImageEl?: HTMLImageElement | null;
  subtitleConfig?: SubtitleConfig;
  cameraFx?: CameraFxConfig;
  audioBuffer?: AudioBuffer | null;
}

export function getExportDimensions(
  image: ProcessedImage,
  scale: number,
  aspectRatio: AspectRatioPreset = 'auto',
  charScale = 1.0,
  charOffsetY = 0
): {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  drawScale: number;
} {
  return computeStageExportLayout(image, scale, aspectRatio, charScale, charOffsetY);
}

function getEffectiveDuration(ctx: ExportContext): number {
  return ctx.story ? ctx.story.totalDuration : ctx.clip.duration;
}

function getEffectiveExportName(ctx: ExportContext): string {
  return ctx.story ? `cerita-${ctx.story.segments.length}-klip` : ctx.clip.name;
}

function slugifyClipName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'animasi'
  );
}

function fillBackground(
  canvasCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  settings: ExportSettings,
  allowTransparent: boolean,
  exportCtx?: ExportContext
): void {
  canvasCtx.clearRect(0, 0, width, height);
  if (allowTransparent && settings.background === 'transparent') {
    return;
  }
  if (
    settings.background === 'stage' &&
    exportCtx?.stageConfig &&
    exportCtx.stageConfig.bgType !== 'transparent'
  ) {
    drawStageBackground(
      canvasCtx,
      0,
      0,
      width,
      height,
      exportCtx.stageConfig,
      exportCtx.stageBgImageEl ?? null
    );
    return;
  }
  if (settings.background === 'green') {
    canvasCtx.fillStyle = '#00B140';
  } else if (settings.background === 'custom') {
    canvasCtx.fillStyle = settings.customColor || '#11151E';
  } else {
    canvasCtx.fillStyle = '#0B0E14';
  }
  canvasCtx.fillRect(0, 0, width, height);
}

/**
 * Pre-rolls the spring-physics simulator for 1 loop cycle so exported loops start smoothly.
 */
function createWarmedPhysicsSim(ctx: ExportContext, fps: number): BonePhysicsSimulator | null {
  if (!ctx.physicsEnabledGlobal || !ctx.bones.some((b) => b.physics?.enabled)) {
    return null;
  }
  const sim = new BonePhysicsSimulator();
  const dt = 1 / Math.max(12, fps);
  const totalDur = getEffectiveDuration(ctx);
  const warmupSteps = Math.max(12, Math.round(Math.min(totalDur, 1.2) * fps));
  for (let i = 0; i < warmupSteps; i++) {
    const t = (((totalDur - (warmupSteps - i) * dt) % totalDur) + totalDur) % totalDur;
    const basePose = ctx.story
      ? evaluateStoryAtTime(ctx.story, t, ctx.bones).pose
      : evaluateClipAtTime(ctx.clip, t, ctx.bones);
    sim.step(ctx.bones, basePose, dt);
  }
  return sim;
}

function evaluateFrameWithOptionalPhysics(
  ctx: ExportContext,
  t: number,
  dt: number,
  sim: BonePhysicsSimulator | null
): {
  pose: PoseState;
  activeClip: AnimationClip;
  localTime: number;
} {
  if (ctx.story) {
    const ev = evaluateStoryAtTime(ctx.story, t, ctx.bones);
    return {
      pose: sim ? sim.step(ctx.bones, ev.pose, dt) : ev.pose,
      activeClip: ev.activeClip,
      localTime: ev.localTime,
    };
  }
  const basePose = evaluateClipAtTime(ctx.clip, t, ctx.bones);
  return {
    pose: sim ? sim.step(ctx.bones, basePose, dt) : basePose,
    activeClip: ctx.clip,
    localTime: t,
  };
}

function resolveExportDialogText(ctx: ExportContext, activeClip: AnimationClip): string {
  const sub = ctx.subtitleConfig;
  if (!sub || !sub.enabled) return '';
  if (sub.syncWithLipSync) {
    return activeClip.lipSync?.scriptText?.trim() || sub.customText || '';
  }
  return sub.customText || activeClip.lipSync?.scriptText || '';
}

function renderExportFrameToComposite(
  compCtx: CanvasRenderingContext2D,
  glCanvas: HTMLCanvasElement,
  renderer: WebGLMeshRenderer,
  exportCtx: ExportContext,
  settings: ExportSettings,
  allowTransparent: boolean,
  width: number,
  height: number,
  baseOffsetX: number,
  baseOffsetY: number,
  baseDrawScale: number,
  activeClip: AnimationClip,
  globalTime: number,
  localTime: number,
  worldBones: ReturnType<typeof computeWorldBones>,
  deformed: ReturnType<typeof deformMeshVertices>
): void {
  const headBone = worldBones.get('head');
  const phase = localTime / Math.max(0.1, activeClip.duration);
  const frameRect = { x: 0, y: 0, width, height };
  const headBaseScreen = headBone
    ? {
        x: ((headBone.head.x + headBone.tail.x) * 0.5) * baseDrawScale + baseOffsetX,
        y: ((headBone.head.y + headBone.tail.y) * 0.5) * baseDrawScale + baseOffsetY,
      }
    : null;

  const camFx = evaluateCameraTransform(
    exportCtx.cameraFx,
    phase,
    globalTime,
    frameRect,
    headBaseScreen
  );
  const renderCam = applyCameraToView(baseOffsetX, baseOffsetY, baseDrawScale, camFx);

  renderer.render(exportCtx.mesh, deformed, renderCam.offsetX, renderCam.offsetY, renderCam.scale, 1);

  compCtx.save();
  if (camFx.active && settings.background === 'stage') {
    compCtx.clearRect(0, 0, width, height);
    compCtx.save();
    const bgZoom = 1 + (camFx.zoom - 1) * 0.72;
    compCtx.translate(camFx.anchorX + camFx.dx * 0.65, camFx.anchorY + camFx.dy * 0.65);
    compCtx.scale(bgZoom, bgZoom);
    compCtx.translate(-camFx.anchorX, -camFx.anchorY);
    fillBackground(compCtx, width, height, settings, allowTransparent, exportCtx);
    compCtx.restore();
  } else {
    fillBackground(compCtx, width, height, settings, allowTransparent, exportCtx);
  }
  compCtx.drawImage(glCanvas, 0, 0);

  if (exportCtx.eyeBlink?.enabled) {
    const blinkClosure = evaluateBlinkClosure(exportCtx.eyeBlink, globalTime);
    if (blinkClosure > 0.015) {
      drawEyeBlink(
        compCtx,
        headBone,
        exportCtx.eyeBlink,
        blinkClosure,
        activeClip.expression,
        renderCam.offsetX,
        renderCam.offsetY,
        renderCam.scale
      );
    }
  }
  drawFacialExpression(
    compCtx,
    headBone,
    activeClip.expression,
    phase,
    renderCam.offsetX,
    renderCam.offsetY,
    renderCam.scale
  );
  if (activeClip.lipSync?.enabled) {
    const vs = evaluateVisemeAtTime(activeClip.lipSync, localTime, activeClip.duration);
    drawLipSyncMouth(
      compCtx,
      headBone,
      activeClip.lipSync,
      vs.viseme,
      vs.openness,
      activeClip.expression,
      renderCam.offsetX,
      renderCam.offsetY,
      renderCam.scale
    );
  }
  if (exportCtx.subtitleConfig?.enabled) {
    drawDialogOverlay(
      compCtx,
      frameRect,
      exportCtx.subtitleConfig,
      resolveExportDialogText(exportCtx, activeClip),
      localTime,
      activeClip.duration,
      activeClip.lipSync?.speechRate ?? 1.0,
      headBone,
      renderCam.offsetX,
      renderCam.offsetY,
      renderCam.scale
    );
  }
  compCtx.restore();
}

function canvasToPngUint8Array(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('Gagal membuat frame PNG.'));
        return;
      }
      const buf = await blob.arrayBuffer();
      resolve(new Uint8Array(buf));
    }, 'image/png');
  });
}

/**
 * Exports the animation clip to an animated GIF via gifenc.
 */
export async function exportAnimationToGif(
  ctx: ExportContext,
  settings: ExportSettings,
  onProgress: (percent: number) => void
): Promise<ExportResult> {
  const { width, height, offsetX, offsetY, drawScale } = getExportDimensions(
    ctx.image,
    settings.scale,
    settings.aspectRatio,
    ctx.stageConfig?.charScale ?? 1,
    ctx.stageConfig?.charOffsetY ?? 0
  );
  const totalDur = getEffectiveDuration(ctx);

  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;
  const renderer = new WebGLMeshRenderer(glCanvas, true);
  renderer.uploadTexture(ctx.image.processedCanvas);

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext('2d', { willReadFrequently: true })!;

  const fps = Math.max(8, Math.min(30, settings.fps));
  const totalFrames = Math.max(2, Math.round(totalDur * fps));
  const delayMs = Math.round(1000 / fps);
  const dt = 1 / fps;
  const isTransparent = settings.background === 'transparent';
  const sim = createWarmedPhysicsSim(ctx, fps);

  const gif = GIFEncoder();

  for (let f = 0; f < totalFrames; f++) {
    const t = (f / totalFrames) * totalDur;
    const { pose, activeClip, localTime } = evaluateFrameWithOptionalPhysics(ctx, t, dt, sim);
    const worldBones = computeWorldBones(ctx.bones, pose);
    const deformed = deformMeshVertices(ctx.mesh, ctx.bones, worldBones, ctx.skinningMethod);

    renderExportFrameToComposite(
      compCtx,
      glCanvas,
      renderer,
      ctx,
      settings,
      true,
      width,
      height,
      offsetX,
      offsetY,
      drawScale,
      activeClip,
      t,
      localTime,
      worldBones,
      deformed
    );

    const imgData = compCtx.getImageData(0, 0, width, height);
    const rgba = imgData.data;

    if (isTransparent) {
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] < 90) {
          rgba[i] = 0;
          rgba[i + 1] = 0;
          rgba[i + 2] = 0;
          rgba[i + 3] = 0;
        } else {
          rgba[i + 3] = 255;
        }
      }
      const palette = quantize(rgba, 256, { format: 'rgba4444', oneBitAlpha: true });
      const index = applyPalette(rgba, palette, 'rgba4444');
      let transparentIndex = palette.findIndex((c) => c[3] === 0);
      if (transparentIndex === -1) transparentIndex = 0;

      gif.writeFrame(index, width, height, {
        palette,
        delay: delayMs,
        repeat: 0,
        transparent: true,
        transparentIndex,
        dispose: 2,
      });
    } else {
      const palette = quantize(rgba, 256, { format: 'rgb565' });
      const index = applyPalette(rgba, palette, 'rgb565');
      gif.writeFrame(index, width, height, {
        palette,
        delay: delayMs,
        repeat: 0,
      });
    }

    onProgress(Math.round(((f + 1) / totalFrames) * 100));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  gif.finish();
  renderer.dispose();

  const bytes = gif.bytes();
  const safeBytes = new Uint8Array(bytes.byteLength);
  safeBytes.set(bytes);
  const blob = new Blob([safeBytes.buffer], { type: 'image/gif' });
  const baseName = ctx.image.fileName.replace(/\.[^.]+$/, '') || 'kinerig';
  const clipSlug = slugifyClipName(getEffectiveExportName(ctx));

  return {
    blob,
    fileName: `${baseName}-${clipSlug}.gif`,
    mimeType: 'image/gif',
  };
}

/**
 * Exports the animation clip to Video (WebM with alpha support / MP4) via MediaRecorder.
 */
export async function exportAnimationToVideo(
  ctx: ExportContext,
  settings: ExportSettings,
  onProgress: (percent: number) => void
): Promise<ExportResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Browser ini tidak mendukung perekaman video MediaRecorder.');
  }

  const { width, height, offsetX, offsetY, drawScale } = getExportDimensions(
    ctx.image,
    settings.scale,
    settings.aspectRatio,
    ctx.stageConfig?.charScale ?? 1,
    ctx.stageConfig?.charOffsetY ?? 0
  );
  const totalDur = getEffectiveDuration(ctx);

  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;
  const renderer = new WebGLMeshRenderer(glCanvas, true);
  renderer.uploadTexture(ctx.image.processedCanvas);

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext('2d')!;

  const candidates =
    settings.format === 'mp4'
      ? [
          { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
          { mime: 'video/mp4', ext: 'mp4' },
          { mime: 'video/webm;codecs=vp9', ext: 'webm' },
          { mime: 'video/webm;codecs=vp8', ext: 'webm' },
          { mime: 'video/webm', ext: 'webm' },
        ]
      : [
          { mime: 'video/webm;codecs=vp9', ext: 'webm' },
          { mime: 'video/webm;codecs=vp8', ext: 'webm' },
          { mime: 'video/webm', ext: 'webm' },
          { mime: 'video/mp4', ext: 'mp4' },
        ];

  const chosen =
    candidates.find((c) => MediaRecorder.isTypeSupported(c.mime)) ?? {
      mime: 'video/webm',
      ext: 'webm',
    };

  const allowAlpha = chosen.ext === 'webm' && settings.format === 'webm';
  const fps = Math.max(12, Math.min(60, settings.fps));
  const videoStream = compCanvas.captureStream(fps);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  // Mux uploaded voice audio track into WebM/MP4 if available
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  if (ctx.clip.lipSync?.enabled && ctx.clip.lipSync.source === 'audio' && ctx.audioBuffer) {
    try {
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = ctx.audioBuffer;
      audioSource.connect(dest);
      combinedTracks.push(...dest.stream.getAudioTracks());
    } catch {
      audioCtx = null;
      audioSource = null;
    }
  }

  const stream = new MediaStream(combinedTracks);
  const recorder = new MediaRecorder(stream, {
    mimeType: chosen.mime,
    videoBitsPerSecond: 6_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const recordingDone = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: chosen.mime }));
    recorder.onerror = () => reject(new Error('Gagal merekam berkas video.'));
  });

  const sim = createWarmedPhysicsSim(ctx, fps);
  let lastPerf = performance.now();

  const drawFrameAt = (t: number, dtSec: number) => {
    const { pose, activeClip, localTime } = evaluateFrameWithOptionalPhysics(ctx, t, dtSec, sim);
    const worldBones = computeWorldBones(ctx.bones, pose);
    const deformed = deformMeshVertices(ctx.mesh, ctx.bones, worldBones, ctx.skinningMethod);
    renderExportFrameToComposite(
      compCtx,
      glCanvas,
      renderer,
      ctx,
      settings,
      allowAlpha,
      width,
      height,
      offsetX,
      offsetY,
      drawScale,
      activeClip,
      t,
      localTime,
      worldBones,
      deformed
    );
  };

  drawFrameAt(0, 1 / fps);
  recorder.start(100);
  if (audioSource) {
    try {
      audioSource.start(0);
    } catch {
      // ignore if audio start fails
    }
  }

  const totalDurationMs = Math.max(500, totalDur * 1000);
  const startTime = performance.now();
  lastPerf = startTime;

  await new Promise<void>((resolve) => {
    const step = (now: number) => {
      const dtSec = Math.max(0.005, Math.min(0.05, (now - lastPerf) / 1000));
      lastPerf = now;
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / totalDurationMs);
      const t = progress * totalDur;
      drawFrameAt(t, dtSec);
      onProgress(Math.round(progress * 100));

      if (elapsed < totalDurationMs) {
        requestAnimationFrame(step);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(step);
  });

  await new Promise((r) => setTimeout(r, 80));
  recorder.stop();
  const blob = await recordingDone;
  if (audioSource) {
    try {
      audioSource.stop();
    } catch {
      // ignore
    }
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
  }
  stream.getTracks().forEach((tr) => tr.stop());
  videoStream.getTracks().forEach((tr) => tr.stop());
  renderer.dispose();

  const baseName = ctx.image.fileName.replace(/\.[^.]+$/, '') || 'kinerig';
  const clipSlug = slugifyClipName(getEffectiveExportName(ctx));
  return {
    blob,
    fileName: `${baseName}-${clipSlug}.${chosen.ext}`,
    mimeType: chosen.mime,
  };
}

/**
 * Exports all animation frames arranged into a single transparent Sprite Sheet PNG (+ optional JSON metadata).
 */
export async function exportAnimationToSpriteSheet(
  ctx: ExportContext,
  settings: ExportSettings,
  onProgress: (percent: number) => void
): Promise<ExportResult> {
  const { width, height, offsetX, offsetY, drawScale } = getExportDimensions(
    ctx.image,
    settings.scale,
    settings.aspectRatio,
    ctx.stageConfig?.charScale ?? 1,
    ctx.stageConfig?.charOffsetY ?? 0
  );
  const totalDur = getEffectiveDuration(ctx);
  const fps = Math.max(6, Math.min(30, settings.fps));
  const totalFrames = Math.max(2, Math.round(totalDur * fps));
  const dt = 1 / fps;

  const cols =
    settings.spriteColumns > 0
      ? Math.min(totalFrames, settings.spriteColumns)
      : Math.ceil(Math.sqrt(totalFrames));
  const rows = Math.ceil(totalFrames / cols);

  const sheetW = cols * width;
  const sheetH = rows * height;

  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;
  const renderer = new WebGLMeshRenderer(glCanvas, true);
  renderer.uploadTexture(ctx.image.processedCanvas);

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = width;
  frameCanvas.height = height;
  const frameCtx = frameCanvas.getContext('2d')!;

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = sheetW;
  sheetCanvas.height = sheetH;
  const sheetCtx = sheetCanvas.getContext('2d')!;
  sheetCtx.clearRect(0, 0, sheetW, sheetH);

  const sim = createWarmedPhysicsSim(ctx, fps);

  for (let f = 0; f < totalFrames; f++) {
    const t = (f / totalFrames) * totalDur;
    const { pose, activeClip, localTime } = evaluateFrameWithOptionalPhysics(ctx, t, dt, sim);
    const worldBones = computeWorldBones(ctx.bones, pose);
    const deformed = deformMeshVertices(ctx.mesh, ctx.bones, worldBones, ctx.skinningMethod);

    renderExportFrameToComposite(
      frameCtx,
      glCanvas,
      renderer,
      ctx,
      settings,
      true,
      width,
      height,
      offsetX,
      offsetY,
      drawScale,
      activeClip,
      t,
      localTime,
      worldBones,
      deformed
    );

    const col = f % cols;
    const row = Math.floor(f / cols);
    sheetCtx.drawImage(frameCanvas, col * width, row * height);

    onProgress(Math.round(((f + 1) / totalFrames) * 100));
    await new Promise((r) => setTimeout(r, 0));
  }

  renderer.dispose();

  const pngBytes = await canvasToPngUint8Array(sheetCanvas);
  const safeBytes = new Uint8Array(pngBytes.byteLength);
  safeBytes.set(pngBytes);
  const blob = new Blob([safeBytes.buffer], { type: 'image/png' });
  const baseName = ctx.image.fileName.replace(/\.[^.]+$/, '') || 'kinerig';
  const clipSlug = slugifyClipName(getEffectiveExportName(ctx));

  const extraFiles: { blob: Blob; fileName: string }[] = [];
  if (settings.includeSpriteMeta) {
    const meta = {
      image: `${baseName}-${clipSlug}-spritesheet.png`,
      clipName: getEffectiveExportName(ctx),
      expression: ctx.clip.expression,
      frameWidth: width,
      frameHeight: height,
      columns: cols,
      rows,
      totalFrames,
      fps,
      durationSeconds: totalDur,
      frames: Array.from({ length: totalFrames }, (_, idx) => ({
        index: idx,
        x: (idx % cols) * width,
        y: Math.floor(idx / cols) * height,
        w: width,
        h: height,
        durationMs: Math.round(1000 / fps),
      })),
    };
    extraFiles.push({
      blob: new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' }),
      fileName: `${baseName}-${clipSlug}-spritesheet.json`,
    });
  }

  return {
    blob,
    fileName: `${baseName}-${clipSlug}-spritesheet.png`,
    mimeType: 'image/png',
    extraFiles,
  };
}

/**
 * Exports every frame as individual numbered transparent PNGs bundled in a single .zip archive.
 */
export async function exportAnimationToPngSequenceZip(
  ctx: ExportContext,
  settings: ExportSettings,
  onProgress: (percent: number) => void
): Promise<ExportResult> {
  const { width, height, offsetX, offsetY, drawScale } = getExportDimensions(
    ctx.image,
    settings.scale,
    settings.aspectRatio,
    ctx.stageConfig?.charScale ?? 1,
    ctx.stageConfig?.charOffsetY ?? 0
  );
  const totalDur = getEffectiveDuration(ctx);
  const fps = Math.max(6, Math.min(30, settings.fps));
  const totalFrames = Math.max(2, Math.round(totalDur * fps));
  const dt = 1 / fps;

  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;
  const renderer = new WebGLMeshRenderer(glCanvas, true);
  renderer.uploadTexture(ctx.image.processedCanvas);

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext('2d')!;

  const sim = createWarmedPhysicsSim(ctx, fps);
  const entries: ZipEntry[] = [];

  for (let f = 0; f < totalFrames; f++) {
    const t = (f / totalFrames) * totalDur;
    const { pose, activeClip, localTime } = evaluateFrameWithOptionalPhysics(ctx, t, dt, sim);
    const worldBones = computeWorldBones(ctx.bones, pose);
    const deformed = deformMeshVertices(ctx.mesh, ctx.bones, worldBones, ctx.skinningMethod);

    renderExportFrameToComposite(
      compCtx,
      glCanvas,
      renderer,
      ctx,
      settings,
      true,
      width,
      height,
      offsetX,
      offsetY,
      drawScale,
      activeClip,
      t,
      localTime,
      worldBones,
      deformed
    );

    const pngBytes = await canvasToPngUint8Array(compCanvas);
    const num = String(f + 1).padStart(4, '0');
    entries.push({
      name: `frame_${num}.png`,
      data: pngBytes,
    });

    onProgress(Math.round(((f + 1) / totalFrames) * 100));
    await new Promise((r) => setTimeout(r, 0));
  }

  renderer.dispose();

  const manifest = {
    clipName: getEffectiveExportName(ctx),
    expression: ctx.clip.expression,
    frameWidth: width,
    frameHeight: height,
    totalFrames,
    fps,
    durationSeconds: totalDur,
  };
  entries.push({
    name: 'manifest.json',
    data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
  });

  const zipBlob = buildZipBlob(entries);
  const baseName = ctx.image.fileName.replace(/\.[^.]+$/, '') || 'kinerig';
  const clipSlug = slugifyClipName(getEffectiveExportName(ctx));

  return {
    blob: zipBlob,
    fileName: `${baseName}-${clipSlug}-png-sequence.zip`,
    mimeType: 'application/zip',
  };
}

/**
 * Exports a completely self-contained interactive HTML/JS WebGL runtime file
 * embedding the character PNG, rigged mesh, bones, keyframes, DQS skinning, and facial expressions.
 */
export async function exportAnimationToHtmlRuntime(
  ctx: ExportContext,
  settings: ExportSettings,
  onProgress: (percent: number) => void
): Promise<ExportResult> {
  onProgress(20);
  const { width, height, offsetX, offsetY, drawScale } = getExportDimensions(
    ctx.image,
    settings.scale,
    settings.aspectRatio,
    ctx.stageConfig?.charScale ?? 1,
    ctx.stageConfig?.charOffsetY ?? 0
  );
  const imageDataUrl = ctx.image.processedCanvas.toDataURL('image/png');
  const exportClip = ctx.story
    ? flattenStoryToSingleClip(ctx.story, ctx.bones, settings.fps)
    : ctx.clip;

  // Pre-render stage backdrop image URL when exporting with stage background
  let stageBgCss = '';
  if (settings.background === 'stage' && ctx.stageConfig && ctx.stageConfig.bgType !== 'transparent') {
    const bgCan = document.createElement('canvas');
    bgCan.width = width;
    bgCan.height = height;
    const bgC = bgCan.getContext('2d')!;
    drawStageBackground(bgC, 0, 0, width, height, ctx.stageConfig, ctx.stageBgImageEl ?? null);
    stageBgCss = `url(${bgCan.toDataURL('image/jpeg', 0.88)}) center / cover no-repeat`;
  }

  onProgress(55);
  const runtimePayload = {
    width,
    height,
    offsetX,
    offsetY,
    drawScale,
    background: settings.background,
    customColor: settings.customColor,
    skinningMethod: ctx.skinningMethod,
    imageDataUrl,
    eyeBlink: ctx.eyeBlink ?? null,
    subtitleConfig: ctx.subtitleConfig ?? null,
    cameraFx: ctx.cameraFx ?? null,
    bones: ctx.bones.map((b) => ({
      id: b.id,
      parentId: b.parentId,
      head: b.head,
      tail: b.tail,
    })),
    mesh: {
      vertices: ctx.mesh.vertices,
      triangles: ctx.mesh.triangles,
      weights: ctx.mesh.weights,
    },
    clip: {
      name: exportClip.name,
      duration: exportClip.duration,
      fps: exportClip.fps,
      expression: exportClip.expression,
      keyframes: exportClip.keyframes,
      lipSync: exportClip.lipSync ?? null,
    },
  };

  const safeJson = JSON.stringify(runtimePayload).replace(/<\/script/gi, '<\\/script');
  const escapedTitle = exportClip.name.replace(/[<>&"]/g, (ch) =>
    ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : '&quot;'
  );

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapedTitle} — KineRig Runtime</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      padding: 20px;
      background: #0b0e14;
      color: #f1f5f9;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .stage {
      position: relative;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid #273043;
      background-image:
        linear-gradient(45deg, #161b26 25%, transparent 25%),
        linear-gradient(-45deg, #161b26 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #161b26 75%),
        linear-gradient(-45deg, transparent 75%, #161b26 75%);
      background-size: 20px 20px;
      background-position: 0 0, 0 10px, 10px -10px, -10px 0;
      background-color: #0f141e;
    }
    .stage.bg-dark { background: #0b0e14; }
    .stage.bg-green { background: #00b140; }
    .stage.bg-custom { background: ${settings.customColor || '#11151E'}; }
    .stage.bg-stage { background: ${stageBgCss || '#0b0e14'}; }
    canvas { display: block; max-width: 92vw; max-height: 75vh; width: auto; height: auto; }
    #fx { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .bar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 8px;
      background: #171c28;
      border: 1px solid #273043;
      font-size: 12px;
    }
    button, select {
      background: #11151e;
      color: #f1f5f9;
      border: 1px solid #273043;
      border-radius: 6px;
      padding: 6px 10px;
      font-size: 12px;
      cursor: pointer;
    }
    button.primary { background: #3b82f6; border-color: #3b82f6; font-weight: 600; }
    .meta { color: #94a3b8; font-family: ui-monospace, monospace; }
  </style>
</head>
<body>
  <div id="stage" class="stage">
    <canvas id="gl"></canvas>
    <canvas id="fx"></canvas>
  </div>
  <div class="bar">
    <button id="toggleBtn" class="primary">Jeda</button>
    <select id="speedSel">
      <option value="0.5">0.5×</option>
      <option value="1" selected>1.0×</option>
      <option value="1.5">1.5×</option>
    </select>
    <select id="bgSel">
      <option value="transparent">Transparan</option>
      <option value="dark">Gelap</option>
      <option value="green">Chroma</option>
      <option value="custom">Kustom</option>
    </select>
    <span class="meta">${escapedTitle}</span>
  </div>
  <script>
  const DATA = ${safeJson};
  const glCanvas = document.getElementById('gl');
  const fxCanvas = document.getElementById('fx');
  const stage = document.getElementById('stage');
  const toggleBtn = document.getElementById('toggleBtn');
  const speedSel = document.getElementById('speedSel');
  const bgSel = document.getElementById('bgSel');

  glCanvas.width = fxCanvas.width = DATA.width;
  glCanvas.height = fxCanvas.height = DATA.height;
  bgSel.value = DATA.background || 'transparent';

  function applyBg(mode) {
    stage.className = 'stage' + (mode === 'transparent' ? '' : ' bg-' + mode);
  }
  applyBg(bgSel.value);
  bgSel.addEventListener('change', () => applyBg(bgSel.value));

  const gl = glCanvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
  const fx = fxCanvas.getContext('2d');

  const vsSrc = 'attribute vec2 a_pos; attribute vec2 a_uv; uniform vec2 u_res; uniform vec2 u_off; uniform float u_sc; varying vec2 v_uv; void main(){ vec2 s = a_pos * u_sc + u_off; vec2 c = (s / u_res) * 2.0 - 1.0; gl_Position = vec4(c.x, -c.y, 0.0, 1.0); v_uv = a_uv; }';
  const fsSrc = 'precision mediump float; uniform sampler2D u_tex; varying vec2 v_uv; void main(){ gl_FragColor = texture2D(u_tex, v_uv); }';

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const aPos = gl.getAttribLocation(prog, 'a_pos');
  const aUv = gl.getAttribLocation(prog, 'a_uv');
  const uRes = gl.getUniformLocation(prog, 'u_res');
  const uOff = gl.getUniformLocation(prog, 'u_off');
  const uSc = gl.getUniformLocation(prog, 'u_sc');

  const posBuf = gl.createBuffer();
  const uvBuf = gl.createBuffer();
  const idxBuf = gl.createBuffer();

  const verts = DATA.mesh.vertices;
  const tris = DATA.mesh.triangles;
  const weights = DATA.mesh.weights;
  const uvArr = new Float32Array(verts.length * 2);
  for (let i = 0; i < verts.length; i++) { uvArr[i*2] = verts[i].u; uvArr[i*2+1] = verts[i].v; }
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, uvArr, gl.STATIC_DRAW);

  const use32 = verts.length > 65535 && gl.getExtension('OES_element_index_uint');
  const idxArr = use32 ? new Uint32Array(tris) : new Uint16Array(tris);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxArr, gl.STATIC_DRAW);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  function ease(t, type) {
    if (type === 'linear') return t;
    if (type === 'bounce') {
      const n1 = 7.5625, d1 = 2.75;
      if (t < 1 / d1) return n1 * t * t;
      if (t < 2 / d1) { const k = t - 1.5 / d1; return n1 * k * k + 0.75; }
      if (t < 2.5 / d1) { const k = t - 2.25 / d1; return n1 * k * k + 0.9375; }
      const k = t - 2.625 / d1; return n1 * k * k + 0.984375;
    }
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function evalPose(t) {
    const kfs = DATA.clip.keyframes;
    if (!kfs.length) return { rootOffset: { x: 0, y: 0 }, rotations: {} };
    if (t <= kfs[0].time) return kfs[0].pose;
    if (t >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1].pose;
    let i = 0;
    while (i < kfs.length - 2 && t > kfs[i + 1].time) i++;
    const a = kfs[i], b = kfs[i + 1];
    const span = Math.max(0.0001, b.time - a.time);
    const f = ease((t - a.time) / span, b.easing || 'easeInOut');
    const rotations = {};
    for (const bone of DATA.bones) {
      const ra = (a.pose.rotations && a.pose.rotations[bone.id]) || 0;
      const rb = (b.pose.rotations && b.pose.rotations[bone.id]) || 0;
      rotations[bone.id] = ra + (rb - ra) * f;
    }
    return {
      rootOffset: {
        x: a.pose.rootOffset.x + (b.pose.rootOffset.x - a.pose.rootOffset.x) * f,
        y: a.pose.rootOffset.y + (b.pose.rootOffset.y - a.pose.rootOffset.y) * f
      },
      rotations
    };
  }

  function computeWorld(pose) {
    const map = new Map();
    const byId = new Map(DATA.bones.map(b => [b.id, b]));
    function solve(b) {
      if (map.has(b.id)) return map.get(b.id);
      const dx = b.tail.x - b.head.x, dy = b.tail.y - b.head.y;
      const len = Math.hypot(dx, dy) || 1;
      const restAngle = Math.atan2(dy, dx);
      const localDelta = (pose.rotations && pose.rotations[b.id]) || 0;
      let head, totalDelta;
      if (!b.parentId || !byId.has(b.parentId)) {
        head = { x: b.head.x + pose.rootOffset.x, y: b.head.y + pose.rootOffset.y };
        totalDelta = localDelta;
      } else {
        const p = solve(byId.get(b.parentId));
        head = {
          x: p.m00 * b.head.x + p.m01 * b.head.y + p.m02,
          y: p.m10 * b.head.x + p.m11 * b.head.y + p.m12
        };
        totalDelta = p.totalDeltaAngle + localDelta;
      }
      const worldAngle = restAngle + totalDelta;
      const tail = { x: head.x + Math.cos(worldAngle) * len, y: head.y + Math.sin(worldAngle) * len };
      const c = Math.cos(totalDelta), s = Math.sin(totalDelta);
      const m02 = head.x - (c * b.head.x - s * b.head.y);
      const m12 = head.y - (s * b.head.x + c * b.head.y);
      const out = { id: b.id, head, tail, worldAngle, totalDeltaAngle: totalDelta, length: len, m00: c, m01: -s, m02, m10: s, m11: c, m12 };
      map.set(b.id, out);
      return out;
    }
    for (const b of DATA.bones) solve(b);
    return map;
  }

  const deformed = new Float32Array(verts.length * 2);
  function deform(worldMap) {
    const list = DATA.bones.map(b => worldMap.get(b.id));
    const useDqs = DATA.skinningMethod === 'dqs';
    const dqs = useDqs ? list.map(wb => {
      if (!wb) return { rW: 1, rZ: 0, dW: 0, dZ: 0 };
      const half = wb.totalDeltaAngle * 0.5;
      const rW = Math.cos(half), rZ = Math.sin(half);
      return { rW, rZ, dW: 0.5 * (wb.m02 * rW + wb.m12 * rZ), dZ: 0.5 * (wb.m12 * rW - wb.m02 * rZ) };
    }) : null;
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i], vw = weights[i];
      if (!vw || !vw.length) { deformed[i*2] = v.x; deformed[i*2+1] = v.y; continue; }
      if (useDqs) {
        let rW = 0, rZ = 0, dW = 0, dZ = 0, refW = 0, refZ = 0, hasRef = false;
        for (let k = 0; k < vw.length; k++) {
          const w = vw[k].weight, dq = dqs[vw[k].boneIndex];
          if (!dq || w <= 0) continue;
          let sign = 1;
          if (!hasRef) { refW = dq.rW; refZ = dq.rZ; hasRef = true; }
          else if (refW * dq.rW + refZ * dq.rZ < 0) sign = -1;
          rW += sign * w * dq.rW; rZ += sign * w * dq.rZ;
          dW += sign * w * dq.dW; dZ += sign * w * dq.dZ;
        }
        const n = Math.hypot(rW, rZ);
        if (n < 1e-6) { deformed[i*2] = v.x; deformed[i*2+1] = v.y; continue; }
        rW /= n; rZ /= n; dW /= n; dZ /= n;
        const c = rW * rW - rZ * rZ, s = 2 * rW * rZ;
        const tx = 2 * (dW * rW - dZ * rZ), ty = 2 * (dW * rZ + dZ * rW);
        deformed[i*2] = c * v.x - s * v.y + tx;
        deformed[i*2+1] = s * v.x + c * v.y + ty;
      } else {
        let nx = 0, ny = 0, tw = 0;
        for (let k = 0; k < vw.length; k++) {
          const wb = list[vw[k].boneIndex], w = vw[k].weight;
          if (!wb) continue;
          nx += (wb.m00 * v.x + wb.m01 * v.y + wb.m02) * w;
          ny += (wb.m10 * v.x + wb.m11 * v.y + wb.m12) * w;
          tw += w;
        }
        deformed[i*2] = tw > 0 ? nx / tw : v.x;
        deformed[i*2+1] = tw > 0 ? ny / tw : v.y;
      }
    }
  }

  function star(c, cx, cy, ro, ri) {
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? ro : ri, a = (i * Math.PI) / 4;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
  }

  function drawExpr(headBone, phase) {
    fx.clearRect(0, 0, DATA.width, DATA.height);
    const expr = DATA.clip.expression || 'neutral';
    if (!headBone || expr === 'neutral') return;
    const sx = ((headBone.head.x + headBone.tail.x) * 0.5) * DATA.drawScale + DATA.offsetX;
    const sy = ((headBone.head.y + headBone.tail.y) * 0.5) * DATA.drawScale + DATA.offsetY;
    const L = Math.max(24, headBone.length * DATA.drawScale);
    const rot = headBone.worldAngle + Math.PI * 0.5;
    const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
    fx.save(); fx.translate(sx, sy); fx.rotate(rot);
    if (expr === 'happy') {
      fx.fillStyle = 'rgba(251,113,133,0.34)';
      fx.beginPath();
      fx.ellipse(-L*0.27, L*0.14, L*0.16, L*0.09, 0, 0, Math.PI*2);
      fx.ellipse(L*0.27, L*0.14, L*0.16, L*0.09, 0, 0, Math.PI*2);
      fx.fill();
      fx.fillStyle = '#FEF08A'; fx.strokeStyle = 'rgba(245,158,11,0.85)'; fx.lineWidth = Math.max(1, L*0.015);
      star(fx, -L*0.45, -L*0.18, L*0.11*(0.8+0.35*pulse), L*0.032*(0.8+0.35*pulse)); fx.fill(); fx.stroke();
      star(fx, L*0.46, -L*0.24, L*0.125*(0.8+0.35*(1-pulse)), L*0.035*(0.8+0.35*(1-pulse))); fx.fill(); fx.stroke();
    } else if (expr === 'angry') {
      fx.strokeStyle = '#7F1D1D'; fx.lineWidth = Math.max(2.2, L*0.042); fx.lineCap = 'round';
      fx.beginPath(); fx.moveTo(-L*0.3,-L*0.16); fx.lineTo(-L*0.07,-L*0.07); fx.moveTo(L*0.3,-L*0.16); fx.lineTo(L*0.07,-L*0.07); fx.stroke();
      const ax = L*0.38, ay = -L*0.34, s = L*(0.09+0.02*pulse);
      const vein = (col, w) => {
        fx.strokeStyle = col; fx.lineWidth = w; fx.beginPath();
        fx.moveTo(ax-s,ay-s*0.22); fx.quadraticCurveTo(ax-s*0.22,ay-s*0.22,ax-s*0.22,ay-s);
        fx.moveTo(ax+s,ay-s*0.22); fx.quadraticCurveTo(ax+s*0.22,ay-s*0.22,ax+s*0.22,ay-s);
        fx.moveTo(ax-s,ay+s*0.22); fx.quadraticCurveTo(ax-s*0.22,ay+s*0.22,ax-s*0.22,ay+s);
        fx.moveTo(ax+s,ay+s*0.22); fx.quadraticCurveTo(ax+s*0.22,ay+s*0.22,ax+s*0.22,ay+s);
        fx.stroke();
      };
      vein('rgba(255,255,255,0.92)', Math.max(3.5, L*0.055)); vein('#EF4444', Math.max(2, L*0.032));
    } else if (expr === 'sad') {
      fx.strokeStyle = '#334155'; fx.lineWidth = Math.max(2, L*0.034); fx.lineCap = 'round';
      fx.beginPath(); fx.moveTo(-L*0.3,-L*0.09); fx.lineTo(-L*0.09,-L*0.16); fx.moveTo(L*0.3,-L*0.09); fx.lineTo(L*0.09,-L*0.16); fx.stroke();
      const dy = L*(0.14+0.12*((phase*1.5)%1)), tx = L*0.25, tr = L*0.055;
      fx.beginPath(); fx.moveTo(tx,dy-tr*1.45); fx.quadraticCurveTo(tx+tr,dy,tx,dy+tr); fx.quadraticCurveTo(tx-tr,dy,tx,dy-tr*1.45); fx.closePath();
      fx.fillStyle = 'rgba(56,189,248,0.88)'; fx.fill();
    } else if (expr === 'surprised') {
      const mr = L*(0.068+0.015*pulse);
      fx.beginPath(); fx.ellipse(0, L*0.24, mr*0.85, mr*1.15, 0, 0, Math.PI*2);
      fx.fillStyle = 'rgba(127,29,29,0.82)'; fx.fill();
      fx.strokeStyle = '#FBBF24'; fx.lineWidth = Math.max(2, L*0.034); fx.lineCap = 'round';
      const b = 0.88 + 0.22 * pulse;
      [[-0.46,-0.34,-0.6,-0.46],[-0.5,-0.18,-0.66,-0.22],[0.46,-0.34,0.6,-0.46],[0.5,-0.18,0.66,-0.22]].forEach(([x1,y1,x2,y2])=>{
        fx.beginPath(); fx.moveTo(x1*L,y1*L); fx.lineTo(x2*L*b,y2*L*b); fx.stroke();
      });
    } else if (expr === 'focused') {
      fx.strokeStyle = 'rgba(248,250,252,0.8)'; fx.lineWidth = Math.max(1.5, L*0.025); fx.lineCap = 'round';
      const gx = L*0.42, gy = -L*0.22, s = L*(0.07+0.02*pulse);
      fx.beginPath(); fx.moveTo(gx-s,gy); fx.lineTo(gx+s,gy); fx.moveTo(gx,gy-s); fx.lineTo(gx,gy+s); fx.stroke();
    }
    fx.restore();
  }

  function evalViseme(t) {
    const ls = DATA.clip.lipSync;
    if (!ls || !ls.enabled || !ls.visemes || !ls.visemes.length) return { viseme: 'closed', openness: 0 };
    const k = ls.visemes;
    if (t <= k[0].time) return k[0];
    let i = 0;
    for (let j = 0; j < k.length - 1; j++) {
      if (t >= k[j].time && t < k[j+1].time) { i = j; break; }
      if (j === k.length - 2) i = k.length - 1;
    }
    const a = k[i], b = k[i+1];
    if (!b) return a;
    const f = Math.max(0, Math.min(1, (t - a.time) / Math.max(0.01, b.time - a.time)));
    return { viseme: f > 0.85 ? b.viseme : a.viseme, openness: a.openness + (b.openness - a.openness) * (f*f*(3-2*f)) };
  }

  function drawMouth(headBone, t) {
    const ls = DATA.clip.lipSync;
    if (!headBone || !ls || !ls.enabled) return;
    const vs = evalViseme(t);
    const style = ls.mouthStyle || '3d_chibi';
    const is3D = style === '3d_chibi' || style === 'fangs';
    const hasFangs = style === 'fangs';
    const sx = ((headBone.head.x + headBone.tail.x) * 0.5) * DATA.drawScale + DATA.offsetX;
    const sy = ((headBone.head.y + headBone.tail.y) * 0.5) * DATA.drawScale + DATA.offsetY;
    const L = Math.max(24, headBone.length * DATA.drawScale);
    const rot = headBone.worldAngle + Math.PI * 0.5;
    const ms = Math.max(0.45, Math.min(2.0, ls.mouthScale || 1));
    const sc = ls.skinColor || [242,205,182];
    const dRgb = (f) => 'rgb('+Math.round(sc[0]*f)+','+Math.round(sc[1]*f)+','+Math.round(sc[2]*f)+')';
    const lRgb = (f, a) => 'rgba('+Math.min(255,Math.round(sc[0]+(255-sc[0])*f))+','+Math.min(255,Math.round(sc[1]+(255-sc[1])*f))+','+Math.min(255,Math.round(sc[2]+(255-sc[2])*f))+','+a+')';
    fx.save(); fx.translate(sx, sy); fx.rotate(rot); fx.translate((ls.mouthOffsetX||0)*L, (ls.mouthOffsetY||0.3)*L);
    if (ls.coverOriginalMouth) {
      fx.save(); fx.scale(L*0.145*ms, L*0.095*ms);
      const g = fx.createRadialGradient(0,0,0.32,0,0,1);
      g.addColorStop(0, 'rgba('+sc[0]+','+sc[1]+','+sc[2]+',0.98)');
      g.addColorStop(0.68, 'rgba('+sc[0]+','+sc[1]+','+sc[2]+',0.92)');
      g.addColorStop(1, 'rgba('+sc[0]+','+sc[1]+','+sc[2]+',0)');
      fx.fillStyle = g; fx.beginPath(); fx.arc(0,0,1,0,Math.PI*2); fx.fill(); fx.restore();
    }
    const op = Math.max(0, Math.min(1, vs.openness)), lw = Math.max(1.1, L*(is3D?0.01:0.013)*ms);
    const ol = is3D ? dRgb(0.42) : '#4A2525';
    const cv = is3D ? '#4B1618' : '#6B212A', tg = is3D ? '#D86A6F' : '#EA7B8B', th = is3D ? '#F5EFEA' : '#FFFDF9';
    fx.lineJoin = 'round'; fx.lineCap = 'round';
    const drawTeethBar = (w, topY, botY) => {
      const g = fx.createLinearGradient(0, topY, 0, botY);
      g.addColorStop(0, is3D ? '#DCD2CA' : th); g.addColorStop(0.45, th); g.addColorStop(1, '#FFFDFB');
      fx.fillStyle = g;
      if (hasFangs) {
        const fxPos = w*0.56, fd = (botY-topY)*0.55;
        fx.beginPath(); fx.moveTo(-w, topY); fx.lineTo(w, topY); fx.lineTo(w, botY*0.85);
        fx.lineTo(fxPos+w*0.13, botY*0.92); fx.lineTo(fxPos, botY+fd); fx.lineTo(fxPos-w*0.11, botY*0.92);
        fx.quadraticCurveTo(0, botY*1.04, -fxPos+w*0.11, botY*0.92);
        fx.lineTo(-fxPos, botY+fd); fx.lineTo(-fxPos-w*0.13, botY*0.92);
        fx.lineTo(-w, botY*0.85); fx.closePath(); fx.fill();
      } else {
        fx.beginPath(); fx.moveTo(-w, topY); fx.lineTo(w, topY); fx.lineTo(w, botY*0.7);
        fx.quadraticCurveTo(0, botY*1.12, -w, botY*0.7); fx.closePath(); fx.fill();
      }
    };
    const drawRim = (w, h) => {
      if (!is3D) return;
      fx.strokeStyle = lRgb(0.42, 0.55); fx.lineWidth = Math.max(1.2, L*0.012*ms);
      fx.beginPath(); fx.moveTo(-w*0.65, h*0.64); fx.quadraticCurveTo(0, h*1.04, w*0.65, h*0.64); fx.stroke();
    };
    if (vs.viseme === 'closed' || op < 0.08) {
      const w = L*0.072*ms;
      if (style === 'cat') {
        const d = L*0.022*ms;
        fx.strokeStyle = ol; fx.lineWidth = lw*1.15;
        fx.beginPath(); fx.moveTo(-w, -d*0.2); fx.quadraticCurveTo(-w*0.5, d*1.25, 0, -d*0.15);
        fx.quadraticCurveTo(w*0.5, d*1.25, w, -d*0.2); fx.stroke();
      } else {
        const c = (DATA.clip.expression==='sad'||DATA.clip.expression==='angry') ? -L*0.016*ms : L*0.024*ms;
        fx.strokeStyle = ol; fx.lineWidth = lw*1.15;
        fx.beginPath(); fx.moveTo(-w,0); fx.quadraticCurveTo(0,c,w,0); fx.stroke();
        if (hasFangs) {
          const fw = w*0.16, fh = L*0.02*ms, xp = w*0.44, yp = c*0.45;
          fx.fillStyle = th; fx.strokeStyle = ol; fx.lineWidth = Math.max(0.8, lw*0.7);
          fx.beginPath(); fx.moveTo(xp-fw, yp); fx.lineTo(xp, yp+fh); fx.lineTo(xp+fw, yp); fx.closePath(); fx.fill(); fx.stroke();
        }
      }
    } else if (vs.viseme === 'A' || vs.viseme === 'E') {
      const w = L*((vs.viseme==='A'?0.082:0.088)+0.016*op)*ms, h = L*((vs.viseme==='A'?0.048:0.036)+(vs.viseme==='A'?0.042:0.03)*op)*ms;
      const mp = new Path2D();
      if (style === 'cat') {
        mp.moveTo(-w,-h*0.32); mp.quadraticCurveTo(-w*0.5,h*0.06,0,-h*0.34); mp.quadraticCurveTo(w*0.5,h*0.06,w,-h*0.32);
        mp.quadraticCurveTo(w*0.78,h*0.92,0,h*0.92); mp.quadraticCurveTo(-w*0.78,h*0.92,-w,-h*0.32); mp.closePath();
      } else {
        mp.moveTo(-w,-h*0.35); mp.quadraticCurveTo(0,-h*0.48,w,-h*0.35); mp.quadraticCurveTo(w*0.82,h*0.92,0,h*0.92); mp.quadraticCurveTo(-w*0.82,h*0.92,-w,-h*0.35); mp.closePath();
      }
      fx.save();
      if (is3D) {
        const cg = fx.createLinearGradient(0, -h*0.5, 0, h*0.92);
        cg.addColorStop(0, '#2D0C0E'); cg.addColorStop(0.55, cv); cg.addColorStop(1, '#662024');
        fx.fillStyle = cg;
      } else { fx.fillStyle = cv; }
      fx.fill(mp); fx.clip(mp);
      if (is3D) {
        const tgG = fx.createRadialGradient(0, h*0.58, w*0.08, 0, h*0.78, w*0.78);
        tgG.addColorStop(0, '#E7888C'); tgG.addColorStop(0.55, tg); tgG.addColorStop(1, '#9E3E44');
        fx.fillStyle = tgG;
      } else { fx.fillStyle = tg; }
      fx.beginPath(); fx.ellipse(0,h*0.8,w*0.72,h*0.52,0,0,Math.PI*2); fx.fill();
      if (style !== 'cat') drawTeethBar(w, -h*0.55, -h*0.05);
      fx.restore();
      fx.strokeStyle = ol; fx.lineWidth = lw; fx.stroke(mp);
      drawRim(w, h);
    } else if (vs.viseme === 'I') {
      const w = L*(0.095+0.015*op)*ms, h = L*(0.025+0.026*op)*ms;
      const mp = new Path2D();
      mp.moveTo(-w,-h*0.25); mp.quadraticCurveTo(0,-h*0.45,w,-h*0.25); mp.quadraticCurveTo(w*0.68,h*0.92,0,h*0.92); mp.quadraticCurveTo(-w*0.68,h*0.92,-w,-h*0.25); mp.closePath();
      fx.save(); fx.fillStyle = th; fx.fill(mp); fx.clip(mp);
      if (hasFangs) {
        fx.strokeStyle = 'rgba(130,96,86,0.55)'; fx.lineWidth = Math.max(0.9, lw*0.75);
        const xp = w*0.56;
        fx.beginPath(); fx.moveTo(-w, h*0.08); fx.lineTo(-xp-w*0.1, h*0.14); fx.lineTo(-xp, h*0.58);
        fx.lineTo(-xp+w*0.1, h*0.14); fx.quadraticCurveTo(0, h*0.22, xp-w*0.1, h*0.14);
        fx.lineTo(xp, h*0.58); fx.lineTo(xp+w*0.1, h*0.14); fx.lineTo(w, h*0.08); fx.stroke();
      } else {
        fx.fillStyle = cv; fx.fillRect(-w,h*0.38,w*2,h);
      }
      fx.restore();
      fx.strokeStyle = ol; fx.lineWidth = lw; fx.stroke(mp);
      drawRim(w, h);
    } else {
      const rx = L*((vs.viseme==='O'?0.044:0.032)+0.015*op)*ms, ry = L*((vs.viseme==='O'?0.052:0.032)+0.02*op)*ms;
      const mp = new Path2D();
      mp.ellipse(0,ry*0.08,rx,ry,0,0,Math.PI*2);
      fx.save(); fx.fillStyle = cv; fx.fill(mp); fx.clip(mp);
      if (vs.viseme === 'O') { fx.fillStyle = tg; fx.beginPath(); fx.ellipse(0,ry*0.82,rx*0.76,ry*0.52,0,0,Math.PI*2); fx.fill(); }
      fx.restore(); fx.strokeStyle = ol; fx.lineWidth = lw; fx.stroke(mp);
    }
    fx.restore();
  }

  function evalCam(phase, t, hb) {
    const cf = DATA.cameraFx;
    const cx = DATA.width * 0.5, cy = DATA.height * 0.5;
    if (!cf || !cf.preset || cf.preset === 'none') return { ox: DATA.offsetX, oy: DATA.offsetY, sc: DATA.drawScale };
    const p = Math.max(0, Math.min(1, phase)), sm = p * p * (3 - 2 * p), k = Math.max(0.2, Math.min(2, cf.intensity || 1));
    let ax = cx, ay = cy;
    if (cf.focusHead && hb) {
      const hx = ((hb.head.x + hb.tail.x)*0.5)*DATA.drawScale + DATA.offsetX;
      const hy = ((hb.head.y + hb.tail.y)*0.5)*DATA.drawScale + DATA.offsetY;
      ax = cx + (hx - cx) * 0.72; ay = cy + (hy - cy) * 0.78;
    }
    let zoom = 1, dx = 0, dy = 0;
    if (cf.preset === 'zoom_in') zoom = 1 + 0.16 * k * sm;
    else if (cf.preset === 'zoom_out') zoom = 1 + 0.16 * k * (1 - sm);
    else if (cf.preset === 'pan_lr') { zoom = 1 + 0.08 * k; dx = (0.5 - sm) * DATA.width * 0.095 * k; }
    else if (cf.preset === 'shake') {
      zoom = 1 + 0.045 * k;
      const amp = Math.min(DATA.width, DATA.height) * 0.015 * k * (0.45 + 0.55 * Math.abs(Math.sin(p * Math.PI * 2)));
      dx = (Math.sin(t * 41.3) * 0.65 + Math.cos(t * 67.1) * 0.35) * amp;
      dy = (Math.cos(t * 47.9) * 0.65 + Math.sin(t * 73.7) * 0.35) * amp;
    } else if (cf.preset === 'breathing') {
      zoom = 1 + 0.03 * k * (0.5 + 0.5 * Math.sin(t * 1.65));
      const amp = Math.min(DATA.width, DATA.height) * 0.012 * k;
      dx = Math.sin(t * 1.45) * amp; dy = Math.cos(t * 1.15) * amp * 0.85;
    }
    return { sc: DATA.drawScale * zoom, ox: ax + (DATA.offsetX - ax) * zoom + dx, oy: ay + (DATA.offsetY - ay) * zoom + dy };
  }

  function drawSubtitleRuntime(t, hb, cam) {
    const sub = DATA.subtitleConfig;
    if (!sub || !sub.enabled) return;
    const ls = DATA.clip.lipSync;
    const raw = (sub.syncWithLipSync ? (ls && ls.scriptText ? ls.scriptText : sub.customText) : (sub.customText || (ls && ls.scriptText))) || '';
    const words = raw.trim().split(/\\s+/).filter(Boolean);
    if (!words.length) return;
    const dur = Math.max(0.2, DATA.clip.duration || 2);
    const prog = Math.max(0, Math.min(0.9999, Math.max(0, t - 0.06) / Math.max(0.25, dur - 0.14)));
    const aIdx = Math.min(words.length - 1, Math.floor(prog * words.length));
    const minS = Math.min(DATA.width, DATA.height), fs = sub.fontScale || 1;
    const fontSize = Math.max(12, Math.round(minS * (sub.style === 'pop_caption' ? 0.056 : 0.042) * fs));
    fx.save();
    fx.font = (sub.style === 'pop_caption' ? '800 ' : '700 ') + fontSize + 'px system-ui, sans-serif';
    fx.textBaseline = 'middle';
    const text = words.join(' ');
    const tw = Math.min(DATA.width * 0.86, fx.measureText(text).width);
    const cx = DATA.width * 0.5;
    if (sub.style === 'comic_bubble') {
      const padX = fontSize * 0.8, padY = fontSize * 0.55;
      const bw = Math.min(DATA.width * 0.65, tw + padX * 2), bh = fontSize * 1.4 + padY * 2;
      const hx = hb ? ((hb.head.x + hb.tail.x)*0.5)*cam.sc + cam.ox : cx;
      const hy = hb ? Math.min(hb.head.y, hb.tail.y)*cam.sc + cam.oy : DATA.height * 0.3;
      const bx = Math.max(10, Math.min(DATA.width - bw - 10, sub.bubbleSide === 'left' ? hx - bw - 14 : hx + 14));
      const by = Math.max(10, Math.min(DATA.height - bh - 18, hy - bh - 8));
      fx.fillStyle = '#FFFDF8'; fx.strokeStyle = '#1E293B'; fx.lineWidth = 2;
      fx.beginPath(); fx.roundRect ? fx.roundRect(bx, by, bw, bh, 14) : fx.rect(bx, by, bw, bh); fx.fill(); fx.stroke();
      fx.fillStyle = '#1E293B'; fx.textAlign = 'center';
      fx.fillText(text, bx + bw * 0.5, by + bh * 0.5, bw - padX);
    } else if (sub.style === 'pop_caption') {
      const chunk = words.slice(Math.floor(aIdx / 4) * 4, Math.floor(aIdx / 4) * 4 + 4);
      const y = DATA.height * Math.max(0.14, Math.min(0.9, sub.positionY || 0.86));
      const sp = fx.measureText(' ').width;
      const totalW = chunk.reduce((a, w, i) => a + fx.measureText(w).width + (i ? sp : 0), 0);
      let x = cx - totalW * 0.5;
      chunk.forEach((w, i) => {
        if (i) x += sp;
        const ww = fx.measureText(w).width;
        const isCur = Math.floor(aIdx / 4) * 4 + i === aIdx;
        fx.lineWidth = Math.max(4, fontSize * 0.2); fx.strokeStyle = '#090D16'; fx.strokeText(w, x, y);
        fx.fillStyle = isCur ? (sub.highlightColor || '#FBBF24') : '#FFFFFF'; fx.fillText(w, x, y);
        x += ww;
      });
    } else {
      const padX = fontSize * 0.75, padY = fontSize * 0.45;
      const bw = Math.min(DATA.width * 0.9, tw + padX * 2), bh = fontSize * 1.35 + padY * 2;
      const by = Math.max(8, Math.min(DATA.height - bh - 8, DATA.height * (sub.positionY || 0.87) - bh * 0.5));
      fx.fillStyle = 'rgba(10,14,22,0.82)';
      fx.beginPath(); fx.roundRect ? fx.roundRect(cx - bw*0.5, by, bw, bh, 8) : fx.rect(cx - bw*0.5, by, bw, bh); fx.fill();
      fx.fillStyle = '#F8FAFC'; fx.textAlign = 'center';
      fx.fillText(text, cx, by + bh * 0.5, bw - padX);
    }
    fx.restore();
  }

  let playing = true, curTime = 0, lastTs = performance.now();
  toggleBtn.addEventListener('click', () => {
    playing = !playing;
    toggleBtn.textContent = playing ? 'Jeda' : 'Putar';
  });

  const img = new Image();
  img.onload = () => {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    function frame(ts) {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      if (playing) {
        curTime = (curTime + dt * Number(speedSel.value || 1)) % Math.max(0.1, DATA.clip.duration);
      }
      const pose = evalPose(curTime);
      const world = computeWorld(pose);
      deform(world);
      const hb = world.get('head');
      const phase = curTime / Math.max(0.1, DATA.clip.duration);
      const cam = evalCam(phase, curTime, hb);
      const prevOx = DATA.offsetX, prevOy = DATA.offsetY, prevSc = DATA.drawScale;
      DATA.offsetX = cam.ox; DATA.offsetY = cam.oy; DATA.drawScale = cam.sc;

      gl.viewport(0, 0, DATA.width, DATA.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uRes, DATA.width, DATA.height);
      gl.uniform2f(uOff, cam.ox, cam.oy);
      gl.uniform1f(uSc, cam.sc);

      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, deformed, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.drawElements(gl.TRIANGLES, tris.length, use32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);

      drawExpr(hb, phase);
      if (DATA.eyeBlink && DATA.eyeBlink.enabled) {
        const eb = DATA.eyeBlink, iv = Math.max(1.4, eb.interval || 3.1);
        const cyc = Math.floor(curTime / iv), inc = curTime - cyc * iv;
        const jit = ((cyc * 0.6180339) % 1) * Math.min(0.45, iv * 0.18);
        const pulse = (u) => u <= 0 || u >= 0.205 ? 0 : u < 0.065 ? (u/0.065)**2*(3-2*(u/0.065)) : u < 0.1 ? 1 : 1 - ((u-0.1)/0.105)**2*(3-2*((u-0.1)/0.105));
        let cl = pulse(inc - Math.min(iv - 0.35, 0.55 + jit));
        if (eb.doubleBlink && cyc % 3 === 1) cl = Math.max(cl, pulse(inc - (Math.min(iv - 0.35, 0.55 + jit) + 0.27)) * 0.96);
        if (hb && cl > 0.015) {
          const sx = ((hb.head.x + hb.tail.x)*0.5)*cam.sc + cam.ox;
          const sy = ((hb.head.y + hb.tail.y)*0.5)*cam.sc + cam.oy;
          const L = Math.max(24, hb.length * cam.sc), rot = hb.worldAngle + Math.PI * 0.5;
          const es = eb.eyeScale || 1, sp = (eb.eyeSpacing || 0.21) * L, ey = (eb.eyeOffsetY ?? -0.02) * L;
          const rx = L*0.125*es, ry = L*0.115*es, sc = eb.skinColor || [242,205,182];
          const happy = eb.style === 'happy' || (eb.style === 'auto' && DATA.clip.expression === 'happy');
          fx.save(); fx.translate(sx, sy); fx.rotate(rot);
          [-1, 1].forEach((side) => {
            fx.save(); fx.translate(side * sp, ey);
            const lc = new Path2D(); lc.ellipse(0, 0, rx*1.18, ry*1.24, 0, 0, Math.PI*2);
            fx.save(); fx.clip(lc);
            const st = -ry*1.3, sb = -ry*1.15 + ry*2.45*cl;
            const g = fx.createLinearGradient(0, st, 0, sb + ry*0.16);
            g.addColorStop(0, 'rgba('+sc[0]+','+sc[1]+','+sc[2]+',0.96)');
            g.addColorStop(0.84, 'rgba('+sc[0]+','+sc[1]+','+sc[2]+',0.99)');
            g.addColorStop(1, 'rgba('+sc[0]+','+sc[1]+','+sc[2]+',0)');
            fx.fillStyle = g; fx.fillRect(-rx*1.35, st, rx*2.7, Math.max(1, sb - st) + ry*0.18);
            fx.restore();
            const ly = -ry*0.85 + ry*1.28*cl;
            fx.strokeStyle = 'rgba(48,28,28,'+Math.min(1,0.25+cl*0.85)+')'; fx.lineWidth = Math.max(1.8, L*0.022*es); fx.lineCap = 'round';
            fx.beginPath();
            if (happy && cl > 0.45) { fx.moveTo(-rx*0.96, ly+ry*0.12); fx.quadraticCurveTo(0, ly-ry*0.58*((cl-0.45)/0.55), rx*0.96, ly+ry*0.12); }
            else { fx.moveTo(-rx*0.96, ly); fx.quadraticCurveTo(0, ly+ry*(0.34*cl-0.12*(1-cl)), rx*0.96, ly); }
            fx.stroke(); fx.restore();
          });
          fx.restore();
        }
      }
      drawMouth(hb, curTime);
      drawSubtitleRuntime(curTime, hb, cam);
      DATA.offsetX = prevOx; DATA.offsetY = prevOy; DATA.drawScale = prevSc;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  };
  img.src = DATA.imageDataUrl;
  </script>
</body>
</html>`;

  onProgress(100);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const baseName = ctx.image.fileName.replace(/\.[^.]+$/, '') || 'kinerig';
  const clipSlug = slugifyClipName(getEffectiveExportName(ctx));

  return {
    blob,
    fileName: `${baseName}-${clipSlug}-runtime.html`,
    mimeType: 'text/html',
  };
}

/**
 * Exports complete skeleton bones, IK chains, mesh vertices/triangles/weights,
 * animation keyframes, lip-sync visemes, eye-blink config, and texture PNG as portable JSON.
 */
export async function exportAnimationToRigJson(
  ctx: ExportContext,
  settings: ExportSettings,
  onProgress: (percent: number) => void
): Promise<ExportResult> {
  onProgress(25);
  const textureDataUrl = ctx.image.processedCanvas.toDataURL('image/png');
  const exportClip = ctx.story
    ? flattenStoryToSingleClip(ctx.story, ctx.bones, settings.fps)
    : ctx.clip;

  onProgress(65);
  const payload = {
    format: 'kinerig-rig-data',
    version: 1,
    exportedAt: new Date().toISOString(),
    character: {
      fileName: ctx.image.fileName,
      width: ctx.image.width,
      height: ctx.image.height,
      bbox: ctx.image.bbox,
      textureDataUrl,
    },
    skinningMethod: ctx.skinningMethod,
    physicsEnabledGlobal: ctx.physicsEnabledGlobal,
    bones: ctx.bones.map((b) => ({
      id: b.id,
      name: b.name,
      parentId: b.parentId,
      head: b.head,
      tail: b.tail,
      length: Math.hypot(b.tail.x - b.head.x, b.tail.y - b.head.y),
      restAngleRad: Math.atan2(b.tail.y - b.head.y, b.tail.x - b.head.x),
      color: b.color,
      physics: b.physics ?? null,
    })),
    ikChains: (ctx.ikChains ?? []).map((ik) => ({
      id: ik.id,
      name: ik.name,
      boneIds: ik.boneIds,
      bendDirection: ik.bendDirection,
      enabled: ik.enabled,
    })),
    mesh: {
      vertexCount: ctx.mesh.vertices.length,
      triangleCount: Math.floor(ctx.mesh.triangles.length / 3),
      vertices: ctx.mesh.vertices,
      triangles: ctx.mesh.triangles,
      weights: ctx.mesh.weights,
    },
    eyeBlink: ctx.eyeBlink ?? null,
    stageConfig: ctx.stageConfig ?? null,
    subtitleConfig: ctx.subtitleConfig ?? null,
    cameraFx: ctx.cameraFx ?? null,
    animation: {
      scope: ctx.story ? 'story' : 'clip',
      name: exportClip.name,
      duration: exportClip.duration,
      fps: exportClip.fps,
      expression: exportClip.expression,
      lipSync: exportClip.lipSync ?? null,
      keyframes: exportClip.keyframes,
      storySegments: ctx.story
        ? ctx.story.segments.map((seg) => ({
            clipId: seg.clip.id,
            clipName: seg.clip.name,
            startTime: seg.startTime,
            endTime: seg.endTime,
            duration: seg.duration,
            expression: seg.clip.expression,
          }))
        : null,
    },
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  onProgress(100);

  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const baseName = ctx.image.fileName.replace(/\.[^.]+$/, '') || 'kinerig';
  const clipSlug = slugifyClipName(getEffectiveExportName(ctx));

  return {
    blob,
    fileName: `${baseName}-${clipSlug}-rig-data.json`,
    mimeType: 'application/json',
  };
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
