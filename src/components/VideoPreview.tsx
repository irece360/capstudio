import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Grid,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  Trash2,
  Film,
  PanelRight,
} from "lucide-react";
import type { AspectRatio, CaptionCue, OverlayItem, ProjectState, TimelineSegmentMap } from "../types";
import { ASPECT_RATIOS, DEMO_SPEAKER_IMAGE } from "../constants/presets";
import { applyTextCase, buildWordsForCue, formatTimeShort, getContrastTextColor } from "../utils/time";
import { getCoverTextureStyle } from "../utils/coverTextures";
import { getEnvelopeVolumeAtTime, getSoundtrackVolumeAtTime } from "../utils/soundtrack";

export interface VideoPreviewHandle {
  captureFrame: () => Promise<string | null>;
  wakeMedia: () => void;
}

interface VideoPreviewProps {
  project: ProjectState;
  timelineTime: number;
  totalDuration: number;
  coverDuration: number;
  outroStart: number;
  outroDuration: number;
  segments: TimelineSegmentMap[];
  isPlaying: boolean;
  muted: boolean;
  showSafeZones: boolean;
  onTogglePlay: () => void;
  onSeek: (timelineTime: number) => void;
  onSyncFromMedia?: (timelineTime: number) => void;
  onToggleMute: () => void;
  onToggleSafeZones: () => void;
  onChangeAspectRatio: (ratio: AspectRatio) => void;
  onUpdateStylePositionY: (y: number) => void;
  onDoubleClickCaption: (cueId: string) => void;
  onOpenMediaPicker: () => void;
  onOpenOutroVideoPicker?: () => void;
  selectedOverlayId?: string | null;
  onSelectOverlay?: (id: string | null) => void;
  onUpdateOverlay?: (id: string, patch: Partial<OverlayItem>) => void;
  onDeleteOverlay?: (id: string) => void;
  previewDockedRight?: boolean;
  onToggleDockRight?: () => void;
  previewFontFamily?: string | null;
  previewCoverFont?: { field: "kicker" | "title" | "subtitle"; fontFamily: string } | null;
  previewOutroFont?: { field: "kicker" | "title" | "subtitle"; fontFamily: string } | null;
}

export const VideoPreview = forwardRef<VideoPreviewHandle, VideoPreviewProps>(function VideoPreview(
  {
    project,
    timelineTime,
    totalDuration,
    coverDuration,
    outroStart,
    outroDuration,
    segments,
    isPlaying,
    muted,
    showSafeZones,
    onTogglePlay,
    onSeek,
    onSyncFromMedia,
    onToggleMute,
    onToggleSafeZones,
    onChangeAspectRatio,
    onUpdateStylePositionY,
    onDoubleClickCaption,
    onOpenMediaPicker,
    onOpenOutroVideoPicker,
    selectedOverlayId = null,
    onSelectOverlay,
    onUpdateOverlay,
    onDeleteOverlay,
    previewDockedRight = false,
    onToggleDockRight,
    previewFontFamily,
    previewCoverFont,
    previewOutroFont,
  },
  ref
) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasAreaRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const outroVideoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const soundtrackAudioRef = useRef<HTMLAudioElement>(null);
  const sfxAudioRef = useRef<HTMLAudioElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const lastClipIdRef = useRef<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [draggingCaption, setDraggingCaption] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  zoomRef.current = zoom;
  panRef.current = pan;
  const overlayDragRef = useRef<{
    id: string;
    mode: "move" | "scale" | "rotate";
    startX: number;
    startY: number;
    centerX: number;
    centerY: number;
    startDist: number;
    startAngle: number;
    origX: number;
    origY: number;
    origScale: number;
    origRotation: number;
    frameW: number;
    frameH: number;
  } | null>(null);

  const visibleOverlays = useMemo(
    () => (project.overlays || []).filter((ov) => timelineTime >= ov.start && timelineTime <= ov.end),
    [project.overlays, timelineTime]
  );

  const handleOverlayPointerDown = (
    e: React.PointerEvent,
    ov: OverlayItem,
    mode: "move" | "scale" | "rotate"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onSelectOverlay?.(ov.id);
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const centerX = rect.left + (ov.x / 100) * rect.width;
    const centerY = rect.top + (ov.y / 100) * rect.height;
    const dx = e.clientX - centerX;
    const dy = e.clientY - centerY;
    overlayDragRef.current = {
      id: ov.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      centerX,
      centerY,
      startDist: Math.max(12, Math.hypot(dx, dy)),
      startAngle: Math.atan2(dy, dx),
      origX: ov.x,
      origY: ov.y,
      origScale: ov.scale || 0.3,
      origRotation: ov.rotation || 0,
      frameW: Math.max(1, rect.width),
      frameH: Math.max(1, rect.height),
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent) => {
    const drag = overlayDragRef.current;
    if (!drag || !onUpdateOverlay) return;
    e.stopPropagation();
    if (drag.mode === "move") {
      const dxPct = ((e.clientX - drag.startX) / drag.frameW) * 100;
      const dyPct = ((e.clientY - drag.startY) / drag.frameH) * 100;
      onUpdateOverlay(drag.id, {
        x: Number(Math.max(0, Math.min(100, drag.origX + dxPct)).toFixed(2)),
        y: Number(Math.max(0, Math.min(100, drag.origY + dyPct)).toFixed(2)),
      });
    } else if (drag.mode === "scale") {
      const dist = Math.max(8, Math.hypot(e.clientX - drag.centerX, e.clientY - drag.centerY));
      const ratio = dist / drag.startDist;
      const nextScale = Number(Math.max(0.05, Math.min(1.5, drag.origScale * ratio)).toFixed(3));
      onUpdateOverlay(drag.id, { scale: nextScale });
    } else if (drag.mode === "rotate") {
      const angle = Math.atan2(e.clientY - drag.centerY, e.clientX - drag.centerX);
      const deltaDeg = ((angle - drag.startAngle) * 180) / Math.PI;
      let nextRot = drag.origRotation + deltaDeg;
      while (nextRot > 180) nextRot -= 360;
      while (nextRot < -180) nextRot += 360;
      // Subtle snap to 0°, ±90°, ±180°
      for (const snap of [-180, -90, 0, 90, 180]) {
        if (Math.abs(nextRot - snap) < 4) {
          nextRot = snap;
          break;
        }
      }
      onUpdateOverlay(drag.id, { rotation: Math.round(nextRot) });
    }
  };

  const handleOverlayPointerUp = (e: React.PointerEvent) => {
    if (!overlayDragRef.current) return;
    e.stopPropagation();
    overlayDragRef.current = null;
  };

  const isInCover = project.cover.enabled && timelineTime < coverDuration;
  const isInOutro =
    Boolean(project.outro?.enabled) && outroDuration > 0 && timelineTime >= outroStart;

  const activeSegment = useMemo(() => {
    if (isInCover || isInOutro || segments.length === 0) return null;
    return (
      segments.find((s) => timelineTime >= s.timelineStart && timelineTime < s.timelineEnd) ||
      segments[segments.length - 1] ||
      null
    );
  }, [isInCover, isInOutro, segments, timelineTime]);

  const sourceTime = activeSegment
    ? activeSegment.clip.sourceStart + Math.max(0, timelineTime - activeSegment.timelineStart)
    : 0;
  const activeMediaUrl = activeSegment?.clip.mediaUrl || project.media.url;
  const activeMediaKind = activeSegment?.clip.mediaKind || project.media.kind;
  const activeMediaDuration = activeSegment?.clip.mediaDuration || project.media.duration;

  // Expose frame capture & safe media wake handle
  useImperativeHandle(
    ref,
    () => ({
      wakeMedia: () => {
        const el =
          project.media.kind === "video"
            ? videoRef.current
            : project.media.kind === "audio"
            ? audioRef.current
            : null;
        if (!el || !project.media.url) return;
        try {
          if (el.readyState >= 1 && !el.seeking) {
            const target = Math.max(
              0,
              Math.min(el.duration || project.media.duration, sourceTime)
            );
            if (Math.abs(el.currentTime - target) > 0.1) {
              el.currentTime = target;
            }
          }
        } catch {
          // ignore
        }
      },
      captureFrame: async () => {
        // Real uploaded video frame capture at native resolution
        if (project.media.kind === "video" && project.media.url && videoRef.current) {
          const video = videoRef.current;
          // If parked on cover or at 0, grab a frame from the active clip or 0.5s in
          const wasPaused = video.paused;
          const prevTime = video.currentTime;
          const targetTime = isInCover
            ? Math.min(video.duration || project.media.duration, Math.max(0.4, (segments[0]?.clip.sourceStart ?? 0) + 0.5))
            : Math.min(video.duration || project.media.duration, sourceTime);

          try {
            if (video.readyState < 2 || Math.abs(video.currentTime - targetTime) > 0.08) {
              await new Promise<void>((resolve) => {
                const timer = window.setTimeout(resolve, 1200);
                const onDone = () => {
                  window.clearTimeout(timer);
                  video.removeEventListener("seeked", onDone);
                  video.removeEventListener("loadeddata", onDone);
                  resolve();
                };
                video.addEventListener("seeked", onDone, { once: true });
                video.addEventListener("loadeddata", onDone, { once: true });
                video.currentTime = targetTime;
              });
            }

            if (video.videoWidth > 0 && video.videoHeight > 0) {
              const canvas = document.createElement("canvas");
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext("2d");
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
                if (wasPaused && Math.abs(video.currentTime - prevTime) > 0.1) {
                  video.currentTime = prevTime;
                }
                return dataUrl;
              }
            }
          } catch {
            return null;
          }
        }

        // Demo mode or audio mode fallback: capture the active studio frame
        try {
          const img = new Image();
          img.crossOrigin = "anonymous";
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error("fail"));
            img.src = DEMO_SPEAKER_IMAGE;
          });
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || 1280;
          canvas.height = img.naturalHeight || 720;
          const ctx = canvas.getContext("2d");
          if (!ctx) return null;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL("image/jpeg", 0.92);
        } catch {
          return DEMO_SPEAKER_IMAGE;
        }
      },
    }),
    [project.media.kind, project.media.url, project.media.duration, isInCover, segments, sourceTime]
  );

  // Sync play/pause & mute state cleanly WITHOUT thrashing currentTime while playing
  useEffect(() => {
    const el =
      activeMediaKind === "video"
        ? videoRef.current
        : activeMediaKind === "audio"
        ? audioRef.current
        : null;
    if (!el || !activeMediaUrl) return;

    const mainMuted = muted || Boolean(project.mainAudio?.muted);
    el.muted = mainMuted;
    const liveMainVol = getEnvelopeVolumeAtTime(project.mainAudio, timelineTime, 1);
    el.volume = Math.max(0, Math.min(1, liveMainVol));

    if (isInCover || isInOutro || !activeSegment) {
      if (!el.paused) el.pause();
      lastClipIdRef.current = null;
      return;
    }

    const clipChanged = lastClipIdRef.current !== activeSegment.clip.id;
    lastClipIdRef.current = activeSegment.clip.id;

    // Seek ONLY when paused, when crossing a cut junction, or when drift is genuinely large
    const drift = Math.abs(el.currentTime - sourceTime);
    const shouldSeek =
      !el.seeking &&
      el.readyState >= 1 &&
      (clipChanged ? drift > 0.12 : isPlaying ? drift > 0.75 : drift > 0.06);

    if (shouldSeek) {
      try {
        el.currentTime = Math.max(0, Math.min(el.duration || activeMediaDuration, sourceTime));
      } catch {
        // ignore seek before ready
      }
    }

    if (isPlaying) {
      if (el.ended) {
        try {
          el.currentTime = Math.max(0, Math.min(el.duration || activeMediaDuration, sourceTime));
        } catch {
          // ignore
        }
      }
      if (el.paused) {
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {});
        }
      }
    } else if (!el.paused) {
      el.pause();
    }
  }, [
    activeMediaKind,
    activeMediaUrl,
    activeMediaDuration,
    project.mainAudio,
    isInCover,
    isInOutro,
    activeSegment,
    sourceTime,
    timelineTime,
    isPlaying,
    muted,
  ]);

  // Sync CTA outro video element playback smoothly
  useEffect(() => {
    const el = outroVideoRef.current;
    if (!el || !project.outro?.videoUrl) return;
    el.muted = muted;

    if (!isInOutro || project.outro.mode !== "video") {
      if (!el.paused) el.pause();
      return;
    }

    const localOutroT = Math.max(0, timelineTime - outroStart);
    const targetT = Math.max(0, Math.min(el.duration || outroDuration, localOutroT));
    if (!el.seeking && el.readyState >= 1 && Math.abs(el.currentTime - targetT) > (isPlaying ? 0.5 : 0.08)) {
      try {
        el.currentTime = targetT;
      } catch {
        // ignore
      }
    }

    if (isPlaying) {
      if (el.paused) {
        const p = el.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
    } else if (!el.paused) {
      el.pause();
    }
  }, [isInOutro, project.outro?.mode, project.outro?.videoUrl, timelineTime, outroStart, outroDuration, isPlaying, muted]);

  // Sync background soundtrack track & live keyframe volume envelope
  useEffect(() => {
    const el = soundtrackAudioRef.current;
    const track = project.soundtrack;
    if (!el || !track?.url) return;

    const effectiveMuted = muted || track.muted;
    el.muted = effectiveMuted;
    const liveVol = getSoundtrackVolumeAtTime(track, timelineTime);
    el.volume = Math.max(0, Math.min(1, liveVol));

    const maxDur = el.duration && Number.isFinite(el.duration) ? el.duration : track.duration || 0;
    const beyondEnd = maxDur > 0 && timelineTime >= maxDur - 0.05;

    if (beyondEnd) {
      if (!el.paused) el.pause();
      return;
    }

    const drift = Math.abs(el.currentTime - timelineTime);
    if (!el.seeking && el.readyState >= 1 && (isPlaying ? drift > 0.35 : drift > 0.06)) {
      try {
        el.currentTime = Math.max(0, Math.min(maxDur || timelineTime, timelineTime));
      } catch {
        // ignore seek before ready
      }
    }

    if (isPlaying && !effectiveMuted) {
      if (el.paused) {
        const p = el.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
    } else if (!el.paused) {
      el.pause();
    }
  }, [project.soundtrack, timelineTime, isPlaying, muted]);

  // Sync SFX effects audio track & live keyframe volume envelope
  useEffect(() => {
    const el = sfxAudioRef.current;
    const track = project.sfx;
    if (!el || !track?.url) return;

    const effectiveMuted = muted || track.muted;
    el.muted = effectiveMuted;
    const liveVol = getEnvelopeVolumeAtTime(track, timelineTime, 0.75);
    el.volume = Math.max(0, Math.min(1, liveVol));

    const maxDur = el.duration && Number.isFinite(el.duration) ? el.duration : track.duration || 0;
    const beyondEnd = maxDur > 0 && timelineTime >= maxDur - 0.05;

    if (beyondEnd) {
      if (!el.paused) el.pause();
      return;
    }

    const drift = Math.abs(el.currentTime - timelineTime);
    if (!el.seeking && el.readyState >= 1 && (isPlaying ? drift > 0.35 : drift > 0.06)) {
      try {
        el.currentTime = Math.max(0, Math.min(maxDur || timelineTime, timelineTime));
      } catch {
        // ignore seek before ready
      }
    }

    if (isPlaying && !effectiveMuted) {
      if (el.paused) {
        const p = el.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
    } else if (!el.paused) {
      el.pause();
    }
  }, [project.sfx, timelineTime, isPlaying, muted]);

  // Keep timeline clock locked to the actual hardware <video> element during playback so it never drifts, loops, or stalls across clips
  useEffect(() => {
    if (!isPlaying || isInCover || isInOutro || !activeSegment || !onSyncFromMedia) return;
    const el =
      activeMediaKind === "video"
        ? videoRef.current
        : activeMediaKind === "audio"
        ? audioRef.current
        : null;
    if (!el || !activeMediaUrl) return;

    const advancePastSegment = () => {
      const hasOutro = Boolean(project.outro?.enabled) && outroDuration > 0;
      const isLastSegment =
        segments.length > 0 && segments[segments.length - 1].clip.id === activeSegment.clip.id;
      if (isLastSegment && !hasOutro) {
        onSyncFromMedia(activeSegment.timelineEnd);
      } else {
        onSyncFromMedia(activeSegment.timelineEnd + 0.04);
      }
    };

    let rafId = 0;
    let lastTime = performance.now();
    let advanced = false;

    const syncLoop = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const currentEl =
        activeMediaKind === "video"
          ? videoRef.current
          : activeMediaKind === "audio"
          ? audioRef.current
          : null;

      if (currentEl && currentEl === el) {
        if (el.ended && !advanced) {
          advanced = true;
          advancePastSegment();
          return;
        }
        if (!el.paused && !el.seeking && el.readyState >= 2) {
          const mediaT = el.currentTime;
          if (mediaT >= activeSegment.clip.sourceEnd - 0.03 && !advanced) {
            advanced = true;
            advancePastSegment();
            return;
          }
          if (mediaT >= activeSegment.clip.sourceStart - 0.05) {
            const tlT = activeSegment.timelineStart + (mediaT - activeSegment.clip.sourceStart);
            onSyncFromMedia(
              Math.max(activeSegment.timelineStart, Math.min(activeSegment.timelineEnd, tlT))
            );
          }
        } else if (el.readyState < 2 && dt > 0 && !advanced) {
          // While a newly switched clip buffers, ensure playback resumes as soon as it can
          const playPromise = el.paused ? el.play() : null;
          if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch(() => {});
          }
        }
      }
      rafId = requestAnimationFrame(syncLoop);
    };
    rafId = requestAnimationFrame(syncLoop);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    isInCover,
    isInOutro,
    activeSegment,
    segments,
    activeMediaKind,
    activeMediaUrl,
    project.outro?.enabled,
    outroDuration,
    onSyncFromMedia,
  ]);

  const activeCue: CaptionCue | null = useMemo(() => {
    if (isInCover || isInOutro || !activeSegment) return null;
    return project.cues.find((c) => sourceTime >= c.start && sourceTime <= c.end) || null;
  }, [isInCover, isInOutro, activeSegment, project.cues, sourceTime]);

  const transitionStyle = useMemo(() => {
    if (!activeSegment || activeSegment.clip.transitionIn === "none") {
      return { opacity: 1, transform: "none", filter: "none", blackOverlay: 0 };
    }
    const localT = Math.max(0, timelineTime - activeSegment.timelineStart);
    const transDur = Math.min(
      activeSegment.duration * 0.45,
      activeSegment.clip.transitionDuration || 0.5
    );
    if (localT >= transDur) {
      return { opacity: 1, transform: "none", filter: "none", blackOverlay: 0 };
    }
    const p = Math.max(0, Math.min(1, localT / Math.max(0.05, transDur)));
    switch (activeSegment.clip.transitionIn) {
      case "crossfade":
        return { opacity: p, transform: "none", filter: "none", blackOverlay: 0 };
      case "fade-black":
        return { opacity: 1, transform: "none", filter: "none", blackOverlay: 1 - p };
      case "zoom":
        return {
          opacity: Math.max(0.3, p),
          transform: `scale(${(1.09 - p * 0.09).toFixed(3)})`,
          filter: "none",
          blackOverlay: 0,
        };
      case "slide-left":
        return {
          opacity: Math.max(0.2, p),
          transform: `translateX(${((1 - p) * 14).toFixed(2)}%)`,
          filter: "none",
          blackOverlay: 0,
        };
      case "blur":
        return {
          opacity: Math.max(0.25, p),
          transform: "none",
          filter: `blur(${((1 - p) * 10).toFixed(1)}px)`,
          blackOverlay: 0,
        };
      default:
        return { opacity: 1, transform: "none", filter: "none", blackOverlay: 0 };
    }
  }, [activeSegment, timelineTime]);

  const coverMotion = useMemo(() => {
    if (!isInCover) return { opacity: 0, transform: "none", filter: "none", blackOverlay: 0 };
    const p = Math.min(1, timelineTime / Math.max(0.2, coverDuration));
    let opacity = 1;
    let transform = "none";
    let filter = "none";
    let blackOverlay = 0;

    if (project.cover.transition === "fade") {
      if (p < 0.14) opacity = p / 0.14;
      else if (p > 0.86) opacity = (1 - p) / 0.14;
    } else if (project.cover.transition === "fade-black") {
      if (p > 0.72) blackOverlay = (p - 0.72) / 0.28;
    } else if (project.cover.transition === "zoom") {
      let s = 1 + (1 - Math.min(1, p / 0.25)) * 0.045;
      if (p > 0.86) {
        const t = (p - 0.86) / 0.14;
        s += t * 0.06;
        opacity = 1 - t;
      }
      transform = `scale(${s.toFixed(3)})`;
    } else if (project.cover.transition === "slide") {
      if (p < 0.18) {
        const t = 1 - p / 0.18;
        transform = `translateY(${(t * 4).toFixed(2)}%)`;
        opacity = p / 0.18;
      } else if (p > 0.84) {
        const t = (p - 0.84) / 0.16;
        transform = `translateY(-${(t * 7).toFixed(2)}%)`;
        opacity = 1 - t;
      }
    } else if (project.cover.transition === "blur") {
      if (p > 0.76) {
        const t = (p - 0.76) / 0.24;
        filter = `blur(${(t * 14).toFixed(1)}px)`;
        opacity = 1 - t * 0.85;
      }
    }
    return {
      opacity: Math.max(0, Math.min(1, opacity)),
      transform,
      filter,
      blackOverlay: Math.max(0, Math.min(1, blackOverlay)),
    };
  }, [isInCover, timelineTime, coverDuration, project.cover.transition]);

  const aspectStyle = useMemo(() => {
    switch (project.aspectRatio) {
      case "9:16":
        return { aspectRatio: "9 / 16", maxHeight: "100%", height: "100%", width: "auto" };
      case "1:1":
        return { aspectRatio: "1 / 1", maxHeight: "100%", height: "100%", width: "auto" };
      case "4:5":
        return { aspectRatio: "4 / 5", maxHeight: "100%", height: "100%", width: "auto" };
      default:
        return { aspectRatio: "16 / 9", maxWidth: "100%", maxHeight: "100%", width: "100%" };
    }
  }, [project.aspectRatio]);

  const handleCaptionPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    setDraggingCaption(true);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleCaptionPointerMove = (e: React.PointerEvent) => {
    if (!draggingCaption || !frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    const pct = ((e.clientY - rect.top) / rect.height) * 100;
    onUpdateStylePositionY(Math.round(Math.max(10, Math.min(92, pct))));
  };

  const handleCaptionPointerUp = () => {
    setDraggingCaption(false);
  };

  // Mouse-wheel zoom centered on cursor inside the preview canvas
  useEffect(() => {
    const area = canvasAreaRef.current;
    if (!area) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = Math.max(1, Math.min(5, Number((prevZoom * factor).toFixed(3))));
      if (Math.abs(nextZoom - prevZoom) < 0.001) return;

      if (nextZoom <= 1.005) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }

      const rect = area.getBoundingClientRect();
      const cursorX = e.clientX - (rect.left + rect.width / 2);
      const cursorY = e.clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / prevZoom;
      const prevPan = panRef.current;
      setZoom(nextZoom);
      setPan({
        x: cursorX - (cursorX - prevPan.x) * ratio,
        y: cursorY - (cursorY - prevPan.y) * ratio,
      });
    };

    area.addEventListener("wheel", handleWheel, { passive: false });
    return () => area.removeEventListener("wheel", handleWheel);
  }, []);

  // Middle mouse button (scroll wheel click) drag to pan preview
  useEffect(() => {
    if (!isPanning) return;
    const handleMouseMove = (e: MouseEvent) => {
      const drag = panDragRef.current;
      if (!drag) return;
      setPan({
        x: drag.origX + (e.clientX - drag.startX),
        y: drag.origY + (e.clientY - drag.startY),
      });
    };
    const handleMouseUp = () => {
      panDragRef.current = null;
      setIsPanning(false);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isPanning]);

  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 1) {
      e.preventDefault();
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: panRef.current.x,
        origY: panRef.current.y,
      };
      setIsPanning(true);
    }
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const isViewTransformed = zoom > 1.01 || Math.abs(pan.x) > 1 || Math.abs(pan.y) > 1;
  const hasVideoTrack = segments.length > 0;

  const toggleFullscreen = async () => {
    const el = stageRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (!el) return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
        if (typeof el.requestFullscreen === "function") {
          await el.requestFullscreen();
        } else if (typeof el.webkitRequestFullscreen === "function") {
          await el.webkitRequestFullscreen();
        }
        setIsFullscreen(true);
      } else {
        if (typeof document.exitFullscreen === "function") {
          await document.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === "function") {
          await doc.webkitExitFullscreen();
        }
        setIsFullscreen(false);
      }
    } catch {
      // ignore if fullscreen denied by browser/iframe policy
    }
  };

  const renderCaptionContent = (cue: CaptionCue) => {
    const { style } = project;
    const words =
      cue.words && cue.words.length > 0 ? cue.words : buildWordsForCue(cue.text, cue.start, cue.end);
    const cueDuration = Math.max(0.2, cue.end - cue.start);
    const progress = Math.max(0, Math.min(1, (sourceTime - cue.start) / cueDuration));

    const hex = style.bgColor.replace("#", "").padEnd(6, "0");
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);

    const animClass =
      style.preset === "slide"
        ? "anim-caption-slide"
        : style.preset === "pop"
        ? "anim-caption-pop"
        : style.preset === "typewriter"
        ? ""
        : "anim-caption-fade";

    const baseScale = project.aspectRatio === "9:16" ? 0.56 : 0.62;
    const fontSize = Math.max(14, Math.round(style.fontSize * baseScale));

    const fullDisplay = applyTextCase(cue.text.trim(), style.textCase);
    const visibleTypewriter = fullDisplay.slice(
      0,
      Math.max(1, Math.ceil(fullDisplay.length * Math.min(1, progress * 1.12)))
    );

    return (
      <div
        key={cue.id}
        className={`inline-block max-w-full ${animClass}`}
        style={{
          fontFamily: `"${previewFontFamily || style.fontFamily}", "DM Sans", sans-serif`,
          fontSize: `${fontSize}px`,
          fontWeight: style.fontWeight,
          lineHeight: style.lineHeight,
          letterSpacing: `${style.letterSpacing}px`,
          textAlign: style.align,
          backgroundColor:
            style.bgOpacity > 0.01 ? `rgba(${r},${g},${b},${style.bgOpacity})` : "transparent",
          borderRadius: `${style.bgRadius}px`,
          padding:
            style.bgOpacity > 0.01
              ? `${Math.max(4, style.paddingY * 0.65)}px ${Math.max(8, style.paddingX * 0.7)}px`
              : "2px 6px",
          WebkitTextStroke:
            style.outlineWidth > 0
              ? `${(style.outlineWidth * 0.45).toFixed(1)}px ${style.outlineColor}`
              : undefined,
          paintOrder: "stroke fill",
        }}
      >
        {style.preset === "typewriter" ? (
          <span
            style={{
              color: style.textColor,
              textShadow: style.shadowEnabled ? "0 2px 10px rgba(0,0,0,0.85)" : undefined,
            }}
          >
            {visibleTypewriter}
            <span
              className="inline-block w-[2px] h-[0.9em] ml-0.5 align-middle"
              style={{ backgroundColor: style.highlightColor }}
            />
          </span>
        ) : (
          words.map((w, idx) => {
            const isActive = sourceTime >= w.start - 0.04 && sourceTime <= w.end + 0.04;
            const isWordBg = style.preset === "word-bg";
            const highlightMode =
              style.preset === "karaoke" ||
              style.preset === "pop" ||
              style.preset === "glow" ||
              isWordBg;
            const isHighlighted = highlightMode && isActive;
            const wordText = applyTextCase(w.word, style.textCase);

            return (
              <span
                key={`${cue.id}-w-${idx}`}
                className="inline-block"
                style={{
                  transition: isWordBg
                    ? "background-color 140ms ease, color 140ms ease, transform 160ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 140ms ease"
                    : "transform 150ms ease",
                  color:
                    isHighlighted && isWordBg
                      ? getContrastTextColor(style.highlightColor)
                      : isHighlighted
                      ? style.highlightColor
                      : style.textColor,
                  backgroundColor:
                    isHighlighted && isWordBg ? style.highlightColor : "transparent",
                  borderRadius: isWordBg ? `${Math.max(4, Math.min(14, style.bgRadius || 10))}px` : undefined,
                  padding: isWordBg ? "0.06em 0.24em" : undefined,
                  transform:
                    isHighlighted && isWordBg
                      ? "scale(1.06)"
                      : isHighlighted && style.preset === "pop"
                      ? "scale(1.1)"
                      : "scale(1)",
                  boxShadow:
                    isHighlighted && isWordBg
                      ? `0 4px 14px rgba(0,0,0,0.42)`
                      : undefined,
                  WebkitTextStroke:
                    isHighlighted && isWordBg ? "0px transparent" : undefined,
                  textShadow:
                    isHighlighted && isWordBg
                      ? "none"
                      : isHighlighted && style.preset === "glow"
                      ? `0 0 18px ${style.highlightColor}CC, 0 2px 8px rgba(0,0,0,0.8)`
                      : style.shadowEnabled
                      ? "0 2px 10px rgba(0,0,0,0.88)"
                      : undefined,
                  marginRight: idx < words.length - 1 ? (isWordBg ? "0.14em" : "0.28em") : 0,
                }}
              >
                {wordText}
              </span>
            );
          })
        )}
      </div>
    );
  };

  return (
    <div ref={stageRef} className="flex flex-col h-full bg-[#090A0D] min-h-0">
      {project.soundtrack?.url && (
        <audio
          ref={soundtrackAudioRef}
          key={project.soundtrack.url}
          src={project.soundtrack.url}
          preload="auto"
          className="hidden"
        />
      )}
      {project.sfx?.url && (
        <audio
          ref={sfxAudioRef}
          key={project.sfx.url}
          src={project.sfx.url}
          preload="auto"
          className="hidden"
        />
      )}
      {/* Main Canvas Area */}
      <div
        ref={canvasAreaRef}
        onMouseDown={handleStageMouseDown}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget && isViewTransformed) {
            handleResetView();
          }
        }}
        className={`relative flex-1 min-h-[240px] sm:min-h-[300px] lg:min-h-0 flex items-center justify-center p-2.5 sm:p-4 lg:p-6 overflow-hidden ${
          isPanning ? "cursor-grabbing" : ""
        }`}
      >
        {isViewTransformed && (
          <div className="absolute top-3 right-3 z-30 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#14161B]/90 border border-white/[0.12] backdrop-blur-sm shadow-lg">
            <span className="font-mono-tabular text-[11px] font-medium text-zinc-200">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={handleResetView}
              className="p-0.5 rounded text-zinc-400 hover:text-amber-300 hover:bg-white/[0.08] transition-colors"
              title="Restaurar zoom e posição (100%)"
              aria-label="Restaurar zoom e posição"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div
          ref={frameRef}
          onClick={(e) => {
            if (e.button !== 0 || isPanning) return;
            if (selectedOverlayId) {
              onSelectOverlay?.(null);
              return;
            }
            if (!hasVideoTrack && !isInCover) return;
            onTogglePlay();
          }}
          className="preserve-dark relative overflow-hidden rounded-lg bg-[#0D0E11] border border-white/[0.08] shadow-2xl flex items-center justify-center select-none will-change-transform max-h-[46vh] sm:max-h-[54vh] lg:max-h-full max-w-full"
          style={{
            ...aspectStyle,
            transform: isViewTransformed
              ? `translate(${pan.x.toFixed(1)}px, ${pan.y.toFixed(1)}px) scale(${zoom.toFixed(3)})`
              : undefined,
            transformOrigin: "center center",
            transition: isPanning ? "none" : "transform 0.06s ease-out",
          }}
        >
          {/* Backing Video / Audio / Demo Visual */}
          <div
            className="absolute inset-0 w-full h-full transition-none"
            style={{
              opacity: isInCover ? 0 : transitionStyle.opacity,
              transform: transitionStyle.transform,
              filter: transitionStyle.filter,
            }}
          >
            {!hasVideoTrack ? (
              <div className="w-full h-full bg-[#0D0E11] flex flex-col items-center justify-center gap-3 p-6 text-center">
                <Film className="w-8 h-8 text-zinc-600" />
                <p className="text-xs text-zinc-400">Faixa de vídeo vazia</p>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenMediaPicker();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-amber-400 hover:text-zinc-950 text-zinc-100 text-xs font-medium transition-colors"
                >
                  Importar vídeo
                </button>
              </div>
            ) : activeMediaKind === "video" && activeMediaUrl ? (
              <video
                ref={videoRef}
                key={activeMediaUrl}
                src={activeMediaUrl}
                preload="auto"
                autoPlay={isPlaying}
                className="w-full h-full object-cover"
                playsInline
                muted={muted || Boolean(project.mainAudio?.muted)}
                onLoadedData={(e) => {
                  const vid = e.currentTarget;
                  if (activeSegment && Math.abs(vid.currentTime - sourceTime) > 0.15) {
                    try {
                      vid.currentTime = Math.max(
                        0,
                        Math.min(vid.duration || activeMediaDuration, sourceTime)
                      );
                    } catch {
                      // ignore
                    }
                  }
                  if (isPlaying && vid.paused) {
                    vid.play().catch(() => {});
                  }
                }}
                onEnded={() => {
                  if (!isPlaying || !activeSegment || !onSyncFromMedia) return;
                  const hasOutro = Boolean(project.outro?.enabled) && outroDuration > 0;
                  const isLast =
                    segments.length > 0 &&
                    segments[segments.length - 1].clip.id === activeSegment.clip.id;
                  onSyncFromMedia(
                    isLast && !hasOutro
                      ? activeSegment.timelineEnd
                      : activeSegment.timelineEnd + 0.04
                  );
                }}
              />
            ) : (
              <>
                {activeMediaKind === "audio" && activeMediaUrl && (
                  <audio
                    ref={audioRef}
                    key={activeMediaUrl}
                    src={activeMediaUrl}
                    preload="auto"
                    autoPlay={isPlaying}
                    muted={muted || Boolean(project.mainAudio?.muted)}
                    onEnded={() => {
                      if (!isPlaying || !activeSegment || !onSyncFromMedia) return;
                      const hasOutro = Boolean(project.outro?.enabled) && outroDuration > 0;
                      const isLast =
                        segments.length > 0 &&
                        segments[segments.length - 1].clip.id === activeSegment.clip.id;
                      onSyncFromMedia(
                        isLast && !hasOutro
                          ? activeSegment.timelineEnd
                          : activeSegment.timelineEnd + 0.04
                      );
                    }}
                  />
                )}
                <img
                  src={DEMO_SPEAKER_IMAGE}
                  alt="Quadro do vídeo demonstrativo no estúdio"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                  style={{
                    transform: `scale(${(
                      1 + (sourceTime / Math.max(1, project.media.duration)) * 0.05
                    ).toFixed(3)})`,
                  }}
                />
                {project.media.kind === "audio" && (
                  <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center">
                    <div className="flex items-end gap-1 h-16">
                      {project.waveform.slice(0, 32).map((v, idx) => (
                        <div
                          key={idx}
                          className="w-1.5 rounded-full bg-amber-400/80"
                          style={{
                            height: `${Math.max(
                              14,
                              v * 100 * (isPlaying ? 0.8 + Math.sin(sourceTime * 8 + idx) * 0.2 : 0.65)
                            )}%`,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {!isInCover && transitionStyle.blackOverlay > 0.01 && (
            <div
              className="absolute inset-0 bg-black pointer-events-none"
              style={{ opacity: transitionStyle.blackOverlay }}
            />
          )}

          {!isInCover && (
            <div
              className="absolute inset-x-0 bottom-0 h-1/3 pointer-events-none"
              style={{
                background: "linear-gradient(to top, rgba(0,0,0,0.48), transparent)",
              }}
            />
          )}

          {isInCover && (
            <div
              className="absolute inset-0 flex flex-col justify-center overflow-hidden"
              style={{
                background:
                  project.cover.bgMode === "color"
                    ? project.cover.backdropColor
                    : project.cover.bgMode === "gradient"
                    ? `linear-gradient(135deg, ${project.cover.backdropColor} 0%, ${
                        project.cover.backdropColor2 || "#1D2028"
                      } 100%)`
                    : project.cover.backdropColor,
                opacity: coverMotion.opacity,
                transform: coverMotion.transform,
                filter: coverMotion.filter,
              }}
            >
              {project.cover.bgMode === "image" && project.cover.imageUrl ? (
                <img
                  src={project.cover.imageUrl}
                  alt="Imagem de capa do vídeo"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ) : null}

              {/* Procedural Texture Layer */}
              {project.cover.texture && project.cover.texture !== "none" && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={getCoverTextureStyle(
                    project.cover.texture,
                    project.cover.textureIntensity ?? 0.45
                  )}
                />
              )}

              <div
                className="absolute inset-0 pointer-events-none"
                style={{ backgroundColor: `rgba(0,0,0,${project.cover.scrimOpacity})` }}
              />
              {project.cover.bgMode === "image" && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background: "linear-gradient(to top, rgba(0,0,0,0.68) 0%, transparent 65%)",
                  }}
                />
              )}

              <div className="relative z-10 px-[9%]" style={{ textAlign: project.cover.align }}>
                {project.cover.kicker && (
                  <p
                    className="tracking-wider mb-3"
                    style={{
                      fontFamily: `"${
                        previewCoverFont?.field === "kicker"
                          ? previewCoverFont.fontFamily
                          : project.cover.kickerStyle?.fontFamily || "DM Sans"
                      }", sans-serif`,
                      fontWeight: project.cover.kickerStyle?.fontWeight || 600,
                      fontSize: `${Math.max(
                        11,
                        Math.round((project.cover.kickerStyle?.fontSize || 18) * 0.72)
                      )}px`,
                      color: project.cover.kickerStyle?.color || project.cover.accentColor,
                    }}
                  >
                    {applyTextCase(
                      project.cover.kicker,
                      project.cover.kickerStyle?.textCase || "uppercase"
                    )}
                  </p>
                )}
                <h2
                  className="leading-[1.06] tracking-tight"
                  style={{
                    fontFamily: `"${
                      previewCoverFont?.field === "title"
                        ? previewCoverFont.fontFamily
                        : project.cover.titleStyle?.fontFamily || "Outfit"
                    }", sans-serif`,
                    fontWeight: project.cover.titleStyle?.fontWeight || 700,
                    fontSize: `clamp(20px, ${Math.round(
                      (project.cover.titleStyle?.fontSize || project.cover.titleSize || 64) * 0.58
                    )}px, 56px)`,
                    color: project.cover.titleStyle?.color || project.cover.textColor,
                    textWrap: "balance",
                  }}
                >
                  {applyTextCase(
                    project.cover.title || "Título da capa",
                    project.cover.titleStyle?.textCase || "normal"
                  )}
                </h2>
                {project.cover.subtitle && (
                  <p
                    className="mt-3 max-w-xl leading-snug inline-block"
                    style={{
                      fontFamily: `"${
                        previewCoverFont?.field === "subtitle"
                          ? previewCoverFont.fontFamily
                          : project.cover.subtitleStyle?.fontFamily || "DM Sans"
                      }", sans-serif`,
                      fontWeight: project.cover.subtitleStyle?.fontWeight || 400,
                      fontSize: `${Math.max(
                        12,
                        Math.round((project.cover.subtitleStyle?.fontSize || 24) * 0.7)
                      )}px`,
                      color: project.cover.subtitleStyle?.color || "#D4D4D8",
                    }}
                  >
                    {applyTextCase(
                      project.cover.subtitle,
                      project.cover.subtitleStyle?.textCase || "normal"
                    )}
                  </p>
                )}
              </div>
              {coverMotion.blackOverlay > 0.01 && (
                <div
                  className="absolute inset-0 bg-black pointer-events-none z-20"
                  style={{ opacity: coverMotion.blackOverlay }}
                />
              )}
            </div>
          )}

          {/* Live CTA Outro Overlay */}
          {isInOutro && project.outro && (() => {
            const outro = project.outro;
            const localT = Math.max(0, timelineTime - outroStart);
            const p = Math.min(1, localT / Math.max(0.2, outroDuration));
            let opacity = 1;
            let transform = "none";
            let filter = "none";
            let blackOverlay = 0;

            if (outro.transition === "fade" && p < 0.16) {
              opacity = p / 0.16;
            } else if (outro.transition === "fade-black" && p < 0.22) {
              blackOverlay = 1 - p / 0.22;
            } else if (outro.transition === "zoom" && p < 0.22) {
              const t = 1 - p / 0.22;
              transform = `scale(${(1 + t * 0.06).toFixed(3)})`;
              opacity = 1 - t * 0.7;
            } else if (outro.transition === "slide" && p < 0.2) {
              const t = 1 - p / 0.2;
              transform = `translateY(${(t * 5).toFixed(2)}%)`;
              opacity = 1 - t * 0.6;
            } else if (outro.transition === "blur" && p < 0.24) {
              const t = 1 - p / 0.24;
              filter = `blur(${(t * 10).toFixed(1)}px)`;
              opacity = 1 - t * 0.6;
            }

            return (
              <div
                className="absolute inset-0 flex flex-col justify-center overflow-hidden z-20"
                style={{
                  background:
                    outro.mode === "video"
                      ? "#090A0D"
                      : outro.bgMode === "color"
                      ? outro.backdropColor
                      : outro.bgMode === "gradient" || outro.mode === "text"
                      ? `linear-gradient(135deg, ${outro.backdropColor} 0%, ${
                          outro.backdropColor2 || "#312E81"
                        } 100%)`
                      : outro.backdropColor,
                  opacity,
                  transform,
                  filter,
                }}
              >
                {outro.mode === "video" ? (
                  outro.videoUrl ? (
                    <video
                      ref={outroVideoRef}
                      key={outro.videoUrl}
                      src={outro.videoUrl}
                      preload="auto"
                      className="w-full h-full object-cover"
                      playsInline
                      muted={muted}
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#0D0E11]">
                      <Film className="w-8 h-8 text-emerald-400" />
                      <p className="text-xs text-zinc-300">Nenhum vídeo de CTA enviado ainda</p>
                      {onOpenOutroVideoPicker && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenOutroVideoPicker();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors"
                        >
                          Enviar vídeo CTA
                        </button>
                      )}
                    </div>
                  )
                ) : (
                  <>
                    {outro.mode === "image" && outro.imageUrl ? (
                      <img
                        src={outro.imageUrl}
                        alt="Imagem de finalização CTA"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : null}

                    {outro.texture && outro.texture !== "none" && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={getCoverTextureStyle(outro.texture, outro.textureIntensity ?? 0.45)}
                      />
                    )}

                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ backgroundColor: `rgba(0,0,0,${outro.scrimOpacity})` }}
                    />

                    <div className="relative z-10 px-[9%]" style={{ textAlign: outro.align }}>
                      {outro.kicker && (
                        <p
                          className="tracking-wider mb-3"
                          style={{
                            fontFamily: `"${
                              previewOutroFont?.field === "kicker"
                                ? previewOutroFont.fontFamily
                                : outro.kickerStyle?.fontFamily || "DM Sans"
                            }", sans-serif`,
                            fontWeight: outro.kickerStyle?.fontWeight || 600,
                            fontSize: `${Math.max(
                              11,
                              Math.round((outro.kickerStyle?.fontSize || 18) * 0.72)
                            )}px`,
                            color: outro.kickerStyle?.color || "#F59E0B",
                          }}
                        >
                          {applyTextCase(outro.kicker, outro.kickerStyle?.textCase || "uppercase")}
                        </p>
                      )}
                      {outro.title && (
                        <h2
                          className="leading-[1.06] tracking-tight"
                          style={{
                            fontFamily: `"${
                              previewOutroFont?.field === "title"
                                ? previewOutroFont.fontFamily
                                : outro.titleStyle?.fontFamily || "Outfit"
                            }", sans-serif`,
                            fontWeight: outro.titleStyle?.fontWeight || 700,
                            fontSize: `clamp(20px, ${Math.round(
                              (outro.titleStyle?.fontSize || 60) * 0.58
                            )}px, 56px)`,
                            color: outro.titleStyle?.color || "#FFFFFF",
                            textWrap: "balance",
                          }}
                        >
                          {applyTextCase(outro.title, outro.titleStyle?.textCase || "normal")}
                        </h2>
                      )}
                      {outro.subtitle && (
                        <p
                          className="mt-3 max-w-xl leading-snug inline-block"
                          style={{
                            fontFamily: `"${
                              previewOutroFont?.field === "subtitle"
                                ? previewOutroFont.fontFamily
                                : outro.subtitleStyle?.fontFamily || "DM Sans"
                            }", sans-serif`,
                            fontWeight: outro.subtitleStyle?.fontWeight || 400,
                            fontSize: `${Math.max(
                              12,
                              Math.round((outro.subtitleStyle?.fontSize || 24) * 0.7)
                            )}px`,
                            color: outro.subtitleStyle?.color || "#E2E8F0",
                          }}
                        >
                          {applyTextCase(outro.subtitle, outro.subtitleStyle?.textCase || "normal")}
                        </p>
                      )}
                    </div>
                  </>
                )}

                {blackOverlay > 0.01 && (
                  <div
                    className="absolute inset-0 bg-black pointer-events-none z-20"
                    style={{ opacity: blackOverlay }}
                  />
                )}
              </div>
            );
          })()}

          {showSafeZones && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute inset-[10%] border border-dashed border-amber-400/45 rounded-sm" />
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-amber-400/20" />
              <div className="absolute top-1/2 left-0 right-0 h-px bg-amber-400/20" />
            </div>
          )}

          {/* Live Caption Overlay (Drag vertically OR Double-click to edit in sidebar!) */}
          {!isInCover && !isInOutro && activeCue && (
            <div
              onPointerDown={handleCaptionPointerDown}
              onPointerMove={handleCaptionPointerMove}
              onPointerUp={handleCaptionPointerUp}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClickCaption(activeCue.id);
              }}
              title="Arraste verticalmente para posicionar · Clique duas vezes para editar"
              className="absolute inset-x-[6%] z-20 cursor-ns-resize flex"
              style={{
                top: `${project.style.positionY}%`,
                transform: "translateY(-50%)",
                justifyContent:
                  project.style.align === "left"
                    ? "flex-start"
                    : project.style.align === "right"
                    ? "flex-end"
                    : "center",
              }}
            >
              {renderCaptionContent(activeCue)}
            </div>
          )}

          {/* Interactive Overlay Items (PNG, GIF, WebP, Giphy — Move, Scale, Rotate) */}
          {visibleOverlays.map((ov) => {
            const isSel = selectedOverlayId === ov.id;
            const widthPct = Math.max(5, Math.min(150, (ov.scale || 0.3) * 100));
            return (
              <div
                key={ov.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectOverlay?.(ov.id);
                }}
                onPointerDown={(e) => handleOverlayPointerDown(e, ov, "move")}
                onPointerMove={handleOverlayPointerMove}
                onPointerUp={handleOverlayPointerUp}
                onPointerCancel={handleOverlayPointerUp}
                className={`absolute z-[25] cursor-move select-none ${
                  isSel ? "ring-2 ring-violet-400 shadow-[0_0_16px_rgba(139,92,246,0.4)]" : "hover:ring-1 hover:ring-violet-400/60"
                }`}
                style={{
                  left: `${ov.x}%`,
                  top: `${ov.y}%`,
                  width: `${widthPct}%`,
                  transform: `translate(-50%, -50%) rotate(${ov.rotation || 0}deg)`,
                  opacity: ov.opacity ?? 1,
                }}
                title="Arraste para posicionar · use os cantos para escalar e o topo para girar"
              >
                <img
                  src={ov.url}
                  alt={ov.name}
                  draggable={false}
                  className="w-full h-auto block pointer-events-none"
                />

                {isSel && (
                  <>
                    {/* Top Rotation Stem + Knob */}
                    <div className="absolute left-1/2 -top-7 w-px h-7 -translate-x-1/2 bg-violet-400 pointer-events-none" />
                    <button
                      type="button"
                      onPointerDown={(e) => handleOverlayPointerDown(e, ov, "rotate")}
                      onPointerMove={handleOverlayPointerMove}
                      onPointerUp={handleOverlayPointerUp}
                      onPointerCancel={handleOverlayPointerUp}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-1/2 -top-9 -translate-x-1/2 w-5 h-5 rounded-full bg-violet-500 border-2 border-white text-white flex items-center justify-center cursor-grab active:cursor-grabbing shadow-md"
                      title="Arraste para girar"
                      aria-label="Girar sobreposição"
                    >
                      <RotateCw className="w-2.5 h-2.5" />
                    </button>

                    {/* 4 Corner Scale Handles */}
                    {(
                      [
                        "-top-1.5 -left-1.5 cursor-nwse-resize",
                        "-top-1.5 -right-1.5 cursor-nesw-resize",
                        "-bottom-1.5 -left-1.5 cursor-nesw-resize",
                        "-bottom-1.5 -right-1.5 cursor-nwse-resize",
                      ] as const
                    ).map((pos, idx) => (
                      <div
                        key={idx}
                        onPointerDown={(e) => handleOverlayPointerDown(e, ov, "scale")}
                        onPointerMove={handleOverlayPointerMove}
                        onPointerUp={handleOverlayPointerUp}
                        onPointerCancel={handleOverlayPointerUp}
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute ${pos} w-3 h-3 rounded-sm bg-white border-2 border-violet-500 shadow`}
                        title="Arraste para redimensionar"
                      />
                    ))}

                    {/* Floating Quick Transform Readout & Delete Bar */}
                    <div
                      className="absolute left-1/2 -bottom-9 -translate-x-1/2 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-black/90 border border-white/15 text-[10px] font-mono-tabular text-zinc-100 whitespace-nowrap shadow-lg"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span>{Math.round(widthPct)}%</span>
                      <span className="text-zinc-500">·</span>
                      <span>{Math.round(ov.rotation || 0)}°</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOverlay?.(ov.id, { x: 50, y: 50, scale: 0.3, rotation: 0 })
                        }
                        className="p-0.5 rounded text-zinc-400 hover:text-amber-300 hover:bg-white/10 transition-colors"
                        title="Centralizar e resetar transformação"
                        aria-label="Resetar posição, escala e rotação"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteOverlay?.(ov.id)}
                        className="p-0.5 rounded text-rose-400 hover:text-rose-200 hover:bg-rose-500/20 transition-colors"
                        title="Remover sobreposição"
                        aria-label="Remover sobreposição"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Transport Bar */}
      <div className="min-h-12 h-auto sm:h-12 shrink-0 px-2.5 sm:px-4 py-1.5 sm:py-0 border-t border-white/[0.07] bg-[#111317] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => onSeek(Math.max(0, timelineTime - 2))}
            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
            title="Voltar 2 segundos"
            aria-label="Voltar 2 segundos"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={onTogglePlay}
            className="w-8 h-8 rounded-md bg-zinc-100 text-zinc-950 hover:bg-amber-400 transition-colors flex items-center justify-center shrink-0"
            title={isPlaying ? "Pausar (Espaço)" : "Reproduzir (Espaço)"}
            aria-label={isPlaying ? "Pausar" : "Reproduzir"}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>
          <button
            onClick={() => onSeek(Math.min(totalDuration, timelineTime + 2))}
            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
            title="Avançar 2 segundos"
            aria-label="Avançar 2 segundos"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <div className="ml-1 sm:ml-2 flex items-center gap-1 sm:gap-1.5 font-mono-tabular text-[11px] sm:text-xs">
            <span className="text-zinc-100 font-medium">{formatTimeShort(timelineTime)}</span>
            <span className="text-zinc-600">/</span>
            <span className="text-zinc-400">{formatTimeShort(totalDuration)}</span>
          </div>

          {isInCover && (
            <span className="ml-1 sm:ml-2 text-[11px] sm:text-xs text-amber-400 font-medium whitespace-nowrap">
              Capa
            </span>
          )}
          {isInOutro && (
            <span className="ml-1 sm:ml-2 text-[11px] sm:text-xs text-emerald-300 font-medium whitespace-nowrap">
              CTA
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-0.5 p-0.5 bg-[#090A0D] rounded-md border border-white/[0.06] shrink-0">
            {ASPECT_RATIOS.map((ar) => (
              <button
                key={ar.id}
                onClick={() => onChangeAspectRatio(ar.id)}
                className={`px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  project.aspectRatio === ar.id
                    ? "bg-white/[0.12] text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {ar.id}
              </button>
            ))}
          </div>

          <button
            onClick={onToggleSafeZones}
            className={`p-1.5 rounded-md transition-colors shrink-0 ${
              showSafeZones
                ? "text-amber-400 bg-amber-400/10"
                : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
            }`}
            title="Guias de área segura"
            aria-label="Guias de área segura"
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
            onClick={onToggleMute}
            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors shrink-0"
            title={muted ? "Ativar som" : "Silenciar"}
            aria-label={muted ? "Ativar som" : "Silenciar"}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            onClick={toggleFullscreen}
            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors shrink-0"
            title="Tela cheia"
            aria-label="Tela cheia"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          {onToggleDockRight && (
            <button
              onClick={onToggleDockRight}
              className={`hidden lg:flex p-1.5 rounded-md transition-colors shrink-0 ${
                previewDockedRight
                  ? "text-amber-400 bg-amber-400/15"
                  : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
              }`}
              title={
                previewDockedRight
                  ? "Restaurar layout padrão"
                  : "Ajustar preview à direita (altura total)"
              }
              aria-label={
                previewDockedRight
                  ? "Restaurar layout padrão"
                  : "Ajustar preview à direita (altura total)"
              }
              aria-pressed={previewDockedRight}
            >
              <PanelRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
