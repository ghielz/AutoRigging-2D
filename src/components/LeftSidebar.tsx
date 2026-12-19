import { useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  RefreshCw,
  Diamond,
  Play,
  Wind,
  Save,
  FolderOpen,
} from 'lucide-react';
import { Bone, IKChain, StudioMode } from '../types/rig';
import { getBoneHierarchyDepth } from '../engine/skeleton';
import { ANIMATION_PRESETS } from '../engine/timeline';

interface LeftSidebarProps {
  mode: StudioMode;
  bones: Bone[];
  ikChains: IKChain[];
  selectedBoneId: string | null;
  selectedIKId: string | null;
  activePreset: string | null;
  lastSavedText: string | null;
  onSelectBone: (id: string) => void;
  onSelectIK: (id: string) => void;
  onToggleBoneVisible: (id: string) => void;
  onToggleBoneLocked: (id: string) => void;
  onAddChildBone: () => void;
  onToggleIKEnabled: (id: string) => void;
  onFlipIKBend: (id: string) => void;
  onApplyPreset: (presetId: string) => void;
  onSaveProjectFile: () => void;
  onImportProjectFile: (file: File) => void;
}

export function LeftSidebar({
  mode,
  bones,
  ikChains,
  selectedBoneId,
  selectedIKId,
  activePreset,
  lastSavedText,
  onSelectBone,
  onSelectIK,
  onToggleBoneVisible,
  onToggleBoneLocked,
  onAddChildBone,
  onToggleIKEnabled,
  onFlipIKBend,
  onApplyPreset,
  onSaveProjectFile,
  onImportProjectFile,
}: LeftSidebarProps) {
  const [panelTab, setPanelTab] = useState<'rig' | 'preset'>('rig');
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const effectiveTab = mode === 'animate' && panelTab === 'preset' ? 'preset' : panelTab;

  const boneMap = useMemo(() => new Map(bones.map((b) => [b.id, b])), [bones]);

  return (
    <aside className="w-64 shrink-0 bg-[#171C28] border-r border-[#273043] flex flex-col overflow-hidden select-none">
      <input
        ref={projectInputRef}
        type="file"
        accept=".json,.kinerig.json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportProjectFile(f);
          e.target.value = '';
        }}
      />

      {/* Segmented Switcher */}
      <div className="p-3 border-b border-[#273043]">
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#11151E] rounded-md">
          <button
            type="button"
            onClick={() => setPanelTab('rig')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              effectiveTab === 'rig'
                ? 'bg-[#1F2636] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            Hierarki Rig
          </button>
          <button
            type="button"
            onClick={() => setPanelTab('preset')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              effectiveTab === 'preset'
                ? 'bg-[#1F2636] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            Preset Gerak
          </button>
        </div>
      </div>

      {effectiveTab === 'rig' ? (
        <div className="flex-1 overflow-y-auto flex flex-col">
          {/* Bones Section */}
          <div className="px-3 pt-3 pb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#94A3B8]">
              Tulang ({bones.length})
            </span>
            {mode === 'rig' && (
              <button
                type="button"
                onClick={onAddChildBone}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#3B82F6] hover:bg-[#1F2636] rounded transition-colors whitespace-nowrap"
                title="Tambah anak tulang dari tulang terpilih"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah</span>
              </button>
            )}
          </div>

          <div className="px-2 space-y-0.5">
            {bones.map((bone) => {
              const depth = getBoneHierarchyDepth(bone, boneMap);
              const isSelected = selectedBoneId === bone.id;
              return (
                <div
                  key={bone.id}
                  onClick={() => onSelectBone(bone.id)}
                  className={`group flex items-center justify-between h-8 px-2 rounded cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#3B82F6]/20 text-[#F1F5F9]'
                      : 'text-[#CBD5E1] hover:bg-[#1F2636]/70'
                  }`}
                  style={{ paddingLeft: `${8 + Math.min(depth, 5) * 14}px` }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: bone.color }}
                    />
                    <span className="text-xs truncate">{bone.name}</span>
                    {bone.physics?.enabled && (
                      <Wind
                        className="w-3 h-3 text-[#22D3EE] shrink-0"
                        aria-label="Fisika pegas aktif"
                      />
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleBoneVisible(bone.id);
                      }}
                      className="p-1 text-[#94A3B8] hover:text-[#F1F5F9] rounded"
                      title={bone.visible ? 'Sembunyikan tulang' : 'Tampilkan tulang'}
                    >
                      {bone.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-[#64748B]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleBoneLocked(bone.id);
                      }}
                      className="p-1 text-[#94A3B8] hover:text-[#F1F5F9] rounded"
                      title={bone.locked ? 'Buka kunci tulang' : 'Kunci tulang'}
                    >
                      {bone.locked ? (
                        <Lock className="w-3.5 h-3.5 text-[#F59E0B]" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* IK Targets Section */}
          <div className="mt-4 pt-3 border-t border-[#273043] px-3 pb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#94A3B8]">
              Target IK ({ikChains.length})
            </span>
          </div>

          <div className="px-2 pb-4 space-y-1">
            {ikChains.map((chain) => {
              const isSelected = selectedIKId === chain.id;
              return (
                <div
                  key={chain.id}
                  onClick={() => onSelectIK(chain.id)}
                  className={`flex items-center justify-between px-2.5 py-2 rounded cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#F59E0B]/15 text-[#F1F5F9]'
                      : 'text-[#CBD5E1] hover:bg-[#1F2636]/70'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Diamond
                      className={`w-3.5 h-3.5 shrink-0 ${
                        chain.enabled ? 'text-[#F59E0B]' : 'text-[#64748B]'
                      }`}
                    />
                    <span className="text-xs truncate">{chain.name}</span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFlipIKBend(chain.id);
                      }}
                      className="p-1 text-[#94A3B8] hover:text-[#F1F5F9] rounded"
                      title="Balik arah tekukan siku/lutut"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleIKEnabled(chain.id);
                      }}
                      className={`px-1.5 py-0.5 text-[11px] font-medium rounded transition-colors ${
                        chain.enabled
                          ? 'bg-[#F59E0B]/20 text-[#FBBF24]'
                          : 'bg-[#11151E] text-[#64748B]'
                      }`}
                    >
                      {chain.enabled ? 'Aktif' : 'Mati'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <p className="text-xs text-[#94A3B8] leading-relaxed pb-1">
            Pilih preset untuk menerapkan animasi siap pakai dan langsung memutar pratinjau.
          </p>
          {ANIMATION_PRESETS.map((preset) => {
            const isActive = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset.id)}
                className={`w-full text-left p-3 rounded-md border transition-colors ${
                  isActive
                    ? 'bg-[#1F2636] border-[#3B82F6] text-[#F1F5F9]'
                    : 'bg-[#11151E]/70 border-[#273043] text-[#CBD5E1] hover:border-[#3B4761] hover:bg-[#1F2636]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium truncate">{preset.name}</span>
                  <Play
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-[#3B82F6]' : 'text-[#64748B]'
                    }`}
                  />
                </div>
                <p className="text-xs text-[#94A3B8] mt-1 leading-snug">{preset.description}</p>
                <div className="mt-2 text-[11px] font-mono tabular-nums text-[#64748B]">
                  Durasi {preset.duration.toFixed(1)} dtk
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Local Project Save / Load Footer */}
      <div className="p-3 border-t border-[#273043] bg-[#11151E]/60 space-y-2">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onSaveProjectFile}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043] transition-colors whitespace-nowrap"
            title="Simpan seluruh proyek (.kinerig.json)"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Simpan</span>
          </button>
          <button
            type="button"
            onClick={() => projectInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded bg-[#1F2636] text-[#CBD5E1] hover:text-white border border-[#273043] transition-colors whitespace-nowrap"
            title="Buka file proyek (.kinerig.json)"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Buka</span>
          </button>
        </div>
        {lastSavedText && (
          <div className="text-[11px] text-[#64748B] text-center truncate">
            {lastSavedText}
          </div>
        )}
      </div>
    </aside>
  );
}
