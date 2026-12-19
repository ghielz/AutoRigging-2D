import { useState } from 'react';
import {
  X,
  Download,
  Film,
  Image as ImageIcon,
  Grid2x2,
  FolderArchive,
  Code2,
  CheckCircle2,
} from 'lucide-react';
import {
  AnimationClip,
  Bone,
  ExportFormat,
  ExportSettings,
  ProcessedImage,
  RigMesh,
  SkinningMethod,
} from '../types/rig';
import {
  exportAnimationToGif,
  exportAnimationToHtmlRuntime,
  exportAnimationToPngSequenceZip,
  exportAnimationToSpriteSheet,
  exportAnimationToVideo,
  getExportDimensions,
  triggerBlobDownload,
} from '../engine/exporter';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  image: ProcessedImage;
  mesh: RigMesh;
  bones: Bone[];
  clip: AnimationClip;
  skinningMethod: SkinningMethod;
  physicsEnabledGlobal: boolean;
  audioBuffer?: AudioBuffer | null;
  onExportComplete: (message: string) => void;
}

const FORMAT_OPTIONS: {
  id: ExportFormat;
  label: string;
  sub: string;
  icon: typeof ImageIcon;
  supportsAlpha: boolean;
}[] = [
  { id: 'gif', label: 'GIF Animasi', sub: '.gif', icon: ImageIcon, supportsAlpha: true },
  { id: 'webm', label: 'WebM Alpha', sub: '.webm transparan', icon: Film, supportsAlpha: true },
  { id: 'html_runtime', label: 'HTML/JS Runtime', sub: '.html interaktif', icon: Code2, supportsAlpha: true },
  { id: 'mp4', label: 'Video MP4', sub: '.mp4', icon: Film, supportsAlpha: false },
  { id: 'spritesheet', label: 'Sprite Sheet', sub: '.png + json', icon: Grid2x2, supportsAlpha: true },
  { id: 'png_sequence', label: 'PNG Sequence', sub: '.zip frame', icon: FolderArchive, supportsAlpha: true },
];

export function ExportModal({
  isOpen,
  onClose,
  image,
  mesh,
  bones,
  clip,
  skinningMethod,
  physicsEnabledGlobal,
  audioBuffer,
  onExportComplete,
}: ExportModalProps) {
  const [settings, setSettings] = useState<ExportSettings>({
    format: 'gif',
    fps: 24,
    scale: 0.75,
    background: 'transparent',
    customColor: '#11151E',
    spriteColumns: 0,
    includeSpriteMeta: true,
  });
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [doneFile, setDoneFile] = useState<string | null>(null);

  if (!isOpen) return null;

  const activeFormatMeta = FORMAT_OPTIONS.find((f) => f.id === settings.format)!;
  const dims = getExportDimensions(image, settings.scale);
  const estFrames = Math.max(2, Math.round(clip.duration * settings.fps));
  const estCols =
    settings.spriteColumns > 0
      ? Math.min(estFrames, settings.spriteColumns)
      : Math.ceil(Math.sqrt(estFrames));
  const estRows = Math.ceil(estFrames / estCols);

  const handleStartExport = async () => {
    setIsExporting(true);
    setProgress(0);
    setError(null);
    setDoneFile(null);

    try {
      const effectiveSettings: ExportSettings =
        !activeFormatMeta.supportsAlpha && settings.background === 'transparent'
          ? { ...settings, background: 'dark' }
          : settings;

      const exportCtx = {
        image,
        mesh,
        bones,
        clip,
        skinningMethod,
        physicsEnabledGlobal,
        audioBuffer,
      };

      let result;
      if (effectiveSettings.format === 'gif') {
        result = await exportAnimationToGif(exportCtx, effectiveSettings, setProgress);
      } else if (effectiveSettings.format === 'html_runtime') {
        result = await exportAnimationToHtmlRuntime(exportCtx, effectiveSettings, setProgress);
      } else if (effectiveSettings.format === 'spritesheet') {
        result = await exportAnimationToSpriteSheet(exportCtx, effectiveSettings, setProgress);
      } else if (effectiveSettings.format === 'png_sequence') {
        result = await exportAnimationToPngSequenceZip(exportCtx, effectiveSettings, setProgress);
      } else {
        result = await exportAnimationToVideo(exportCtx, effectiveSettings, setProgress);
      }

      triggerBlobDownload(result.blob, result.fileName);
      if (result.extraFiles) {
        for (const extra of result.extraFiles) {
          setTimeout(() => triggerBlobDownload(extra.blob, extra.fileName), 250);
        }
      }

      setDoneFile(result.fileName);
      onExportComplete(`Berhasil mengekspor ${result.fileName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat mengekspor.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0E14]/80 flex items-center justify-center p-4"
      onClick={() => !isExporting && onClose()}
    >
      <div
        className="w-full max-w-lg bg-[#171C28] border border-[#273043] rounded-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#273043] flex items-center justify-between">
          <h2
            className="text-base font-semibold text-[#F1F5F9]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Ekspor Animasi
          </h2>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="p-1 text-[#94A3B8] hover:text-[#F1F5F9] rounded disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Format Grid */}
          <div>
            <label className="text-xs font-medium text-[#94A3B8] block mb-2">
              Format Keluaran
            </label>
            <div className="grid grid-cols-3 gap-2">
              {FORMAT_OPTIONS.map((item) => {
                const Icon = item.icon;
                const active = settings.format === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isExporting}
                    onClick={() =>
                      setSettings((s) => ({
                        ...s,
                        format: item.id,
                        background:
                          !item.supportsAlpha && s.background === 'transparent'
                            ? 'dark'
                            : s.background,
                      }))
                    }
                    className={`flex flex-col items-center gap-1 py-2.5 px-2 rounded-md border text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#3B82F6]/15 border-[#3B82F6] text-[#F1F5F9]'
                        : 'bg-[#11151E] border-[#273043] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="whitespace-nowrap">{item.label}</span>
                    <span className="text-[10px] font-mono text-[#64748B]">{item.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* FPS & Scale */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#94A3B8] block mb-1.5">
                Frame Rate
              </label>
              <select
                disabled={isExporting}
                value={settings.fps}
                onChange={(e) => setSettings((s) => ({ ...s, fps: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#11151E] border border-[#273043] rounded-md text-[#F1F5F9]"
              >
                <option value={8}>8 FPS (Retro / Sprite)</option>
                <option value={12}>12 FPS (Ringan)</option>
                <option value={18}>18 FPS (Seimbang)</option>
                <option value={24}>24 FPS (Halus)</option>
                <option value={30}>30 FPS (Maksimal)</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-[#94A3B8] block mb-1.5">
                Skala Resolusi
              </label>
              <select
                disabled={isExporting}
                value={settings.scale}
                onChange={(e) => setSettings((s) => ({ ...s, scale: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#11151E] border border-[#273043] rounded-md text-[#F1F5F9]"
              >
                <option value={0.5}>50% (Cepat)</option>
                <option value={0.75}>75% (Standar)</option>
                <option value={1}>100% (Asli)</option>
              </select>
            </div>
          </div>

          {/* Sprite Sheet specific options */}
          {settings.format === 'spritesheet' && (
            <div className="p-3 bg-[#11151E] border border-[#273043] rounded-md space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label className="text-xs text-[#94A3B8]">Tata Letak Kolom</label>
                <select
                  disabled={isExporting}
                  value={settings.spriteColumns}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, spriteColumns: Number(e.target.value) }))
                  }
                  className="px-2.5 py-1.5 text-xs font-mono bg-[#171C28] border border-[#273043] rounded text-[#F1F5F9]"
                >
                  <option value={0}>Otomatis ({estCols}×{estRows})</option>
                  <option value={4}>4 Kolom</option>
                  <option value={6}>6 Kolom</option>
                  <option value={8}>8 Kolom</option>
                  <option value={estFrames}>1 Baris Horizontal</option>
                </select>
              </div>
              <label className="flex items-center justify-between text-xs text-[#CBD5E1] cursor-pointer">
                <span>Sertakan metadata JSON (Unity / Godot / Phaser)</span>
                <input
                  type="checkbox"
                  checked={settings.includeSpriteMeta}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, includeSpriteMeta: e.target.checked }))
                  }
                  className="accent-[#3B82F6]"
                />
              </label>
            </div>
          )}

          {/* Background */}
          <div>
            <label className="text-xs font-medium text-[#94A3B8] block mb-2">
              Latar Belakang
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'transparent', label: 'Transparan', alphaOnly: true },
                  { id: 'dark', label: 'Gelap', alphaOnly: false },
                  { id: 'green', label: 'Chroma', alphaOnly: false },
                  { id: 'custom', label: 'Kustom', alphaOnly: false },
                ] as const
              ).map((bg) => {
                const disabled = isExporting || (bg.alphaOnly && !activeFormatMeta.supportsAlpha);
                const active = settings.background === bg.id;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setSettings((s) => ({ ...s, background: bg.id }))}
                    className={`py-2 px-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1F2636] border-[#3B82F6] text-[#F1F5F9]'
                        : 'bg-[#11151E] border-[#273043] text-[#94A3B8] hover:text-[#F1F5F9]'
                    } disabled:opacity-35 disabled:cursor-not-allowed`}
                  >
                    {bg.label}
                  </button>
                );
              })}
            </div>

            {settings.background === 'custom' && (
              <div className="mt-2.5 flex items-center justify-between bg-[#11151E] px-3 py-2 rounded border border-[#273043]">
                <span className="text-xs text-[#94A3B8]">Pilih Warna Latar</span>
                <input
                  type="color"
                  value={settings.customColor}
                  onChange={(e) => setSettings((s) => ({ ...s, customColor: e.target.value }))}
                  className="w-8 h-6 bg-transparent border-0 cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Summary metadata */}
          <div className="flex items-center justify-between gap-2 text-xs text-[#94A3B8] font-mono tabular-nums pt-2 border-t border-[#273043]">
            <span className="truncate">
              Klip: <strong className="text-[#E2E8F0] font-sans">{clip.name}</strong> ·{' '}
              {settings.format === 'spritesheet'
                ? `Sheet ${estCols * dims.width}×${estRows * dims.height} px`
                : `${dims.width}×${dims.height} px`}
            </span>
            <span className="shrink-0">
              {clip.duration.toFixed(1)} dtk · {estFrames} frame
            </span>
          </div>

          {/* Progress */}
          {isExporting && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#CBD5E1]">Merender frame animasi...</span>
                <span className="font-mono tabular-nums text-[#60A5FA]">{progress}%</span>
              </div>
              <div className="h-2 bg-[#11151E] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#3B82F6] transition-all duration-100"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          {doneFile && !isExporting && (
            <div className="p-3 rounded bg-[#16A34A]/15 border border-[#16A34A]/40 text-xs text-[#86EFAC] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">Unduhan siap: {doneFile}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#11151E] border-t border-[#273043] flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white rounded-md hover:bg-[#1F2636] disabled:opacity-40"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleStartExport}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#3B82F6] text-white hover:bg-[#2563EB] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExporting ? 'Mengekspor...' : 'Mulai Ekspor'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
