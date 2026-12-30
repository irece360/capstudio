import type {
  CaptionCue,
  CaptionStyle,
  CoverConfig,
  OutroConfig,
  ProjectState,
  TimelineSegmentMap,
} from "../types";
import { ASPECT_RATIOS, DEMO_SPEAKER_IMAGE } from "../constants/presets";
import { applyTextCase, buildWordsForCue, getContrastTextColor } from "./time";

export function getDimensions(aspectRatio: ProjectState["aspectRatio"], scale = 1) {
  const found = ASPECT_RATIOS.find((a) => a.id === aspectRatio) || ASPECT_RATIOS[0];
  return {
    width: Math.round(found.width * scale),
    height: Math.round(found.height * scale),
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
  if (!img || sourceW === 0 || sourceH === 0) return;
  const scale = Math.max(width / sourceW, height / sourceH);
  const drawW = sourceW * scale;
  const drawH = sourceH * scale;
  const dx = (width - drawW) / 2;
  const dy = (height - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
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

export function renderCoverFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cover: CoverConfig,
  bgImage: HTMLImageElement | null,
  progress = 0.5 // 0..1 inside cover duration for subtle intro transition
) {
  ctx.save();
  ctx.fillStyle = cover.backdropColor || "#0D0E11";
  ctx.fillRect(0, 0, width, height);

  // Subtle entrance/exit transition
  let alpha = 1;
  let scale = 1;
  let translateY = 0;
  let blackExit = 0;
  let blurPx = 0;
  if (cover.transition === "fade") {
    if (progress < 0.14) alpha = progress / 0.14;
    else if (progress > 0.86) alpha = (1 - progress) / 0.14;
  } else if (cover.transition === "fade-black") {
    if (progress > 0.72) blackExit = (progress - 0.72) / 0.28;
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

  // Procedural Cover Texture Overlay
  const intensity = Math.max(0.05, Math.min(1, cover.textureIntensity ?? 0.45));
  if (cover.texture === "grain" || cover.texture === "paper") {
    const tile = document.createElement("canvas");
    tile.width = 160;
    tile.height = 160;
    const tctx = tile.getContext("2d");
    if (tctx) {
      const imgData = tctx.createImageData(160, 160);
      const d = imgData.data;
      const spread = cover.texture === "paper" ? 120 : 255;
      for (let i = 0; i < d.length; i += 4) {
        const v = cover.texture === "paper" ? 135 + Math.random() * 80 : Math.random() * spread;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = Math.round(intensity * (cover.texture === "paper" ? 42 : 55));
      }
      tctx.putImageData(imgData, 0, 0);
      const pat = ctx.createPattern(tile, "repeat");
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, width, height);
      }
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
  const scaleFactor = Math.min(width / 1280, height / 720);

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

  const kickerSize = Math.round(kStyle.fontSize * Math.max(0.75, scaleFactor));
  const titleFontSize = Math.round(tStyle.fontSize * Math.max(0.68, scaleFactor));
  const subSize = Math.round(sStyle.fontSize * Math.max(0.75, scaleFactor));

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

  const blockH =
    (cover.kicker.trim() ? kickerSize + 20 : 0) +
    titleLines.length * lineH +
    (subLines.length > 0 ? 18 + subLines.length * subSize * 1.35 : 0);
  let cursorY = height / 2 - blockH / 2 + (cover.kicker.trim() ? kickerSize : titleFontSize * 0.85);

  if (cover.kicker.trim()) {
    ctx.font = `${kStyle.fontWeight} ${kickerSize}px "${kStyle.fontFamily}", "DM Sans", sans-serif`;
    ctx.fillStyle = kStyle.color;
    ctx.fillText(applyTextCase(cover.kicker, kStyle.textCase), anchorX, cursorY);
    cursorY += 20 + titleFontSize * 0.85;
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
    cursorY += 10;
    subLines.forEach((line) => {
      ctx.fillText(line, anchorX, cursorY);
      cursorY += subSize * 1.35;
    });
  }

  if (blackExit > 0.01) {
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, blackExit)})`;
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

  // For typewriter reveal
  const visibleText =
    style.preset === "typewriter"
      ? displayText.slice(0, Math.max(1, Math.ceil(displayText.length * Math.min(1, progress * 1.15))))
      : displayText;

  const scaleFactor = height / 720;
  const fontSize = Math.round(style.fontSize * scaleFactor * 0.82);
  const fontString = `${style.fontWeight} ${fontSize}px "${style.fontFamily}", "DM Sans", sans-serif`;

  ctx.save();
  ctx.font = fontString;
  ctx.textBaseline = "middle";

  // Subtle entrance motion
  let offsetY = 0;
  let alpha = 1;
  if (style.preset === "slide" && elapsed < 0.28) {
    const t = 1 - elapsed / 0.28;
    offsetY = t * 18 * scaleFactor;
    alpha = elapsed / 0.28;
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
        ctx.shadowColor = isActive && style.preset === "glow" ? style.highlightColor : "rgba(0,0,0,0.85)";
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
    const timer = window.setTimeout(() => resolve(null), 6000);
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

export async function exportCoverPng(cover: CoverConfig, aspectRatio: ProjectState["aspectRatio"]): Promise<Blob> {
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
  renderCoverFrame(ctx, width, height, cover, bgImage, 0.5);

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

function pickSupportedVideoMimeType(): { mimeType: string; ext: "webm" | "mp4" } {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("Seu navegador não suporta gravação de vídeo via MediaRecorder.");
  }
  const candidates: Array<{ mime: string; ext: "webm" | "mp4" }> = [
    { mime: "video/webm;codecs=vp9", ext: "webm" },
    { mime: "video/webm;codecs=vp8", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
    { mime: "video/mp4;codecs=avc1", ext: "mp4" },
    { mime: "video/mp4", ext: "mp4" },
  ];
  for (const c of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(c.mime)) {
        return { mimeType: c.mime, ext: c.ext };
      }
    } catch {
      // ignore unsupported check errors
    }
  }
  return { mimeType: "", ext: "webm" };
}

export async function exportBurnedWebM(
  project: ProjectState,
  options: {
    scale?: number;
    fps?: number;
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
  }
): Promise<{ blob: Blob; ext: "webm" | "mp4" }> {
  const { scale = 1, fps = 30, onProgress, signal } = options;
  const { width, height } = getDimensions(project.aspectRatio, scale);
  const { segments, coverDuration, outroStart, outroDuration, totalDuration } =
    buildTimelineSegments(project);

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponível neste navegador.");
  if (typeof canvas.captureStream !== "function") {
    throw new Error("Este navegador não suporta exportação de vídeo pelo canvas.");
  }

  const coverImg = project.cover.imageUrl ? await loadImage(project.cover.imageUrl) : null;
  const outroImg =
    project.outro?.enabled && project.outro.mode === "image" && project.outro.imageUrl
      ? await loadImage(project.outro.imageUrl)
      : null;
  const demoImg = await loadImage(DEMO_SPEAKER_IMAGE);

  const loadVideoEl = async (url: string, errMsg: string): Promise<HTMLVideoElement> => {
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.setAttribute("playsinline", "true");
    el.setAttribute("webkit-playsinline", "true");
    if (/^https?:\/\//i.test(url)) {
      el.crossOrigin = "anonymous";
    }
    el.src = url;
    await new Promise<void>((res, rej) => {
      const timer = window.setTimeout(() => res(), 6000);
      el.onloadedmetadata = () => {
        window.clearTimeout(timer);
        res();
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        rej(new Error(errMsg));
      };
      try {
        el.load();
      } catch {
        // ignore
      }
    });
    return el;
  };

  let videoEl: HTMLVideoElement | null = null;
  if (project.media.kind === "video" && project.media.url) {
    videoEl = await loadVideoEl(project.media.url, "Erro ao carregar vídeo para exportação.");
  }

  let outroVideoEl: HTMLVideoElement | null = null;
  if (project.outro?.enabled && project.outro.mode === "video" && project.outro.videoUrl) {
    try {
      outroVideoEl = await loadVideoEl(
        project.outro.videoUrl,
        "Erro ao carregar vídeo de finalização (CTA)."
      );
    } catch {
      outroVideoEl = null;
    }
  }

  const { mimeType, ext } = pickSupportedVideoMimeType();
  const stream = canvas.captureStream(fps);
  const recorderOptions: MediaRecorderOptions = { videoBitsPerSecond: 4_500_000 };
  if (mimeType) recorderOptions.mimeType = mimeType;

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

  recorder.start();

  const totalFrames = Math.ceil(totalDuration * fps);
  const frameDurationMs = 1000 / fps;

  const drawFrameAt = async (timelineT: number) => {
    ctx.fillStyle = "#0D0E11";
    ctx.fillRect(0, 0, width, height);

    if (project.cover.enabled && timelineT < coverDuration) {
      const p = Math.min(1, timelineT / Math.max(0.2, coverDuration));
      renderCoverFrame(ctx, width, height, project.cover, coverImg, p);
      return;
    }

    if (project.outro?.enabled && outroDuration > 0 && timelineT >= outroStart) {
      const localOutroT = Math.max(0, timelineT - outroStart);
      const p = Math.min(1, localOutroT / Math.max(0.2, outroDuration));
      if (project.outro.mode === "video" && outroVideoEl) {
        const clampedT = Math.min(
          Math.max(0, (outroVideoEl.duration || outroDuration) - 0.05),
          localOutroT
        );
        if (Math.abs(outroVideoEl.currentTime - clampedT) > 0.08) {
          outroVideoEl.currentTime = clampedT;
          await new Promise<void>((res) => {
            const timeout = setTimeout(res, 60);
            outroVideoEl!.onseeked = () => {
              clearTimeout(timeout);
              res();
            };
          });
        }
        ctx.save();
        if (project.outro.transition === "fade" && p < 0.16) {
          ctx.globalAlpha = p / 0.16;
        }
        drawCoverImage(
          ctx,
          width,
          height,
          outroVideoEl,
          outroVideoEl.videoWidth,
          outroVideoEl.videoHeight
        );
        ctx.restore();
        if (project.outro.transition === "fade-black" && p < 0.22) {
          ctx.fillStyle = `rgba(0,0,0,${1 - p / 0.22})`;
          ctx.fillRect(0, 0, width, height);
        }
      } else {
        renderCoverFrame(ctx, width, height, outroToCoverConfig(project.outro), outroImg, p);
      }
      return;
    }

    const activeSeg = segments.find((s) => timelineT >= s.timelineStart && timelineT <= s.timelineEnd) || segments[segments.length - 1];
    if (!activeSeg) return;

    const localT = timelineT - activeSeg.timelineStart;
    const sourceTime = activeSeg.clip.sourceStart + localT;

    // Transition effect factor (0..1)
    const transDur = Math.min(activeSeg.duration * 0.45, activeSeg.clip.transitionDuration || 0.5);
    const inTrans = activeSeg.clip.transitionIn !== "none" && localT < transDur;
    const transP = inTrans ? Math.max(0, Math.min(1, localT / Math.max(0.05, transDur))) : 1;

    ctx.save();
    if (inTrans) {
      if (activeSeg.clip.transitionIn === "crossfade") ctx.globalAlpha = transP;
      if (activeSeg.clip.transitionIn === "zoom") {
        const s = 1.08 - transP * 0.08;
        ctx.translate(width / 2, height / 2);
        ctx.scale(s, s);
        ctx.translate(-width / 2, -height / 2);
      }
      if (activeSeg.clip.transitionIn === "slide-left") {
        ctx.translate((1 - transP) * width * 0.14, 0);
        ctx.globalAlpha = Math.max(0.2, transP);
      }
    }

    if (videoEl) {
      if (Math.abs(videoEl.currentTime - sourceTime) > 0.08) {
        videoEl.currentTime = sourceTime;
        await new Promise<void>((res) => {
          const timeout = setTimeout(res, 60);
          videoEl!.onseeked = () => {
            clearTimeout(timeout);
            res();
          };
        });
      }
      drawCoverImage(ctx, width, height, videoEl, videoEl.videoWidth, videoEl.videoHeight);
    } else if (demoImg) {
      const kenBurns = 1 + (sourceTime / Math.max(1, project.media.duration)) * 0.05;
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(kenBurns, kenBurns);
      ctx.translate(-width / 2, -height / 2);
      drawCoverImage(ctx, width, height, demoImg, demoImg.naturalWidth, demoImg.naturalHeight);
      ctx.restore();
    }

    ctx.restore();

    if (inTrans && activeSeg.clip.transitionIn === "fade-black") {
      ctx.fillStyle = `rgba(0,0,0,${1 - transP})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Active caption cue
    const activeCue = project.cues.find((c) => sourceTime >= c.start && sourceTime <= c.end);
    if (activeCue) {
      renderCaptionOnCanvas(ctx, width, height, activeCue, sourceTime, project.style);
    }
  };

  try {
    for (let i = 0; i <= totalFrames; i++) {
      if (signal?.aborted) {
        if (recorder.state !== "inactive") recorder.stop();
        throw new Error("Exportação cancelada.");
      }
      const t = Math.min(totalDuration, i / fps);
      await drawFrameAt(t);
      onProgress?.(Math.min(99, Math.round((i / Math.max(1, totalFrames)) * 100)));
      await new Promise((r) => setTimeout(r, Math.max(10, frameDurationMs * 0.55)));
    }

    if (recorder.state !== "inactive") recorder.stop();
    const blob = await donePromise;
    onProgress?.(100);
    return { blob, ext };
  } finally {
    for (const el of [videoEl, outroVideoEl]) {
      if (!el) continue;
      try {
        el.pause();
        el.removeAttribute("src");
        el.load();
      } catch {
        // ignore
      }
    }
    stream.getTracks().forEach((t) => t.stop());
  }
}
