import { useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  Search,
  Plus,
  Trash2,
  GitMerge,
  Upload,
  Image as ImageIcon,
  Download,
  FileAudio,
  FileText,
  FileVideo,
  Loader2,
  Wand2,
  Camera,
  Crosshair,
  RotateCcw,
} from "lucide-react";
import type {
  CaptionCue,
  CaptionStyle,
  CoverBgMode,
  CoverConfig,
  CoverTextStyle,
  CoverTexture,
  CoverTransition,
  LeftTab,
  OutroConfig,
  ProjectState,
  TextAlignOption,
  TextCaseOption,
} from "../types";
import {
  CAPTION_PRESETS,
  COLOR_PALETTES,
  COVER_BACKDROPS,
  COVER_COLOR_PRESETS,
  COVER_TEXTURES,
  COVER_TRANSITION_OPTIONS,
  FONT_OPTIONS,
} from "../constants/presets";
import { getCoverTextureStyle } from "../utils/coverTextures";
import { buildWordsForCue, formatTimeShort, getContrastTextColor } from "../utils/time";
import { FontPicker } from "./FontPicker";
import { OutroEditor } from "./OutroEditor";

interface LeftPanelProps {
  activeTab: LeftTab;
  project: ProjectState;
  selectedCueId: string | null;
  focusCueRequest: { id: string; nonce: number; focus?: boolean } | null;
  sourceTime: number;
  isTranscribing: boolean;
  isEnhancing: boolean;
  isCapturingCover: boolean;
  isAnalyzingCover: boolean;
  aiCoverReason: string | null;
  hasUploadedMedia: boolean;
  aiSuggestions: Array<{ kicker: string; title: string; subtitle: string }>;
  onSelectTab: (tab: LeftTab) => void;
  onSelectCue: (id: string) => void;
  onSeekToSourceTime: (srcT: number) => void;
  onUpdateCueText: (id: string, text: string) => void;
  onUpdateCueTiming: (id: string, start: number, end: number) => void;
  onUpdateWordTiming?: (cueId: string, wordIndex: number, newStart: number, newEnd?: number) => void;
  onResetCueWords?: (cueId: string) => void;
  onDeleteCue: (id: string) => void;
  onClearAllCues: () => void;
  onMergeCueWithNext: (id: string) => void;
  onAddCue: () => void;
  onOpenExportModal: () => void;
  onOpenMediaPicker: () => void;
  activePresetId: string;
  onApplyPreset: (presetId: string) => void;
  onUpdateStyle: (patch: Partial<CaptionStyle>) => void;
  onUpdateCover: (patch: Partial<CoverConfig>) => void;
  onUploadCoverImage: (file: File) => void;
  onCaptureCoverFromVideo: () => void;
  onAnalyzeCoverWithAi: () => void;
  onExportCoverPng: () => void;
  onUploadMediaFile: (file: File) => void;
  onUploadSubtitleFile: (file: File) => void;
  onRunTranscription: (language: string, maxWords: number) => void;
  onRunAiEnhance: (
    action: "proofread" | "shorten" | "translate" | "cover_suggestions",
    targetLang?: string
  ) => void;
  previewFontFamily?: string | null;
  onPreviewFont: (fontFamily: string | null) => void;
  onPreviewCoverFont: (
    preview: { field: "kicker" | "title" | "subtitle"; fontFamily: string } | null
  ) => void;
  onUpdateOutro: (patch: Partial<OutroConfig>) => void;
  onUploadOutroVideo: (file: File) => void;
  onUploadOutroImage: (file: File) => void;
  onRemoveOutro: () => void;
  onExportOutroPng: () => void;
  onPreviewOutroFont: (
    preview: { field: "kicker" | "title" | "subtitle"; fontFamily: string } | null
  ) => void;
}

export function LeftPanel({
  activeTab,
  project,
  selectedCueId,
  focusCueRequest,
  sourceTime,
  isTranscribing,
  isEnhancing,
  isCapturingCover,
  isAnalyzingCover,
  aiCoverReason,
  hasUploadedMedia,
  aiSuggestions,
  onSelectTab,
  onSelectCue,
  onSeekToSourceTime,
  onUpdateCueText,
  onUpdateCueTiming,
  onUpdateWordTiming,
  onResetCueWords,
  onDeleteCue,
  onClearAllCues,
  onMergeCueWithNext,
  onAddCue,
  onOpenExportModal,
  onOpenMediaPicker,
  activePresetId,
  onApplyPreset,
  onUpdateStyle,
  onUpdateCover,
  onUploadCoverImage,
  onCaptureCoverFromVideo,
  onAnalyzeCoverWithAi,
  onExportCoverPng,
  onUploadMediaFile,
  onUploadSubtitleFile,
  onRunTranscription,
  onRunAiEnhance,
  previewFontFamily,
  onPreviewFont,
  onPreviewCoverFont,
  onUpdateOutro,
  onUploadOutroVideo,
  onUploadOutroImage,
  onRemoveOutro,
  onExportOutroPng,
  onPreviewOutroFont,
}: LeftPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedWordIdx, setSelectedWordIdx] = useState<number>(0);
  const [aiLang, setAiLang] = useState("auto");

  useEffect(() => {
    setSelectedWordIdx(0);
  }, [selectedCueId]);
  const [maxWords, setMaxWords] = useState(6);
  const [translateTarget, setTranslateTarget] = useState("Inglês");
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [coverBgSection, setCoverBgSection] = useState<"image" | "color" | "texture">("image");
  const [activeCoverField, setActiveCoverField] = useState<"kicker" | "title" | "subtitle">("title");

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const cueRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const cueTextareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  // Smoothly scroll to the exact caption cue (and focus textarea only when requested, e.g. double-click)
  useEffect(() => {
    if (!focusCueRequest || activeTab !== "captions") return;
    setSearchQuery("");
    const timer = window.setTimeout(() => {
      const row = cueRowRefs.current.get(focusCueRequest.id);
      const textarea = cueTextareaRefs.current.get(focusCueRequest.id);
      if (row) {
        row.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      if (focusCueRequest.focus && textarea) {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusCueRequest, activeTab]);

  const filteredCues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return project.cues;
    return project.cues.filter((c) => c.text.toLowerCase().includes(q));
  }, [project.cues, searchQuery]);

  const handleDropFiles = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (["srt", "vtt", "ass", "ssa", "sbv", "txt", "json"].includes(ext)) {
      onUploadSubtitleFile(file);
    } else if (
      file.type.startsWith("video/") ||
      file.type.startsWith("audio/") ||
      ["mp4", "webm", "mov", "mkv", "mp3", "wav", "m4a", "ogg"].includes(ext)
    ) {
      onUploadMediaFile(file);
    }
  };

  const tabs: Array<{ id: LeftTab; label: string }> = [
    { id: "captions", label: "Legendas" },
    { id: "style", label: "Estilo" },
    { id: "cover", label: "Capa" },
    { id: "media", label: "Mídia" },
  ];

  return (
    <aside className="order-2 lg:order-1 w-full lg:w-[360px] shrink-0 bg-[#14161B] border-t lg:border-t-0 lg:border-r border-white/[0.08] flex flex-col min-h-0 h-auto lg:h-full">
      {/* Clean Segmented Tabs */}
      <div className="px-3 pt-3 pb-2 border-b border-white/[0.06] shrink-0">
        <div className="grid grid-cols-4 gap-1 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? "bg-[#22252E] text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 lg:overflow-y-auto min-h-0">
        {/* CONTEXTUAL VIEW: FINALIZAÇÃO (CTA) */}
        {activeTab === "outro" && (
          <OutroEditor
            outro={project.outro}
            onUpdateOutro={onUpdateOutro}
            onUploadOutroVideo={onUploadOutroVideo}
            onUploadOutroImage={onUploadOutroImage}
            onRemoveOutro={onRemoveOutro}
            onExportOutroPng={onExportOutroPng}
            onBack={() => onSelectTab("captions")}
            onPreviewOutroFont={onPreviewOutroFont}
          />
        )}

        {/* TAB 1: LEGENDAS */}
        {activeTab === "captions" && (
          <div className="p-4 flex flex-col gap-4">
            {/* Compact AI Transcription Trigger */}
            <div className="p-3 rounded-lg bg-[#0F1115] border border-white/[0.07] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Transcrição com IA
                </span>
                <span className="text-[11px] text-zinc-500">Gemini</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={aiLang}
                  onChange={(e) => setAiLang(e.target.value)}
                  className="bg-[#181B22] border border-white/[0.08] rounded-md px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-400/60"
                  aria-label="Idioma da transcrição"
                >
                  <option value="auto">Detectar idioma</option>
                  <option value="pt-BR">Português (BR)</option>
                  <option value="en-US">Inglês</option>
                  <option value="es-ES">Espanhol</option>
                  <option value="fr-FR">Francês</option>
                </select>
                <select
                  value={maxWords}
                  onChange={(e) => setMaxWords(Number(e.target.value))}
                  className="bg-[#181B22] border border-white/[0.08] rounded-md px-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-400/60"
                  aria-label="Palavras por legenda"
                >
                  <option value={2}>Até 2 palavras</option>
                  <option value={3}>Até 3 palavras</option>
                  <option value={4}>Até 4 palavras</option>
                  <option value={6}>Até 6 palavras</option>
                  <option value={9}>Até 9 palavras</option>
                  <option value={12}>Até 12 palavras</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={onOpenMediaPicker}
                  disabled={isTranscribing}
                  className="py-2 px-3 rounded-md bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-40 text-zinc-100 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importar
                </button>
                <button
                  onClick={() => onRunTranscription(aiLang, maxWords)}
                  disabled={!hasUploadedMedia || isTranscribing}
                  className="py-2 px-3 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-white/[0.06] disabled:text-zinc-500 disabled:cursor-not-allowed text-zinc-950 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5"
                  title={
                    hasUploadedMedia
                      ? "Transcrever o áudio do vídeo importado com IA"
                      : "Importe um vídeo ou áudio primeiro para habilitar"
                  }
                >
                  {isTranscribing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Transcrevendo...
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-3.5 h-3.5" />
                      Transcrever
                    </>
                  )}
                </button>
              </div>
              {!hasUploadedMedia && (
                <p className="text-[11px] text-zinc-500 leading-snug">
                  Importe um vídeo ou áudio para ativar a transcrição automática.
                </p>
              )}

              {/* Quick AI Enhancements */}
              <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => onRunAiEnhance("proofread")}
                  disabled={isEnhancing || project.cues.length === 0}
                  className="px-2 py-1 rounded text-[11px] font-medium text-zinc-300 bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 transition-colors"
                >
                  Revisar
                </button>
                <button
                  onClick={() => onRunAiEnhance("shorten")}
                  disabled={isEnhancing || project.cues.length === 0}
                  className="px-2 py-1 rounded text-[11px] font-medium text-zinc-300 bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 transition-colors"
                >
                  Encurtar
                </button>
                <div className="flex items-center gap-1 ml-auto">
                  <select
                    value={translateTarget}
                    onChange={(e) => setTranslateTarget(e.target.value)}
                    className="bg-[#181B22] border border-white/[0.08] rounded px-1.5 py-0.5 text-[11px] text-zinc-300 focus:outline-none"
                    aria-label="Idioma de tradução"
                  >
                    <option value="Inglês">EN</option>
                    <option value="Espanhol">ES</option>
                    <option value="Francês">FR</option>
                    <option value="Português (Brasil)">PT</option>
                  </select>
                  <button
                    onClick={() => onRunAiEnhance("translate", translateTarget)}
                    disabled={isEnhancing || project.cues.length === 0}
                    className="px-2 py-1 rounded text-[11px] font-medium text-zinc-300 bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 transition-colors"
                  >
                    {isEnhancing ? "..." : "Traduzir"}
                  </button>
                </div>
              </div>
            </div>

            {/* Search, Add & Quick Subtitle Export */}
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar trecho..."
                  className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/50"
                />
              </div>
              <button
                onClick={onAddCue}
                className="p-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 transition-colors shrink-0"
                title="Adicionar legenda"
                aria-label="Adicionar legenda"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                onClick={onOpenExportModal}
                className="p-1.5 rounded-md bg-white/[0.06] hover:bg-amber-500/20 text-zinc-200 hover:text-amber-300 transition-colors shrink-0"
                title="Exportar legendas (SRT, VTT, ASS, SBV, TXT)"
                aria-label="Exportar legendas"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>

            {/* Cue Count & Clear All Track */}
            <div className="flex items-center justify-between text-[11px] text-zinc-500 -mb-1">
              <span className="font-mono-tabular">
                {project.cues.length} {project.cues.length === 1 ? "legenda" : "legendas"}
              </span>
              {project.cues.length > 0 && (
                <button
                  onClick={onClearAllCues}
                  className="flex items-center gap-1 text-zinc-400 hover:text-rose-400 transition-colors"
                  title="Remover todas as legendas da faixa (desfazer disponível com Ctrl+Z)"
                >
                  <Trash2 className="w-3 h-3" />
                  Limpar faixa
                </button>
              )}
            </div>

            {/* Caption Cue List */}
            {filteredCues.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                Nenhuma legenda encontrada. Importe um arquivo ou clique em adicionar.
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-white/[0.06] border-t border-white/[0.06]">
                {filteredCues.map((cue: CaptionCue, idx) => {
                  const isActiveNow = sourceTime >= cue.start && sourceTime <= cue.end;
                  const isSelected = selectedCueId === cue.id;
                  return (
                    <div
                      key={cue.id}
                      ref={(el) => {
                        if (el) cueRowRefs.current.set(cue.id, el);
                        else cueRowRefs.current.delete(cue.id);
                      }}
                      onClick={() => {
                        onSelectCue(cue.id);
                        onSeekToSourceTime(cue.start);
                      }}
                      className={`py-3 px-2 -mx-2 rounded-md transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-amber-500/[0.11] ring-1 ring-amber-400/35"
                          : isActiveNow
                          ? "bg-white/[0.04]"
                          : "hover:bg-white/[0.025]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] text-zinc-400">
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={cue.start}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateCueTiming(cue.id, Number(e.target.value), cue.end)
                            }
                            className="w-14 bg-[#0D0E11] border border-white/[0.08] rounded px-1 py-0.5 text-zinc-200 focus:outline-none focus:border-amber-400/60"
                            aria-label="Início da legenda em segundos"
                          />
                          <span className="text-zinc-600">→</span>
                          <input
                            type="number"
                            step="0.1"
                            min="0.2"
                            value={cue.end}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateCueTiming(cue.id, cue.start, Number(e.target.value))
                            }
                            className="w-14 bg-[#0D0E11] border border-white/[0.08] rounded px-1 py-0.5 text-zinc-200 focus:outline-none focus:border-amber-400/60"
                            aria-label="Fim da legenda em segundos"
                          />
                          <span className="text-zinc-600 ml-1 hidden sm:inline">
                            {formatTimeShort(cue.start)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {idx < filteredCues.length - 1 && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onMergeCueWithNext(cue.id);
                              }}
                              className="p-1 text-zinc-500 hover:text-zinc-200 rounded"
                              title="Mesclar com a próxima"
                              aria-label="Mesclar com próxima legenda"
                            >
                              <GitMerge className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteCue(cue.id);
                            }}
                            className="p-1 text-zinc-500 hover:text-rose-400 rounded"
                            title="Excluir legenda (Delete)"
                            aria-label="Excluir legenda"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <textarea
                        ref={(el) => {
                          if (el) cueTextareaRefs.current.set(cue.id, el);
                          else cueTextareaRefs.current.delete(cue.id);
                        }}
                        rows={2}
                        value={cue.text}
                        onClick={(e) => e.stopPropagation()}
                        onFocus={() => onSelectCue(cue.id)}
                        onChange={(e) => onUpdateCueText(cue.id, e.target.value)}
                        className="w-full bg-transparent text-sm text-zinc-100 leading-snug resize-none focus:outline-none focus:bg-[#0D0E11] focus:px-2 focus:py-1 rounded border border-transparent focus:border-amber-400/50 transition-all"
                      />

                      {isSelected && onUpdateWordTiming && (() => {
                        const wordList =
                          cue.words && cue.words.length > 0
                            ? cue.words
                            : buildWordsForCue(cue.text, cue.start, cue.end);
                        if (wordList.length <= 1) return null;
                        const activeWordIdx = Math.min(selectedWordIdx, wordList.length - 1);
                        const activeWord = wordList[activeWordIdx];
                        return (
                          <div
                            className="mt-2 pt-2 border-t border-white/[0.06] space-y-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-medium text-zinc-400">
                                Sincronia por palavra
                              </span>
                              {onResetCueWords && (
                                <button
                                  type="button"
                                  onClick={() => onResetCueWords(cue.id)}
                                  className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-zinc-200 transition-colors"
                                  title="Redistribuir automaticamente os tempos das palavras"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Auto
                                </button>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {wordList.map((w, wIdx) => {
                                const isLast = wIdx === wordList.length - 1;
                                const isSpokenNow =
                                  sourceTime >= w.start &&
                                  (isLast ? sourceTime <= w.end : sourceTime < w.end);
                                const isChosen = wIdx === activeWordIdx;
                                return (
                                  <button
                                    key={`${cue.id}-w-${wIdx}`}
                                    type="button"
                                    onClick={() => {
                                      setSelectedWordIdx(wIdx);
                                      onSeekToSourceTime(w.start);
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                                      isSpokenNow
                                        ? "bg-amber-500/25 border-amber-400 text-amber-200 font-semibold"
                                        : isChosen
                                        ? "bg-indigo-500/25 border-indigo-400/70 text-indigo-100 font-medium"
                                        : "bg-[#0D0E11] border-white/[0.08] text-zinc-300 hover:border-white/25"
                                    }`}
                                    title={`${w.word}: ${w.start.toFixed(2)}s → ${w.end.toFixed(2)}s`}
                                  >
                                    {w.word}
                                  </button>
                                );
                              })}
                            </div>
                            {activeWord && (
                              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                <span className="text-[10px] text-zinc-400 max-w-[78px] truncate font-medium">
                                  {activeWord.word}:
                                </span>
                                <input
                                  type="number"
                                  step="0.05"
                                  min={cue.start}
                                  max={cue.end}
                                  value={Number(activeWord.start.toFixed(2))}
                                  onChange={(e) =>
                                    onUpdateWordTiming(
                                      cue.id,
                                      activeWordIdx,
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-14 bg-[#0D0E11] border border-white/[0.08] rounded px-1 py-0.5 font-mono-tabular text-[10px] text-zinc-200 focus:outline-none focus:border-amber-400/60"
                                  aria-label={`Início da palavra ${activeWord.word}`}
                                />
                                <span className="text-[10px] text-zinc-600">→</span>
                                <input
                                  type="number"
                                  step="0.05"
                                  min={cue.start}
                                  max={cue.end}
                                  value={Number(activeWord.end.toFixed(2))}
                                  onChange={(e) =>
                                    onUpdateWordTiming(
                                      cue.id,
                                      activeWordIdx,
                                      activeWord.start,
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-14 bg-[#0D0E11] border border-white/[0.08] rounded px-1 py-0.5 font-mono-tabular text-[10px] text-zinc-200 focus:outline-none focus:border-amber-400/60"
                                  aria-label={`Fim da palavra ${activeWord.word}`}
                                />
                                {activeWordIdx > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateWordTiming(cue.id, activeWordIdx, sourceTime)
                                    }
                                    className="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-[10px] font-medium transition-colors"
                                    title="Ajustar o início desta palavra para a posição atual da agulha"
                                  >
                                    <Crosshair className="w-2.5 h-2.5" />
                                    Marcar aqui
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ESTILO */}
        {activeTab === "style" && (
          <div className="p-4 space-y-5">
            <div>
              <h3 className="text-xs font-semibold text-zinc-300 mb-2.5">Estilos animados</h3>
              <div className="grid grid-cols-2 gap-2">
                {CAPTION_PRESETS.map((preset) => {
                  const active = activePresetId === preset.id;
                  const hex = (preset.style.bgColor || "#000000").replace("#", "").padEnd(6, "0");
                  const r = parseInt(hex.slice(0, 2), 16) || 0;
                  const g = parseInt(hex.slice(2, 4), 16) || 0;
                  const b = parseInt(hex.slice(4, 6), 16) || 0;
                  const bgOpacity = preset.style.bgOpacity ?? 0;
                  const words = preset.previewText.split(" ");
                  const isWordBg = preset.animation === "word-bg";
                  const highlightFirst =
                    preset.animation === "karaoke" ||
                    preset.animation === "pop" ||
                    preset.animation === "glow" ||
                    isWordBg;

                  return (
                    <button
                      key={preset.id}
                      onClick={() => onApplyPreset(preset.id)}
                      title={preset.name}
                      aria-label={preset.name}
                      className={`preserve-dark h-14 rounded-xl border transition-all flex items-center justify-center px-2 overflow-hidden ${
                        active
                          ? "bg-[#1C1F27] border-amber-400 ring-1 ring-amber-400/40"
                          : "bg-[#0B0C10] border-white/[0.08] hover:border-white/25 hover:bg-[#101218]"
                      }`}
                    >
                      <span
                        className="text-[13px] leading-none truncate"
                        style={{
                          fontFamily: `"${preset.style.fontFamily || "DM Sans"}", sans-serif`,
                          fontWeight: preset.style.fontWeight || 700,
                          color: preset.style.textColor || "#fff",
                          textTransform:
                            preset.style.textCase === "uppercase" ? "uppercase" : "none",
                          letterSpacing: `${(preset.style.letterSpacing || 0) * 0.4}px`,
                          backgroundColor:
                            bgOpacity > 0.05 ? `rgba(${r},${g},${b},${bgOpacity})` : "transparent",
                          borderRadius: `${Math.min(10, preset.style.bgRadius || 8)}px`,
                          padding: bgOpacity > 0.05 ? "5px 9px" : "2px 4px",
                          WebkitTextStroke:
                            !isWordBg && (preset.style.outlineWidth || 0) > 0
                              ? `${Math.min(1.4, (preset.style.outlineWidth || 0) * 0.25).toFixed(1)}px ${
                                  preset.style.outlineColor || "#000"
                                }`
                              : undefined,
                          paintOrder: "stroke fill",
                          textShadow:
                            preset.animation === "glow"
                              ? `0 0 12px ${preset.style.highlightColor || "#F59E0B"}AA`
                              : preset.style.shadowEnabled
                              ? "0 2px 6px rgba(0,0,0,0.8)"
                              : undefined,
                        }}
                      >
                        {isWordBg && words.length > 1 ? (
                          <span className="inline-flex items-center gap-1">
                            <span
                              style={{
                                backgroundColor: preset.style.highlightColor || "#F59E0B",
                                color: getContrastTextColor(
                                  preset.style.highlightColor || "#F59E0B"
                                ),
                                borderRadius: "6px",
                                padding: "3px 6px",
                                textShadow: "none",
                              }}
                            >
                              {words[0]}
                            </span>
                            <span>{words.slice(1).join(" ")}</span>
                          </span>
                        ) : highlightFirst && words.length > 1 ? (
                          <>
                            <span style={{ color: preset.style.highlightColor || "#F59E0B" }}>
                              {words[0]}
                            </span>{" "}
                            {words.slice(1).join(" ")}
                          </>
                        ) : (
                          preset.previewText
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.06] space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-300">Tipografia e formatação</h3>
                <span className="text-[11px] text-zinc-500 font-mono-tabular">
                  {FONT_OPTIONS.length} fontes
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <FontPicker
                  value={project.style.fontFamily}
                  options={FONT_OPTIONS}
                  onChange={(fontFamily) => onUpdateStyle({ fontFamily })}
                  onPreviewFont={onPreviewFont}
                  ariaLabel="Fonte da legenda"
                  className="col-span-2"
                />
                <select
                  value={project.style.fontWeight}
                  onChange={(e) =>
                    onUpdateStyle({
                      fontWeight: Number(e.target.value) as CaptionStyle["fontWeight"],
                    })
                  }
                  className="bg-[#0D0E11] border border-white/[0.08] rounded-md px-2 py-1.5 text-xs text-zinc-100 focus:outline-none"
                  aria-label="Peso da fonte"
                >
                  <option value={400}>Normal</option>
                  <option value={600}>Semi</option>
                  <option value={700}>Negrito</option>
                  <option value={800}>Extra</option>
                </select>
              </div>
              <div className="px-3 py-2 rounded-md bg-[#0D0E11] border border-white/[0.06] text-center truncate">
                <span
                  className="text-base text-zinc-100"
                  style={{
                    fontFamily: `"${previewFontFamily || project.style.fontFamily}", "DM Sans", sans-serif`,
                    fontWeight: project.style.fontWeight,
                  }}
                >
                  Prévia — {previewFontFamily || project.style.fontFamily}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-400">Tamanho</span>
                  <span className="font-mono-tabular text-zinc-200">{project.style.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min={22}
                  max={82}
                  value={project.style.fontSize}
                  onChange={(e) => onUpdateStyle({ fontSize: Number(e.target.value) })}
                  className="studio-range w-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-400">Posição vertical</span>
                  <span className="font-mono-tabular text-zinc-200">{project.style.positionY}%</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={92}
                  value={project.style.positionY}
                  onChange={(e) => onUpdateStyle({ positionY: Number(e.target.value) })}
                  className="studio-range w-full"
                />
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  {[
                    { label: "Topo", val: 16 },
                    { label: "Centro", val: 50 },
                    { label: "Inferior", val: 84 },
                  ].map((pos) => (
                    <button
                      key={pos.label}
                      onClick={() => onUpdateStyle({ positionY: pos.val })}
                      className="py-1 rounded text-[11px] bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300 transition-colors"
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">Alinhamento</span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-[#0D0E11] rounded border border-white/[0.06]">
                    {(["left", "center", "right"] as TextAlignOption[]).map((al) => (
                      <button
                        key={al}
                        onClick={() => onUpdateStyle({ align: al })}
                        className={`py-1 text-[11px] rounded ${
                          project.style.align === al
                            ? "bg-white/[0.12] text-zinc-100"
                            : "text-zinc-500 hover:text-zinc-200"
                        }`}
                      >
                        {al === "left" ? "Esq" : al === "center" ? "Cen" : "Dir"}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">Caixa</span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-[#0D0E11] rounded border border-white/[0.06]">
                    {(["normal", "uppercase", "lowercase"] as TextCaseOption[]).map((tc) => (
                      <button
                        key={tc}
                        onClick={() => onUpdateStyle({ textCase: tc })}
                        className={`py-1 text-[11px] rounded ${
                          project.style.textCase === tc
                            ? "bg-white/[0.12] text-zinc-100"
                            : "text-zinc-500 hover:text-zinc-200"
                        }`}
                      >
                        {tc === "normal" ? "Aa" : tc === "uppercase" ? "AA" : "aa"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.06] space-y-3">
              <h3 className="text-xs font-semibold text-zinc-300">Cores e acabamento</h3>

              {/* Quick Rounded Color Palettes */}
              <div className="flex items-center gap-2 flex-wrap">
                {COLOR_PALETTES.map((pal) => (
                  <button
                    key={pal.id}
                    onClick={() =>
                      onUpdateStyle({
                        textColor: pal.textColor,
                        highlightColor: pal.highlightColor,
                        bgColor: pal.bgColor,
                      })
                    }
                    title={`Paleta ${pal.label}`}
                    aria-label={`Aplicar paleta ${pal.label}`}
                    className="w-8 h-8 rounded-full border border-white/20 hover:scale-105 transition-transform flex overflow-hidden p-0.5 bg-[#0D0E11]"
                  >
                    <span className="flex-1 h-full rounded-l-full" style={{ backgroundColor: pal.textColor }} />
                    <span className="flex-1 h-full rounded-r-full" style={{ backgroundColor: pal.highlightColor }} />
                  </button>
                ))}
              </div>

              <div className="p-3 rounded-2xl bg-[#0F1115] border border-white/[0.07] grid grid-cols-3 gap-2.5">
                <label className="flex flex-col gap-1.5 text-[11px] text-zinc-400">
                  Texto
                  <input
                    type="color"
                    value={project.style.textColor}
                    onChange={(e) => onUpdateStyle({ textColor: e.target.value })}
                    className="studio-color w-full h-10"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-[11px] text-zinc-400">
                  Destaque
                  <input
                    type="color"
                    value={project.style.highlightColor}
                    onChange={(e) => onUpdateStyle({ highlightColor: e.target.value })}
                    className="studio-color w-full h-10"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-[11px] text-zinc-400">
                  Fundo
                  <input
                    type="color"
                    value={project.style.bgColor}
                    onChange={(e) => onUpdateStyle({ bgColor: e.target.value })}
                    className="studio-color w-full h-10"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-400">Opacidade do fundo</span>
                  <span className="font-mono-tabular text-zinc-200">
                    {Math.round(project.style.bgOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(project.style.bgOpacity * 100)}
                  onChange={(e) => onUpdateStyle({ bgOpacity: Number(e.target.value) / 100 })}
                  className="studio-range w-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-400">Contorno</span>
                  <span className="font-mono-tabular text-zinc-200">
                    {project.style.outlineWidth}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={0.5}
                  value={project.style.outlineWidth}
                  onChange={(e) => onUpdateStyle({ outlineWidth: Number(e.target.value) })}
                  className="studio-range w-full"
                />
              </div>

              <label className="flex items-center justify-between text-xs text-zinc-300 pt-1">
                <span>Sombra suave</span>
                <input
                  type="checkbox"
                  checked={project.style.shadowEnabled}
                  onChange={(e) => onUpdateStyle({ shadowEnabled: e.target.checked })}
                  className="accent-amber-500 w-4 h-4 rounded"
                />
              </label>
            </div>
          </div>
        )}

        {/* TAB 3: CAPA */}
        {activeTab === "cover" && (
          <div className="p-4 space-y-4">
            <div className="space-y-2.5">
              <div>
                <h3 className="text-xs font-semibold text-zinc-200">Capa de abertura</h3>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Escolha se o vídeo começa direto ou com uma capa animada
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
                <button
                  onClick={() => onUpdateCover({ enabled: true })}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    project.cover.enabled
                      ? "bg-[#22252E] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Usar capa
                </button>
                <button
                  onClick={() => onUpdateCover({ enabled: false })}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    !project.cover.enabled
                      ? "bg-[#22252E] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Sem capa
                </button>
              </div>
            </div>

            {/* AI Auto Cover Analysis + Frame Capture */}
            <div className="space-y-2">
              <button
                onClick={onAnalyzeCoverWithAi}
                disabled={isAnalyzingCover || isCapturingCover}
                className="w-full py-2.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-amber-500/40 text-zinc-950 font-semibold text-xs transition-colors flex items-center justify-center gap-2"
              >
                {isAnalyzingCover ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Analisando vídeo e gerando capa...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Ajustar capa com IA (imagem + texto)
                  </>
                )}
              </button>

              <button
                onClick={onCaptureCoverFromVideo}
                disabled={isCapturingCover || isAnalyzingCover}
                className="w-full py-2 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-zinc-100 font-medium text-xs transition-colors flex items-center justify-center gap-2"
              >
                {isCapturingCover ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Capturando quadro...
                  </>
                ) : (
                  <>
                    <Camera className="w-3.5 h-3.5" />
                    Capturar quadro atual
                  </>
                )}
              </button>

              {aiCoverReason ? (
                <p className="text-[11px] text-amber-300/90 bg-amber-500/[0.08] border border-amber-400/20 rounded-lg px-2.5 py-2 leading-snug">
                  {aiCoverReason}
                </p>
              ) : (
                <p className="text-[11px] text-zinc-500 leading-snug">
                  A IA analisa os quadros e o contexto do vídeo para escolher a melhor cena, texto e cores da capa.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-400">Tempo da capa (segundos)</span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={0.5}
                    max={15}
                    step={0.5}
                    value={project.cover.duration}
                    onChange={(e) => {
                      const val = Math.max(0.5, Math.min(15, Number(e.target.value) || 0.5));
                      onUpdateCover({ duration: val });
                    }}
                    className="w-16 bg-[#0D0E11] border border-white/[0.08] rounded px-1.5 py-0.5 text-right font-mono-tabular text-xs text-zinc-100 focus:outline-none focus:border-amber-400/60"
                    aria-label="Tempo da capa em segundos"
                  />
                  <span className="text-zinc-500">s</span>
                </div>
              </div>
              <input
                type="range"
                min={0.5}
                max={15}
                step={0.5}
                value={project.cover.duration}
                onChange={(e) => onUpdateCover({ duration: Number(e.target.value) })}
                className="studio-range w-full"
              />
              <div className="grid grid-cols-6 gap-1 pt-0.5">
                {[1, 2, 3, 5, 8, 10].map((sec) => (
                  <button
                    key={sec}
                    onClick={() => onUpdateCover({ duration: sec })}
                    className={`py-1 rounded text-[11px] font-mono-tabular transition-colors border ${
                      Math.abs(project.cover.duration - sec) < 0.05
                        ? "bg-amber-500/20 border-amber-400/60 text-amber-200"
                        : "bg-white/[0.04] border-transparent text-zinc-300 hover:bg-white/[0.09]"
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {/* Imagem / Cor / Textura de Fundo */}
            <div className="space-y-3 pt-3 border-t border-white/[0.06]">
              <span className="text-xs font-medium text-zinc-300">Imagem ou fundo</span>

              <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
                {(
                  [
                    { id: "image", label: "Imagem" },
                    { id: "color", label: "Cores" },
                    { id: "texture", label: "Textura" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setCoverBgSection(m.id);
                      if (m.id === "image") onUpdateCover({ bgMode: "image" });
                      if (m.id === "color" && project.cover.bgMode === "image") {
                        onUpdateCover({ bgMode: "gradient" });
                      }
                    }}
                    className={`py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                      coverBgSection === m.id
                        ? "bg-[#22252E] text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {coverBgSection === "image" && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-zinc-400">Presets ou arquivo</span>
                    <button
                      onClick={() => coverInputRef.current?.click()}
                      className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      Enviar imagem
                    </button>
                    <input
                      ref={coverInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          onUpdateCover({ bgMode: "image" });
                          onUploadCoverImage(f);
                        }
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {COVER_BACKDROPS.map((bg) => (
                      <button
                        key={bg.id}
                        onClick={() =>
                          onUpdateCover({
                            bgMode: bg.imageUrl ? "image" : "gradient",
                            imageUrl: bg.imageUrl,
                            backdropColor: bg.backdropColor,
                            accentGradient: bg.accentGradient,
                          })
                        }
                        className="h-11 rounded-lg border border-white/10 hover:border-amber-400 overflow-hidden relative"
                        title={bg.label}
                        style={{ background: bg.accentGradient }}
                      >
                        {bg.imageUrl && (
                          <img
                            src={bg.imageUrl}
                            alt={bg.label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {coverBgSection === "color" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
                    {(
                      [
                        { id: "color", label: "Cor sólida" },
                        { id: "gradient", label: "Degradê" },
                      ] as Array<{ id: CoverBgMode; label: string }>
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        onClick={() => onUpdateCover({ bgMode: mode.id })}
                        className={`py-1 text-[11px] font-medium rounded-md transition-colors ${
                          project.cover.bgMode === mode.id
                            ? "bg-[#22252E] text-zinc-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <div className="p-3 rounded-2xl bg-[#0F1115] border border-white/[0.07] grid grid-cols-2 gap-2.5">
                    <label className="flex flex-col gap-1.5 text-[11px] text-zinc-400">
                      Cor principal
                      <input
                        type="color"
                        value={project.cover.backdropColor}
                        onChange={(e) =>
                          onUpdateCover({
                            backdropColor: e.target.value,
                            bgMode:
                              project.cover.bgMode === "image" ? "color" : project.cover.bgMode,
                          })
                        }
                        className="studio-color w-full h-10"
                      />
                    </label>
                    <label
                      className={`flex flex-col gap-1.5 text-[11px] text-zinc-400 ${
                        project.cover.bgMode === "color" ? "opacity-40" : ""
                      }`}
                    >
                      Segunda cor
                      <input
                        type="color"
                        value={project.cover.backdropColor2 || "#1D202A"}
                        disabled={project.cover.bgMode === "color"}
                        onChange={(e) =>
                          onUpdateCover({ backdropColor2: e.target.value, bgMode: "gradient" })
                        }
                        className="studio-color w-full h-10"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {COVER_COLOR_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        onClick={() =>
                          onUpdateCover({
                            bgMode: "gradient",
                            backdropColor: p.c1,
                            backdropColor2: p.c2,
                          })
                        }
                        title={p.label}
                        className="h-9 rounded-xl border border-white/15 hover:border-amber-400 transition-colors"
                        style={{
                          background: `linear-gradient(135deg, ${p.c1} 0%, ${p.c2} 100%)`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {coverBgSection === "texture" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-1.5">
                    {COVER_TEXTURES.map((tx) => {
                      const isActive = (project.cover.texture || "none") === tx.id;
                      return (
                        <button
                          key={tx.id}
                          onClick={() =>
                            onUpdateCover({ texture: tx.id as CoverTexture })
                          }
                          title={tx.label}
                          className={`relative h-12 rounded-xl overflow-hidden border transition-colors flex items-end justify-center pb-1 ${
                            isActive
                              ? "border-amber-400 ring-1 ring-amber-400/40"
                              : "border-white/10 hover:border-white/30"
                          }`}
                          style={{
                            background:
                              project.cover.bgMode === "color"
                                ? project.cover.backdropColor
                                : `linear-gradient(135deg, ${project.cover.backdropColor} 0%, ${
                                    project.cover.backdropColor2 || "#1D202A"
                                  } 100%)`,
                          }}
                        >
                          {tx.id !== "none" && (
                            <div
                              className="absolute inset-0 pointer-events-none"
                              style={getCoverTextureStyle(tx.id, 0.7)}
                            />
                          )}
                          <span className="relative z-10 text-[10px] font-medium text-zinc-100 drop-shadow">
                            {tx.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {project.cover.texture !== "none" && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-zinc-400">Intensidade</span>
                        <span className="font-mono-tabular text-zinc-200">
                          {Math.round((project.cover.textureIntensity ?? 0.45) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={Math.round((project.cover.textureIntensity ?? 0.45) * 100)}
                        onChange={(e) =>
                          onUpdateCover({ textureIntensity: Number(e.target.value) / 100 })
                        }
                        className="studio-range w-full"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Independent Text Style Editor for Kicker, Title, and Subtitle */}
            <div className="space-y-3 pt-3 border-t border-white/[0.06]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-300">Textos da capa</span>
                <button
                  onClick={() => onRunAiEnhance("cover_suggestions")}
                  disabled={isEnhancing || project.cues.length === 0}
                  className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1 disabled:opacity-40"
                >
                  <Sparkles className="w-3 h-3" />
                  {isEnhancing ? "Criando..." : "Sugerir com IA"}
                </button>
              </div>

              {aiSuggestions.length > 0 && (
                <div className="space-y-1.5">
                  {aiSuggestions.map((sug, idx) => (
                    <button
                      key={idx}
                      onClick={() =>
                        onUpdateCover({
                          kicker: sug.kicker,
                          title: sug.title,
                          subtitle: sug.subtitle,
                        })
                      }
                      className="w-full text-left p-2 rounded-lg bg-[#0F1115] border border-white/[0.08] hover:border-amber-400/60 transition-colors"
                    >
                      <p className="text-[10px] text-amber-400 font-semibold uppercase">
                        {sug.kicker}
                      </p>
                      <p className="text-xs text-zinc-100 font-medium">{sug.title}</p>
                    </button>
                  ))}
                </div>
              )}

              {/* Selector for the 3 independent cover text fields */}
              <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
                {(
                  [
                    { id: "kicker", label: "Chamada" },
                    { id: "title", label: "Título" },
                    { id: "subtitle", label: "Subtítulo" },
                  ] as const
                ).map((field) => (
                  <button
                    key={field.id}
                    onClick={() => setActiveCoverField(field.id)}
                    className={`py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                      activeCoverField === field.id
                        ? "bg-[#22252E] text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {field.label}
                  </button>
                ))}
              </div>

              {(() => {
                const styleKey =
                  activeCoverField === "kicker"
                    ? "kickerStyle"
                    : activeCoverField === "title"
                    ? "titleStyle"
                    : "subtitleStyle";
                const currentStyle: CoverTextStyle = project.cover[styleKey];
                const updateFieldStyle = (patch: Partial<CoverTextStyle>) => {
                  onUpdateCover({
                    [styleKey]: { ...currentStyle, ...patch },
                  });
                };
                const minSize = activeCoverField === "title" ? 28 : 12;
                const maxSize = activeCoverField === "title" ? 96 : 44;

                return (
                  <div className="p-3 rounded-2xl bg-[#0F1115] border border-white/[0.07] space-y-2.5">
                    {activeCoverField === "kicker" && (
                      <input
                        type="text"
                        value={project.cover.kicker}
                        onChange={(e) => onUpdateCover({ kicker: e.target.value })}
                        placeholder="Ex: Episódio 01"
                        className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/60"
                      />
                    )}
                    {activeCoverField === "title" && (
                      <textarea
                        rows={2}
                        value={project.cover.title}
                        onChange={(e) => onUpdateCover({ title: e.target.value })}
                        placeholder="Título principal da capa"
                        className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-sm font-medium text-zinc-100 resize-none focus:outline-none focus:border-amber-400/60"
                      />
                    )}
                    {activeCoverField === "subtitle" && (
                      <input
                        type="text"
                        value={project.cover.subtitle}
                        onChange={(e) => onUpdateCover({ subtitle: e.target.value })}
                        placeholder="Subtítulo opcional"
                        className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-400/60"
                      />
                    )}

                    {/* Independent Font + Weight */}
                    <div className="grid grid-cols-3 gap-2">
                      <FontPicker
                        value={currentStyle.fontFamily}
                        options={FONT_OPTIONS}
                        onChange={(fontFamily) => updateFieldStyle({ fontFamily })}
                        onPreviewFont={(fontFamily) =>
                          onPreviewCoverFont(
                            fontFamily ? { field: activeCoverField, fontFamily } : null
                          )
                        }
                        ariaLabel="Fonte do campo da capa"
                        className="col-span-2"
                      />
                      <select
                        value={currentStyle.fontWeight}
                        onChange={(e) =>
                          updateFieldStyle({
                            fontWeight: Number(e.target.value) as CoverTextStyle["fontWeight"],
                          })
                        }
                        className="bg-[#0D0E11] border border-white/[0.08] rounded-md px-1.5 py-1.5 text-xs text-zinc-100 focus:outline-none"
                        aria-label="Peso da fonte"
                      >
                        <option value={400}>Normal</option>
                        <option value={600}>Semi</option>
                        <option value={700}>Negrito</option>
                        <option value={800}>Extra</option>
                      </select>
                    </div>

                    {/* Independent Size */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-zinc-400">Tamanho</span>
                        <span className="font-mono-tabular text-zinc-200">
                          {currentStyle.fontSize}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={minSize}
                        max={maxSize}
                        value={currentStyle.fontSize}
                        onChange={(e) => updateFieldStyle({ fontSize: Number(e.target.value) })}
                        className="studio-range w-full"
                      />
                    </div>

                    {/* Independent Color + Case */}
                    <div className="grid grid-cols-2 gap-2.5 items-end">
                      <label className="flex flex-col gap-1 text-[11px] text-zinc-400">
                        Cor do texto
                        <input
                          type="color"
                          value={currentStyle.color}
                          onChange={(e) => updateFieldStyle({ color: e.target.value })}
                          className="studio-color w-full h-9"
                        />
                      </label>
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">Caixa</span>
                        <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
                          {(["normal", "uppercase", "lowercase"] as TextCaseOption[]).map((tc) => (
                            <button
                              key={tc}
                              onClick={() => updateFieldStyle({ textCase: tc })}
                              className={`py-1.5 text-[11px] rounded ${
                                currentStyle.textCase === tc
                                  ? "bg-white/[0.12] text-zinc-100"
                                  : "text-zinc-500 hover:text-zinc-200"
                              }`}
                            >
                              {tc === "normal" ? "Aa" : tc === "uppercase" ? "AA" : "aa"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">Alinhamento</span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-[#0D0E11] rounded border border-white/[0.06]">
                    {(["left", "center", "right"] as TextAlignOption[]).map((al) => (
                      <button
                        key={al}
                        onClick={() => onUpdateCover({ align: al })}
                        className={`py-1 text-[11px] rounded ${
                          project.cover.align === al
                            ? "bg-white/[0.12] text-zinc-100"
                            : "text-zinc-500 hover:text-zinc-200"
                        }`}
                      >
                        {al === "left" ? "Esq" : al === "center" ? "Cen" : "Dir"}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="block text-[11px] text-zinc-400 mb-1">Transição</span>
                  <select
                    value={project.cover.transition}
                    onChange={(e) =>
                      onUpdateCover({ transition: e.target.value as CoverTransition })
                    }
                    className="w-full bg-[#0D0E11] border border-white/[0.08] rounded px-2 py-1 text-xs text-zinc-200 focus:outline-none"
                  >
                    {COVER_TRANSITION_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id} className="bg-[#14161B]">
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-400">Escurecer fundo</span>
                  <span className="font-mono-tabular text-zinc-200">
                    {Math.round(project.cover.scrimOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={85}
                  value={Math.round(project.cover.scrimOpacity * 100)}
                  onChange={(e) => onUpdateCover({ scrimOpacity: Number(e.target.value) / 100 })}
                  className="studio-range w-full"
                />
              </div>

              <button
                onClick={onExportCoverPng}
                className="w-full py-2 px-3 rounded-md bg-white/[0.07] hover:bg-white/[0.12] text-zinc-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar capa em PNG
              </button>
            </div>
          </div>
        )}

        {/* TAB 4: MÍDIA / IMPORTAÇÃO */}
        {activeTab === "media" && (
          <div className="p-4 space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingOver(true);
              }}
              onDragLeave={() => setIsDraggingOver(false)}
              onDrop={handleDropFiles}
              className={`p-5 rounded-lg border border-dashed text-center transition-colors ${
                isDraggingOver
                  ? "border-amber-400 bg-amber-500/10"
                  : "border-white/15 bg-[#0F1115]"
              }`}
            >
              <Upload className="w-5 h-5 text-zinc-400 mx-auto mb-2" />
              <p className="text-xs font-medium text-zinc-200">
                Arraste vídeo, áudio ou legenda
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">
                MP4, WebM, MOV, MKV, MP3, WAV, M4A, SRT, VTT, ASS, SBV, TXT, JSON
              </p>

              <div className="grid grid-cols-2 gap-2 mt-4">
                <button
                  onClick={() => mediaInputRef.current?.click()}
                  className="py-2 px-2.5 rounded-md bg-zinc-100 text-zinc-950 hover:bg-amber-400 text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                >
                  <FileVideo className="w-3.5 h-3.5" />
                  Vídeo / Áudio
                </button>
                <button
                  onClick={() => subtitleInputRef.current?.click()}
                  className="py-2 px-2.5 rounded-md bg-white/[0.08] text-zinc-100 hover:bg-white/[0.14] text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Legenda / JSON
                </button>
              </div>

              <input
                ref={mediaInputRef}
                type="file"
                accept="video/*,audio/*,.mp4,.webm,.mov,.mkv,.mp3,.wav,.m4a,.ogg"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadMediaFile(f);
                  e.target.value = "";
                }}
              />
              <input
                ref={subtitleInputRef}
                type="file"
                accept=".srt,.vtt,.ass,.ssa,.sbv,.txt,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadSubtitleFile(f);
                  e.target.value = "";
                }}
              />
            </div>

            <div className="pt-3 border-t border-white/[0.06] space-y-2">
              <span className="text-xs font-semibold text-zinc-300">Mídia ativa no projeto</span>
              <div className="p-3 rounded-lg bg-[#0F1115] border border-white/[0.07] flex items-start gap-2.5">
                {project.media.kind === "audio" ? (
                  <FileAudio className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <FileVideo className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-zinc-100 truncate">
                    {project.media.name}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-0.5 font-mono-tabular">
                    {formatTimeShort(project.media.duration)} · {project.cues.length} legendas ·{" "}
                    {project.clips.filter((c) => !c.deleted).length} clipes
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.06] space-y-1.5 text-[11px] text-zinc-400 leading-relaxed">
              <p className="text-zinc-300 font-medium">Formatos compatíveis</p>
              <p>Vídeo: MP4, WebM, MOV, MKV</p>
              <p>Áudio: MP3, WAV, M4A, OGG</p>
              <p>Legendas: SRT, VTT, ASS/SSA, SBV, TXT, JSON</p>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
