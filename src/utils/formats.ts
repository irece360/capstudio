import type { CaptionCue, CaptionStyle, ProjectState } from "../types";
import {
  buildWordsForCue,
  formatAssTime,
  formatSbvTime,
  formatSrtTime,
  formatVttTime,
  parseTimecode,
} from "./time";

function hexToAssColor(hex: string, alpha = 0): string {
  const clean = hex.replace("#", "").padEnd(6, "0").slice(0, 6);
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

export function exportSRT(cues: CaptionCue[], offset = 0): string {
  return cues
    .map((cue, idx) => {
      const start = formatSrtTime(cue.start + offset);
      const end = formatSrtTime(cue.end + offset);
      return `${idx + 1}\n${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join("\n\n");
}

export function exportVTT(cues: CaptionCue[], offset = 0): string {
  const body = cues
    .map((cue) => {
      const start = formatVttTime(cue.start + offset);
      const end = formatVttTime(cue.end + offset);
      return `${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join("\n\n");
  return `WEBVTT\n\n${body}`;
}

export function exportSBV(cues: CaptionCue[], offset = 0): string {
  return cues
    .map((cue) => {
      const start = formatSbvTime(cue.start + offset);
      const end = formatSbvTime(cue.end + offset);
      return `${start},${end}\n${cue.text.trim()}`;
    })
    .join("\n\n");
}

export function exportTXT(cues: CaptionCue[], withTimestamps = false, offset = 0): string {
  if (!withTimestamps) {
    return cues.map((c) => c.text.trim()).join("\n");
  }
  return cues
    .map((c) => `[${formatVttTime(c.start + offset).slice(0, 8)}] ${c.text.trim()}`)
    .join("\n");
}

export function exportASS(
  cues: CaptionCue[],
  style: CaptionStyle,
  title: string,
  width = 1280,
  height = 720,
  offset = 0
): string {
  const primary = hexToAssColor(style.textColor, 0);
  const secondary = hexToAssColor(style.highlightColor, 0);
  const outline = hexToAssColor(style.outlineColor, 0);
  const back = hexToAssColor(style.bgColor, 1 - style.bgOpacity);
  const borderStyle = style.bgOpacity > 0.15 ? 3 : 1;
  const bold = style.fontWeight >= 600 ? -1 : 0;

  let alignment = 2;
  if (style.positionY < 35) {
    alignment = style.align === "left" ? 7 : style.align === "right" ? 9 : 8;
  } else if (style.positionY < 68) {
    alignment = style.align === "left" ? 4 : style.align === "right" ? 6 : 5;
  } else {
    alignment = style.align === "left" ? 1 : style.align === "right" ? 3 : 2;
  }

  const marginV = Math.round(
    style.positionY >= 68
      ? ((100 - style.positionY) / 100) * height
      : (style.positionY / 100) * height
  );

  const header = `[Script Info]
Title: ${title}
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily},${style.fontSize},${primary},${secondary},${outline},${back},${bold},0,0,0,100,100,${style.letterSpacing},0,${borderStyle},${Math.max(
    1,
    style.outlineWidth
  )},${style.shadowEnabled ? 2 : 0},${alignment},40,40,${Math.max(16, marginV)},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const events = cues.map((cue) => {
    const start = formatAssTime(cue.start + offset);
    const end = formatAssTime(cue.end + offset);
    const txt = cue.text.replace(/\r?\n/g, "\\N");
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${txt}`;
  });

  return `${header}\n${events.join("\n")}\n`;
}

export function exportJSONProject(project: ProjectState): string {
  const safeCoverUrl =
    project.cover.imageUrl && project.cover.imageUrl.startsWith("blob:")
      ? null
      : project.cover.imageUrl;
  const safeProject = {
    version: 1,
    savedAt: new Date().toISOString(),
    ...project,
    media: {
      ...project.media,
      url: null, // blob URLs don't survive across sessions
    },
    cover: {
      ...project.cover,
      imageUrl: safeCoverUrl,
    },
    ...(project.soundtrack
      ? {
          soundtrack: {
            ...project.soundtrack,
            url: null,
          },
        }
      : {}),
    ...(project.sfx
      ? {
          sfx: {
            ...project.sfx,
            url: null,
          },
        }
      : {}),
  };
  return JSON.stringify(safeProject, null, 2);
}

export function downloadTextFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  downloadBlob(filename, blob);
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

// ---------- IMPORTERS ----------

export function parseSRT(content: string): CaptionCue[] {
  const normalized = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const cues: CaptionCue[] = [];

  blocks.forEach((block, idx) => {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx === -1) return;
    const [startRaw, endRaw] = lines[timeIdx].split("-->").map((s) => s.trim().split(" ")[0]);
    const start = parseTimecode(startRaw);
    const end = Math.max(start + 0.25, parseTimecode(endRaw));
    const text = lines
      .slice(timeIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (!text) return;
    cues.push({
      id: `cue-srt-${Date.now()}-${idx}`,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text,
      words: buildWordsForCue(text, start, end),
    });
  });

  return cues;
}

export function parseVTT(content: string): CaptionCue[] {
  const cleaned = content.replace(/^WEBVTT.*(\r?\n|$)/i, "");
  return parseSRT(cleaned);
}

export function parseASS(content: string): CaptionCue[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const cues: CaptionCue[] = [];
  lines.forEach((line, idx) => {
    if (!line.startsWith("Dialogue:")) return;
    const body = line.slice("Dialogue:".length).trim();
    const parts = body.split(",");
    if (parts.length < 10) return;
    const start = parseTimecode(parts[1]);
    const end = Math.max(start + 0.25, parseTimecode(parts[2]));
    const rawText = parts.slice(9).join(",");
    const text = rawText
      .replace(/\{[^}]*\}/g, "")
      .replace(/\\N/g, " ")
      .replace(/\\n/g, " ")
      .trim();
    if (!text) return;
    cues.push({
      id: `cue-ass-${Date.now()}-${idx}`,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text,
      words: buildWordsForCue(text, start, end),
    });
  });
  return cues.sort((a, b) => a.start - b.start);
}

export function parseTXT(content: string, durationSec: number): CaptionCue[] {
  const lines = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const step = Math.max(1.2, durationSec / lines.length);
  return lines.map((line, idx) => {
    const start = Number((idx * step).toFixed(2));
    const end = Number(Math.min(durationSec, start + step - 0.1).toFixed(2));
    const cleanText = line.replace(/^\[\d{2}:\d{2}(?::\d{2})?\]\s*/, "");
    return {
      id: `cue-txt-${Date.now()}-${idx}`,
      start,
      end: Math.max(start + 0.3, end),
      text: cleanText,
      words: buildWordsForCue(cleanText, start, Math.max(start + 0.3, end)),
    };
  });
}

export function autoParseSubtitles(
  filename: string,
  content: string,
  durationSec: number
): { cues: CaptionCue[]; project?: Partial<ProjectState> } {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  if (ext === "json") {
    const parsed = JSON.parse(content) as Partial<ProjectState>;
    const cues = Array.isArray(parsed.cues) ? parsed.cues : [];
    return { cues, project: parsed };
  }
  if (ext === "ass" || ext === "ssa") {
    return { cues: parseASS(content) };
  }
  if (ext === "vtt") {
    return { cues: parseVTT(content) };
  }
  if (ext === "txt") {
    return { cues: parseTXT(content, durationSec) };
  }
  // Default SRT or SBV-like
  if (ext === "sbv") {
    const normalized = content
      .replace(/\r\n/g, "\n")
      .replace(/^(\d+:\d{2}:\d{2}\.\d{3}),(\d+:\d{2}:\d{2}\.\d{3})/gm, "$1 --> $2");
    return { cues: parseSRT(normalized) };
  }
  return { cues: parseSRT(content) };
}
