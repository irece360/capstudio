import { useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  Film,
  Image as ImageIcon,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import type {
  CoverBgMode,
  CoverTextStyle,
  CoverTexture,
  CoverTransition,
  OutroConfig,
  OutroMode,
  TextAlignOption,
  TextCaseOption,
} from "../types";
import {
  COVER_BACKDROPS,
  COVER_COLOR_PRESETS,
  COVER_TEXTURES,
  COVER_TRANSITION_OPTIONS,
  FONT_OPTIONS,
} from "../constants/presets";
import { getCoverTextureStyle } from "../utils/coverTextures";
import { FontPicker } from "./FontPicker";

interface OutroEditorProps {
  outro: OutroConfig;
  onUpdateOutro: (patch: Partial<OutroConfig>) => void;
  onUploadOutroVideo: (file: File) => void;
  onUploadOutroImage: (file: File) => void;
  onRemoveOutro: () => void;
  onExportOutroPng: () => void;
  onBack: () => void;
  onPreviewOutroFont: (
    preview: { field: "kicker" | "title" | "subtitle"; fontFamily: string } | null
  ) => void;
}

export function OutroEditor({
  outro,
  onUpdateOutro,
  onUploadOutroVideo,
  onUploadOutroImage,
  onRemoveOutro,
  onExportOutroPng,
  onBack,
  onPreviewOutroFont,
}: OutroEditorProps) {
  const [bgSection, setBgSection] = useState<"image" | "color" | "texture">(
    outro.bgMode === "image" ? "image" : "color"
  );
  const [activeField, setActiveField] = useState<"kicker" | "title" | "subtitle">("title");
  const videoInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const modes: Array<{ id: OutroMode; label: string; icon: typeof Film }> = [
    { id: "video", label: "Vídeo", icon: Film },
    { id: "image", label: "Imagem", icon: ImageIcon },
    { id: "text", label: "Texto", icon: Type },
  ];

  const styleKey =
    activeField === "kicker"
      ? "kickerStyle"
      : activeField === "title"
      ? "titleStyle"
      : "subtitleStyle";
  const currentStyle: CoverTextStyle = outro[styleKey];
  const updateFieldStyle = (patch: Partial<CoverTextStyle>) => {
    onUpdateOutro({
      [styleKey]: { ...currentStyle, ...patch },
    });
  };
  const minSize = activeField === "title" ? 28 : 12;
  const maxSize = activeField === "title" ? 96 : 44;

  return (
    <div className="p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Voltar
        </button>
        <span className="text-xs font-semibold text-zinc-100">Finalização (CTA)</span>
        <button
          onClick={onRemoveOutro}
          className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
          title="Remover finalização CTA"
          aria-label="Remover finalização CTA"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Mode Selector: Vídeo / Imagem / Texto */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-zinc-400">Tipo de finalização</span>
        <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
          {modes.map((m) => {
            const Icon = m.icon;
            const active = outro.mode === m.id;
            return (
              <button
                key={m.id}
                onClick={() => {
                  onUpdateOutro({
                    enabled: true,
                    mode: m.id,
                    ...(m.id === "image" ? { bgMode: "image" } : {}),
                    ...(m.id === "text" && outro.bgMode === "image"
                      ? { bgMode: "gradient" }
                      : {}),
                  });
                  if (m.id === "image") setBgSection("image");
                  if (m.id === "text" && bgSection === "image") setBgSection("color");
                }}
                className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                  active ? "bg-[#22252E] text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Duration Control */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-zinc-400">Duração do CTA</span>
          <span className="font-mono-tabular text-zinc-200">{outro.duration.toFixed(1)}s</span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {[2, 3, 4, 5, 8, 10].map((sec) => (
            <button
              key={sec}
              onClick={() => onUpdateOutro({ duration: sec })}
              className={`py-1 rounded text-[11px] font-mono-tabular border transition-colors ${
                Math.abs(outro.duration - sec) < 0.05
                  ? "bg-amber-500/20 border-amber-400/70 text-amber-200"
                  : "bg-[#0D0E11] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {sec}s
            </button>
          ))}
        </div>
        <input
          type="range"
          min={1}
          max={outro.mode === "video" ? 60 : 15}
          step={0.5}
          value={Math.min(outro.mode === "video" ? 60 : 15, outro.duration)}
          onChange={(e) => onUpdateOutro({ duration: Number(e.target.value) })}
          className="studio-range w-full"
        />
      </div>

      {/* VIDEO MODE */}
      {outro.mode === "video" && (
        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*,.mp4,.webm,.mov,.mkv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadOutroVideo(f);
              e.target.value = "";
            }}
          />

          <button
            onClick={() => videoInputRef.current?.click()}
            className="w-full py-6 px-4 rounded-xl border border-dashed border-white/15 bg-[#0F1115] hover:border-amber-400/60 transition-colors flex flex-col items-center justify-center gap-2 text-center"
          >
            <Upload className="w-5 h-5 text-amber-400" />
            <span className="text-xs font-medium text-zinc-100">
              {outro.videoName ? "Trocar vídeo de finalização" : "Enviar vídeo de finalização (CTA)"}
            </span>
            <span className="text-[11px] text-zinc-500">
              {outro.videoName || "MP4, WebM, MOV ou MKV"}
            </span>
          </button>

          <div className="space-y-1">
            <span className="block text-[11px] text-zinc-400">Transição de entrada</span>
            <select
              value={outro.transition}
              onChange={(e) => onUpdateOutro({ transition: e.target.value as CoverTransition })}
              className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2 py-1.5 text-xs text-zinc-200 focus:outline-none"
            >
              {COVER_TRANSITION_OPTIONS.map((t) => (
                <option key={t.id} value={t.id} className="bg-[#14161B]">
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* IMAGE & TEXT MODES (identical background + independent 3-field text controls to Cover) */}
      {(outro.mode === "image" || outro.mode === "text") && (
        <>
          <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
            <span className="text-xs font-medium text-zinc-300">Imagem ou fundo</span>
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0D0E11] rounded-lg border border-white/[0.06]">
              {(
                [
                  { id: "image", label: "Imagem" },
                  { id: "color", label: "Cores" },
                  { id: "texture", label: "Texturas" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setBgSection(m.id)}
                  className={`py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                    bgSection === m.id
                      ? "bg-[#22252E] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {bgSection === "image" && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-400">Presets ou arquivo</span>
                  <button
                    onClick={() => imageInputRef.current?.click()}
                    className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Enviar imagem
                  </button>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onUploadOutroImage(f);
                      e.target.value = "";
                    }}
                  />
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {COVER_BACKDROPS.map((bg) => (
                    <button
                      key={bg.id}
                      onClick={() =>
                        onUpdateOutro({
                          mode: "image",
                          bgMode: bg.imageUrl ? "image" : "gradient",
                          imageUrl: bg.imageUrl,
                          backdropColor: bg.backdropColor,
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

            {bgSection === "color" && (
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
                      onClick={() => onUpdateOutro({ bgMode: mode.id })}
                      className={`py-1 text-[11px] font-medium rounded-md transition-colors ${
                        outro.bgMode === mode.id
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
                      value={outro.backdropColor}
                      onChange={(e) =>
                        onUpdateOutro({
                          backdropColor: e.target.value,
                          bgMode: outro.bgMode === "image" ? "color" : outro.bgMode,
                        })
                      }
                      className="studio-color w-full h-10"
                    />
                  </label>
                  <label
                    className={`flex flex-col gap-1.5 text-[11px] text-zinc-400 ${
                      outro.bgMode === "color" ? "opacity-40" : ""
                    }`}
                  >
                    Segunda cor
                    <input
                      type="color"
                      value={outro.backdropColor2 || "#312E81"}
                      disabled={outro.bgMode === "color"}
                      onChange={(e) =>
                        onUpdateOutro({ backdropColor2: e.target.value, bgMode: "gradient" })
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
                        onUpdateOutro({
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

            {bgSection === "texture" && (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-1.5">
                  {COVER_TEXTURES.map((tx) => {
                    const isActive = (outro.texture || "none") === tx.id;
                    return (
                      <button
                        key={tx.id}
                        onClick={() => onUpdateOutro({ texture: tx.id as CoverTexture })}
                        title={tx.label}
                        className={`relative h-12 rounded-xl overflow-hidden border transition-colors flex items-end justify-center pb-1 ${
                          isActive
                            ? "border-amber-400 ring-1 ring-amber-400/40"
                            : "border-white/10 hover:border-white/30"
                        }`}
                        style={{
                          background:
                            outro.bgMode === "color"
                              ? outro.backdropColor
                              : `linear-gradient(135deg, ${outro.backdropColor} 0%, ${
                                  outro.backdropColor2 || "#312E81"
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

                {outro.texture !== "none" && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-zinc-400">Intensidade</span>
                      <span className="font-mono-tabular text-zinc-200">
                        {Math.round((outro.textureIntensity ?? 0.45) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={Math.round((outro.textureIntensity ?? 0.45) * 100)}
                      onChange={(e) =>
                        onUpdateOutro({ textureIntensity: Number(e.target.value) / 100 })
                      }
                      className="studio-range w-full"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Independent Text Style Editor (identical to Cover) */}
          <div className="space-y-3 pt-3 border-t border-white/[0.06]">
            <span className="text-xs font-medium text-zinc-300 block">Textos do CTA</span>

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
                  onClick={() => setActiveField(field.id)}
                  className={`py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                    activeField === field.id
                      ? "bg-[#22252E] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {field.label}
                </button>
              ))}
            </div>

            <div className="p-3 rounded-2xl bg-[#0F1115] border border-white/[0.07] space-y-2.5">
              {activeField === "kicker" && (
                <input
                  type="text"
                  value={outro.kicker}
                  onChange={(e) => onUpdateOutro({ kicker: e.target.value })}
                  placeholder="Ex: Gostou do vídeo?"
                  className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/60"
                />
              )}
              {activeField === "title" && (
                <textarea
                  rows={2}
                  value={outro.title}
                  onChange={(e) => onUpdateOutro({ title: e.target.value })}
                  placeholder="Chamada principal (CTA)"
                  className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-sm font-medium text-zinc-100 resize-none focus:outline-none focus:border-amber-400/60"
                />
              )}
              {activeField === "subtitle" && (
                <input
                  type="text"
                  value={outro.subtitle}
                  onChange={(e) => onUpdateOutro({ subtitle: e.target.value })}
                  placeholder="Complemento opcional (link, @perfil...)"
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
                    onPreviewOutroFont(fontFamily ? { field: activeField, fontFamily } : null)
                  }
                  ariaLabel="Fonte do campo de finalização"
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
                  <span className="font-mono-tabular text-zinc-200">{currentStyle.fontSize}px</span>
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

            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[11px] text-zinc-400 mb-1">Alinhamento</span>
                <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-[#0D0E11] rounded border border-white/[0.06]">
                  {(["left", "center", "right"] as TextAlignOption[]).map((al) => (
                    <button
                      key={al}
                      onClick={() => onUpdateOutro({ align: al })}
                      className={`py-1 text-[11px] rounded ${
                        outro.align === al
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
                  value={outro.transition}
                  onChange={(e) =>
                    onUpdateOutro({ transition: e.target.value as CoverTransition })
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
                  {Math.round(outro.scrimOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={85}
                value={Math.round(outro.scrimOpacity * 100)}
                onChange={(e) => onUpdateOutro({ scrimOpacity: Number(e.target.value) / 100 })}
                className="studio-range w-full"
              />
            </div>

            <button
              onClick={onExportOutroPng}
              className="w-full py-2 px-3 rounded-md bg-white/[0.07] hover:bg-white/[0.12] text-zinc-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar CTA em PNG
            </button>
          </div>
        </>
      )}
    </div>
  );
}
