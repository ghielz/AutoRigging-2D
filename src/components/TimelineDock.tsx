import React, { useRef } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  Repeat,
  Plus,
  Trash2,
  Layers,
} from 'lucide-react';
import { AnimationClip } from '../types/rig';
import { ANIMATION_PRESETS } from '../engine/timeline';

interface TimelineDockProps {
  clip: AnimationClip;
  clips: AnimationClip[];
  currentTime: number;
  isPlaying: boolean;
  loop: boolean;
  autoKey: boolean;
  onionSkin: boolean;
  selectedKeyframeId: string | null;
  onTogglePlay: () => void;
  onStopToStart: () => void;
  onToggleLoop: () => void;
  onToggleAutoKey: () => void;
  onToggleOnionSkin: () => void;
  onChangeFps: (fps: number) => void;
  onSeek: (time: number) => void;
  onAddKeyframe: () => void;
  onDeleteSelectedKeyframe: () => void;
  onSelectKeyframe: (id: string, time: number) => void;
  onMoveKeyframe: (id: string, newTime: number) => void;
  onApplyPreset: (presetId: string) => void;
  onSelectClip: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
}

const TRACK_LABELS = [
  { id: 'master', label: 'Semua Pose (Master)' },
  { id: 'torso', label: 'Pinggul · Torso · Kepala' },
  { id: 'arms', label: 'Lengan & IK Tangan' },
  { id: 'legs', label: 'Kaki & IK Kaki' },
];

export function TimelineDock({
  clip,
  clips,
  currentTime,
  isPlaying,
  loop,
  autoKey,
  onionSkin,
  selectedKeyframeId,
  onTogglePlay,
  onStopToStart,
  onToggleLoop,
  onToggleAutoKey,
  onToggleOnionSkin,
  onChangeFps,
  onSeek,
  onAddKeyframe,
  onDeleteSelectedKeyframe,
  onSelectKeyframe,
  onMoveKeyframe,
  onApplyPreset,
  onSelectClip,
  onDeleteClip,
}: TimelineDockProps) {
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const draggingKfRef = useRef<string | null>(null);
  const scrubbingRef = useRef(false);

  const totalFrames = Math.max(1, Math.round(clip.duration * clip.fps));
  const currentFrame = Math.min(totalFrames, Math.round(currentTime * clip.fps));

  const pointerToTime = (clientX: number): number => {
    const el = trackAreaRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((ratio * clip.duration).toFixed(3));
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    scrubbingRef.current = true;
    onSeek(pointerToTime(e.clientX));
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleRulerPointerMove = (e: React.PointerEvent) => {
    if (draggingKfRef.current) {
      onMoveKeyframe(draggingKfRef.current, pointerToTime(e.clientX));
      return;
    }
    if (scrubbingRef.current) {
      onSeek(pointerToTime(e.clientX));
    }
  };

  const handleRulerPointerUp = () => {
    scrubbingRef.current = false;
    draggingKfRef.current = null;
  };

  const tickCount = 8;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => (i / tickCount) * clip.duration);

  const playheadPct = Math.max(0, Math.min(100, (currentTime / Math.max(0.1, clip.duration)) * 100));

  return (
    <section
      aria-label="Timeline Animasi"
      className="h-48 shrink-0 bg-[#171C28] border-t border-[#273043] flex flex-col select-none"
    >
      {/* Transport Bar */}
      <div className="h-11 shrink-0 px-4 border-b border-[#273043] flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onStopToStart}
            className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636] rounded transition-colors"
            title="Ke awal klip"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              isPlaying
                ? 'bg-[#16A34A] text-white hover:bg-[#15803D]'
                : 'bg-[#1F2636] text-[#F1F5F9] hover:bg-[#273043]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Jeda' : 'Putar'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleLoop}
            className={`p-1.5 rounded transition-colors ${
              loop
                ? 'bg-[#3B82F6]/20 text-[#60A5FA]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]'
            }`}
            title="Putar berulang (Loop)"
          >
            <Repeat className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleOnionSkin}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              onionSkin
                ? 'bg-[#10B981]/20 text-[#34D399]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]'
            }`}
            title="Tampilkan bayangan frame sebelum & sesudah (Onion Skinning)"
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Onion</span>
          </button>

          <div className="w-px h-4 bg-[#273043] mx-1" />

          <div className="text-xs font-mono tabular-nums text-[#CBD5E1] whitespace-nowrap">
            {currentTime.toFixed(2)}s / {clip.duration.toFixed(2)}s
            <span className="text-[#64748B] mx-1.5">·</span>
            <span className="text-[#94A3B8]">
              Frame {currentFrame}/{totalFrames}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto">
          <div className="hidden xl:flex items-center gap-1 mr-1">
            {ANIMATION_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onApplyPreset(p.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  clip.activePreset === p.id
                    ? 'bg-[#3B82F6]/20 text-[#60A5FA]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]'
                }`}
              >
                {p.name.split(' ')[0]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleAutoKey}
            className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
              autoKey
                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/60 text-[#FBBF24]'
                : 'bg-[#11151E] border-[#273043] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
            title="Rekam keyframe otomatis saat mengubah pose"
          >
            Auto-Key: {autoKey ? 'Aktif' : 'Mati'}
          </button>

          <button
            type="button"
            onClick={onAddKeyframe}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#1F2636] text-[#F1F5F9] hover:bg-[#273043] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>Keyframe</span>
          </button>

          <button
            type="button"
            onClick={onDeleteSelectedKeyframe}
            disabled={!selectedKeyframeId || clip.keyframes.length <= 1}
            className="p-1.5 text-[#94A3B8] hover:text-[#F87171] hover:bg-[#1F2636] rounded disabled:opacity-30 disabled:cursor-not-allowed"
            title="Hapus keyframe terpilih"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <select
            aria-label="Frame per detik"
            value={clip.fps}
            onChange={(e) => onChangeFps(Number(e.target.value))}
            className="px-2 py-1 text-xs font-mono tabular-nums bg-[#11151E] border border-[#273043] rounded text-[#CBD5E1] focus:outline-none focus:border-[#3B82F6]"
          >
            <option value={12}>12 FPS</option>
            <option value={24}>24 FPS</option>
            <option value={30}>30 FPS</option>
            <option value={60}>60 FPS</option>
          </select>
        </div>
      </div>

      {/* Tracks & Scrubbing Area */}
      <div className="flex-1 flex min-h-0">
        <div className="w-52 shrink-0 border-r border-[#273043] bg-[#11151E]/60 flex flex-col">
          <div className="h-7 px-2 border-b border-[#273043] flex items-center gap-1">
            <select
              aria-label="Pilih klip animasi"
              value={clip.id}
              onChange={(e) => onSelectClip(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-[11px] font-medium text-[#E2E8F0] focus:outline-none truncate cursor-pointer"
              title={`Klip aktif: ${clip.name}`}
            >
              {clips.map((c) => (
                <option key={c.id} value={c.id} className="bg-[#171C28] text-[#F1F5F9]">
                  {c.name}
                </option>
              ))}
            </select>
            {clips.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteClip(clip.id)}
                className="p-0.5 text-[#64748B] hover:text-[#F87171] rounded shrink-0"
                title="Hapus klip ini"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="flex-1 flex flex-col justify-around py-1">
            {TRACK_LABELS.map((tr) => (
              <div key={tr.id} className="px-3 text-xs text-[#94A3B8] truncate">
                {tr.label}
              </div>
            ))}
          </div>
        </div>

        <div
          ref={trackAreaRef}
          className="relative flex-1 bg-[#0B0E14] overflow-hidden cursor-pointer"
          onPointerDown={handleRulerPointerDown}
          onPointerMove={handleRulerPointerMove}
          onPointerUp={handleRulerPointerUp}
          onPointerCancel={handleRulerPointerUp}
        >
          <div className="h-7 border-b border-[#273043] bg-[#11151E] relative">
            {ticks.map((t, idx) => {
              const pct = (idx / tickCount) * 100;
              return (
                <div
                  key={idx}
                  className="absolute top-0 bottom-0 flex flex-col justify-end pb-1"
                  style={{ left: `${pct}%` }}
                >
                  <span className="text-[10px] font-mono tabular-nums text-[#64748B] -translate-x-1/2 pl-2">
                    {t.toFixed(1)}s
                  </span>
                </div>
              );
            })}
          </div>

          <div className="relative h-[calc(100%-28px)] flex flex-col justify-around py-1">
            {TRACK_LABELS.map((tr, rowIdx) => (
              <div
                key={tr.id}
                className="relative h-7 border-b border-[#1E2636]/70 last:border-b-0 flex items-center"
              >
                {clip.keyframes.map((kf) => {
                  const pct = (kf.time / Math.max(0.1, clip.duration)) * 100;
                  const isSel = kf.id === selectedKeyframeId;
                  return (
                    <button
                      key={`${tr.id}-${kf.id}`}
                      type="button"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectKeyframe(kf.id, kf.time);
                        draggingKfRef.current = kf.id;
                        trackAreaRef.current?.setPointerCapture(e.pointerId);
                      }}
                      style={{ left: `${pct}%` }}
                      className={`absolute -translate-x-1/2 rotate-45 transition-transform ${
                        rowIdx === 0
                          ? isSel
                            ? 'w-3 h-3 bg-[#F59E0B] ring-2 ring-[#F1F5F9] z-20'
                            : 'w-2.5 h-2.5 bg-[#F59E0B] hover:scale-125 z-10'
                          : isSel
                            ? 'w-2 h-2 bg-[#3B82F6] z-10'
                            : 'w-1.5 h-1.5 bg-[#475569]'
                      }`}
                      title={`Keyframe ${kf.time.toFixed(2)}s (${kf.easing})`}
                    />
                  );
                })}
              </div>
            ))}
          </div>

          <div
            className="absolute top-0 bottom-0 w-px bg-[#3B82F6] pointer-events-none z-30"
            style={{ left: `${playheadPct}%` }}
          >
            <div className="w-2.5 h-3 -ml-[5px] bg-[#3B82F6] rounded-b-sm" />
          </div>
        </div>
      </div>
    </section>
  );
}
