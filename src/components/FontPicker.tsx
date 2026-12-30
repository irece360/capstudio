import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, Check } from "lucide-react";

export interface FontOption {
  label: string;
  value: string;
}

interface FontPickerProps {
  value: string;
  options: FontOption[];
  onChange: (fontFamily: string) => void;
  onPreviewFont?: (fontFamily: string | null) => void;
  ariaLabel?: string;
  className?: string;
}

export function FontPicker({
  value,
  options,
  onChange,
  onPreviewFont,
  ariaLabel = "Selecionar fonte",
  className = "",
}: FontPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedLabel = options.find((o) => o.value === value)?.label || value;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  const closeAndClear = () => {
    setOpen(false);
    setHovered(null);
    setQuery("");
    onPreviewFont?.(null);
  };

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 20);

    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        closeAndClear();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeAndClear();
      }
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Clear preview if unmounted while open
  useEffect(() => {
    return () => {
      onPreviewFont?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleHover = (fontVal: string | null) => {
    setHovered(fontVal);
    onPreviewFont?.(fontVal);
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            closeAndClear();
          } else {
            setOpen(true);
          }
        }}
        className={`w-full bg-[#0D0E11] border rounded-md px-2.5 py-1.5 text-xs text-zinc-100 flex items-center justify-between gap-2 transition-colors ${
          open ? "border-amber-400/70" : "border-white/[0.08] hover:border-white/25"
        }`}
      >
        <span
          className="truncate text-left"
          style={{ fontFamily: `"${hovered || value}", "DM Sans", sans-serif` }}
        >
          {selectedLabel}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform ${
            open ? "rotate-180 text-amber-400" : ""
          }`}
        />
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 rounded-xl bg-[#151820] border border-white/[0.14] shadow-2xl overflow-hidden flex flex-col"
          onMouseLeave={() => handleHover(null)}
        >
          <div className="p-2 border-b border-white/[0.07]">
            <div className="relative">
              <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar fonte..."
                className="w-full bg-[#0D0E11] border border-white/[0.08] rounded-md pl-7 pr-2 py-1 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/60"
              />
            </div>
          </div>

          <div
            role="listbox"
            className="max-h-60 overflow-y-auto py-1"
            onMouseLeave={() => handleHover(null)}
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-zinc-500">
                Nenhuma fonte encontrada
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                const isHovered = opt.value === hovered;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => handleHover(opt.value)}
                    onFocus={() => handleHover(opt.value)}
                    onClick={() => {
                      onChange(opt.value);
                      closeAndClear();
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? "bg-amber-500/15 text-amber-200"
                        : isHovered
                        ? "bg-white/[0.08] text-zinc-50"
                        : "text-zinc-200 hover:bg-white/[0.08]"
                    }`}
                  >
                    <span
                      className="text-sm truncate leading-tight"
                      style={{ fontFamily: `"${opt.value}", "DM Sans", sans-serif` }}
                    >
                      {opt.label}
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
          <div className="px-2.5 py-1.5 border-t border-white/[0.06] bg-[#101218] text-[10px] text-zinc-500">
            Passe o mouse para visualizar no vídeo
          </div>
        </div>
      )}
    </div>
  );
}
