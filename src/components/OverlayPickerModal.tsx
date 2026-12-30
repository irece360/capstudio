import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Link2, Loader2, Search, Sparkles, Upload, X } from "lucide-react";
import { apiUrl } from "../utils/api";

export interface OverlayDraftInput {
  name: string;
  url: string;
  source: "upload" | "giphy";
  kind: "image" | "gif";
  aspectRatio?: number;
}

interface GiphyResult {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
  width: number;
  height: number;
  isSticker: boolean;
}

interface OverlayPickerModalProps {
  open: boolean;
  onClose: () => void;
  onAddOverlay: (item: OverlayDraftInput) => void;
}

export function OverlayPickerModal({ open, onClose, onAddOverlay }: OverlayPickerModalProps) {
  const [tab, setTab] = useState<"upload" | "giphy">("upload");
  const [urlInput, setUrlInput] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [giphyQuery, setGiphyQuery] = useState("");
  const [giphyType, setGiphyType] = useState<"gifs" | "stickers">("gifs");
  const [giphyItems, setGiphyItems] = useState<GiphyResult[]>([]);
  const [giphyLoading, setGiphyLoading] = useState(false);
  const [giphyConfigured, setGiphyConfigured] = useState<boolean | null>(null);
  const [giphyError, setGiphyError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const searchGiphy = useCallback(async (q: string, type: "gifs" | "stickers") => {
    setGiphyLoading(true);
    setGiphyError(null);
    try {
      const params = new URLSearchParams({ type, limit: "24" });
      if (q.trim()) params.set("q", q.trim());
      const resp = await fetch(apiUrl(`/api/giphy/search?${params.toString()}`));
      const data = (await resp.json()) as {
        configured?: boolean;
        items?: GiphyResult[];
        error?: string;
      };
      setGiphyConfigured(Boolean(data.configured));
      if (data.error && !data.items?.length) {
        setGiphyError(data.error);
        setGiphyItems([]);
      } else {
        setGiphyItems(Array.isArray(data.items) ? data.items : []);
      }
    } catch {
      setGiphyError("Não foi possível conectar ao servidor para buscar no Giphy.");
      setGiphyItems([]);
    } finally {
      setGiphyLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || tab !== "giphy") return;
    if (giphyConfigured === null) {
      void searchGiphy(giphyQuery, giphyType);
    }
  }, [open, tab, giphyConfigured, giphyQuery, giphyType, searchGiphy]);

  if (!open) return null;

  const handleFile = (file: File) => {
    const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name);
    const isImage =
      file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name);
    if (!isImage) {
      setUrlError("Escolha um arquivo PNG, GIF, WebP, JPG ou SVG.");
      return;
    }
    setUrlError(null);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ar = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
      onAddOverlay({
        name: file.name.replace(/\.[^.]+$/, ""),
        url: objectUrl,
        source: "upload",
        kind: isGif ? "gif" : "image",
        aspectRatio: Number(ar.toFixed(3)),
      });
      onClose();
    };
    img.onerror = () => {
      onAddOverlay({
        name: file.name.replace(/\.[^.]+$/, ""),
        url: objectUrl,
        source: "upload",
        kind: isGif ? "gif" : "image",
        aspectRatio: 1,
      });
      onClose();
    };
    img.src = objectUrl;
  };

  const handleAddFromUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        setUrlError("Use um endereço válido começando com https:// ou http://.");
        return;
      }
      const isGif = /\.gif(\?|$)/i.test(trimmed);
      const isGiphy = /^(media\d*|i)\.giphy\.com$/i.test(parsed.hostname);
      const nameGuess =
        parsed.pathname.split("/").filter(Boolean).pop()?.replace(/\.[^.]+$/, "") || "Sobreposição";
      setUrlError(null);
      onAddOverlay({
        name: decodeURIComponent(nameGuess).slice(0, 40) || "Sobreposição",
        url: trimmed,
        source: isGiphy ? "giphy" : "upload",
        kind: isGif ? "gif" : "image",
        aspectRatio: 1,
      });
      setUrlInput("");
      onClose();
    } catch {
      setUrlError("Endereço inválido. Cole um link direto de PNG, GIF ou WebP.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-[#15181F] border border-white/[0.12] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ImagePlus className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Adicionar sobreposição</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 pt-3 pb-2 flex items-center gap-2 border-b border-white/[0.06]">
          <button
            onClick={() => setTab("upload")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              tab === "upload"
                ? "bg-violet-500/20 text-violet-200 border border-violet-400/50"
                : "text-zinc-400 hover:text-zinc-200 border border-transparent hover:bg-white/[0.05]"
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            PNG, GIF ou Imagem
          </button>
          <button
            onClick={() => setTab("giphy")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              tab === "giphy"
                ? "bg-violet-500/20 text-violet-200 border border-violet-400/50"
                : "text-zinc-400 hover:text-zinc-200 border border-transparent hover:bg-white/[0.05]"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Buscar no Giphy
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === "upload" ? (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.png,.gif,.webp,.jpg,.jpeg,.svg"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFile(f);
                }}
                className={`w-full h-44 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-colors ${
                  isDraggingFile
                    ? "border-violet-400 bg-violet-500/15 text-violet-100"
                    : "border-white/[0.14] hover:border-violet-400/70 bg-[#0E1015] text-zinc-300"
                }`}
              >
                <Upload className="w-7 h-7 text-violet-400" />
                <span className="text-sm font-medium">Clique ou arraste um arquivo aqui</span>
                <span className="text-xs text-zinc-500">
                  Suporta PNG transparente, GIF animado, WebP, JPG e SVG
                </span>
              </button>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  Ou cole um link direto de imagem / GIF
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (urlError) setUrlError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddFromUrl();
                    }}
                    placeholder="https://exemplo.com/adesivo.png"
                    className="flex-1 px-3 py-2 rounded-lg bg-[#0E1015] border border-white/[0.1] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-400"
                  />
                  <button
                    type="button"
                    onClick={handleAddFromUrl}
                    disabled={!urlInput.trim()}
                    className="px-3.5 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-40 text-xs font-semibold text-white transition-colors"
                  >
                    Adicionar
                  </button>
                </div>
                {urlError && <p className="text-[11px] text-rose-400">{urlError}</p>}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void searchGiphy(giphyQuery, giphyType);
                  }}
                  className="flex-1 min-w-[200px] flex items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={giphyQuery}
                      onChange={(e) => setGiphyQuery(e.target.value)}
                      placeholder="Buscar GIFs ou figurinhas (ex.: aplausos, fogo, seta)..."
                      className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#0E1015] border border-white/[0.1] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={giphyLoading}
                    className="px-3 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
                  >
                    Buscar
                  </button>
                </form>
                <div className="flex items-center rounded-lg bg-[#0E1015] border border-white/[0.08] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGiphyType("gifs");
                      void searchGiphy(giphyQuery, "gifs");
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      giphyType === "gifs"
                        ? "bg-violet-500/25 text-violet-200"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    GIFs
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGiphyType("stickers");
                      void searchGiphy(giphyQuery, "stickers");
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      giphyType === "stickers"
                        ? "bg-violet-500/25 text-violet-200"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Stickers
                  </button>
                </div>
              </div>

              {giphyLoading ? (
                <div className="h-52 flex flex-col items-center justify-center gap-2 text-zinc-400">
                  <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
                  <span className="text-xs">Buscando no Giphy...</span>
                </div>
              ) : giphyConfigured === false ? (
                <div className="p-5 rounded-xl bg-[#0E1015] border border-amber-500/30 text-center space-y-2.5">
                  <p className="text-xs font-medium text-amber-200">
                    Para ativar a busca no Giphy, configure <span className="font-mono">GIPHY_API_KEY</span> em Settings &gt; Secrets.
                  </p>
                  <p className="text-[11px] text-zinc-400 max-w-md mx-auto">
                    Enquanto isso, você pode enviar arquivos PNG, GIF ou WebP diretamente do seu computador ou colar um link direto.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("upload")}
                    className="px-3 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-400/40 text-xs font-medium transition-colors"
                  >
                    Enviar arquivo local
                  </button>
                </div>
              ) : giphyError ? (
                <div className="p-5 rounded-xl bg-[#0E1015] border border-rose-500/25 text-center text-xs text-rose-300">
                  {giphyError}
                </div>
              ) : giphyItems.length === 0 ? (
                <div className="h-44 flex items-center justify-center text-xs text-zinc-500">
                  Nenhum resultado encontrado. Tente outro termo.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {giphyItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const ar = item.height > 0 ? item.width / item.height : 1;
                        onAddOverlay({
                          name: item.title || "GIF",
                          url: item.url,
                          source: "giphy",
                          kind: "gif",
                          aspectRatio: Number(ar.toFixed(3)),
                        });
                        onClose();
                      }}
                      className="group relative aspect-square rounded-lg overflow-hidden bg-[#0E1015] border border-white/[0.08] hover:border-violet-400 transition-all"
                      title={item.title}
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.title}
                        loading="lazy"
                        className={`w-full h-full ${
                          item.isSticker ? "object-contain p-1" : "object-cover"
                        } group-hover:scale-105 transition-transform`}
                      />
                    </button>
                  ))}
                </div>
              )}

              <p className="text-[10px] text-zinc-500 text-right">Powered by GIPHY</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
