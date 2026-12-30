import { useRef, useState } from "react";
import { X, Download, Film, Image as ImageIcon, FileText, Loader2 } from "lucide-react";
import type { ProjectState, SubtitleExportFormat } from "../types";
import {
  downloadBlob,
  downloadTextFile,
  exportASS,
  exportJSONProject,
  exportSBV,
  exportSRT,
  exportTXT,
  exportVTT,
} from "../utils/formats";
import { exportBurnedWebM, exportCoverPng, getDimensions } from "../utils/canvasRenderer";

interface ExportModalProps {
  open: boolean;
  project: ProjectState;
  onClose: () => void;
  onNotify: (type: "success" | "error" | "info", text: string) => void;
}

const SUBTITLE_FORMATS: Array<{ id: SubtitleExportFormat; label: string; ext: string; note: string }> = [
  { id: "srt", label: "SRT (SubRip)", ext: ".srt", note: "Universal para YouTube, Reels e editores" },
  { id: "vtt", label: "WebVTT", ext: ".vtt", note: "Players web e plataformas de cursos" },
  { id: "ass", label: "ASS (Estilizado)", ext: ".ass", note: "Preserva fontes, cores, sombra e alinhamento" },
  { id: "sbv", label: "SBV (YouTube)", ext: ".sbv", note: "Formato nativo do YouTube Studio" },
  { id: "txt", label: "TXT (Roteiro)", ext: ".txt", note: "Apenas texto limpo para revisão" },
  { id: "txt-time", label: "TXT (Com tempo)", ext: ".txt", note: "Texto com marcações de tempo" },
  { id: "json", label: "Projeto JSON", ext: ".json", note: "Backup completo para reimportar depois" },
];

export function ExportModal({ open, project, onClose, onNotify }: ExportModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<SubtitleExportFormat>("srt");
  const [includeCoverOffset, setIncludeCoverOffset] = useState(true);
  const [videoScale, setVideoScale] = useState<number>(1);
  const [videoFps, setVideoFps] = useState<number>(30);
  const [videoFormat, setVideoFormat] = useState<"auto" | "mp4" | "webm">("auto");
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoStatus, setVideoStatus] = useState("Preparando exportação...");
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const slug =
    project.title
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "capstudio";

  const handleExportSubtitle = () => {
    const offset =
      includeCoverOffset && project.cover.enabled && selectedFormat !== "json"
        ? project.cover.duration
        : 0;
    const { width, height } = getDimensions(project.aspectRatio, 1);

    try {
      switch (selectedFormat) {
        case "srt":
          downloadTextFile(`${slug}.srt`, exportSRT(project.cues, offset));
          break;
        case "vtt":
          downloadTextFile(`${slug}.vtt`, exportVTT(project.cues, offset), "text/vtt;charset=utf-8");
          break;
        case "ass":
          downloadTextFile(`${slug}.ass`, exportASS(project.cues, project.style, project.title, width, height, offset));
          break;
        case "sbv":
          downloadTextFile(`${slug}.sbv`, exportSBV(project.cues, offset));
          break;
        case "txt":
          downloadTextFile(`${slug}.txt`, exportTXT(project.cues, false, offset));
          break;
        case "txt-time":
          downloadTextFile(`${slug}-tempos.txt`, exportTXT(project.cues, true, offset));
          break;
        case "json":
          downloadTextFile(
            `${slug}.json`,
            exportJSONProject(project),
            "application/json;charset=utf-8"
          );
          break;
      }
      onNotify("success", `Arquivo ${selectedFormat.toUpperCase()} exportado com sucesso.`);
    } catch {
      onNotify("error", "Falha ao exportar arquivo de legenda.");
    }
  };

  const handleExportCover = async () => {
    try {
      const blob = await exportCoverPng(project.cover, project.aspectRatio);
      downloadBlob(`${slug}-capa.png`, blob);
      onNotify("success", "Capa PNG exportada em alta resolução.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Erro ao gerar imagem de capa."
      );
    }
  };

  const handleExportVideo = async () => {
    setIsExportingVideo(true);
    setVideoProgress(0);
    setVideoStatus("Preparando exportação...");
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { blob, ext, hasAudio } = await exportBurnedWebM(project, {
        scale: videoScale,
        fps: videoFps,
        format: videoFormat,
        onProgress: setVideoProgress,
        onStatus: setVideoStatus,
        signal: controller.signal,
      });
      downloadBlob(`${slug}.${ext}`, blob);
      const audioNote = hasAudio ? "com áudio" : project.media.kind === "demo" ? "modo demonstração" : "sem faixa de áudio";
      onNotify("success", `Vídeo legendado exportado em ${ext.toUpperCase()} (${audioNote}).`);
    } catch (err) {
      if ((err as Error)?.message !== "Exportação cancelada.") {
        onNotify(
          "error",
          err instanceof Error ? err.message : "Erro ao renderizar vídeo."
        );
      }
    } finally {
      setIsExportingVideo(false);
      abortRef.current = null;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!isExportingVideo) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl bg-[#14161B] border border-white/[0.1] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/[0.07] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Exportar projeto</h2>
            <p className="text-xs text-zinc-400 mt-0.5 font-mono-tabular">
              {project.aspectRatio} · {project.cues.length} legendas ·{" "}
              {project.cover.enabled ? "com capa" : "sem capa"}
            </p>
          </div>
          <button
            onClick={() => {
              if (isExportingVideo) abortRef.current?.abort();
              onClose();
            }}
            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]"
            aria-label="Fechar janela de exportação"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-5 sm:space-y-6 max-h-[82vh] overflow-y-auto">
          {/* 1. Subtitle Formats */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                Arquivos de legenda e projeto
              </h3>
              {project.cover.enabled && selectedFormat !== "json" && (
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCoverOffset}
                    onChange={(e) => setIncludeCoverOffset(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Somar tempo da capa (+{project.cover.duration.toFixed(1)}s)
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SUBTITLE_FORMATS.map((fmt) => {
                const active = selectedFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    onClick={() => setSelectedFormat(fmt.id)}
                    className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                      active
                        ? "bg-[#22252E] border-amber-400/70"
                        : "bg-[#0F1115] border-white/[0.07] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-100">{fmt.label}</span>
                      <span className="font-mono-tabular text-[11px] text-zinc-500">{fmt.ext}</span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{fmt.note}</p>
                  </button>
                );
              })}
            </div>

            <button
              onClick={handleExportSubtitle}
              className="w-full py-2.5 px-4 rounded-lg bg-zinc-100 hover:bg-amber-400 text-zinc-950 font-semibold text-xs transition-colors flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Baixar {selectedFormat.toUpperCase()}
            </button>
          </section>

          {/* 2. Burned-in Video Export (MP4 / WebM) */}
          <section className="pt-5 border-t border-white/[0.07] space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-amber-400" />
                Vídeo legendado (MP4 / WebM)
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Renderização quadro a quadro em alta definição com áudio sincronizado, cortes, transições e legendas
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400 block">Resolução</span>
                <select
                  value={videoScale}
                  onChange={(e) => setVideoScale(Number(e.target.value))}
                  disabled={isExportingVideo}
                  className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none"
                  aria-label="Resolução de exportação"
                >
                  <option value={0.75}>
                    Compacto ({getDimensions(project.aspectRatio, 0.75).width}×
                    {getDimensions(project.aspectRatio, 0.75).height})
                  </option>
                  <option value={1}>
                    Padrão ({getDimensions(project.aspectRatio, 1).width}×
                    {getDimensions(project.aspectRatio, 1).height})
                  </option>
                  <option value={1.5}>
                    Alta ({getDimensions(project.aspectRatio, 1.5).width}×
                    {getDimensions(project.aspectRatio, 1.5).height})
                  </option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400 block">Taxa de quadros</span>
                <select
                  value={videoFps}
                  onChange={(e) => setVideoFps(Number(e.target.value))}
                  disabled={isExportingVideo}
                  className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none"
                  aria-label="Taxa de quadros"
                >
                  <option value={24}>24 fps (Cinema)</option>
                  <option value={30}>30 fps (Padrão)</option>
                  <option value={60}>60 fps (Fluido)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400 block">Formato</span>
                <select
                  value={videoFormat}
                  onChange={(e) => setVideoFormat(e.target.value as "auto" | "mp4" | "webm")}
                  disabled={isExportingVideo}
                  className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none"
                  aria-label="Formato de exportação"
                >
                  <option value="auto">MP4 (Recomendado)</option>
                  <option value="webm">WebM (VP9 / Opus)</option>
                </select>
              </label>
            </div>

            {isExportingVideo && (
              <div className="space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all duration-150"
                    style={{ width: `${videoProgress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono-tabular">
                  <span className="truncate pr-2">{videoStatus}</span>
                  <span>{videoProgress}%</span>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                onClick={handleExportVideo}
                disabled={isExportingVideo}
                className="flex-1 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-amber-500/40 text-zinc-950 font-semibold text-xs transition-colors flex items-center justify-center gap-2"
              >
                {isExportingVideo ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Renderizando...
                  </>
                ) : (
                  <>
                    <Film className="w-4 h-4" />
                    Exportar vídeo legendado
                  </>
                )}
              </button>
              {isExportingVideo && (
                <button
                  onClick={() => abortRef.current?.abort()}
                  className="px-4 py-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-zinc-200 text-xs font-medium"
                >
                  Cancelar
                </button>
              )}
            </div>
          </section>

          {/* 3. Cover Image Export */}
          <section className="pt-5 border-t border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div>
              <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                Capa / Thumbnail (PNG)
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Exporta apenas a arte de abertura em alta definição
              </p>
            </div>
            <button
              onClick={handleExportCover}
              className="w-full sm:w-auto px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 text-xs font-medium whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar PNG
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
