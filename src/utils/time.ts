export function formatTimeShort(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(
    hundredths
  ).padStart(2, "0")}`;
}

export function formatRulerTime(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds * 10) / 10);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.round((safe - Math.floor(safe)) * 10);
  if (tenths === 0) {
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(
    secs
  ).padStart(2, "0")},${String(Math.min(999, ms)).padStart(3, "0")}`;
}

export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(",", ".");
}

export function formatAssTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.round((safe - Math.floor(safe)) * 100);
  return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(
    Math.min(99, cs)
  ).padStart(2, "0")}`;
}

export function formatSbvTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(
    Math.min(999, ms)
  ).padStart(3, "0")}`;
}

export function parseTimecode(raw: string): number {
  const clean = raw.trim().replace(",", ".");
  const parts = clean.split(":").map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

function estimateWordWeight(word: string): number {
  const clean = word.replace(/[.,!?;:"'()—–-]/g, "");
  if (!clean) return 1;
  // Count vowel groups (better syllable proxy for Portuguese/English than raw char count)
  const vowelGroups = clean
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[aeiouy]+/g);
  const syllables = vowelGroups ? vowelGroups.length : 1;
  const baseWeight = syllables * 1.15 + clean.length * 0.28;
  // Natural speaking pause after punctuation
  let pauseWeight = 0;
  if (/[.!?…]$/.test(word)) pauseWeight = 1.6;
  else if (/[,;:—–]$/.test(word)) pauseWeight = 0.85;
  return Math.max(0.8, baseWeight + pauseWeight);
}

export function buildWordsForCue(text: string, start: number, end: number) {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const safeEnd = Math.max(start + 0.08, end);
  const duration = Math.max(0.08, safeEnd - start);
  const weights = tokens.map(estimateWordWeight);
  const total = weights.reduce((acc, w) => acc + w, 0);
  let cursor = start;
  return tokens.map((word, idx) => {
    const seg = (weights[idx] / total) * duration;
    const wStart = Number(cursor.toFixed(3));
    const wEnd =
      idx === tokens.length - 1
        ? Number(safeEnd.toFixed(3))
        : Number(Math.min(safeEnd, cursor + seg).toFixed(3));
    cursor += seg;
    return { word, start: wStart, end: Math.max(wStart + 0.04, wEnd) };
  });
}

export function remapWordsToCueTiming(
  existingWords: Array<{ word: string; start: number; end: number }> | undefined,
  text: string,
  prevStart: number,
  prevEnd: number,
  newStart: number,
  newEnd: number
): Array<{ word: string; start: number; end: number }> {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  if (
    !existingWords ||
    existingWords.length !== tokens.length ||
    existingWords.some((w, i) => w.word !== tokens[i])
  ) {
    return buildWordsForCue(text, newStart, newEnd);
  }

  const oldDur = prevEnd - prevStart;
  const newDur = newEnd - newStart;
  if (oldDur <= 0.05 || newDur <= 0.05) {
    return buildWordsForCue(text, newStart, newEnd);
  }

  // Pure move: preserve exact per-word offsets
  if (Math.abs(newDur - oldDur) < 0.015) {
    const shift = newStart - prevStart;
    return existingWords.map((w, idx) => ({
      word: w.word,
      start: Number((w.start + shift).toFixed(3)),
      end: idx === existingWords.length - 1 ? Number(newEnd.toFixed(3)) : Number((w.end + shift).toFixed(3)),
    }));
  }

  // Resize / rolling joint drag: proportionally rescale existing word rhythm
  const ratio = newDur / oldDur;
  return existingWords.map((w, idx) => {
    const s = newStart + (w.start - prevStart) * ratio;
    const e =
      idx === existingWords.length - 1
        ? newEnd
        : newStart + (w.end - prevStart) * ratio;
    const safeS = Number(clamp(s, newStart, newEnd - 0.03).toFixed(3));
    const safeE = Number(clamp(e, safeS + 0.03, newEnd).toFixed(3));
    return { word: w.word, start: safeS, end: safeE };
  });
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function applyTextCase(text: string, textCase: "normal" | "uppercase" | "lowercase"): string {
  if (textCase === "uppercase") return text.toLocaleUpperCase("pt-BR");
  if (textCase === "lowercase") return text.toLocaleLowerCase("pt-BR");
  return text;
}

export function getContrastTextColor(hex: string): string {
  const clean = (hex || "#F59E0B").replace("#", "").padEnd(6, "0").slice(0, 6);
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  // Relative luminance perception formula
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#0D0E11" : "#FFFFFF";
}
