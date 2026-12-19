import React, { useEffect, useState } from 'react';
import { Sparkles, Cpu, Loader2, AlertCircle } from 'lucide-react';
import { PromptEngineMode } from '../types/rig';
import { QUICK_PROMPT_EXAMPLES } from '../engine/promptAnimator';

interface PromptBarProps {
  isGenerating: boolean;
  hasImage: boolean;
  lastSummary: string | null;
  errorMessage: string | null;
  onClearError: () => void;
  onGenerate: (prompt: string, engineMode: PromptEngineMode) => void;
}

export function PromptBar({
  isGenerating,
  hasImage,
  lastSummary,
  errorMessage,
  onClearError,
  onGenerate,
}: PromptBarProps) {
  const [prompt, setPrompt] = useState('');
  const [engineMode, setEngineMode] = useState<PromptEngineMode>('offline');
  const [geminiAvailable, setGeminiAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ai-status')
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((data: { available?: boolean }) => {
        if (!cancelled) setGeminiAvailable(Boolean(data?.available));
      })
      .catch(() => {
        if (!cancelled) setGeminiAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = prompt.trim();
    if (!cleaned || isGenerating || !hasImage) return;
    onGenerate(cleaned, engineMode);
  };

  const handleQuickExample = (examplePrompt: string) => {
    if (isGenerating || !hasImage) return;
    setPrompt(examplePrompt);
    onClearError();
    onGenerate(examplePrompt, engineMode);
  };

  return (
    <section
      aria-label="Prompt-to-Animation"
      className="shrink-0 bg-[#141925] border-b border-[#273043] px-3.5 py-2.5 flex flex-col gap-2"
    >
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            value={prompt}
            disabled={!hasImage || isGenerating}
            onChange={(e) => {
              setPrompt(e.target.value);
              if (errorMessage) onClearError();
            }}
            placeholder="Ketik gerakan yang diinginkan... contoh: gembira melompat sambil melambai"
            className="w-full h-9 px-3 text-xs bg-[#0B0E14] border border-[#273043] rounded-md text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6] disabled:opacity-50"
          />
        </div>

        {/* Mode Toggle: Offline Smart Motion vs AI Gemini JSON Keyframe */}
        <div
          className="hidden sm:flex items-center p-0.5 bg-[#0B0E14] border border-[#273043] rounded-md shrink-0"
          role="group"
          aria-label="Mode Generator Animasi"
        >
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => {
              setEngineMode('offline');
              onClearError();
            }}
            className={`inline-flex items-center gap-1 px-2.5 h-8 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
              engineMode === 'offline'
                ? 'bg-[#1F2636] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
            title="Analisis bahasa Indonesia instan langsung di browser tanpa menunggu API"
          >
            <Cpu className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Offline Smart Motion (Instan)</span>
          </button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => {
              setEngineMode('gemini');
              onClearError();
            }}
            className={`inline-flex items-center gap-1 px-2.5 h-8 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
              engineMode === 'gemini'
                ? 'bg-[#3B82F6]/20 text-[#93C5FD]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
            title={
              geminiAvailable === false
                ? 'AI Gemini membutuhkan GEMINI_API_KEY di server'
                : 'Buat keyframe JSON kreatif menggunakan Gemini API'
            }
          >
            <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>AI Gemini JSON Keyframe</span>
          </button>
        </div>

        <button
          type="submit"
          disabled={!hasImage || isGenerating || !prompt.trim()}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold rounded-md bg-[#3B82F6] text-white hover:bg-[#2563EB] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
        >
          {isGenerating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span>{isGenerating ? 'Membuat...' : 'Generate Animasi'}</span>
        </button>
      </form>

      {/* Quick Prompt Buttons + Compact Result/Error Line */}
      <div className="flex items-center justify-between gap-3 min-h-[24px]">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[11px] text-[#64748B] whitespace-nowrap shrink-0 mr-0.5">
            Contoh cepat:
          </span>
          {QUICK_PROMPT_EXAMPLES.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={!hasImage || isGenerating}
              onClick={() => handleQuickExample(item.prompt)}
              className="px-2 py-0.5 text-[11px] font-medium rounded bg-[#1B2232] hover:bg-[#273147] text-[#CBD5E1] hover:text-white border border-[#273043] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              title={`Jalankan prompt: "${item.prompt}"`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {errorMessage ? (
          <div className="flex items-center gap-1.5 text-[11px] text-[#FCA5A5] shrink-0 max-w-[360px] truncate">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#EF4444]" />
            <span className="truncate" title={errorMessage}>
              {errorMessage}
            </span>
          </div>
        ) : lastSummary ? (
          <span
            className="hidden lg:inline text-[11px] font-mono text-[#94A3B8] truncate max-w-[340px]"
            title={lastSummary}
          >
            {lastSummary}
          </span>
        ) : null}
      </div>
    </section>
  );
}
