import React, { useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  Repeat,
  Plus,
  Trash2,
  Layers,
  Film,
  ChevronLeft,
  ChevronRight,
  ListVideo,
  X,
} from 'lucide-react';
import { AnimationClip, StorySegment, TimelineMode } from '../types/rig';
import { ResolvedStory } from '../engine/storySequencer';
import { ANIMATION_PRESETS } from '../engine/timeline';

interface TimelineDockProps {
  timelineMode: TimelineMode;
  clip: AnimationClip;
  clips: AnimationClip[];
  storySegments: StorySegment[];
  resolvedStory: ResolvedStory;
  activeStorySegmentId: string | null;
  currentTime: number;
  isPlaying: boolean;
  loop: boolean;
  autoKey: boolean;
  onionSkin: boolean;
  selectedKeyframeId: string | null;
  onChangeTimelineMode: (mode: TimelineMode) => void;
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
  onAddStorySegment: (clipId: string) => void;
  onRemoveStorySegment: (segmentId: string) => void;
  onMoveStorySegment: (segmentId: string, direction: -1 | 1) => void;
  onChainAllClipsToStory: () => void;
}

const TRACK_LABELS = [
  { id: 'master', label: 'Semua Pose (Master)' },
  { id: 'torso', label: 'Pinggul · Torso · Kepala' },
  { id: 'arms', label: 'Lengan & IK Tangan' },
  { id: 'legs', label: 'Kaki & IK Kaki' },
];

const SEGMENT_ACCENTS = [
  'border-[#3B82F6]/70 bg-[#3B82F6]/15 text-[#BFDBFE]',
  'border-[#EC4899]/70 bg-[#EC4899]/15 text-[#FBCFE8]',
  'border-[#10B981]/70 bg-[#10B981]/15 text-[#A7F3D0]',
  'border-[#F59E0B]/70 bg-[#F59E0B]/15 text-[#FDE68A]',
  'border-[#8B5CF6]/70 bg-[#8B5CF6]/15 text-[#DDD6FE]',
];

export function TimelineDock({
  timelineMode,
  clip,
  clips,
  storySegments,
  resolvedStory,
  activeStorySegmentId,
  currentTime,
  isPlaying,
  loop,
  autoKey,
  onionSkin,
  selectedKeyframeId,
  onChangeTimelineMode,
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
  onAddStorySegment,
  onRemoveStorySegment,
  onMoveStorySegment,
  onChainAllClipsToStory,
}: TimelineDockProps) {
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const draggingKfRef = useRef<string | null>(null);
  const scrubbingRef = useRef(false);
  const [clipToAddId, setClipToAddId] = useState<string>('');

  const isStory = timelineMode === 'story';
  const totalDuration = isStory ? resolvedStory.totalDuration : clip.duration;
  const totalFrames = Math.max(1, Math.round(totalDuration * clip.fps));
  const currentFrame = Math.min(totalFrames, Math.round(currentTime * clip.fps));

  const pointerToTime = (clientX: number): number => {
    const el = trackAreaRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((ratio * totalDuration).toFixed(3));
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    scrubbingRef.current = true;
    onSeek(pointerToTime(e.clientX));
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleRulerPointerMove = (e: React.PointerEvent) => {
    if (!isStory && draggingKfRef.current) {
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
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => (i / tickCount) * totalDuration);
  const playheadPct = Math.max(0, Math.min(100, (currentTime / Math.max(0.1, totalDuration)) * 100));

  const effectiveClipToAdd =
    clipToAddId && clips.some((c) => c.id === clipToAddId)
      ? clipToAddId
      : (clips[clips.length - 1]?.id ?? clip.id);

  return (
    <section
      aria-label="Timeline Animasi"
      className="h-48 shrink-0 bg-[#171C28] border-t border-[#273043] flex flex-col select-none"
    >
      {/* Transport Bar */}
      <div className="h-11 shrink-0 px-4 border-b border-[#273043] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 min-w-0">
          {/* Timeline Mode Switcher: Single Clip vs Chained Story */}
          <div className="inline-flex items-center p-0.5 bg-[#11151E] border border-[#273043] rounded-md mr-1 shrink-0">
            <button
              type="button"
              onClick={() => onChangeTimelineMode('clip')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                !isStory ? 'bg-[#1F2636] text-[#F1F5F9]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
              title="Edit keyframe satu klip"
            >
              <Film className="w-3 h-3" />
              <span>Klip</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTimelineMode('story')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                isStory
                  ? 'bg-[#3B82F6] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
              title="Rangkai beberapa klip menjadi satu cerita utuh"
            >
              <ListVideo className="w-3 h-3" />
              <span>Cerita ({resolvedStory.segments.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onStopToStart}
            className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636] rounded transition-colors"
            title={isStory ? 'Ke awal cerita' : 'Ke awal klip'}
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
          {!isStory && (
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
              <span className="hidden lg:inline">Onion</span>
            </button>
          )}

          <div className="w-px h-4 bg-[#273043] mx-1" />

          <div className="text-xs font-mono tabular-nums text-[#CBD5E1] whitespace-nowrap">
            {currentTime.toFixed(2)}s / {totalDuration.toFixed(2)}s
            <span className="text-[#64748B] mx-1.5">·</span>
            <span className="text-[#94A3B8]">
              Frame {currentFrame}/{totalFrames}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto">
          {!isStory ? (
            <>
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
            </>
          ) : (
            <>
              <span className="text-[11px] text-[#94A3B8] hidden md:inline whitespace-nowrap">
                Transisi antar klip otomatis halus (0.18s)
              </span>
              <button
                type="button"
                onClick={onChainAllClipsToStory}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#1F2636] text-[#60A5FA] hover:bg-[#273043] border border-[#273043] whitespace-nowrap"
                title="Masukkan seluruh klip proyek secara berurutan ke cerita"
              >
                <ListVideo className="w-3.5 h-3.5" />
                <span>Rangkai Semua Klip</span>
              </button>
            </>
          )}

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
        {/* Left Track Header Column */}
        <div className="w-56 shrink-0 border-r border-[#273043] bg-[#11151E]/60 flex flex-col">
          {!isStory ? (
            <>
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
            </>
          ) : (
            <div className="flex-1 p-2.5 flex flex-col justify-between gap-2">
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-[#F1F5F9] block">
                  Rangkaian Cerita
                </span>
                <div className="flex items-center gap-1">
                  <select
                    aria-label="Pilih klip untuk ditambahkan ke cerita"
                    value={effectiveClipToAdd}
                    onChange={(e) => setClipToAddId(e.target.value)}
                    className="flex-1 min-w-0 px-1.5 py-1 text-[11px] bg-[#171C28] border border-[#273043] rounded text-[#E2E8F0] focus:outline-none focus:border-[#3B82F6] truncate"
                  >
                    {clips.map((c) => (
                      <option key={c.id} value={c.id} className="bg-[#171C28] text-[#F1F5F9]">
                        {c.name} ({c.duration.toFixed(1)}s)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onAddStorySegment(effectiveClipToAdd)}
                    className="inline-flex items-center justify-center p-1.5 bg-[#3B82F6] hover:bg-[#2563EB] text-white rounded shrink-0"
                    title="Tambahkan klip ke urutan cerita"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-[10px] text-[#64748B] leading-snug">
                Tambahkan klip preset atau hasil Prompt-to-Animation untuk digabung jadi satu video utuh.
              </p>
            </div>
          )}
        </div>

        {/* Right Timeline Ruler & Lane */}
        <div
          ref={trackAreaRef}
          className="relative flex-1 bg-[#0B0E14] overflow-hidden cursor-pointer"
          onPointerDown={handleRulerPointerDown}
          onPointerMove={handleRulerPointerMove}
          onPointerUp={handleRulerPointerUp}
          onPointerCancel={handleRulerPointerUp}
        >
          {/* Time Ruler */}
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

          {!isStory ? (
            /* Single Clip Keyframe Rows */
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
          ) : (
            /* Multi-Clip Story Sequencer Blocks */
            <div className="relative h-[calc(100%-28px)] p-2.5 flex items-center gap-1">
              {resolvedStory.segments.map((seg, idx) => {
                const widthPct = (seg.duration / Math.max(0.1, resolvedStory.totalDuration)) * 100;
                const isActive = seg.segmentId === activeStorySegmentId;
                const accent = SEGMENT_ACCENTS[idx % SEGMENT_ACCENTS.length];
                const isRealSegment = storySegments.some((s) => s.id === seg.segmentId);

                return (
                  <div
                    key={seg.segmentId}
                    style={{ width: `${widthPct}%` }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSeek(seg.startTime);
                    }}
                    className={`h-20 min-w-[74px] rounded-md border px-2 py-1.5 flex flex-col justify-between transition-all overflow-hidden ${accent} ${
                      isActive ? 'ring-2 ring-[#F1F5F9]/80' : 'opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-[11px] font-semibold truncate leading-tight">
                        {idx + 1}. {seg.clip.name}
                      </span>
                      {isRealSegment && storySegments.length > 1 && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveStorySegment(seg.segmentId);
                          }}
                          className="p-0.5 rounded hover:bg-black/25 shrink-0"
                          title="Hapus segmen dari cerita"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-mono tabular-nums opacity-85 truncate">
                        {seg.duration.toFixed(1)}s
                        {seg.clip.lipSync?.enabled ? ' · Bicara' : ''}
                      </span>
                      {isRealSegment && storySegments.length > 1 && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveStorySegment(seg.segmentId, -1);
                            }}
                            className="p-0.5 rounded hover:bg-black/25 disabled:opacity-25"
                            title="Geser ke kiri"
                          >
                            <ChevronLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === resolvedStory.segments.length - 1}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveStorySegment(seg.segmentId, 1);
                            }}
                            className="p-0.5 rounded hover:bg-black/25 disabled:opacity-25"
                            title="Geser ke kanan"
                          >
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Playhead */}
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
