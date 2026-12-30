import {
  ArrayBufferTarget as Mp4ArrayBufferTarget,
  Muxer as Mp4Muxer,
} from "mp4-muxer";
import {
  ArrayBufferTarget as WebmArrayBufferTarget,
  Muxer as WebmMuxer,
} from "webm-muxer";
import type {
  CaptionCue,
  CaptionStyle,
  CoverConfig,
  OutroConfig,
  OverlayItem,
  ProjectState,
  TimelineSegmentMap,
} from "../types";
import { ASPECT_RATIOS, DEMO_SPEAKER_IMAGE } from "../constants/presets";
import { applyTextCase, buildWordsForCue, getContrastTextColor } from "./time";
import { scheduleGainEnvelope } from "./soundtrack";
import { apiUrl } from "./api";

export interface ExportVideoOptions {
  scale?: number;
  fps?: number;
  format?: "auto" | "mp4" | "webm";
  onProgress?: (pct: number) => void;
  onStatus?: (label: string) => void;
  signal?: AbortSignal;
}

export interface ExportVideoResult {
  blob: Blob;
  ext: "webm" | "mp4";
  hasAudio: boolean;
  codecLabel: string;
}

export function getDimensions(aspectRatio: ProjectState["aspectRatio"], scale = 1) {
  const found = ASPECT_RATIOS.find((a) => a.id === aspectRatio) || ASPECT_RATIOS[0];
  // Video encoders (H.264/VP9/VP8/AV1 with yuv420p) require even pixel dimensions.
  return {
    width: Math.max(2, Math.round((found.width * scale) / 2) * 2),
    height: Math.max(2, Math.round((found.height * scale) / 2) * 2),
  };
}

export function buildTimelineSegments(project: ProjectState): {
  segments: TimelineSegmentMap[];
  coverDuration: number;
  outroStart: number;
  outroDuration: number;
  totalDuration: number;
} {
  const coverDuration = project.cover.enabled ? Math.max(0.5, project.cover.duration) : 0;
  let cursor = coverDuration;
  const segments: TimelineSegmentMap[] = [];
  for (const clip of project.clips) {
    if (clip.deleted) continue;
    const duration = Math.max(0.2, clip.sourceEnd - clip.sourceStart);
    segments.push({
      clip,
      timelineStart: cursor,
      timelineEnd: cursor + duration,
      duration,
    });
    cursor += duration;
  }
  const outroStart = cursor;
  const outroDuration = project.outro?.enabled ? Math.max(0.5, project.outro.duration || 3) : 0;
  return {
    segments,
    coverDuration,
    outroStart,
    outroDuration,
    totalDuration: Math.max(coverDuration + 0.5, outroStart + outroDuration),
  };
}

export function outroToCoverConfig(outro: OutroConfig): CoverConfig {
  return {
    enabled: outro.enabled,
    duration: outro.duration,
    bgMode: outro.mode === "text" && outro.bgMode === "image" ? "gradient" : outro.bgMode,
    imageUrl: outro.mode === "image" ? outro.imageUrl : null,
    backdropColor: outro.backdropColor,
    backdropColor2: outro.backdropColor2,
    accentGradient: "",
    texture: outro.texture,
    textureIntensity: outro.textureIntensity,
    kicker: outro.kicker,
    title: outro.title,
    subtitle: outro.subtitle,
    kickerStyle: outro.kickerStyle,
    titleStyle: outro.titleStyle,
    subtitleStyle: outro.subtitleStyle,
    align: outro.align,
    titleSize: outro.titleStyle.fontSize,
    textColor: outro.titleStyle.color,
    accentColor: outro.kickerStyle.color,
    scrimOpacity: outro.scrimOpacity,
    transition: outro.transition,
  };
}

export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  img: CanvasImageSource | null,
  sourceW: number,
  sourceH: number
) {
  if (!img || sourceW <= 0 || sourceH <= 0) return;
  const scale = Math.max(width / sourceW, height / sourceH);
  const drawW = sourceW * scale;
  const drawH = sourceH * scale;
  const dx = (width - drawW) / 2;
  const dy = (height - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

// Deterministic noise tile cache so procedural grain/paper textures never strobe or flicker across frames.
const textureTileCache = new Map<string, HTMLCanvasElement>();

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getNoiseTextureTile(texture: "grain" | "paper", intensity: number): HTMLCanvasElement {
  const key = `${texture}:${Math.round(intensity * 100)}`;
  const cached = textureTileCache.get(key);
  if (cached) return cached;

  const tile = document.createElement("canvas");
  tile.width = 160;
  tile.height = 160;
  const tctx = tile.getContext("2d");
  if (tctx) {
    const imgData = tctx.createImageData(160, 160);
    const d = imgData.data;
    const rng = mulberry32(texture === "paper" ? 1337 : 4242);
    const spread = texture === "paper" ? 120 : 255;
    const alpha = Math.round(intensity * (texture === "paper" ? 42 : 55));
    for (let i = 0; i < d.length; i += 4) {
      const v = texture === "paper" ? 135 + rng() * 80 : rng() * spread;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = alpha;
    }
    tctx.putImageData(imgData, 0, 0);
  }
  if (textureTileCache.size > 16) {
    textureTileCache.clear();
  }
  textureTileCache.set(key, tile);
  return tile;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function setCanvasLetterSpacing(ctx: CanvasRenderingContext2D, px: number) {
  if ("letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
  }
}

export function renderCoverFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cover: CoverConfig,
  bgImage: HTMLImageElement | null,
  progress = 0.5, // 0..1 inside cover/outro duration
  mode: "cover" | "outro" = "cover"
) {
  ctx.save();
  ctx.fillStyle = cover.backdropColor || "#0D0E11";
  ctx.fillRect(0, 0, width, height);

  let alpha = 1;
  let scale = 1;
  let translateY = 0;
  let blackOverlay = 0;
  let blurPx = 0;

  if (mode === "outro") {
    if (cover.transition === "fade" && progress < 0.16) {
      alpha = progress / 0.16;
    } else if (cover.transition === "fade-black" && progress < 0.22) {
      blackOverlay = 1 - progress / 0.22;
    } else if (cover.transition === "zoom" && progress < 0.22) {
      const t = 1 - progress / 0.22;
      scale = 1 + t * 0.06;
      alpha = 1 - t * 0.7;
    } else if (cover.transition === "slide" && progress < 0.2) {
      const t = 1 - progress / 0.2;
      translateY = t * height * 0.05;
      alpha = 1 - t * 0.6;
    } else if (cover.transition === "blur" && progress < 0.24) {
      const t = 1 - progress / 0.24;
      blurPx = t * 10;
      alpha = 1 - t * 0.6;
    }
  } else {
    if (cover.transition === "fade") {
      if (progress < 0.14) alpha = progress / 0.14;
      else if (progress > 0.86) alpha = (1 - progress) / 0.14;
    } else if (cover.transition === "fade-black") {
      if (progress > 0.72) blackOverlay = (progress - 0.72) / 0.28;
    } else if (cover.transition === "zoom") {
      scale = 1 + (1 - Math.min(1, progress / 0.25)) * 0.05;
      if (progress > 0.86) {
        const t = (progress - 0.86) / 0.14;
        scale += t * 0.06;
        alpha = 1 - t;
      }
    } else if (cover.transition === "slide") {
      if (progress < 0.18) {
        const t = 1 - progress / 0.18;
        translateY = t * height * 0.04;
        alpha = progress / 0.18;
      } else if (progress > 0.84) {
        const t = (progress - 0.84) / 0.16;
        translateY = -t * height * 0.08;
        alpha = 1 - t;
      }
    } else if (cover.transition === "blur") {
      if (progress > 0.76) {
        const t = (progress - 0.76) / 0.24;
        blurPx = t * 14;
        alpha = 1 - t * 0.85;
      }
    }
  }

  if (blurPx > 0.1) {
    ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
  }

  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(width / 2, height / 2);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, -height / 2 + translateY);

  if (cover.bgMode === "image" && bgImage && bgImage.complete && bgImage.naturalWidth > 0) {
    drawCoverImage(ctx, width, height, bgImage, bgImage.naturalWidth, bgImage.naturalHeight);
  } else if (cover.bgMode === "color") {
    ctx.fillStyle = cover.backdropColor || "#0D0E11";
    ctx.fillRect(0, 0, width, height);
  } else {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, cover.backdropColor || "#0D0E11");
    grad.addColorStop(1, cover.backdropColor2 || "#1D2028");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // Procedural Cover Texture Overlay (cached static noise eliminates flickering)
  const intensity = Math.max(0.05, Math.min(1, cover.textureIntensity ?? 0.45));
  if (cover.texture === "grain" || cover.texture === "paper") {
    const tile = getNoiseTextureTile(cover.texture, intensity);
    const pat = ctx.createPattern(tile, "repeat");
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, width, height);
    }
  } else if (cover.texture === "grid") {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${(intensity * 0.18).toFixed(3)})`;
    ctx.lineWidth = 1;
    const step = Math.max(28, Math.round(width / 24));
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
    ctx.restore();
  } else if (cover.texture === "dots") {
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${(intensity * 0.28).toFixed(3)})`;
    const step = Math.max(18, Math.round(width / 42));
    for (let x = step / 2; x < width; x += step) {
      for (let y = step / 2; y < height; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.2, step * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  } else if (cover.texture === "stripes") {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${(intensity * 0.14).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, width * 0.0015);
    const step = Math.max(18, Math.round(width / 40));
    ctx.beginPath();
    for (let i = -height; i < width + height; i += step) {
      ctx.moveTo(i, 0);
      ctx.lineTo(i + height, height);
    }
    ctx.stroke();
    ctx.restore();
  } else if (cover.texture === "vignette") {
    ctx.save();
    const rad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.18,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    rad.addColorStop(0, "rgba(255,255,255,0.06)");
    rad.addColorStop(1, `rgba(0,0,0,${(intensity * 0.85).toFixed(3)})`);
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Contrast scrim
  ctx.fillStyle = `rgba(0,0,0,${Math.max(0, cover.scrimOpacity)})`;
  ctx.fillRect(0, 0, width, height);

  if (cover.bgMode === "image") {
    const gradScrim = ctx.createLinearGradient(0, height * 0.35, 0, height);
    gradScrim.addColorStop(0, "rgba(0,0,0,0)");
    gradScrim.addColorStop(1, "rgba(0,0,0,0.62)");
    ctx.fillStyle = gradScrim;
    ctx.fillRect(0, 0, width, height);
  }

  const padX = Math.round(width * 0.09);
  const maxTextW = width - padX * 2;
  const scaleFactor = Math.sqrt((width * height) / (1280 * 720));

  const kStyle = cover.kickerStyle || {
    fontFamily: "DM Sans",
    fontWeight: 600,
    fontSize: 18,
    color: cover.accentColor || "#F59E0B",
    textCase: "uppercase" as const,
  };
  const tStyle = cover.titleStyle || {
    fontFamily: "Outfit",
    fontWeight: 700,
    fontSize: cover.titleSize || 64,
    color: cover.textColor || "#F4F4F5",
    textCase: "normal" as const,
  };
  const sStyle = cover.subtitleStyle || {
    fontFamily: "DM Sans",
    fontWeight: 400,
    fontSize: 24,
    color: "#D4D4D8",
    textCase: "normal" as const,
  };

  const kickerSize = Math.round(kStyle.fontSize * Math.max(0.72, scaleFactor));
  const titleFontSize = Math.round(tStyle.fontSize * Math.max(0.68, scaleFactor));
  const subSize = Math.round(sStyle.fontSize * Math.max(0.72, scaleFactor));

  ctx.textAlign = cover.align;
  const anchorX =
    cover.align === "left" ? padX : cover.align === "right" ? width - padX : width / 2;

  const titleText = applyTextCase(cover.title || "Título do vídeo", tStyle.textCase);
  ctx.font = `${tStyle.fontWeight} ${titleFontSize}px "${tStyle.fontFamily}", "DM Sans", sans-serif`;
  const titleLines = wrapTextLines(ctx, titleText, maxTextW);
  const lineH = titleFontSize * 1.1;

  const subText = applyTextCase(cover.subtitle || "", sStyle.textCase);
  ctx.font = `${sStyle.fontWeight} ${subSize}px "${sStyle.fontFamily}", "DM Sans", sans-serif`;
  const subLines = subText.trim() ? wrapTextLines(ctx, subText, maxTextW * 0.88) : [];

  const gapKicker = Math.round(20 * scaleFactor);
  const gapSub = Math.round(16 * scaleFactor);

  const blockH =
    (cover.kicker.trim() ? kickerSize + gapKicker : 0) +
    titleLines.length * lineH +
    (subLines.length > 0 ? gapSub + subLines.length * subSize * 1.35 : 0);
  let cursorY = height / 2 - blockH / 2 + (cover.kicker.trim() ? kickerSize : titleFontSize * 0.85);

  if (cover.kicker.trim()) {
    ctx.font = `${kStyle.fontWeight} ${kickerSize}px "${kStyle.fontFamily}", "DM Sans", sans-serif`;
    ctx.fillStyle = kStyle.color;
    ctx.fillText(applyTextCase(cover.kicker, kStyle.textCase), anchorX, cursorY);
    cursorY += gapKicker + titleFontSize * 0.85;
  }

  ctx.font = `${tStyle.fontWeight} ${titleFontSize}px "${tStyle.fontFamily}", "DM Sans", sans-serif`;
  ctx.fillStyle = tStyle.color;
  titleLines.forEach((line) => {
    ctx.fillText(line, anchorX, cursorY);
    cursorY += lineH;
  });

  if (subLines.length > 0) {
    ctx.font = `${sStyle.fontWeight} ${subSize}px "${sStyle.fontFamily}", "DM Sans", sans-serif`;
    ctx.fillStyle = sStyle.color;
    cursorY += Math.round(10 * scaleFactor);
    subLines.forEach((line) => {
      ctx.fillText(line, anchorX, cursorY);
      cursorY += subSize * 1.35;
    });
  }

  if (blackOverlay > 0.01) {
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, blackOverlay)})`;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.restore();
}

export function renderCaptionOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cue: CaptionCue,
  sourceTime: number,
  style: CaptionStyle
) {
  const displayText = applyTextCase(cue.text.trim(), style.textCase);
  if (!displayText) return;

  const duration = Math.max(0.2, cue.end - cue.start);
  const elapsed = Math.max(0, sourceTime - cue.start);
  const progress = Math.max(0, Math.min(1, elapsed / duration));

  const visibleText =
    style.preset === "typewriter"
      ? displayText.slice(0, Math.max(1, Math.ceil(displayText.length * Math.min(1, progress * 1.15))))
      : displayText;

  // Balanced scale factor so 9:16, 4:5, 1:1 and 16:9 captions match the preview cleanly.
  const scaleFactor = Math.sqrt((width * height) / (1280 * 720));
  const fontSize = Math.round(style.fontSize * scaleFactor * 0.86);
  const fontString = `${style.fontWeight} ${fontSize}px "${style.fontFamily}", "DM Sans", sans-serif`;

  ctx.save();
  ctx.font = fontString;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (style.letterSpacing) {
    setCanvasLetterSpacing(ctx, style.letterSpacing * scaleFactor);
  }

  // Subtle entrance motion
  let offsetY = 0;
  let alpha = 1;
  if (style.preset === "slide" && elapsed < 0.28) {
    const t = 1 - elapsed / 0.28;
    offsetY = t * 18 * scaleFactor;
    alpha = elapsed / 0.28;
  } else if (style.preset === "pop" && elapsed < 0.2) {
    const t = elapsed / 0.2;
    alpha = Math.min(1, t * 1.25);
  } else if (elapsed < 0.14) {
    alpha = elapsed / 0.14;
  }
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  const maxW = width * 0.84;
  const lines = wrapTextLines(ctx, visibleText, maxW);
  const lineH = fontSize * style.lineHeight;
  const totalTextH = lines.length * lineH;
  const centerY = (style.positionY / 100) * height + offsetY;
  const padX = style.paddingX * scaleFactor;
  const padY = style.paddingY * scaleFactor;

  const lineWidths = lines.map((l) => ctx.measureText(l).width);
  const widest = Math.max(...lineWidths, 40);

  if (style.bgOpacity > 0.01) {
    const boxW = widest + padX * 2;
    const boxH = totalTextH + padY * 1.6;
    const boxX =
      style.align === "left"
        ? width * 0.08
        : style.align === "right"
        ? width * 0.92 - boxW
        : (width - boxW) / 2;
    const boxY = centerY - boxH / 2;

    const hex = style.bgColor.replace("#", "").padEnd(6, "0");
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    ctx.fillStyle = `rgba(${r},${g},${b},${style.bgOpacity})`;
    roundedRect(ctx, boxX, boxY, boxW, boxH, style.bgRadius * scaleFactor);
    ctx.fill();
  }

  if (style.preset === "typewriter") {
    const lastLineIdx = lines.length - 1;
    lines.forEach((line, lineIdx) => {
      const y = centerY - totalTextH / 2 + lineH * (lineIdx + 0.5);
      const lineW = ctx.measureText(line).width;
      const x =
        style.align === "left"
          ? width * 0.08 + padX
          : style.align === "right"
          ? width * 0.92 - padX - lineW
          : (width - lineW) / 2;
      ctx.save();
      if (style.shadowEnabled) {
        ctx.shadowColor = "rgba(0,0,0,0.85)";
        ctx.shadowBlur = 10 * scaleFactor;
        ctx.shadowOffsetY = 2 * scaleFactor;
      }
      if (style.outlineWidth > 0) {
        ctx.lineJoin = "round";
        ctx.strokeStyle = style.outlineColor;
        ctx.lineWidth = style.outlineWidth * scaleFactor * 1.4;
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = style.textColor;
      ctx.fillText(line, x, y);
      if (lineIdx === lastLineIdx) {
        const cursorW = Math.max(2, 2.5 * scaleFactor);
        const cursorH = fontSize * 0.88;
        ctx.shadowColor = "transparent";
        ctx.fillStyle = style.highlightColor;
        ctx.fillRect(x + lineW + 3 * scaleFactor, y - cursorH / 2, cursorW, cursorH);
      }
      ctx.restore();
    });
    ctx.restore();
    return;
  }

  const wordsTiming =
    cue.words && cue.words.length > 0 ? cue.words : buildWordsForCue(cue.text, cue.start, cue.end);

  let runningWordIdx = 0;

  lines.forEach((line, lineIdx) => {
    const lineWords = line.split(/\s+/).filter(Boolean);
    const y = centerY - totalTextH / 2 + lineH * (lineIdx + 0.5);
    const lineW = ctx.measureText(line).width;
    let x =
      style.align === "left"
        ? width * 0.08 + padX
        : style.align === "right"
        ? width * 0.92 - padX - lineW
        : (width - lineW) / 2;

    const spaceW = ctx.measureText(" ").width;

    lineWords.forEach((word) => {
      const wTiming = wordsTiming[runningWordIdx];
      const isLastWord = runningWordIdx === wordsTiming.length - 1;
      const isActiveWord =
        Boolean(wTiming) &&
        sourceTime >= wTiming.start &&
        (isLastWord ? sourceTime <= wTiming.end : sourceTime < wTiming.end);
      const isWordBg = style.preset === "word-bg";
      const isActive =
        isActiveWord &&
        (style.preset === "karaoke" ||
          style.preset === "pop" ||
          style.preset === "glow" ||
          isWordBg);

      const wordW = ctx.measureText(word).width;
      ctx.save();
      if (isActive && (style.preset === "pop" || isWordBg)) {
        const s = isWordBg ? 1.06 : 1.1;
        ctx.translate(x + wordW / 2, y);
        ctx.scale(s, s);
        ctx.translate(-(x + wordW / 2), -y);
      }

      if (isActive && isWordBg) {
        const pillPadX = Math.max(6, fontSize * 0.24);
        const pillPadY = Math.max(3, fontSize * 0.14);
        const pillRadius = Math.max(4, Math.min(14, (style.bgRadius || 10) * scaleFactor * 0.85));
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = 12 * scaleFactor;
        ctx.shadowOffsetY = 2 * scaleFactor;
        ctx.fillStyle = style.highlightColor;
        roundedRect(
          ctx,
          x - pillPadX,
          y - fontSize * 0.52 - pillPadY,
          wordW + pillPadX * 2,
          fontSize * 1.04 + pillPadY * 2,
          pillRadius
        );
        ctx.fill();
        ctx.restore();
      }

      if (style.shadowEnabled && !(isActive && isWordBg)) {
        ctx.shadowColor =
          isActive && style.preset === "glow" ? style.highlightColor : "rgba(0,0,0,0.85)";
        ctx.shadowBlur = isActive && style.preset === "glow" ? 18 * scaleFactor : 10 * scaleFactor;
        ctx.shadowOffsetY = isActive && style.preset === "glow" ? 0 : 2 * scaleFactor;
      }

      if (style.outlineWidth > 0 && !(isActive && isWordBg)) {
        ctx.lineJoin = "round";
        ctx.strokeStyle = style.outlineColor;
        ctx.lineWidth = style.outlineWidth * scaleFactor * 1.4;
        ctx.strokeText(word, x, y);
      }

      ctx.fillStyle =
        isActive && isWordBg
          ? getContrastTextColor(style.highlightColor)
          : isActive
          ? style.highlightColor
          : style.textColor;
      ctx.fillText(word, x, y);
      ctx.restore();

      x += wordW + spaceW;
      runningWordIdx++;
    });
  });

  ctx.restore();
}

export async function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(url)) {
      img.crossOrigin = "anonymous";
    }
    const timer = window.setTimeout(() => resolve(null), 8000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export async function exportCoverPng(
  cover: CoverConfig,
  aspectRatio: ProjectState["aspectRatio"]
): Promise<Blob> {
  const { width, height } = getDimensions(aspectRatio, 1.5);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas não disponível.");

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }
  const bgImage = cover.imageUrl ? await loadImage(cover.imageUrl) : null;
  renderCoverFrame(ctx, width, height, cover, bgImage, 0.5, "cover");

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Falha ao gerar PNG da capa."));
      },
      "image/png",
      0.95
    );
  });
}

export async function exportOutroPng(
  outro: OutroConfig,
  aspectRatio: ProjectState["aspectRatio"]
): Promise<Blob> {
  return exportCoverPng(outroToCoverConfig(outro), aspectRatio);
}

// ---------- AUDIO DECODING & DETERMINISTIC TIMELINE MIXING ----------

async function fetchAndDecodeAudio(url: string): Promise<AudioBuffer | null> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const arrayBuffer = await resp.arrayBuffer();
    if (arrayBuffer.byteLength < 64) return null;

    ctx = new AudioCtx();
    const decoded = await new Promise<AudioBuffer>((resolve, reject) => {
      try {
        const maybePromise = ctx!.decodeAudioData(
          arrayBuffer.slice(0),
          (buf) => resolve(buf),
          (err) => reject(err || new Error("decode failed"))
        );
        if (maybePromise && typeof (maybePromise as Promise<AudioBuffer>).catch === "function") {
          (maybePromise as Promise<AudioBuffer>).catch(reject);
        }
      } catch (err) {
        reject(err);
      }
    });
    return decoded;
  } catch {
    return null;
  } finally {
    if (ctx && ctx.state !== "closed") {
      await ctx.close().catch(() => {});
    }
  }
}

async function mixProjectAudioBuffer(
  project: ProjectState,
  segments: TimelineSegmentMap[],
  outroStart: number,
  outroDuration: number,
  totalDuration: number
): Promise<{ buffer: AudioBuffer | null; hasAudio: boolean }> {
  const sampleRate = 48000;
  const totalFrames = Math.max(1, Math.ceil(totalDuration * sampleRate));

  const wantsMainAudio =
    (project.media.kind === "video" || project.media.kind === "audio") &&
    Boolean(project.media.url) &&
    !project.mainAudio?.muted;
  const wantsOutroAudio =
    Boolean(project.outro?.enabled) &&
    project.outro.mode === "video" &&
    Boolean(project.outro.videoUrl);
  const wantsSoundtrack =
    Boolean(project.soundtrack?.url) && !project.soundtrack?.muted;
  const wantsSfx = Boolean(project.sfx?.url) && !project.sfx?.muted;

  if (!wantsMainAudio && !wantsOutroAudio && !wantsSoundtrack && !wantsSfx) {
    return { buffer: null, hasAudio: false };
  }

  const extraClipUrls = new Set<string>();
  if (wantsMainAudio) {
    for (const seg of segments) {
      if (seg.clip.mediaUrl && seg.clip.mediaUrl !== project.media.url) {
        extraClipUrls.add(seg.clip.mediaUrl);
      }
    }
  }

  const [mainAudio, outroAudio, soundtrackAudio, sfxAudio, extraAudioEntries] = await Promise.all([
    wantsMainAudio && project.media.url ? fetchAndDecodeAudio(project.media.url) : null,
    wantsOutroAudio && project.outro?.videoUrl ? fetchAndDecodeAudio(project.outro.videoUrl) : null,
    wantsSoundtrack && project.soundtrack?.url
      ? fetchAndDecodeAudio(project.soundtrack.url)
      : null,
    wantsSfx && project.sfx?.url ? fetchAndDecodeAudio(project.sfx.url) : null,
    Promise.all(
      Array.from(extraClipUrls).map(async (u) => [u, await fetchAndDecodeAudio(u)] as const)
    ),
  ]);
  const extraAudioMap = new Map<string, AudioBuffer | null>(extraAudioEntries);
  const hasAnyExtraAudio = Array.from(extraAudioMap.values()).some(Boolean);

  if (!mainAudio && !hasAnyExtraAudio && !outroAudio && !soundtrackAudio && !sfxAudio) {
    return { buffer: null, hasAudio: false };
  }

  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
  let scheduledAny = false;

  if (wantsMainAudio) {
    for (const seg of segments) {
      const clipAudio =
        seg.clip.mediaUrl && seg.clip.mediaUrl !== project.media.url
          ? extraAudioMap.get(seg.clip.mediaUrl) || null
          : mainAudio;
      if (!clipAudio || clipAudio.duration <= 0) continue;
      const offset = Math.max(0, seg.clip.sourceStart);
      if (offset >= clipAudio.duration - 0.01) continue;
      const playDur = Math.min(seg.duration, clipAudio.duration - offset);
      if (playDur <= 0.02) continue;

      const src = offline.createBufferSource();
      src.buffer = clipAudio;

      // Apply main audio keyframe volume envelope plus de-click fade at cut junctions.
      const gain = offline.createGain();
      const startAt = Math.max(0, seg.timelineStart);
      scheduleGainEnvelope(gain.gain, project.mainAudio, startAt, playDur, 1, 0.012);

      src.connect(gain);
      gain.connect(offline.destination);
      src.start(startAt, offset, playDur);
      scheduledAny = true;
    }
  }

  if (outroAudio && outroAudio.duration > 0 && outroDuration > 0) {
    const playDur = Math.min(outroDuration, outroAudio.duration);
    if (playDur > 0.02) {
      const src = offline.createBufferSource();
      src.buffer = outroAudio;

      const gain = offline.createGain();
      const fade = Math.min(0.02, playDur / 4);
      const startAt = Math.max(0, outroStart);
      gain.gain.setValueAtTime(0, startAt);
      gain.gain.linearRampToValueAtTime(1, startAt + fade);
      gain.gain.setValueAtTime(1, Math.max(startAt + fade, startAt + playDur - fade));
      gain.gain.linearRampToValueAtTime(0, startAt + playDur);

      src.connect(gain);
      gain.connect(offline.destination);
      src.start(startAt, 0, playDur);
      scheduledAny = true;
    }
  }

  if (soundtrackAudio && soundtrackAudio.duration > 0 && project.soundtrack) {
    const playDur = Math.min(totalDuration, soundtrackAudio.duration);
    if (playDur > 0.02) {
      const src = offline.createBufferSource();
      src.buffer = soundtrackAudio;

      const gain = offline.createGain();
      scheduleGainEnvelope(gain.gain, project.soundtrack, 0, playDur, 0.35, 0);

      src.connect(gain);
      gain.connect(offline.destination);
      src.start(0, 0, playDur);
      scheduledAny = true;
    }
  }

  if (sfxAudio && sfxAudio.duration > 0 && project.sfx) {
    const playDur = Math.min(totalDuration, sfxAudio.duration);
    if (playDur > 0.02) {
      const src = offline.createBufferSource();
      src.buffer = sfxAudio;

      const gain = offline.createGain();
      scheduleGainEnvelope(gain.gain, project.sfx, 0, playDur, 0.75, 0);

      src.connect(gain);
      gain.connect(offline.destination);
      src.start(0, 0, playDur);
      scheduledAny = true;
    }
  }

  if (!scheduledAny) {
    return { buffer: null, hasAudio: false };
  }

  const rendered = await offline.startRendering();
  return { buffer: rendered, hasAudio: true };
}

// ---------- ACCURATE OFFSCREEN VIDEO DECODING ----------

async function loadVideoForExport(url: string, errMsg: string): Promise<HTMLVideoElement> {
  const el = document.createElement("video");
  el.muted = true;
  el.playsInline = true;
  el.preload = "auto";
  el.setAttribute("playsinline", "true");
  el.setAttribute("webkit-playsinline", "true");
  el.setAttribute("aria-hidden", "true");
  if (/^https?:\/\//i.test(url)) {
    el.crossOrigin = "anonymous";
  }

  // Keep attached offscreen in the DOM so browsers never throttle hardware decoding during seeks.
  el.style.position = "fixed";
  el.style.left = "-9999px";
  el.style.top = "-9999px";
  el.style.width = "2px";
  el.style.height = "2px";
  el.style.opacity = "0.001";
  el.style.pointerEvents = "none";
  document.body.appendChild(el);

  el.src = url;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      el.removeEventListener("loadeddata", onReady);
      el.removeEventListener("canplay", onReady);
      el.removeEventListener("error", onError);
      if (err) reject(err);
      else resolve();
    };
    const onReady = () => {
      if (el.readyState >= 2 && el.videoWidth > 0) finish();
    };
    const onError = () => finish(new Error(errMsg));
    const timer = window.setTimeout(() => {
      if (el.readyState >= 2 && el.videoWidth > 0) finish();
      else finish(new Error(errMsg));
    }, 10000);

    el.addEventListener("loadeddata", onReady);
    el.addEventListener("canplay", onReady);
    el.addEventListener("error", onError);
    try {
      el.load();
    } catch {
      // ignore
    }
  });

  return el;
}

async function seekVideoAccurate(el: HTMLVideoElement, targetTime: number): Promise<void> {
  const maxT = Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.008) : targetTime;
  const clamped = Math.max(0, Math.min(maxT, targetTime));

  if (!el.seeking && el.readyState >= 2 && Math.abs(el.currentTime - clamped) <= 0.005) {
    return;
  }

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      el.removeEventListener("seeked", onSeeked);
      el.removeEventListener("error", finish);
      resolve();
    };
    const onSeeked = () => {
      if (!el.seeking && el.readyState >= 2) {
        finish();
      }
    };
    const timer = window.setTimeout(finish, 2200);
    el.addEventListener("seeked", onSeeked);
    el.addEventListener("error", finish, { once: true });
    try {
      el.currentTime = clamped;
    } catch {
      finish();
    }
  });
}

function cleanupVideoElement(el: HTMLVideoElement | null) {
  if (!el) return;
  try {
    el.pause();
    el.removeAttribute("src");
    el.load();
  } catch {
    // ignore
  }
  try {
    if (el.parentNode) el.parentNode.removeChild(el);
  } catch {
    // ignore
  }
}

// ---------- BITRATE & WEBCODECS PROBING ----------

function computeVideoBitrate(width: number, height: number, fps: number): number {
  // High-quality target (~0.22 bpp) keeps subtitle edges razor-sharp without macroblocking.
  const raw = width * height * fps * 0.22;
  return Math.round(Math.max(4_500_000, Math.min(28_000_000, raw)));
}

interface SelectedWebCodecPlan {
  container: "mp4" | "webm";
  videoCodec: string;
  muxerVideoCodec: "avc" | "V_VP9" | "V_VP8";
  audioCodec: string | null;
  muxerAudioCodec: "aac" | "A_OPUS" | null;
  audioBitrate: number;
  videoConfig: VideoEncoderConfig;
  audioConfig: AudioEncoderConfig | null;
  label: string;
}

async function selectWebCodecPlan(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  hasAudio: boolean,
  preferredFormat: "auto" | "mp4" | "webm"
): Promise<SelectedWebCodecPlan | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    return null;
  }

  const canAudioEncode = hasAudio && typeof AudioEncoder !== "undefined" && typeof AudioData !== "undefined";
  const pixels = width * height;

  const tryVideoConfig = async (
    codec: string,
    extra?: Partial<VideoEncoderConfig>
  ): Promise<VideoEncoderConfig | null> => {
    const accelModes: HardwareAcceleration[] = ["no-preference", "prefer-software"];
    for (const hardwareAcceleration of accelModes) {
      const cfg: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        bitrateMode: "variable",
        latencyMode: "quality",
        ...extra,
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) return res.config || cfg;
      } catch {
        // try without optional bitrateMode / latencyMode for older implementations
        const minimal: VideoEncoderConfig = {
          codec,
          width,
          height,
          bitrate,
          framerate: fps,
          hardwareAcceleration,
          ...extra,
        };
        try {
          const res = await VideoEncoder.isConfigSupported(minimal);
          if (res.supported) return res.config || minimal;
        } catch {
          // continue
        }
      }
    }
    return null;
  };

  const tryAudioConfig = async (codec: string, audioBitrate: number): Promise<AudioEncoderConfig | null> => {
    if (!canAudioEncode) return null;
    const cfg: AudioEncoderConfig = {
      codec,
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: audioBitrate,
    };
    try {
      const res = await AudioEncoder.isConfigSupported(cfg);
      if (res.supported) return res.config || cfg;
    } catch {
      // ignore
    }
    return null;
  };

  const tryMp4 = async (): Promise<SelectedWebCodecPlan | null> => {
    const h264Candidates =
      pixels > 2_100_000
        ? ["avc1.640033", "avc1.4d0033", "avc1.640032"]
        : ["avc1.64002a", "avc1.640028", "avc1.4d002a", "avc1.42e028", "avc1.42001f"];

    let videoConfig: VideoEncoderConfig | null = null;
    let chosenCodec = "";
    for (const c of h264Candidates) {
      const supported = await tryVideoConfig(c, { avc: { format: "avc" } });
      if (supported) {
        videoConfig = supported;
        chosenCodec = c;
        break;
      }
    }
    if (!videoConfig) return null;

    if (canAudioEncode) {
      const aacCfg = await tryAudioConfig("mp4a.40.2", 192_000);
      if (aacCfg) {
        return {
          container: "mp4",
          videoCodec: chosenCodec,
          muxerVideoCodec: "avc",
          audioCodec: "mp4a.40.2",
          muxerAudioCodec: "aac",
          audioBitrate: 192_000,
          videoConfig,
          audioConfig: aacCfg,
          label: "MP4 (H.264 + AAC)",
        };
      }
      // If AAC isn't available (e.g. some Linux Chromium builds) and user chose "auto", let WebM (VP9+Opus) win.
      if (preferredFormat === "auto") return null;
      return {
        container: "mp4",
        videoCodec: chosenCodec,
        muxerVideoCodec: "avc",
        audioCodec: null,
        muxerAudioCodec: null,
        audioBitrate: 0,
        videoConfig,
        audioConfig: null,
        label: "MP4 (H.264)",
      };
    }

    return {
      container: "mp4",
      videoCodec: chosenCodec,
      muxerVideoCodec: "avc",
      audioCodec: null,
      muxerAudioCodec: null,
      audioBitrate: 0,
      videoConfig,
      audioConfig: null,
      label: "MP4 (H.264)",
    };
  };

  const tryWebm = async (): Promise<SelectedWebCodecPlan | null> => {
    const webmCandidates: Array<{ codec: string; muxer: "V_VP9" | "V_VP8"; label: string }> = [
      { codec: "vp09.00.40.08", muxer: "V_VP9", label: "VP9" },
      { codec: "vp09.00.31.08", muxer: "V_VP9", label: "VP9" },
      { codec: "vp09.00.10.08", muxer: "V_VP9", label: "VP9" },
      { codec: "vp8", muxer: "V_VP8", label: "VP8" },
    ];

    let videoConfig: VideoEncoderConfig | null = null;
    let chosen: { codec: string; muxer: "V_VP9" | "V_VP8"; label: string } | null = null;
    for (const cand of webmCandidates) {
      const supported = await tryVideoConfig(cand.codec);
      if (supported) {
        videoConfig = supported;
        chosen = cand;
        break;
      }
    }
    if (!videoConfig || !chosen) return null;

    if (canAudioEncode) {
      const opusCfg = await tryAudioConfig("opus", 160_000);
      if (opusCfg) {
        return {
          container: "webm",
          videoCodec: chosen.codec,
          muxerVideoCodec: chosen.muxer,
          audioCodec: "opus",
          muxerAudioCodec: "A_OPUS",
          audioBitrate: 160_000,
          videoConfig,
          audioConfig: opusCfg,
          label: `WebM (${chosen.label} + Opus)`,
        };
      }
    }

    return {
      container: "webm",
      videoCodec: chosen.codec,
      muxerVideoCodec: chosen.muxer,
      audioCodec: null,
      muxerAudioCodec: null,
      audioBitrate: 0,
      videoConfig,
      audioConfig: null,
      label: `WebM (${chosen.label})`,
    };
  };

  if (preferredFormat === "webm") {
    return (await tryWebm()) || (await tryMp4());
  }
  return (await tryMp4()) || (await tryWebm());
}

async function encodeAudioRange(
  audioEncoder: AudioEncoder,
  audioBuffer: AudioBuffer,
  startSample: number,
  endSample: number,
  chunkFrames: number,
  signal?: AbortSignal,
  getError?: () => Error | null
): Promise<number> {
  const sampleRate = audioBuffer.sampleRate;
  const totalSamples = audioBuffer.length;
  const clampedEnd = Math.min(totalSamples, endSample);
  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;

  let offset = startSample;
  while (offset < clampedEnd) {
    if (signal?.aborted) throw new Error("Exportação cancelada.");
    const encErr = getError?.();
    if (encErr) throw encErr;

    const frames = Math.min(chunkFrames, totalSamples - offset);
    if (frames <= 0) break;
    const planar = new Float32Array(frames * 2);
    planar.set(left.subarray(offset, offset + frames), 0);
    planar.set(right.subarray(offset, offset + frames), frames);

    const data = new AudioData({
      format: "f32-planar",
      sampleRate,
      numberOfFrames: frames,
      numberOfChannels: 2,
      timestamp: Math.round((offset / sampleRate) * 1_000_000),
      data: planar,
    });

    audioEncoder.encode(data);
    data.close();
    offset += frames;

    // Backpressure prevents memory spikes on long videos.
    while (audioEncoder.encodeQueueSize > 16) {
      if (signal?.aborted) throw new Error("Exportação cancelada.");
      const e = getError?.();
      if (e) throw e;
      await new Promise((r) => setTimeout(r, 4));
    }
  }
  return offset;
}

async function exportWithWebCodecs(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  fps: number,
  totalDuration: number,
  audioBuffer: AudioBuffer | null,
  plan: SelectedWebCodecPlan,
  drawFrameAt: (timelineT: number) => Promise<void>,
  onProgress?: (pct: number) => void,
  onStatus?: (label: string) => void,
  signal?: AbortSignal
): Promise<ExportVideoResult> {
  const hasMuxedAudio = Boolean(audioBuffer && plan.audioConfig && plan.muxerAudioCodec);

  let encoderError: Error | null = null;
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;

  const mp4Target = plan.container === "mp4" ? new Mp4ArrayBufferTarget() : null;
  const webmTarget = plan.container === "webm" ? new WebmArrayBufferTarget() : null;

  const mp4Muxer =
    plan.container === "mp4" && mp4Target
      ? new Mp4Muxer({
          target: mp4Target,
          fastStart: "in-memory",
          video: {
            codec: "avc",
            width,
            height,
            frameRate: fps,
          },
          audio:
            hasMuxedAudio && plan.muxerAudioCodec === "aac"
              ? {
                  codec: "aac",
                  numberOfChannels: 2,
                  sampleRate: 48000,
                }
              : undefined,
        })
      : null;

  const webmMuxer =
    plan.container === "webm" && webmTarget
      ? new WebmMuxer({
          target: webmTarget,
          video: {
            codec: plan.muxerVideoCodec,
            width,
            height,
            frameRate: fps,
          },
          audio:
            hasMuxedAudio && plan.muxerAudioCodec === "A_OPUS"
              ? {
                  codec: "A_OPUS",
                  numberOfChannels: 2,
                  sampleRate: 48000,
                }
              : undefined,
        })
      : null;

  try {
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
        else if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure(plan.videoConfig);

    const audioChunkFrames = plan.muxerAudioCodec === "A_OPUS" ? 960 : 1024;
    let audioCursorSample = 0;

    if (hasMuxedAudio && audioBuffer && plan.audioConfig) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          if (mp4Muxer) mp4Muxer.addAudioChunk(chunk, meta);
          else if (webmMuxer) webmMuxer.addAudioChunk(chunk, meta);
        },
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure(plan.audioConfig);
    }

    onStatus?.(`Renderizando quadros (${plan.label})...`);
    const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);
    const keyFrameInterval = Math.max(1, fps); // 1 keyframe per second for crisp scrubbing

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new Error("Exportação cancelada.");
      if (encoderError) throw encoderError;

      const t = Math.min(totalDuration, i / fps);
      await drawFrameAt(t);

      const timestampUs = Math.round((i * 1_000_000) / fps);
      const frame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      videoEncoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();

      // Interleave audio chunks slightly ahead of video time for smooth muxing and low memory.
      if (audioEncoder && audioBuffer && audioCursorSample < audioBuffer.length) {
        const targetSample = Math.ceil((t + 0.15) * audioBuffer.sampleRate);
        audioCursorSample = await encodeAudioRange(
          audioEncoder,
          audioBuffer,
          audioCursorSample,
          targetSample,
          audioChunkFrames,
          signal,
          () => encoderError
        );
      }

      while (videoEncoder.encodeQueueSize > 8) {
        if (signal?.aborted) throw new Error("Exportação cancelada.");
        if (encoderError) throw encoderError;
        await new Promise((r) => setTimeout(r, 4));
      }

      const pct = Math.min(96, Math.round(((i + 1) / totalFrames) * 96));
      onProgress?.(pct);

      // Yield occasionally so progress bar & cancel button stay responsive.
      if (i % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (audioEncoder && audioBuffer && audioCursorSample < audioBuffer.length) {
      await encodeAudioRange(
        audioEncoder,
        audioBuffer,
        audioCursorSample,
        audioBuffer.length,
        audioChunkFrames,
        signal,
        () => encoderError
      );
    }

    onStatus?.("Finalizando arquivo de vídeo...");
    await Promise.all([
      videoEncoder.flush(),
      audioEncoder ? audioEncoder.flush() : Promise.resolve(),
    ]);
    if (encoderError) throw encoderError;

    if (mp4Muxer && mp4Target) {
      mp4Muxer.finalize();
      return {
        blob: new Blob([mp4Target.buffer], { type: "video/mp4" }),
        ext: "mp4",
        hasAudio: hasMuxedAudio,
        codecLabel: plan.label,
      };
    }

    if (webmMuxer && webmTarget) {
      webmMuxer.finalize();
      return {
        blob: new Blob([webmTarget.buffer], { type: "video/webm" }),
        ext: "webm",
        hasAudio: hasMuxedAudio,
        codecLabel: plan.label,
      };
    }

    throw new Error("Falha ao finalizar arquivo de vídeo.");
  } finally {
    try {
      if (videoEncoder && videoEncoder.state !== "closed") videoEncoder.close();
    } catch {
      // ignore
    }
    try {
      if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close();
    } catch {
      // ignore
    }
  }
}

// ---------- HARDENED MEDIARECORDER FALLBACK (WITH REAL AUDIO + CLOCK SYNC) ----------

function pickRecorderMimeType(
  hasAudio: boolean,
  preferredFormat: "auto" | "mp4" | "webm"
): { mimeType: string; ext: "webm" | "mp4" } {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("Seu navegador não suporta exportação de vídeo.");
  }

  const mp4List = hasAudio
    ? [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4;codecs=avc1,mp4a.40.2",
        "video/mp4",
      ]
    : ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4"];

  const webmList = hasAudio
    ? [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ]
    : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

  const ordered = preferredFormat === "mp4" ? [...mp4List, ...webmList] : [...webmList, ...mp4List];
  for (const mime of ordered) {
    try {
      if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(mime)) {
        return { mimeType: mime, ext: mime.startsWith("video/mp4") ? "mp4" : "webm" };
      }
    } catch {
      // ignore
    }
  }
  return { mimeType: "", ext: "webm" };
}

async function exportWithMediaRecorder(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  fps: number,
  totalDuration: number,
  audioBuffer: AudioBuffer | null,
  preferredFormat: "auto" | "mp4" | "webm",
  drawFrameAt: (timelineT: number) => Promise<void>,
  onProgress?: (pct: number) => void,
  onStatus?: (label: string) => void,
  signal?: AbortSignal
): Promise<ExportVideoResult> {
  if (typeof canvas.captureStream !== "function") {
    throw new Error("Este navegador não suporta exportação de vídeo pelo canvas.");
  }

  onStatus?.("Renderizando em tempo real (com áudio)...");

  // Render frame 0 before starting the recorder so the opening frame is never blank.
  await drawFrameAt(0);

  // Manual frame push avoids duplicate/dropped frames during slow video seeks.
  const canvasStream = canvas.captureStream(0);
  const videoTrack = canvasStream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };
  const useManualPush = typeof videoTrack?.requestFrame === "function";

  const stream = useManualPush ? canvasStream : canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  let hasAudioTrack = false;

  if (audioBuffer) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume().catch(() => {});
      }
      const dest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = audioBuffer;
      audioSource.connect(dest);
      const track = dest.stream.getAudioTracks()[0];
      if (track) {
        stream.addTrack(track);
        hasAudioTrack = true;
      }
    }
  }

  const { mimeType, ext } = pickRecorderMimeType(hasAudioTrack, preferredFormat);
  const videoBitsPerSecond = computeVideoBitrate(width, height, fps);
  const recorderOptions: MediaRecorderOptions = {
    videoBitsPerSecond,
    ...(hasAudioTrack ? { audioBitsPerSecond: 192_000 } : {}),
    ...(mimeType ? { mimeType } : {}),
  };

  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const outMime = ext === "mp4" ? "video/mp4" : "video/webm";
  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType || outMime }));
    recorder.onerror = () => reject(new Error("Erro durante a codificação do vídeo."));
  });

  try {
    recorder.start(250);
    if (useManualPush) videoTrack.requestFrame?.();

    const startWallMs = performance.now();
    const startAudioTime = audioCtx ? audioCtx.currentTime : 0;
    audioSource?.start(startAudioTime);

    const frameIntervalMs = 1000 / fps;
    let nextFrameMs = startWallMs;

    while (true) {
      if (signal?.aborted) {
        if (recorder.state !== "inactive") recorder.stop();
        throw new Error("Exportação cancelada.");
      }

      const elapsedSec = audioCtx
        ? Math.max(0, audioCtx.currentTime - startAudioTime)
        : (performance.now() - startWallMs) / 1000;

      if (elapsedSec >= totalDuration) break;

      await drawFrameAt(Math.min(totalDuration, elapsedSec));
      if (useManualPush) videoTrack.requestFrame?.();

      onProgress?.(Math.min(98, Math.round((elapsedSec / Math.max(0.1, totalDuration)) * 98)));

      nextFrameMs += frameIntervalMs;
      const waitMs = nextFrameMs - performance.now();
      if (waitMs > 2) {
        await new Promise((r) => setTimeout(r, waitMs));
      } else {
        // Resync target if seek took longer than one frame interval.
        nextFrameMs = performance.now();
      }
    }

    await drawFrameAt(totalDuration);
    if (useManualPush) videoTrack.requestFrame?.();
    onStatus?.("Finalizando arquivo de vídeo...");

    if (recorder.state !== "inactive") recorder.stop();
    const blob = await donePromise;
    return {
      blob,
      ext,
      hasAudio: hasAudioTrack,
      codecLabel: ext === "mp4" ? "MP4 (MediaRecorder)" : "WebM (MediaRecorder)",
    };
  } finally {
    try {
      audioSource?.stop();
    } catch {
      // ignore
    }
    if (audioCtx && audioCtx.state !== "closed") {
      await audioCtx.close().catch(() => {});
    }
    stream.getTracks().forEach((t) => t.stop());
    if (stream !== canvasStream) {
      canvasStream.getTracks().forEach((t) => t.stop());
    }
  }
}

// ---------- AUDIO-ONLY VISUALIZER (MATCHES PREVIEW) ----------

function drawAudioVisualizer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  waveform: number[],
  sourceTime: number
) {
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(0, 0, width, height);

  const bars = waveform.slice(0, 32);
  if (bars.length > 0) {
    const scaleFactor = Math.sqrt((width * height) / (1280 * 720));
    const barW = Math.max(4, 6 * scaleFactor);
    const gap = Math.max(3, 4 * scaleFactor);
    const maxH = 72 * scaleFactor;
    const totalW = bars.length * barW + (bars.length - 1) * gap;
    const startX = (width - totalW) / 2;
    const centerY = height / 2;

    ctx.fillStyle = "rgba(251, 191, 36, 0.85)";
    bars.forEach((v, idx) => {
      const pulse = 0.8 + Math.sin(sourceTime * 8 + idx) * 0.2;
      const h = Math.max(10 * scaleFactor, v * maxH * pulse);
      const x = startX + idx * (barW + gap);
      roundedRect(ctx, x, centerY - h / 2, barW, h, barW / 2);
      ctx.fill();
    });
  }
  ctx.restore();
}

interface LoadedOverlayAsset {
  img: HTMLImageElement | null;
  gifFrames?: Array<{ bitmap: ImageBitmap; endSec: number }>;
  gifTotalSec?: number;
}

function getSafeOverlayFetchUrl(item: OverlayItem): string {
  try {
    const parsed = new URL(item.url);
    if (parsed.protocol === "https:" && /^(media\d*|i)\.giphy\.com$/i.test(parsed.hostname)) {
      return apiUrl(`/api/proxy-image?url=${encodeURIComponent(item.url)}`);
    }
  } catch {
    // blob:/data:/relative URL
  }
  return item.url;
}

async function loadOverlayAsset(item: OverlayItem): Promise<LoadedOverlayAsset> {
  const fetchUrl = getSafeOverlayFetchUrl(item);

  // Decode animated GIF frames when browser supports ImageDecoder
  const ImageDecoderCtor = (
    globalThis as unknown as {
      ImageDecoder?: new (init: { data: BufferSource; type: string }) => {
        tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
        decode: (opts: { frameIndex: number }) => Promise<{
          image: VideoFrame;
          complete: boolean;
        }>;
        close: () => void;
      };
    }
  ).ImageDecoder;

  if (item.kind === "gif" && ImageDecoderCtor) {
    try {
      const resp = await fetch(fetchUrl);
      if (resp.ok) {
        const buf = await resp.arrayBuffer();
        const decoder = new ImageDecoderCtor({ data: buf, type: "image/gif" });
        await decoder.tracks.ready;
        const count = Math.min(90, decoder.tracks.selectedTrack?.frameCount || 0);
        if (count > 1) {
          const gifFrames: Array<{ bitmap: ImageBitmap; endSec: number }> = [];
          let acc = 0;
          for (let i = 0; i < count; i++) {
            const { image } = await decoder.decode({ frameIndex: i });
            const durSec = Math.max(0.02, (image.duration || 100000) / 1_000_000);
            acc += durSec;
            const bitmap = await createImageBitmap(image);
            image.close();
            gifFrames.push({ bitmap, endSec: acc });
          }
          decoder.close();
          if (gifFrames.length > 0) {
            return { img: null, gifFrames, gifTotalSec: Math.max(0.05, acc) };
          }
        } else {
          decoder.close();
        }
      }
    } catch {
      // fall through to standard <img> loader
    }
  }

  try {
    const img = await loadImage(fetchUrl);
    return { img };
  } catch {
    return { img: null };
  }
}

function drawOverlaysOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlays: OverlayItem[],
  overlayAssets: Map<string, LoadedOverlayAsset>,
  timelineT: number
) {
  for (const ov of overlays) {
    if (timelineT < ov.start || timelineT > ov.end) continue;
    const asset = overlayAssets.get(ov.id);
    if (!asset) continue;

    let drawable: CanvasImageSource | null = asset.img;
    let natW = asset.img?.naturalWidth || 0;
    let natH = asset.img?.naturalHeight || 0;

    if (asset.gifFrames && asset.gifFrames.length > 0 && asset.gifTotalSec) {
      const localT = Math.max(0, timelineT - ov.start) % asset.gifTotalSec;
      const frame =
        asset.gifFrames.find((f) => localT <= f.endSec) ||
        asset.gifFrames[asset.gifFrames.length - 1];
      drawable = frame.bitmap;
      natW = frame.bitmap.width;
      natH = frame.bitmap.height;
    }

    if (!drawable || natW <= 0 || natH <= 0) continue;

    const ar = ov.aspectRatio && ov.aspectRatio > 0 ? ov.aspectRatio : natW / natH;
    const drawW = Math.max(12, width * Math.max(0.05, Math.min(1.5, ov.scale || 0.3)));
    const drawH = drawW / Math.max(0.1, ar);
    const cx = (ov.x / 100) * width;
    const cy = (ov.y / 100) * height;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, ov.opacity ?? 1));
    ctx.translate(cx, cy);
    ctx.rotate(((ov.rotation || 0) * Math.PI) / 180);
    ctx.drawImage(drawable, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }
}

// ---------- MAIN EXPORT ENTRYPOINT ----------

export async function exportBurnedWebM(
  project: ProjectState,
  options: ExportVideoOptions = {}
): Promise<ExportVideoResult> {
  const {
    scale = 1,
    fps = 30,
    format = "auto",
    onProgress,
    onStatus,
    signal,
  } = options;

  const { width, height } = getDimensions(project.aspectRatio, scale);
  const { segments, coverDuration, outroStart, outroDuration, totalDuration } =
    buildTimelineSegments(project);

  onStatus?.("Carregando fontes e mídia...");
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas 2D indisponível neste navegador.");

  const overlayList = project.overlays || [];
  const [coverImg, outroImg, demoImg, overlayEntries] = await Promise.all([
    project.cover.imageUrl ? loadImage(project.cover.imageUrl) : Promise.resolve(null),
    project.outro?.enabled && project.outro.mode === "image" && project.outro.imageUrl
      ? loadImage(project.outro.imageUrl)
      : Promise.resolve(null),
    loadImage(DEMO_SPEAKER_IMAGE),
    Promise.all(overlayList.map(async (ov) => [ov.id, await loadOverlayAsset(ov)] as const)),
  ]);
  const overlayAssets = new Map<string, LoadedOverlayAsset>(overlayEntries);

  let videoEl: HTMLVideoElement | null = null;
  let outroVideoEl: HTMLVideoElement | null = null;
  const extraVideoEls = new Map<string, HTMLVideoElement>();

  try {
    if (project.media.kind === "video" && project.media.url) {
      videoEl = await loadVideoForExport(
        project.media.url,
        "Erro ao carregar vídeo para exportação."
      );
    }

    for (const seg of segments) {
      const clipUrl = seg.clip.mediaUrl;
      if (
        clipUrl &&
        clipUrl !== project.media.url &&
        (seg.clip.mediaKind || "video") === "video" &&
        !extraVideoEls.has(clipUrl)
      ) {
        try {
          const el = await loadVideoForExport(
            clipUrl,
            "Erro ao carregar vídeo adicional para exportação."
          );
          extraVideoEls.set(clipUrl, el);
        } catch {
          // skip unreadable extra clip
        }
      }
    }

    if (project.outro?.enabled && project.outro.mode === "video" && project.outro.videoUrl) {
      try {
        outroVideoEl = await loadVideoForExport(
          project.outro.videoUrl,
          "Erro ao carregar vídeo de finalização (CTA)."
        );
      } catch {
        outroVideoEl = null;
      }
    }

    if (signal?.aborted) throw new Error("Exportação cancelada.");

    onStatus?.("Preparando e sincronizando áudio...");
    const { buffer: audioBuffer, hasAudio } = await mixProjectAudioBuffer(
      project,
      segments,
      outroStart,
      outroDuration,
      totalDuration
    );

    if (signal?.aborted) throw new Error("Exportação cancelada.");

    const scaleFactor = Math.sqrt((width * height) / (1280 * 720));

    const drawFrameAt = async (timelineT: number) => {
      ctx.save();
      ctx.filter = "none";
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#0D0E11";
      ctx.fillRect(0, 0, width, height);

      if (project.cover.enabled && timelineT < coverDuration) {
        const p = Math.min(1, timelineT / Math.max(0.2, coverDuration));
        renderCoverFrame(ctx, width, height, project.cover, coverImg, p, "cover");
        ctx.restore();
        return;
      }

      if (project.outro?.enabled && outroDuration > 0 && timelineT >= outroStart) {
        const localOutroT = Math.max(0, timelineT - outroStart);
        const p = Math.min(1, localOutroT / Math.max(0.2, outroDuration));
        if (project.outro.mode === "video" && outroVideoEl) {
          await seekVideoAccurate(outroVideoEl, localOutroT);
          ctx.save();
          if (project.outro.transition === "fade" && p < 0.16) {
            ctx.globalAlpha = p / 0.16;
          } else if (project.outro.transition === "zoom" && p < 0.22) {
            const t = 1 - p / 0.22;
            const s = 1 + t * 0.06;
            ctx.translate(width / 2, height / 2);
            ctx.scale(s, s);
            ctx.translate(-width / 2, -height / 2);
            ctx.globalAlpha = 1 - t * 0.7;
          } else if (project.outro.transition === "slide" && p < 0.2) {
            const t = 1 - p / 0.2;
            ctx.translate(0, t * height * 0.05);
            ctx.globalAlpha = 1 - t * 0.6;
          } else if (project.outro.transition === "blur" && p < 0.24) {
            const t = 1 - p / 0.24;
            ctx.filter = `blur(${(t * 10 * scaleFactor).toFixed(1)}px)`;
            ctx.globalAlpha = 1 - t * 0.6;
          }
          if (outroVideoEl.videoWidth > 0 && outroVideoEl.videoHeight > 0) {
            drawCoverImage(
              ctx,
              width,
              height,
              outroVideoEl,
              outroVideoEl.videoWidth,
              outroVideoEl.videoHeight
            );
          }
          ctx.restore();
          if (project.outro.transition === "fade-black" && p < 0.22) {
            ctx.fillStyle = `rgba(0,0,0,${1 - p / 0.22})`;
            ctx.fillRect(0, 0, width, height);
          }
        } else {
          renderCoverFrame(
            ctx,
            width,
            height,
            outroToCoverConfig(project.outro),
            outroImg,
            p,
            "outro"
          );
        }
        ctx.restore();
        return;
      }

      const activeSeg =
        segments.find((s) => timelineT >= s.timelineStart && timelineT <= s.timelineEnd) ||
        segments[segments.length - 1];
      if (!activeSeg) {
        ctx.restore();
        return;
      }

      const localT = Math.max(0, timelineT - activeSeg.timelineStart);
      const sourceTime = activeSeg.clip.sourceStart + localT;

      const transDur = Math.min(activeSeg.duration * 0.45, activeSeg.clip.transitionDuration || 0.5);
      const inTrans = activeSeg.clip.transitionIn !== "none" && localT < transDur;
      const transP = inTrans ? Math.max(0, Math.min(1, localT / Math.max(0.05, transDur))) : 1;

      ctx.save();
      if (inTrans) {
        if (activeSeg.clip.transitionIn === "crossfade") ctx.globalAlpha = transP;
        if (activeSeg.clip.transitionIn === "zoom") {
          const s = 1.09 - transP * 0.09;
          ctx.globalAlpha = Math.max(0.3, transP);
          ctx.translate(width / 2, height / 2);
          ctx.scale(s, s);
          ctx.translate(-width / 2, -height / 2);
        }
        if (activeSeg.clip.transitionIn === "slide-left") {
          ctx.translate((1 - transP) * width * 0.14, 0);
          ctx.globalAlpha = Math.max(0.2, transP);
        }
        if (activeSeg.clip.transitionIn === "blur") {
          ctx.filter = `blur(${((1 - transP) * 10 * scaleFactor).toFixed(1)}px)`;
          ctx.globalAlpha = Math.max(0.25, transP);
        }
      }

      const activeVideoEl =
        activeSeg.clip.mediaUrl && activeSeg.clip.mediaUrl !== project.media.url
          ? extraVideoEls.get(activeSeg.clip.mediaUrl) || videoEl
          : videoEl;

      if (activeVideoEl) {
        await seekVideoAccurate(activeVideoEl, sourceTime);
        if (activeVideoEl.videoWidth > 0 && activeVideoEl.videoHeight > 0) {
          drawCoverImage(
            ctx,
            width,
            height,
            activeVideoEl,
            activeVideoEl.videoWidth,
            activeVideoEl.videoHeight
          );
        }
      } else if (demoImg) {
        const kenBurns = 1 + (sourceTime / Math.max(1, project.media.duration)) * 0.05;
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(kenBurns, kenBurns);
        ctx.translate(-width / 2, -height / 2);
        drawCoverImage(ctx, width, height, demoImg, demoImg.naturalWidth, demoImg.naturalHeight);
        ctx.restore();
        if (project.media.kind === "audio") {
          drawAudioVisualizer(ctx, width, height, project.waveform, sourceTime);
        }
      }

      ctx.restore();

      if (inTrans && activeSeg.clip.transitionIn === "fade-black") {
        ctx.fillStyle = `rgba(0,0,0,${1 - transP})`;
        ctx.fillRect(0, 0, width, height);
      }

      // Bottom subtle contrast gradient (matches live preview)
      const bottomGrad = ctx.createLinearGradient(0, height * 0.66, 0, height);
      bottomGrad.addColorStop(0, "rgba(0,0,0,0)");
      bottomGrad.addColorStop(1, "rgba(0,0,0,0.48)");
      ctx.fillStyle = bottomGrad;
      ctx.fillRect(0, height * 0.66, width, height * 0.34);

      const activeCue = project.cues.find((c) => sourceTime >= c.start && sourceTime <= c.end);
      if (activeCue) {
        renderCaptionOnCanvas(ctx, width, height, activeCue, sourceTime, project.style);
      }

      if (overlayList.length > 0) {
        drawOverlaysOnCanvas(ctx, width, height, overlayList, overlayAssets, timelineT);
      }

      ctx.restore();
    };

    const targetBitrate = computeVideoBitrate(width, height, fps);
    const plan = await selectWebCodecPlan(width, height, fps, targetBitrate, hasAudio, format);

    if (plan) {
      try {
        const result = await exportWithWebCodecs(
          canvas,
          width,
          height,
          fps,
          totalDuration,
          audioBuffer,
          plan,
          drawFrameAt,
          onProgress,
          onStatus,
          signal
        );
        onProgress?.(100);
        return result;
      } catch (err) {
        if ((err as Error)?.message === "Exportação cancelada." || signal?.aborted) {
          throw err;
        }
        // Gracefully fall back to hardened MediaRecorder if WebCodecs hits a driver/codec error.
      }
    }

    const fallbackResult = await exportWithMediaRecorder(
      canvas,
      width,
      height,
      fps,
      totalDuration,
      audioBuffer,
      format,
      drawFrameAt,
      onProgress,
      onStatus,
      signal
    );
    onProgress?.(100);
    return fallbackResult;
  } finally {
    cleanupVideoElement(videoEl);
    cleanupVideoElement(outroVideoEl);
    extraVideoEls.forEach((el) => cleanupVideoElement(el));
    overlayAssets.forEach((asset) => {
      asset.gifFrames?.forEach((f) => {
        try {
          f.bitmap.close();
        } catch {
          // ignore
        }
      });
    });
  }
}
