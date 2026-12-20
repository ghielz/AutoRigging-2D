import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Grid,
  Bone as BoneIcon,
  Diamond,
  Layers,
  Undo2,
  Redo2,
  Upload,
  Crosshair,
  X,
} from 'lucide-react';
import {
  Bone,
  CameraFxConfig,
  ComputedBoneWorld,
  EyeBlinkConfig,
  FacePickTarget,
  FacialExpression,
  IKChain,
  LipSyncConfig,
  PoseState,
  ProcessedImage,
  RigMesh,
  StageConfig,
  StudioMode,
  SubtitleConfig,
  Vec2,
  ViewportOptions,
  Viseme,
  WeightBrushSettings,
} from '../types/rig';
import {
  applyCameraToView,
  drawDialogOverlay,
  evaluateCameraTransform,
} from '../engine/cinemaEffects';
import { drawEyeBlink } from '../engine/eyeBlink';
import { drawFacialExpression } from '../engine/expressionRenderer';
import { drawLipSyncMouth } from '../engine/lipSync';
import { getIKHandleWorldPos } from '../engine/ikSolver';
import { getVertexWeightForBone } from '../engine/skinning';
import { computeViewportStageFrame, drawStageBackground } from '../engine/stageRenderer';
import { WebGLMeshRenderer } from '../engine/webglRenderer';

interface ViewportCanvasProps {
  mode: StudioMode;
  image: ProcessedImage | null;
  mesh: RigMesh | null;
  deformedVerts: Vec2[];
  onionPrevVerts: Vec2[] | null;
  onionNextVerts: Vec2[] | null;
  bones: Bone[];
  worldBones: Map<string, ComputedBoneWorld>;
  ikChains: IKChain[];
  pose: PoseState;
  selectedBoneId: string | null;
  selectedIKId: string | null;
  viewport: ViewportOptions;
  brush: WeightBrushSettings;
  expression: FacialExpression;
  animationPhase: number;
  globalTime: number;
  lipSync?: LipSyncConfig;
  activeViseme: { viseme: Viseme; openness: number };
  eyeBlink?: EyeBlinkConfig;
  blinkClosure: number;
  stageConfig: StageConfig;
  stageBgImageEl: HTMLImageElement | null;
  subtitleConfig: SubtitleConfig;
  dialogText: string;
  dialogLocalTime: number;
  dialogDuration: number;
  dialogSpeechRate: number;
  cameraFx: CameraFxConfig;
  eyedropperActive: boolean;
  facePickTarget: FacePickTarget;
  isLoading: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onUpdateViewport: (next: Partial<ViewportOptions>) => void;
  onSelectBone: (id: string) => void;
  onSelectIK: (id: string) => void;
  onStartRigEdit: () => void;
  onDragRigJoint: (boneId: string, endpoint: 'head' | 'tail', imgPos: Vec2) => void;
  onFinishRigEdit: () => void;
  onStartPoseDrag: () => void;
  onDragIKTarget: (ikId: string, imgPos: Vec2) => void;
  onDragRootOffset: (offset: Vec2) => void;
  onDragBoneFK: (boneId: string, newLocalRot: number) => void;
  onFinishPoseDrag: () => void;
  onStartWeightStroke: () => void;
  onPaintWeight: (imgPos: Vec2) => void;
  onPickBgColor: (imgPos: Vec2) => void;
  onPickFacePoint: (target: 'mouth' | 'eyes', imgPos: Vec2) => void;
  onCancelFacePick: () => void;
  onDropFile: (file: File) => void;
}

type DragState =
  | { type: 'none' }
  | { type: 'pan'; startX: number; startY: number; origPan: Vec2 }
  | { type: 'rig_joint'; boneId: string; endpoint: 'head' | 'tail' }
  | { type: 'ik'; ikId: string; targetPos: Vec2 }
  | { type: 'root'; startImg: Vec2; origOffset: Vec2 }
  | { type: 'fk'; boneId: string; startPointerAngle: number; origRot: number }
  | { type: 'weight' };

function weightToHeatColor(w: number): string {
  const t = Math.max(0, Math.min(1, w));
  let r = 0;
  let g = 0;
  let b = 0;
  if (t < 0.25) {
    const u = t / 0.25;
    r = Math.round(30 * (1 - u) + 6 * u);
    g = Math.round(58 * (1 - u) + 182 * u);
    b = Math.round(138 * (1 - u) + 212 * u);
  } else if (t < 0.55) {
    const u = (t - 0.25) / 0.3;
    r = Math.round(6 * (1 - u) + 34 * u);
    g = Math.round(182 * (1 - u) + 197 * u);
    b = Math.round(212 * (1 - u) + 94 * u);
  } else if (t < 0.8) {
    const u = (t - 0.55) / 0.25;
    r = Math.round(34 * (1 - u) + 245 * u);
    g = Math.round(197 * (1 - u) + 158 * u);
    b = Math.round(94 * (1 - u) + 11 * u);
  } else {
    const u = (t - 0.8) / 0.2;
    r = Math.round(245 * (1 - u) + 239 * u);
    g = Math.round(158 * (1 - u) + 68 * u);
    b = Math.round(11 * (1 - u) + 68 * u);
  }
  return `rgba(${r}, ${g}, ${b}, ${0.18 + t * 0.52})`;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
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

export function ViewportCanvas({
  mode,
  image,
  mesh,
  deformedVerts,
  onionPrevVerts,
  onionNextVerts,
  bones,
  worldBones,
  ikChains,
  pose,
  selectedBoneId,
  selectedIKId,
  viewport,
  brush,
  expression,
  animationPhase,
  globalTime,
  lipSync,
  activeViseme,
  eyeBlink,
  blinkClosure,
  stageConfig,
  stageBgImageEl,
  subtitleConfig,
  dialogText,
  dialogLocalTime,
  dialogDuration,
  dialogSpeechRate,
  cameraFx,
  eyedropperActive,
  facePickTarget,
  isLoading,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onUpdateViewport,
  onSelectBone,
  onSelectIK,
  onStartRigEdit,
  onDragRigJoint,
  onFinishRigEdit,
  onStartPoseDrag,
  onDragIKTarget,
  onDragRootOffset,
  onDragBoneFK,
  onFinishPoseDrag,
  onStartWeightStroke,
  onPaintWeight,
  onPickBgColor,
  onPickFacePoint,
  onCancelFacePick,
  onDropFile,
}: ViewportCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<WebGLMeshRenderer | null>(null);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [cursorScreen, setCursorScreen] = useState<Vec2 | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragRef = useRef<DragState>({ type: 'none' });
  const spaceDownRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(100, Math.floor(entry.contentRect.width));
        const h = Math.max(100, Math.floor(entry.contentRect.height));
        setSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        spaceDownRef.current = true;
      }
      if (e.key === 'Escape' && facePickTarget) {
        onCancelFacePick();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDownRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [facePickTarget, onCancelFacePick]);

  useEffect(() => {
    if (!glCanvasRef.current) return;
    const r = new WebGLMeshRenderer(glCanvasRef.current, false);
    rendererRef.current = r;
    return () => {
      r.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (image && rendererRef.current) {
      rendererRef.current.uploadTexture(image.processedCanvas);
    }
  }, [image]);

  const camera = useMemo(() => {
    const imgW = image?.width ?? 512;
    const imgH = image?.height ?? 512;
    const fitScale = Math.min((size.width * 0.78) / imgW, (size.height * 0.82) / imgH);
    const scale = Math.max(0.1, fitScale * viewport.zoom);
    const offsetX = size.width * 0.5 - imgW * 0.5 * scale + viewport.pan.x;
    const offsetY = size.height * 0.5 - imgH * 0.5 * scale + viewport.pan.y;
    return { scale, offsetX, offsetY };
  }, [image, size, viewport.zoom, viewport.pan]);

  const screenToImage = (sx: number, sy: number): Vec2 => ({
    x: (sx - camera.offsetX) / camera.scale,
    y: (sy - camera.offsetY) / camera.scale,
  });

  const imageToScreen = (ix: number, iy: number): Vec2 => ({
    x: ix * camera.scale + camera.offsetX,
    y: iy * camera.scale + camera.offsetY,
  });

  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bgCanvas = bgCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const ovCanvas = overlayCanvasRef.current;
    if (!bgCanvas || !glCanvas || !ovCanvas) return;

    const targetW = Math.round(size.width * dpr);
    const targetH = Math.round(size.height * dpr);
    if (bgCanvas.width !== targetW || bgCanvas.height !== targetH) {
      bgCanvas.width = targetW;
      bgCanvas.height = targetH;
    }
    if (glCanvas.width !== targetW || glCanvas.height !== targetH) {
      glCanvas.width = targetW;
      glCanvas.height = targetH;
    }
    if (ovCanvas.width !== targetW || ovCanvas.height !== targetH) {
      ovCanvas.width = targetW;
      ovCanvas.height = targetH;
    }

    // 0. Stage frame & Cinematic Camera FX calculation
    const bgCtx = bgCanvas.getContext('2d');
    const stageFrame = computeViewportStageFrame(size.width, size.height, image, camera, stageConfig);
    const dialogFrame = stageFrame.active
      ? { x: stageFrame.x, y: stageFrame.y, width: stageFrame.width, height: stageFrame.height }
      : {
          x: Math.max(16, size.width * 0.1),
          y: Math.max(16, size.height * 0.06),
          width: Math.max(220, size.width * 0.8),
          height: Math.max(220, size.height * 0.84),
        };

    const headWorld = worldBones.get('head');
    const headBaseScreen = headWorld
      ? {
          x: ((headWorld.head.x + headWorld.tail.x) * 0.5) * camera.scale + camera.offsetX,
          y: ((headWorld.head.y + headWorld.tail.y) * 0.5) * camera.scale + camera.offsetY,
        }
      : null;

    // Keep camera steady while user is actively clicking to position mouth/eyes
    const camFx =
      mode === 'animate' && !facePickTarget
        ? evaluateCameraTransform(cameraFx, animationPhase, globalTime, dialogFrame, headBaseScreen)
        : { zoom: 1, dx: 0, dy: 0, anchorX: size.width * 0.5, anchorY: size.height * 0.5, active: false };
    const renderCam = applyCameraToView(camera.offsetX, camera.offsetY, camera.scale, camFx);

    const renderImgToScreen = (ix: number, iy: number): Vec2 => ({
      x: ix * renderCam.scale + renderCam.offsetX,
      y: iy * renderCam.scale + renderCam.offsetY,
    });

    if (bgCtx) {
      bgCtx.save();
      bgCtx.scale(dpr, dpr);
      bgCtx.clearRect(0, 0, size.width, size.height);
      if (mode === 'animate' && stageFrame.active) {
        bgCtx.save();
        bgCtx.beginPath();
        bgCtx.rect(stageFrame.x, stageFrame.y, stageFrame.width, stageFrame.height);
        bgCtx.clip();
        if (camFx.active) {
          // Subtle parallax camera motion on backdrop
          const bgZoom = 1 + (camFx.zoom - 1) * 0.72;
          bgCtx.translate(camFx.anchorX + camFx.dx * 0.65, camFx.anchorY + camFx.dy * 0.65);
          bgCtx.scale(bgZoom, bgZoom);
          bgCtx.translate(-camFx.anchorX, -camFx.anchorY);
        }
        drawStageBackground(
          bgCtx,
          stageFrame.x,
          stageFrame.y,
          stageFrame.width,
          stageFrame.height,
          stageConfig,
          stageBgImageEl
        );
        bgCtx.restore();
      }
      bgCtx.restore();
    }

    // 1. WebGL deformed mesh pass (with optional Onion Skin prev/next ghost passes)
    if (rendererRef.current && mesh && deformedVerts.length > 0) {
      rendererRef.current.clear();

      if (viewport.onionSkin && mode === 'animate') {
        if (onionPrevVerts && onionPrevVerts.length === deformedVerts.length) {
          rendererRef.current.render(
            mesh,
            onionPrevVerts,
            renderCam.offsetX,
            renderCam.offsetY,
            renderCam.scale,
            dpr,
            { clear: false, tint: [0.96, 0.25, 0.37, 0.28], tintMix: 0.55 }
          );
        }
        if (onionNextVerts && onionNextVerts.length === deformedVerts.length) {
          rendererRef.current.render(
            mesh,
            onionNextVerts,
            renderCam.offsetX,
            renderCam.offsetY,
            renderCam.scale,
            dpr,
            { clear: false, tint: [0.06, 0.73, 0.51, 0.24], tintMix: 0.55 }
          );
        }
      }

      rendererRef.current.render(
        mesh,
        deformedVerts,
        renderCam.offsetX,
        renderCam.offsetY,
        renderCam.scale,
        dpr,
        { clear: false }
      );
    }

    // 2. 2D Interactive Overlay pass
    const ctx = ovCanvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size.width, size.height);

    const activeBoneIdx = Math.max(
      0,
      bones.findIndex((b) => b.id === selectedBoneId)
    );

    if (mesh && deformedVerts.length > 0 && (mode === 'weight' || viewport.showHeatmap)) {
      const tris = mesh.triangles;
      for (let i = 0; i < tris.length; i += 3) {
        const i0 = tris[i];
        const i1 = tris[i + 1];
        const i2 = tris[i + 2];
        const w0 = getVertexWeightForBone(mesh.weights[i0], activeBoneIdx);
        const w1 = getVertexWeightForBone(mesh.weights[i1], activeBoneIdx);
        const w2 = getVertexWeightForBone(mesh.weights[i2], activeBoneIdx);
        const avgW = (w0 + w1 + w2) / 3;
        if (avgW < 0.01) continue;

        const p0 = imageToScreen(deformedVerts[i0].x, deformedVerts[i0].y);
        const p1 = imageToScreen(deformedVerts[i1].x, deformedVerts[i1].y);
        const p2 = imageToScreen(deformedVerts[i2].x, deformedVerts[i2].y);

        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.closePath();
        ctx.fillStyle = weightToHeatColor(avgW);
        ctx.fill();
      }
    }

    const showWire = viewport.showMesh || mode === 'mesh' || mode === 'weight';
    if (mesh && deformedVerts.length > 0 && showWire) {
      ctx.beginPath();
      const tris = mesh.triangles;
      for (let i = 0; i < tris.length; i += 3) {
        const p0 = imageToScreen(deformedVerts[tris[i]].x, deformedVerts[tris[i]].y);
        const p1 = imageToScreen(deformedVerts[tris[i + 1]].x, deformedVerts[tris[i + 1]].y);
        const p2 = imageToScreen(deformedVerts[tris[i + 2]].x, deformedVerts[tris[i + 2]].y);
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p0.x, p0.y);
      }
      ctx.strokeStyle = mode === 'mesh' ? 'rgba(96, 165, 250, 0.45)' : 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (mode === 'mesh') {
        ctx.fillStyle = 'rgba(147, 197, 253, 0.72)';
        for (let i = 0; i < deformedVerts.length; i++) {
          const p = imageToScreen(deformedVerts[i].x, deformedVerts[i].y);
          ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
        }
      }
    }

    // Live facial emotion accents, natural eye-blink, head-tracked lip-sync mouth, & dialog overlay
    if (mode === 'animate') {
      if (eyeBlink?.enabled && blinkClosure > 0.015) {
        drawEyeBlink(
          ctx,
          headWorld,
          eyeBlink,
          blinkClosure,
          expression,
          renderCam.offsetX,
          renderCam.offsetY,
          renderCam.scale
        );
      }
      if (expression !== 'neutral') {
        drawFacialExpression(
          ctx,
          headWorld,
          expression,
          animationPhase,
          renderCam.offsetX,
          renderCam.offsetY,
          renderCam.scale
        );
      }
      if (lipSync?.enabled) {
        drawLipSyncMouth(
          ctx,
          headWorld,
          lipSync,
          activeViseme.viseme,
          activeViseme.openness,
          expression,
          renderCam.offsetX,
          renderCam.offsetY,
          renderCam.scale
        );
      }

      // Synced Subtitle / Comic Speech Bubble / Pop Caption
      if (subtitleConfig.enabled) {
        drawDialogOverlay(
          ctx,
          dialogFrame,
          subtitleConfig,
          dialogText,
          dialogLocalTime,
          dialogDuration,
          dialogSpeechRate,
          headWorld,
          renderCam.offsetX,
          renderCam.offsetY,
          renderCam.scale
        );
      }

      // Stage Aspect-Ratio Safe Frame Guide
      if (stageFrame.active && stageConfig.aspectRatio !== 'auto') {
        ctx.save();
        // Subtle dim matte outside the framing crop box
        ctx.fillStyle = 'rgba(7, 10, 16, 0.56)';
        ctx.beginPath();
        ctx.rect(0, 0, size.width, size.height);
        ctx.rect(stageFrame.x, stageFrame.y, stageFrame.width, stageFrame.height);
        ctx.fill('evenodd');

        // Crisp purple safe-frame border + aspect label
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.78)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(stageFrame.x, stageFrame.y, stageFrame.width, stageFrame.height);
        ctx.setLineDash([]);

        ctx.font = '600 10px "JetBrains Mono", monospace';
        const tag = `FRAME ${stageConfig.aspectRatio}`;
        const tw = ctx.measureText(tag).width + 10;
        ctx.fillStyle = 'rgba(17, 21, 30, 0.88)';
        ctx.fillRect(stageFrame.x + 6, stageFrame.y + 6, tw, 18);
        ctx.fillStyle = '#C4B5FD';
        ctx.fillText(tag, stageFrame.x + 11, stageFrame.y + 18);
        ctx.restore();
      }
    }

    // Bones overlay
    if (viewport.showBones && mode !== 'mesh' && !facePickTarget) {
      for (const bone of bones) {
        if (!bone.visible) continue;
        const wb = mode === 'rig' ? { head: bone.head, tail: bone.tail } : worldBones.get(bone.id);
        if (!wb) continue;

        const h = renderImgToScreen(wb.head.x, wb.head.y);
        const t = renderImgToScreen(wb.tail.x, wb.tail.y);
        const dx = t.x - h.x;
        const dy = t.y - h.y;
        const len = Math.hypot(dx, dy);
        if (len < 2) continue;

        const nx = -dy / len;
        const ny = dx / len;
        const widthBase = Math.max(4.5, Math.min(10, len * 0.14));
        const midX = h.x + dx * 0.22;
        const midY = h.y + dy * 0.22;

        const isSelected = bone.id === selectedBoneId;
        const hasSpring = Boolean(bone.physics?.enabled);

        ctx.beginPath();
        ctx.moveTo(h.x, h.y);
        ctx.lineTo(midX + nx * widthBase, midY + ny * widthBase);
        ctx.lineTo(t.x, t.y);
        ctx.lineTo(midX - nx * widthBase, midY - ny * widthBase);
        ctx.closePath();

        ctx.fillStyle = isSelected
          ? 'rgba(59, 130, 246, 0.42)'
          : hasSpring
            ? 'rgba(34, 211, 238, 0.22)'
            : 'rgba(15, 23, 42, 0.48)';
        ctx.fill();
        ctx.lineWidth = isSelected ? 2 : 1.5;
        ctx.strokeStyle = isSelected ? '#60A5FA' : bone.color;
        ctx.stroke();

        // Head joint ring
        ctx.beginPath();
        ctx.arc(h.x, h.y, bone.parentId === null ? 6.5 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? '#3B82F6' : '#0B0E14';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isSelected ? '#F1F5F9' : bone.color;
        ctx.stroke();

        // Tail joint pin (double cyan ring for spring-physics bones)
        if (hasSpring) {
          ctx.beginPath();
          ctx.arc(t.x, t.y, 7.5, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(t.x, t.y, mode === 'rig' ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fillStyle = mode === 'rig' && isSelected ? '#F1F5F9' : bone.color;
        ctx.fill();
      }
    }

    // IK Target Diamonds
    if (viewport.showIK && (mode === 'animate' || mode === 'rig') && !facePickTarget) {
      for (const chain of ikChains) {
        if (!chain.enabled) continue;
        const endPos =
          mode === 'rig'
            ? bones.find((b) => b.id === chain.boneIds[chain.boneIds.length - 1])?.tail ?? null
            : getIKHandleWorldPos(chain, worldBones);
        if (!endPos) continue;

        const p = renderImgToScreen(endPos.x, endPos.y);
        const isSel = selectedIKId === chain.id;
        const isDraggingThis = dragRef.current.type === 'ik' && dragRef.current.ikId === chain.id;

        if (isDraggingThis && dragRef.current.type === 'ik') {
          const rootBone = worldBones.get(chain.boneIds[0]);
          const targetScreen = renderImgToScreen(
            dragRef.current.targetPos.x,
            dragRef.current.targetPos.y
          );
          if (rootBone) {
            const rp = renderImgToScreen(rootBone.head.x, rootBone.head.y);
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(rp.x, rp.y);
            ctx.lineTo(targetScreen.x, targetScreen.y);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.restore();
          }
        }

        const r = isSel || isDraggingThis ? 9 : 7.5;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r, p.y);
        ctx.closePath();
        ctx.fillStyle = isSel || isDraggingThis ? '#F59E0B' : 'rgba(245, 158, 11, 0.85)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0B0E14';
        ctx.stroke();

        if (isSel || isDraggingThis) {
          ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
          ctx.fillStyle = '#FBBF24';
          ctx.fillText(chain.name, p.x + 12, p.y + 4);
        }
      }
    }

    // Weight brush cursor preview
    if (mode === 'weight' && cursorScreen) {
      const rScreen = brush.radius * camera.scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cursorScreen.x, cursorScreen.y, rScreen, 0, Math.PI * 2);
      ctx.strokeStyle =
        brush.mode === 'add'
          ? 'rgba(59, 130, 246, 0.9)'
          : brush.mode === 'subtract'
            ? 'rgba(239, 68, 68, 0.9)'
            : 'rgba(34, 197, 94, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // Interactive face-point alignment reticle (Mouth / Symmetric Eyes click-to-position)
    if (facePickTarget && cursorScreen) {
      ctx.save();
      const accent = facePickTarget === 'mouth' ? '#F472B6' : '#38BDF8';
      const drawReticle = (rx: number, ry: number, r: number) => {
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(rx, ry, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(rx - r - 6, ry);
        ctx.lineTo(rx - r + 4, ry);
        ctx.moveTo(rx + r - 4, ry);
        ctx.lineTo(rx + r + 6, ry);
        ctx.moveTo(rx, ry - r - 6);
        ctx.lineTo(rx, ry - r + 4);
        ctx.moveTo(rx, ry + r - 4);
        ctx.lineTo(rx, ry + r + 6);
        ctx.stroke();
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
        ctx.fill();
      };

      if (facePickTarget === 'mouth') {
        drawReticle(cursorScreen.x, cursorScreen.y, 11);
      } else if (headWorld) {
        // Mirror across head centerline so user sees both left & right eye positions live
        const ip = screenToImage(cursorScreen.x, cursorScreen.y);
        const midX = (headWorld.head.x + headWorld.tail.x) * 0.5;
        const midY = (headWorld.head.y + headWorld.tail.y) * 0.5;
        const rot = headWorld.worldAngle + Math.PI * 0.5;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const vx = ip.x - midX;
        const vy = ip.y - midY;
        const lx = vx * cosR + vy * sinR;
        const ly = -vx * sinR + vy * cosR;
        const mirrorImgX = midX - lx * cosR - ly * sinR;
        const mirrorImgY = midY - lx * sinR + ly * cosR;
        const ms = imageToScreen(mirrorImgX, mirrorImgY);

        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cursorScreen.x, cursorScreen.y);
        ctx.lineTo(ms.x, ms.y);
        ctx.stroke();
        ctx.setLineDash([]);

        drawReticle(cursorScreen.x, cursorScreen.y, 11);
        drawReticle(ms.x, ms.y, 11);
      } else {
        drawReticle(cursorScreen.x, cursorScreen.y, 11);
      }
      ctx.restore();
    }

    // Live angle HUD while dragging FK bone
    if (dragRef.current.type === 'fk' && cursorScreen) {
      const deg = Math.round(((pose.rotations[dragRef.current.boneId] ?? 0) * 180) / Math.PI);
      const text = `${deg > 0 ? '+' : ''}${deg}°`;
      ctx.font = '600 12px "JetBrains Mono", monospace';
      const w = ctx.measureText(text).width + 12;
      ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
      ctx.fillRect(cursorScreen.x + 14, cursorScreen.y - 24, w, 22);
      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 1;
      ctx.strokeRect(cursorScreen.x + 14, cursorScreen.y - 24, w, 22);
      ctx.fillStyle = '#F1F5F9';
      ctx.fillText(text, cursorScreen.x + 20, cursorScreen.y - 9);
    }

    ctx.restore();
  }, [
    size,
    camera,
    mesh,
    deformedVerts,
    onionPrevVerts,
    onionNextVerts,
    bones,
    worldBones,
    ikChains,
    pose,
    mode,
    selectedBoneId,
    selectedIKId,
    viewport,
    brush,
    expression,
    animationPhase,
    globalTime,
    lipSync,
    activeViseme,
    eyeBlink,
    blinkClosure,
    stageConfig,
    stageBgImageEl,
    subtitleConfig,
    dialogText,
    dialogLocalTime,
    dialogDuration,
    dialogSpeechRate,
    cameraFx,
    facePickTarget,
    image,
    cursorScreen,
  ]);

  const getLocalScreenCoords = (e: React.PointerEvent): Vec2 => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!image) return;
    const sp = getLocalScreenCoords(e);
    const ip = screenToImage(sp.x, sp.y);
    setCursorScreen(sp);

    if (e.button === 1 || e.altKey || spaceDownRef.current) {
      dragRef.current = {
        type: 'pan',
        startX: sp.x,
        startY: sp.y,
        origPan: { ...viewport.pan },
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    // Direct canvas click-to-position for Mouth or Eyes
    if (facePickTarget) {
      onPickFacePoint(facePickTarget, ip);
      return;
    }

    if (mode === 'mesh') {
      if (eyedropperActive) {
        onPickBgColor(ip);
        return;
      }
      dragRef.current = {
        type: 'pan',
        startX: sp.x,
        startY: sp.y,
        origPan: { ...viewport.pan },
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (mode === 'weight') {
      onStartWeightStroke();
      dragRef.current = { type: 'weight' };
      onPaintWeight(ip);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (mode === 'rig') {
      let bestHit: { boneId: string; endpoint: 'head' | 'tail'; dist: number } | null = null;
      for (const bone of bones) {
        if (!bone.visible || bone.locked) continue;
        const tScreen = imageToScreen(bone.tail.x, bone.tail.y);
        const dt = Math.hypot(sp.x - tScreen.x, sp.y - tScreen.y);
        if (dt < 14 && (!bestHit || dt < bestHit.dist)) {
          bestHit = { boneId: bone.id, endpoint: 'tail', dist: dt };
        }
        const hScreen = imageToScreen(bone.head.x, bone.head.y);
        const dh = Math.hypot(sp.x - hScreen.x, sp.y - hScreen.y);
        if (dh < 14 && (!bestHit || dh < bestHit.dist)) {
          bestHit = { boneId: bone.id, endpoint: 'head', dist: dh };
        }
      }
      if (bestHit) {
        onStartRigEdit();
        onSelectBone(bestHit.boneId);
        dragRef.current = {
          type: 'rig_joint',
          boneId: bestHit.boneId,
          endpoint: bestHit.endpoint,
        };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        return;
      }

      for (const bone of bones) {
        if (!bone.visible) continue;
        const h = imageToScreen(bone.head.x, bone.head.y);
        const t = imageToScreen(bone.tail.x, bone.tail.y);
        if (distToSegment(sp.x, sp.y, h.x, h.y, t.x, t.y) < 12) {
          onSelectBone(bone.id);
          return;
        }
      }

      dragRef.current = {
        type: 'pan',
        startX: sp.x,
        startY: sp.y,
        origPan: { ...viewport.pan },
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (mode === 'animate') {
      if (viewport.showIK) {
        for (const chain of ikChains) {
          if (!chain.enabled) continue;
          const pos = getIKHandleWorldPos(chain, worldBones);
          if (!pos) continue;
          const ps = imageToScreen(pos.x, pos.y);
          if (Math.hypot(sp.x - ps.x, sp.y - ps.y) < 16) {
            onStartPoseDrag();
            onSelectIK(chain.id);
            dragRef.current = { type: 'ik', ikId: chain.id, targetPos: ip };
            onDragIKTarget(chain.id, ip);
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            return;
          }
        }
      }

      const rootBone = bones.find((b) => b.parentId === null);
      if (rootBone && rootBone.visible && !rootBone.locked) {
        const rw = worldBones.get(rootBone.id);
        if (rw) {
          const rs = imageToScreen(rw.head.x, rw.head.y);
          if (Math.hypot(sp.x - rs.x, sp.y - rs.y) < 14) {
            onStartPoseDrag();
            onSelectBone(rootBone.id);
            dragRef.current = {
              type: 'root',
              startImg: ip,
              origOffset: { ...pose.rootOffset },
            };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            return;
          }
        }
      }

      let closestBone: { id: string; dist: number } | null = null;
      for (const bone of bones) {
        if (!bone.visible || bone.locked) continue;
        const wb = worldBones.get(bone.id);
        if (!wb) continue;
        const h = imageToScreen(wb.head.x, wb.head.y);
        const t = imageToScreen(wb.tail.x, wb.tail.y);
        const d = distToSegment(sp.x, sp.y, h.x, h.y, t.x, t.y);
        if (d < 14 && (!closestBone || d < closestBone.dist)) {
          closestBone = { id: bone.id, dist: d };
        }
      }
      if (closestBone) {
        const wb = worldBones.get(closestBone.id)!;
        onStartPoseDrag();
        onSelectBone(closestBone.id);
        const startAngle = Math.atan2(ip.y - wb.head.y, ip.x - wb.head.x);
        dragRef.current = {
          type: 'fk',
          boneId: closestBone.id,
          startPointerAngle: startAngle,
          origRot: pose.rotations[closestBone.id] ?? 0,
        };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        return;
      }

      dragRef.current = {
        type: 'pan',
        startX: sp.x,
        startY: sp.y,
        origPan: { ...viewport.pan },
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const sp = getLocalScreenCoords(e);
    setCursorScreen(sp);
    const drag = dragRef.current;
    if (drag.type === 'none') return;

    const ip = screenToImage(sp.x, sp.y);

    if (drag.type === 'pan') {
      onUpdateViewport({
        pan: {
          x: drag.origPan.x + (sp.x - drag.startX),
          y: drag.origPan.y + (sp.y - drag.startY),
        },
      });
    } else if (drag.type === 'rig_joint') {
      onDragRigJoint(drag.boneId, drag.endpoint, ip);
    } else if (drag.type === 'weight') {
      onPaintWeight(ip);
    } else if (drag.type === 'ik') {
      drag.targetPos = ip;
      onDragIKTarget(drag.ikId, ip);
    } else if (drag.type === 'root') {
      onDragRootOffset({
        x: drag.origOffset.x + (ip.x - drag.startImg.x),
        y: drag.origOffset.y + (ip.y - drag.startImg.y),
      });
    } else if (drag.type === 'fk') {
      const wb = worldBones.get(drag.boneId);
      if (wb) {
        const curAngle = Math.atan2(ip.y - wb.head.y, ip.x - wb.head.x);
        let diff = curAngle - drag.startPointerAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        onDragBoneFK(drag.boneId, drag.origRot + diff);
      }
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = { type: 'none' };
    if (drag.type === 'rig_joint') {
      onFinishRigEdit();
    } else if (drag.type === 'ik' || drag.type === 'root' || drag.type === 'fk') {
      onFinishPoseDrag();
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextZoom = Math.max(0.35, Math.min(4.0, viewport.zoom * factor));
    onUpdateViewport({ zoom: nextZoom });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onDropFile(file);
    }
  };

  const cursorClass =
    facePickTarget || (mode === 'mesh' && eyedropperActive)
      ? 'cursor-crosshair'
      : mode === 'weight'
        ? 'cursor-none'
        : 'cursor-grab active:cursor-grabbing';

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 overflow-hidden studio-checkerboard select-none ${cursorClass}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => setCursorScreen(null)}
      onWheel={handleWheel}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <canvas ref={bgCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
      <canvas ref={glCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
      <canvas ref={overlayCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {facePickTarget && (
        <div
          className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3.5 py-2 bg-[#171C28]/95 border border-[#3B82F6] rounded-md shadow-lg text-xs text-[#F1F5F9]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Crosshair
            className={`w-3.5 h-3.5 shrink-0 ${
              facePickTarget === 'mouth' ? 'text-[#F472B6]' : 'text-[#38BDF8]'
            }`}
          />
          <span>
            {facePickTarget === 'mouth'
              ? 'Klik langsung posisi mulut di wajah karakter'
              : 'Klik salah satu mata di wajah karakter (otomatis simetris kiri-kanan)'}
          </span>
          <button
            type="button"
            onClick={onCancelFacePick}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043]"
          >
            <X className="w-3 h-3" />
            <span>Batal</span>
          </button>
        </div>
      )}

      {isLoading && (
        <div className="absolute inset-0 bg-[#0B0E14]/75 flex items-center justify-center z-20">
          <div className="px-5 py-3 bg-[#171C28] border border-[#273043] rounded-md text-sm text-[#F1F5F9]">
            Memproses siluet, auto-mesh, dan pembobotan tulang...
          </div>
        </div>
      )}

      {isDragOver && (
        <div className="absolute inset-3 border-2 border-dashed border-[#3B82F6] bg-[#0B0E14]/80 rounded-lg flex flex-col items-center justify-center gap-2 z-30 pointer-events-none">
          <Upload className="w-8 h-8 text-[#3B82F6]" />
          <span className="text-sm font-medium text-[#F1F5F9]">
            Lepas gambar PNG/WebP/JPG untuk auto-rigging
          </span>
        </div>
      )}

      {/* Compact Floating Viewport Controls */}
      <div
        className="absolute left-4 bottom-4 flex items-center gap-1 p-1 bg-[#171C28]/95 border border-[#273043] rounded-md z-10"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636] rounded disabled:opacity-30 disabled:cursor-not-allowed"
          title="Urungkan (Ctrl+Z)"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636] rounded disabled:opacity-30 disabled:cursor-not-allowed"
          title="Ulangi (Ctrl+Shift+Z)"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[#273043] mx-1" />

        <button
          type="button"
          onClick={() => onUpdateViewport({ zoom: Math.max(0.35, viewport.zoom / 1.15) })}
          className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636] rounded"
          title="Perkecil"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <span className="px-1.5 text-xs font-mono tabular-nums text-[#CBD5E1] min-w-[44px] text-center">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => onUpdateViewport({ zoom: Math.min(4, viewport.zoom * 1.15) })}
          className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636] rounded"
          title="Perbesar"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onUpdateViewport({ zoom: 1, pan: { x: 0, y: 0 } })}
          className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636] rounded"
          title="Reset tampilan"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[#273043] mx-1" />

        <button
          type="button"
          onClick={() => onUpdateViewport({ showMesh: !viewport.showMesh })}
          className={`p-1.5 rounded transition-colors ${
            viewport.showMesh || mode === 'mesh'
              ? 'bg-[#3B82F6]/20 text-[#60A5FA]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]'
          }`}
          title="Tampilkan / Sembunyikan Mesh"
        >
          <Grid className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onUpdateViewport({ showBones: !viewport.showBones })}
          className={`p-1.5 rounded transition-colors ${
            viewport.showBones
              ? 'bg-[#3B82F6]/20 text-[#60A5FA]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]'
          }`}
          title="Tampilkan / Sembunyikan Tulang"
        >
          <BoneIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onUpdateViewport({ showIK: !viewport.showIK })}
          className={`p-1.5 rounded transition-colors ${
            viewport.showIK
              ? 'bg-[#F59E0B]/20 text-[#FBBF24]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]'
          }`}
          title="Tampilkan / Sembunyikan Target IK"
        >
          <Diamond className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onUpdateViewport({ onionSkin: !viewport.onionSkin })}
          className={`p-1.5 rounded transition-colors ${
            viewport.onionSkin
              ? 'bg-[#10B981]/20 text-[#34D399]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]'
          }`}
          title="Onion Skinning (Bayangan Frame Sebelum & Sesudah)"
        >
          <Layers className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
