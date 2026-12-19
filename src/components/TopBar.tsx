import { Download } from 'lucide-react';
import { StudioMode } from '../types/rig';

interface TopBarProps {
  mode: StudioMode;
  onModeChange: (mode: StudioMode) => void;
  onOpenExport: () => void;
  hasImage: boolean;
}

const MODE_TABS: { id: StudioMode; label: string }[] = [
  { id: 'mesh', label: 'Gambar & Mesh' },
  { id: 'rig', label: 'Rigging' },
  { id: 'weight', label: 'Weight Paint' },
  { id: 'animate', label: 'Animasi' },
];

export function TopBar({ mode, onModeChange, onOpenExport, hasImage }: TopBarProps) {
  return (
    <header className="h-14 shrink-0 bg-[#171C28] border-b border-[#273043] px-5 flex items-center justify-between gap-8 select-none">
      {/* Zone 1: Single-line wordmark */}
      <span
        className="text-lg font-semibold tracking-tight text-[#F1F5F9] whitespace-nowrap shrink-0"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        KineRig Studio
      </span>

      {/* Zone 2: 4 clean workflow tabs */}
      <nav aria-label="Tahapan kerja studio" className="flex items-center gap-1.5">
        {MODE_TABS.map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onModeChange(tab.id)}
              className={`relative px-3.5 py-2 text-sm font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                active
                  ? 'text-[#F1F5F9] bg-[#1F2636]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1F2636]/50'
              }`}
            >
              {tab.label}
              {active && (
                <span className="absolute left-3 right-3 bottom-0 h-0.5 bg-[#3B82F6] rounded-full" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary CTA */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          disabled={!hasImage}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md bg-[#3B82F6] text-white hover:bg-[#2563EB] disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>Ekspor</span>
        </button>
      </div>
    </header>
  );
}
