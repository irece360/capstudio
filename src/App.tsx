import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Save, Upload } from "lucide-react";
import type {
  AspectRatio,
  CaptionCue,
  CaptionStyle,
  CoverConfig,
  CoverTransition,
  LeftTab,
  OutroConfig,
  OutroMode,
  OverlayItem,
  ProjectState,
  ToastMessage,
  TransitionType,
  VolumeKeyframe,
} from "./types";
import {
  CAPTION_PRESETS,
  createDefaultOutro,
  createInitialProject,
  DEMO_SPEAKER_IMAGE,
} from "./constants/presets";
import { buildWordsForCue, clamp, remapWordsToCueTiming } from "./utils/time";
import { autoParseSubtitles, downloadBlob, downloadTextFile, exportJSONProject } from "./utils/formats";
import { extractWaveformAndDuration, fileToCompactWavBase64 } from "./utils/audio";
import { buildTimelineSegments, exportCoverPng, exportOutroPng } from "./utils/canvasRenderer";
import { imageUrlToThumbBase64, sampleVideoFrames } from "./utils/videoFrames";
import { postJson } from "./utils/api";
import {
  createDefaultMainAudio,
  createDefaultSfx,
  createDefaultSoundtrack,
  getEnvelopeVolumeAtTime,
} from "./utils/soundtrack";
import {
  playScrubGrain,
  preloadScrubAudio,
  stopAllScrubGrains,
} from "./utils/audioScrub";
import { LeftPanel } from "./components/LeftPanel";
import { VideoPreview, type VideoPreviewHandle } from "./components/VideoPreview";
import { Timeline, type AudioTrackKind } from "./components/Timeline";
import { ExportModal } from "./components/ExportModal";
import { OverlayPickerModal, type OverlayDraftInput } from "./components/OverlayPickerModal";
import { ToastStack } from "./components/Toast";

const STORAGE_KEY = "capstudio_draft_v1";
const THEME_STORAGE_KEY = "capstudio_theme_v1";
const DOCK_PREVIEW_STORAGE_KEY = "capstudio_preview_dock_v1";

type LayoutTheme = "light" | "gray" | "dark";

const THEME_OPTIONS: Array<{
  id: LayoutTheme;
  label: string;
  swatchClass: string;
}> = [
  { id: "light", label: "Branco", swatchClass: "bg-[#F4F5F7] border-zinc-400/80" },
  { id: "gray", label: "Cinza", swatchClass: "bg-[#4A5161] border-zinc-300/70" },
  { id: "dark", label: "Cinza escuro", swatchClass: "bg-[#111317] border-zinc-500/80" },
];

function loadSavedTheme(): LayoutTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "gray" || saved === "dark") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "dark";
}

function loadSavedPreviewDock(): boolean {
  try {
    return localStorage.getItem(DOCK_PREVIEW_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function loadSavedProject(): ProjectState {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) || localStorage.getItem("legendastudio_draft_v1");
    if (!raw) return createInitialProject();
    const parsed = JSON.parse(raw) as Partial<ProjectState>;
    const base = createInitialProject();
    const rawTitle = typeof parsed.title === "string" ? parsed.title : "";
    const normalizedTitle =
      rawTitle.trim() === "Episódio 01 — Narrativa Visual" ? "" : rawTitle;
    return {
      ...base,
      ...parsed,
      title: normalizedTitle,
      media: base.media,
      style: { ...base.style, ...(parsed.style || {}) },
      cover: {
        ...base.cover,
        ...(parsed.cover || {}),
        kickerStyle: {
          ...base.cover.kickerStyle,
          ...(parsed.cover?.kickerStyle || {}),
        },
        titleStyle: {
          ...base.cover.titleStyle,
          ...(parsed.cover?.titleStyle || {}),
        },
        subtitleStyle: {
          ...base.cover.subtitleStyle,
          ...(parsed.cover?.subtitleStyle || {}),
        },
      },
      outro: {
        ...base.outro,
        ...(parsed.outro || {}),
        videoUrl: null,
        kickerStyle: {
          ...base.outro.kickerStyle,
          ...(parsed.outro?.kickerStyle || {}),
        },
        titleStyle: {
          ...base.outro.titleStyle,
          ...(parsed.outro?.titleStyle || {}),
        },
        subtitleStyle: {
          ...base.outro.subtitleStyle,
          ...(parsed.outro?.subtitleStyle || {}),
        },
      },
      cues: Array.isArray(parsed.cues) && parsed.cues.length > 0 ? parsed.cues : base.cues,
      clips: Array.isArray(parsed.clips) && parsed.clips.length > 0 ? parsed.clips : base.clips,
      mainAudio: {
        ...createDefaultMainAudio(),
        ...(parsed.mainAudio || {}),
        keyframes: Array.isArray(parsed.mainAudio?.keyframes) ? parsed.mainAudio.keyframes : [],
      },
      soundtrack: {
        ...createDefaultSoundtrack(),
        ...(parsed.soundtrack || {}),
        url: null,
        keyframes: Array.isArray(parsed.soundtrack?.keyframes) ? parsed.soundtrack.keyframes : [],
        waveform: Array.isArray(parsed.soundtrack?.waveform) ? parsed.soundtrack.waveform : [],
      },
      sfx: {
        ...createDefaultSfx(),
        ...(parsed.sfx || {}),
        url: null,
        keyframes: Array.isArray(parsed.sfx?.keyframes) ? parsed.sfx.keyframes : [],
        waveform: Array.isArray(parsed.sfx?.waveform) ? parsed.sfx.waveform : [],
      },
      waveform: base.waveform,
    };
  } catch {
    return createInitialProject();
  }
}

export default function App() {
  const [project, setProject] = useState<ProjectState>(() => loadSavedProject());
  const [past, setPast] = useState<ProjectState[]>([]);
  const [future, setFuture] = useState<ProjectState[]>([]);

  const [activeTab, setActiveTab] = useState<LeftTab>("captions");
  const [timelineTime, setTimelineTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [overlayPickerOpen, setOverlayPickerOpen] = useState(false);
  const [selectedKeyframe, setSelectedKeyframe] = useState<{
    track: AudioTrackKind;
    id: string;
  } | null>(null);
  const [activePresetId, setActivePresetId] = useState<string>("karaoke-amber");
  const [focusCueRequest, setFocusCueRequest] = useState<{
    id: string;
    nonce: number;
    focus?: boolean;
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [layoutTheme, setLayoutTheme] = useState<LayoutTheme>(() => loadSavedTheme());
  const [previewDockedRight, setPreviewDockedRight] = useState<boolean>(() =>
    loadSavedPreviewDock(),
  );

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isCapturingCover, setIsCapturingCover] = useState(false);
  const [isAnalyzingCover, setIsAnalyzingCover] = useState(false);
  const [aiCoverReason, setAiCoverReason] = useState<string | null>(null);
  const [previewFontFamily, setPreviewFontFamily] = useState<string | null>(null);
  const [previewCoverFont, setPreviewCoverFont] = useState<{
    field: "kicker" | "title" | "subtitle";
    fontFamily: string;
  } | null>(null);
  const [previewOutroFont, setPreviewOutroFont] = useState<{
    field: "kicker" | "title" | "subtitle";
    fontFamily: string;
  } | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<
    Array<{ kicker: string; title: string; subtitle: string }>
  >([]);
  const [copiedCue, setCopiedCue] = useState<CaptionCue | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const quickMediaInputRef = useRef<HTMLInputElement>(null);
  const appendVideoInputRef = useRef<HTMLInputElement>(null);
  const soundtrackInputRef = useRef<HTMLInputElement>(null);
  const sfxInputRef = useRef<HTMLInputElement>(null);
  const outroVideoInputRef = useRef<HTMLInputElement>(null);
  const outroImageInputRef = useRef<HTMLInputElement>(null);
  const projectFileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<VideoPreviewHandle>(null);
  const autoAnalyzeCoverRef = useRef<
    | ((opts: {
        cues?: CaptionCue[];
        mediaUrl?: string | null;
        mediaKind?: ProjectState["media"]["kind"];
        title?: string;
        silent?: boolean;
      }) => Promise<void>)
    | null
  >(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const lastHistoryGroupRef = useRef<{ key: string; at: number } | null>(null);
  const coverEnabledRef = useRef(project.cover.enabled);
  coverEnabledRef.current = project.cover.enabled;

  const notify = useCallback((type: ToastMessage["type"], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  // Apply active studio layout theme to root document and persist locally
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", layoutTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, layoutTheme);
    } catch {
      // ignore storage errors
    }
  }, [layoutTheme]);

  // Persist right-docked full-height preview preference
  useEffect(() => {
    try {
      localStorage.setItem(DOCK_PREVIEW_STORAGE_KEY, String(previewDockedRight));
    } catch {
      // ignore storage errors
    }
  }, [previewDockedRight]);

  // Debounced draft auto-save (never blocks main thread during playback or transcription)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const serializable = {
          ...project,
          media: { ...project.media, url: null },
          clips: project.clips.map((c) => ({
            ...c,
            mediaUrl: undefined,
            waveform: undefined,
          })),
          cover: {
            ...project.cover,
            imageUrl:
              project.cover.imageUrl &&
              (project.cover.imageUrl.startsWith("blob:") ||
                project.cover.imageUrl.startsWith("data:"))
                ? null
                : project.cover.imageUrl,
          },
          outro: {
            ...project.outro,
            videoUrl: null,
            imageUrl:
              project.outro?.imageUrl &&
              (project.outro.imageUrl.startsWith("blob:") ||
                project.outro.imageUrl.startsWith("data:"))
                ? null
                : project.outro?.imageUrl ?? null,
          },
          soundtrack: project.soundtrack
            ? {
                ...project.soundtrack,
                url: null,
              }
            : undefined,
          sfx: project.sfx
            ? {
                ...project.sfx,
                url: null,
              }
            : undefined,
          overlays: (project.overlays || []).filter((ov) => !ov.url.startsWith("blob:")),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
      } catch {
        // ignore quota errors
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [project]);

  const { segments, coverDuration, outroStart, outroDuration, totalDuration } = useMemo(
    () => buildTimelineSegments(project),
    [project]
  );

  // Preload decoded audio buffers for instant, crackle-free multi-track timeline scrubbing
  useEffect(() => {
    if (project.media.url && (project.media.kind === "video" || project.media.kind === "audio")) {
      void preloadScrubAudio(project.media.url);
    }
    if (project.soundtrack?.url) {
      void preloadScrubAudio(project.soundtrack.url);
    }
    if (project.sfx?.url) {
      void preloadScrubAudio(project.sfx.url);
    }
    if (project.outro?.mode === "video" && project.outro?.videoUrl) {
      void preloadScrubAudio(project.outro.videoUrl);
    }
    for (const clip of project.clips) {
      if (clip.mediaUrl) {
        void preloadScrubAudio(clip.mediaUrl);
      }
    }
  }, [
    project.media.url,
    project.media.kind,
    project.clips,
    project.soundtrack?.url,
    project.sfx?.url,
    project.outro?.mode,
    project.outro?.videoUrl,
  ]);

  useEffect(() => {
    if (isPlaying || muted) {
      stopAllScrubGrains();
    }
  }, [isPlaying, muted]);

  const handleScrubTimeline = useCallback(
    (rawTime: number) => {
      const t = clamp(rawTime, 0, totalDuration);
      setTimelineTime(t);
      if (isPlaying || muted) {
        stopAllScrubGrains();
        return;
      }

      const proj = projectRef.current;
      const inCover = proj.cover.enabled && t < coverDuration;
      const inOutro = Boolean(proj.outro?.enabled) && outroDuration > 0 && t >= outroStart;

      // Main video / audio track scrub grain
      if (!inCover && !inOutro && !proj.mainAudio?.muted) {
        const seg = segments.find((s) => t >= s.timelineStart && t <= s.timelineEnd);
        const clipUrl = seg?.clip.mediaUrl || proj.media.url;
        const clipKind = seg?.clip.mediaKind || proj.media.kind;
        if (seg && clipUrl && (clipKind === "video" || clipKind === "audio")) {
          const srcOffset = seg.clip.sourceStart + Math.max(0, t - seg.timelineStart);
          const vol = getEnvelopeVolumeAtTime(proj.mainAudio, t, 1);
          playScrubGrain("main", clipUrl, srcOffset, vol);
        } else {
          playScrubGrain("main", null, 0, 0);
        }
      } else {
        playScrubGrain("main", null, 0, 0);
      }

      // Outro CTA video track scrub grain
      if (inOutro && proj.outro?.mode === "video" && proj.outro.videoUrl) {
        const outroOffset = Math.max(0, t - outroStart);
        playScrubGrain("outro", proj.outro.videoUrl, outroOffset, 1);
      } else {
        playScrubGrain("outro", null, 0, 0);
      }

      // Soundtrack (Trilha) scrub grain
      if (proj.soundtrack?.url && !proj.soundtrack.muted) {
        const vol = getEnvelopeVolumeAtTime(proj.soundtrack, t, 0.35);
        playScrubGrain("soundtrack", proj.soundtrack.url, t, vol);
      } else {
        playScrubGrain("soundtrack", null, 0, 0);
      }

      // Effects (Efeitos) scrub grain
      if (proj.sfx?.url && !proj.sfx.muted) {
        const vol = getEnvelopeVolumeAtTime(proj.sfx, t, 0.75);
        playScrubGrain("sfx", proj.sfx.url, t, vol);
      } else {
        playScrubGrain("sfx", null, 0, 0);
      }
    },
    [totalDuration, isPlaying, muted, coverDuration, outroStart, outroDuration, segments]
  );

  const currentSourceTime = useMemo(() => {
    if (project.cover.enabled && timelineTime < coverDuration) return 0;
    const seg =
      segments.find((s) => timelineTime >= s.timelineStart && timelineTime < s.timelineEnd) ||
      segments[segments.length - 1];
    if (!seg) return 0;
    return seg.clip.sourceStart + Math.max(0, timelineTime - seg.timelineStart);
  }, [project.cover.enabled, timelineTime, coverDuration, segments]);

  const commitProject = useCallback(
    (
      updater: (prev: ProjectState) => ProjectState,
      recordHistory: boolean | "grouped" = true,
      groupKey = "default"
    ) => {
      const prev = projectRef.current;
      const next = updater(prev);
      if (next === prev) return;

      if (recordHistory === true) {
        lastHistoryGroupRef.current = null;
        setPast((p) => [...p.slice(-49), prev]);
        setFuture([]);
      } else if (recordHistory === "grouped") {
        const now = Date.now();
        const last = lastHistoryGroupRef.current;
        if (!last || last.key !== groupKey || now - last.at > 650) {
          setPast((p) => [...p.slice(-49), prev]);
          setFuture([]);
        }
        lastHistoryGroupRef.current = { key: groupKey, at: now };
      }

      projectRef.current = next;
      setProject(next);
    },
    []
  );

  const handleUndo = useCallback(() => {
    lastHistoryGroupRef.current = null;
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      const current = projectRef.current;
      setFuture((f) => [current, ...f.slice(0, 49)]);
      projectRef.current = previous;
      setProject(previous);
      return prevPast.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    lastHistoryGroupRef.current = null;
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[0];
      const current = projectRef.current;
      setPast((p) => [...p.slice(-49), current]);
      projectRef.current = next;
      setProject(next);
      return prevFuture.slice(1);
    });
  }, []);

  // Smooth playback loop: uses real <video> clock when playing video clips so it never fights decoder
  const activePlaybackSeg =
    segments.find((s) => timelineTime >= s.timelineStart && timelineTime < s.timelineEnd) ||
    segments[segments.length - 1] ||
    null;
  const activePlaybackUrl = activePlaybackSeg?.clip.mediaUrl || project.media.url;
  const activePlaybackKind = activePlaybackSeg?.clip.mediaKind || project.media.kind;

  const isPlayingRealMediaInClip =
    isPlaying &&
    activePlaybackKind !== "demo" &&
    Boolean(activePlaybackUrl) &&
    !(project.cover.enabled && timelineTime < coverDuration) &&
    !(project.outro?.enabled && outroDuration > 0 && timelineTime >= outroStart);

  useEffect(() => {
    if (!isPlaying || isPlayingRealMediaInClip) return;
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setTimelineTime((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setIsPlaying(false);
          return totalDuration;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isPlayingRealMediaInClip, totalDuration]);

  const handleSyncFromMedia = useCallback(
    (tlT: number) => {
      setTimelineTime((prev) => {
        const safeT = clamp(tlT, 0, totalDuration);
        if (safeT >= totalDuration - 0.04) {
          setIsPlaying(false);
          return totalDuration;
        }
        // Only update state if change is noticeable to avoid excessive re-renders
        return Math.abs(safeT - prev) > 0.01 ? safeT : prev;
      });
    },
    [totalDuration]
  );

  // ---------- CORE ACTIONS ----------
  const handleSplitClipAtPlayhead = useCallback(() => {
    if (timelineTime <= coverDuration) {
      notify("info", "Posicione o cursor sobre um trecho de vídeo para cortar.");
      return;
    }
    const seg = segments.find(
      (s) => timelineTime > s.timelineStart + 0.25 && timelineTime < s.timelineEnd - 0.25
    );
    if (!seg) {
      notify("info", "Mova o cursor para dentro de um clipe (mínimo 0,25s das bordas).");
      return;
    }
    const splitSource = seg.clip.sourceStart + (timelineTime - seg.timelineStart);
    commitProject((prev) => {
      const idx = prev.clips.findIndex((c) => c.id === seg.clip.id);
      if (idx === -1) return prev;
      const orig = prev.clips[idx];
      const part1 = {
        ...orig,
        sourceEnd: Number(splitSource.toFixed(2)),
      };
      const part2 = {
        id: `clip-${Date.now()}`,
        sourceStart: Number(splitSource.toFixed(2)),
        sourceEnd: orig.sourceEnd,
        label: `Corte ${prev.clips.length + 1}`,
        deleted: false,
        transitionIn: "crossfade" as TransitionType,
        transitionDuration: 0.45,
        mediaUrl: orig.mediaUrl,
        mediaKind: orig.mediaKind,
        mediaDuration: orig.mediaDuration,
        waveform: orig.waveform,
      };
      const copy = [...prev.clips];
      copy.splice(idx, 1, part1, part2);
      return { ...prev, clips: copy };
    });
    notify("success", "Clipe cortado! Clique no ícone entre os trechos para escolher a transição.");
  }, [timelineTime, coverDuration, segments, commitProject, notify]);

  const handleSplitCueAtPlayhead = useCallback(() => {
    const target = project.cues.find(
      (c) => currentSourceTime > c.start + 0.25 && currentSourceTime < c.end - 0.25
    );
    if (!target) {
      notify("info", "Posicione o cursor no meio de uma legenda para dividi-la.");
      return;
    }
    const words = target.text.trim().split(/\s+/);
    const ratio = (currentSourceTime - target.start) / (target.end - target.start);
    const splitIdx = clamp(Math.round(words.length * ratio), 1, Math.max(1, words.length - 1));
    const text1 = words.slice(0, splitIdx).join(" ");
    const text2 = words.slice(splitIdx).join(" ") || text1;

    commitProject((prev) => {
      const idx = prev.cues.findIndex((c) => c.id === target.id);
      if (idx === -1) return prev;
      const cue1: CaptionCue = {
        ...target,
        end: Number(currentSourceTime.toFixed(2)),
        text: text1,
        words: buildWordsForCue(text1, target.start, currentSourceTime),
      };
      const cue2: CaptionCue = {
        id: `cue-${Date.now()}`,
        start: Number(currentSourceTime.toFixed(2)),
        end: target.end,
        text: text2,
        words: buildWordsForCue(text2, currentSourceTime, target.end),
      };
      const copy = [...prev.cues];
      copy.splice(idx, 1, cue1, cue2);
      return { ...prev, cues: copy };
    });
    notify("success", "Legenda dividida.");
  }, [project.cues, currentSourceTime, commitProject, notify]);

  const handleDeleteCue = useCallback(
    (id: string) => {
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.filter((c) => c.id !== id),
      }));
      if (selectedCueId === id) setSelectedCueId(null);
    },
    [commitProject, selectedCueId]
  );

  const handleDuplicateCue = useCallback(
    (sourceId: string, newId: string) => {
      commitProject((prev) => {
        const src = prev.cues.find((c) => c.id === sourceId);
        if (!src) return prev;
        const clone: CaptionCue = {
          ...src,
          id: newId,
          words: src.words ? src.words.map((w) => ({ ...w })) : undefined,
        };
        return {
          ...prev,
          cues: [...prev.cues, clone].sort((a, b) => a.start - b.start),
        };
      });
    },
    [commitProject]
  );

  const handleCopySelectedCue = useCallback(() => {
    if (!selectedCueId) return;
    const found = projectRef.current.cues.find((c) => c.id === selectedCueId);
    if (!found) return;
    setCopiedCue({
      ...found,
      words: found.words ? found.words.map((w) => ({ ...w })) : undefined,
    });
    notify("info", "Legenda copiada. Pressione Ctrl+V para colar.");
  }, [selectedCueId, notify]);

  const handlePasteCopiedCue = useCallback(() => {
    if (!copiedCue) return;
    const prev = projectRef.current;
    const mediaDur = Math.max(1, prev.media.duration || 18);
    const len = clamp(Number((copiedCue.end - copiedCue.start).toFixed(2)), 0.3, mediaDur);

    const overlaps = (start: number, end: number) =>
      prev.cues.some((c) => start < c.end - 0.02 && end > c.start + 0.02);

    let pasteStart = clamp(Number(currentSourceTime.toFixed(2)), 0, Math.max(0, mediaDur - len));
    if (overlaps(pasteStart, pasteStart + len)) {
      const anchorCue =
        prev.cues.find((c) => c.id === selectedCueId) || copiedCue;
      const afterAnchor = Number(anchorCue.end.toFixed(2));
      if (afterAnchor + len <= mediaDur && !overlaps(afterAnchor, afterAnchor + len)) {
        pasteStart = afterAnchor;
      } else {
        // Fallback: place at the first available gap or allow overlapping right at anchor
        pasteStart = clamp(afterAnchor, 0, Math.max(0, mediaDur - len));
      }
    }

    const pasteEnd = Number(clamp(pasteStart + len, pasteStart + 0.3, mediaDur).toFixed(2));
    const newId = `cue-paste-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const newCue: CaptionCue = {
      ...copiedCue,
      id: newId,
      start: pasteStart,
      end: pasteEnd,
      words: remapWordsToCueTiming(
        copiedCue.words,
        copiedCue.text,
        copiedCue.start,
        copiedCue.end,
        pasteStart,
        pasteEnd
      ),
    };

    commitProject((p) => ({
      ...p,
      cues: [...p.cues, newCue].sort((a, b) => a.start - b.start),
    }));
    setSelectedCueId(newId);
    setSelectedClipId(null);
    notify("success", "Legenda colada na timeline.");
  }, [copiedCue, currentSourceTime, selectedCueId, commitProject, notify]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedKeyframe) {
      const { track, id } = selectedKeyframe;
      commitProject((prev) => {
        if (track === "main") {
          const current = prev.mainAudio || createDefaultMainAudio();
          return {
            ...prev,
            mainAudio: {
              ...current,
              keyframes: (current.keyframes || []).filter((kf) => kf.id !== id),
            },
          };
        }
        if (track === "soundtrack") {
          const current = prev.soundtrack || createDefaultSoundtrack();
          return {
            ...prev,
            soundtrack: {
              ...current,
              keyframes: (current.keyframes || []).filter((kf) => kf.id !== id),
            },
          };
        }
        const current = prev.sfx || createDefaultSfx();
        return {
          ...prev,
          sfx: {
            ...current,
            keyframes: (current.keyframes || []).filter((kf) => kf.id !== id),
          },
        };
      });
      setSelectedKeyframe(null);
      notify("success", "Keyframe removido.");
      return;
    }
    if (selectedOverlayId) {
      commitProject((prev) => ({
        ...prev,
        overlays: (prev.overlays || []).filter((ov) => ov.id !== selectedOverlayId),
      }));
      setSelectedOverlayId(null);
      notify("success", "Sobreposição removida.");
      return;
    }
    if (selectedCueId) {
      handleDeleteCue(selectedCueId);
      notify("success", "Legenda removida.");
      return;
    }
    if (selectedClipId) {
      const activeCount = project.clips.filter((c) => !c.deleted).length;
      if (activeCount <= 1) {
        notify("info", "Mantenha pelo menos um trecho de vídeo na timeline.");
        return;
      }
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === selectedClipId ? { ...c, deleted: true } : c)),
      }));
      setSelectedClipId(null);
      notify("success", "Trecho removido da reprodução.");
      return;
    }
    notify("info", "Selecione uma legenda, sobreposição, trecho de vídeo ou keyframe para deletar.");
  }, [
    selectedKeyframe,
    selectedOverlayId,
    selectedCueId,
    selectedClipId,
    project.clips,
    handleDeleteCue,
    commitProject,
    notify,
  ]);

  const handleClearAllCues = useCallback(() => {
    if (project.cues.length === 0) return;
    commitProject((prev) => ({
      ...prev,
      cues: [],
    }));
    setSelectedCueId(null);
    notify("success", "Toda a faixa de legendas foi limpa. Use Ctrl+Z para desfazer.");
  }, [project.cues.length, commitProject, notify]);

  const handleClearVideoTrack = useCallback(() => {
    if (project.clips.length === 0 && !project.media.url) return;
    setIsPlaying(false);
    setSelectedClipId(null);
    setSelectedKeyframe((prev) => (prev?.track === "main" ? null : prev));
    setUploadedFile(null);
    setTimelineTime(0);
    commitProject((prev) => ({
      ...prev,
      clips: [],
      waveform: [],
      mainAudio: createDefaultMainAudio(),
      media: {
        name: "Nenhum vídeo",
        url: null,
        kind: "demo",
        mimeType: "video/mp4",
        duration: 0,
      },
    }));
    notify("success", "Faixa de vídeo limpa. Use Ctrl+Z para desfazer.");
  }, [project.clips.length, project.media.url, commitProject, notify]);

  const handleClearMainAudio = useCallback(() => {
    const hasClipWf = project.clips.some((c) => (c.waveform?.length ?? 0) > 0);
    if (
      project.waveform.length === 0 &&
      !hasClipWf &&
      (project.mainAudio?.keyframes?.length ?? 0) === 0 &&
      (project.mainAudio?.volume ?? 1) === 0
    ) {
      return;
    }
    setSelectedKeyframe((prev) => (prev?.track === "main" ? null : prev));
    commitProject((prev) => ({
      ...prev,
      waveform: [],
      clips: prev.clips.map((c) => (c.waveform ? { ...c, waveform: undefined } : c)),
      mainAudio: {
        volume: 0,
        muted: false,
        keyframes: [],
      },
    }));
    notify("success", "Áudio da faixa removido. Use Ctrl+Z para desfazer.");
  }, [project.waveform.length, project.clips, project.mainAudio, commitProject, notify]);

  const handleSaveProjectLocal = useCallback(() => {
    try {
      const json = exportJSONProject(project);
      try {
        localStorage.setItem(STORAGE_KEY, json);
      } catch {
        // ignore quota errors for localStorage copy when large cover data is included
      }
      const safeName =
        project.title
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/gi, "-")
          .replace(/^-+|-+$/g, "") || "projeto";
      downloadTextFile(`${safeName}.capstudio.json`, json, "application/json;charset=utf-8");
      notify("success", `Projeto salvo localmente como "${safeName}.capstudio.json".`);
    } catch {
      notify("error", "Não foi possível salvar o projeto localmente.");
    }
  }, [project, notify]);

  const handleLoadProjectLocal = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as Partial<ProjectState>;
        if (!parsed || typeof parsed !== "object") {
          throw new Error("Formato inválido.");
        }
        const base = createInitialProject();
        setIsPlaying(false);
        setSelectedCueId(null);
        setSelectedClipId(null);
        setUploadedFile(null);
        setTimelineTime(0);
        commitProject(() => ({
          ...base,
          ...parsed,
          media: {
            ...base.media,
            ...(parsed.media || {}),
            url: null,
          },
          style: { ...base.style, ...(parsed.style || {}) },
          cover: {
            ...base.cover,
            ...(parsed.cover || {}),
            kickerStyle: {
              ...base.cover.kickerStyle,
              ...(parsed.cover?.kickerStyle || {}),
            },
            titleStyle: {
              ...base.cover.titleStyle,
              ...(parsed.cover?.titleStyle || {}),
            },
            subtitleStyle: {
              ...base.cover.subtitleStyle,
              ...(parsed.cover?.subtitleStyle || {}),
            },
          },
          outro: {
            ...createDefaultOutro(),
            ...(parsed.outro || {}),
            videoUrl: null,
            kickerStyle: {
              ...base.outro.kickerStyle,
              ...(parsed.outro?.kickerStyle || {}),
            },
            titleStyle: {
              ...base.outro.titleStyle,
              ...(parsed.outro?.titleStyle || {}),
            },
            subtitleStyle: {
              ...base.outro.subtitleStyle,
              ...(parsed.outro?.subtitleStyle || {}),
            },
          },
          cues: Array.isArray(parsed.cues) ? parsed.cues : [],
          clips: Array.isArray(parsed.clips) ? parsed.clips : [],
          mainAudio: {
            ...createDefaultMainAudio(),
            ...(parsed.mainAudio || {}),
            keyframes: Array.isArray(parsed.mainAudio?.keyframes)
              ? parsed.mainAudio.keyframes
              : [],
          },
          soundtrack: {
            ...createDefaultSoundtrack(),
            ...(parsed.soundtrack || {}),
            url: null,
            keyframes: Array.isArray(parsed.soundtrack?.keyframes)
              ? parsed.soundtrack.keyframes
              : [],
            waveform: Array.isArray(parsed.soundtrack?.waveform)
              ? parsed.soundtrack.waveform
              : [],
          },
          sfx: {
            ...createDefaultSfx(),
            ...(parsed.sfx || {}),
            url: null,
            keyframes: Array.isArray(parsed.sfx?.keyframes) ? parsed.sfx.keyframes : [],
            waveform: Array.isArray(parsed.sfx?.waveform) ? parsed.sfx.waveform : [],
          },
          waveform: Array.isArray(parsed.waveform) ? parsed.waveform : [],
        }));
        const needsMedia = parsed.media?.kind === "video" || parsed.media?.kind === "audio";
        notify(
          "success",
          needsMedia
            ? `Projeto "${file.name}" carregado. Reimporte o arquivo de mídia original para reproduzir o vídeo.`
            : `Projeto "${file.name}" carregado.`
        );
      } catch {
        notify("error", "Arquivo de projeto inválido ou corrompido.");
      }
    },
    [commitProject, notify]
  );

  // Single-click on timeline caption: select + scroll sidebar to that cue (without stealing keyboard focus)
  const handleSelectCueFromTimeline = useCallback((cueId: string | null) => {
    setSelectedCueId(cueId);
    if (cueId) {
      setFocusCueRequest({ id: cueId, nonce: Date.now(), focus: false });
    }
  }, []);

  // Double-click jump to sidebar cue editor (opens tab, scrolls & focuses textarea)
  const handleJumpToCueEditor = useCallback((cueId: string) => {
    setSelectedCueId(cueId);
    setSelectedClipId(null);
    setActiveTab("captions");
    setFocusCueRequest({ id: cueId, nonce: Date.now(), focus: true });
  }, []);

  // Keyboard shortcuts: Global Undo/Redo, plus Space, Delete/Backspace, C (cut), T (split), Left/Right
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      // Global Undo / Redo (works anywhere in the studio)
      if (mod && !e.altKey && key === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (mod && !e.altKey && key === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;

      // Copy / Paste caption cue (Ctrl+C / Ctrl+V)
      if (mod && !e.altKey && key === "c") {
        if (selectedCueId) {
          e.preventDefault();
          handleCopySelectedCue();
        }
        return;
      }
      if (mod && !e.altKey && key === "v") {
        if (copiedCue) {
          e.preventDefault();
          handlePasteCopiedCue();
        }
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => {
          if (!p && timelineTime >= totalDuration - 0.05) setTimelineTime(0);
          return !p;
        });
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedKeyframe || selectedOverlayId || selectedCueId || selectedClipId) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (key === "c" && !mod && !e.altKey) {
        e.preventDefault();
        handleSplitClipAtPlayhead();
      } else if (key === "t" && !mod && !e.altKey) {
        e.preventDefault();
        handleSplitCueAtPlayhead();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setTimelineTime((t) => clamp(t - 1, 0, totalDuration));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setTimelineTime((t) => clamp(t + 1, 0, totalDuration));
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    timelineTime,
    totalDuration,
    selectedKeyframe,
    selectedOverlayId,
    selectedCueId,
    selectedClipId,
    copiedCue,
    handleUndo,
    handleRedo,
    handleDeleteSelected,
    handleSplitClipAtPlayhead,
    handleSplitCueAtPlayhead,
    handleCopySelectedCue,
    handlePasteCopiedCue,
  ]);

  // ---------- MEDIA & SUBTITLE IMPORT ----------
  const handleUploadMediaFile = useCallback(
    async (file: File) => {
      const url = URL.createObjectURL(file);
      const isAudio = file.type.startsWith("audio/") || /\.(mp3|wav|m4a|ogg)$/i.test(file.name);
      setUploadedFile(file);
      setIsPlaying(false);
      setTimelineTime(0);

      const tempEl = document.createElement(isAudio ? "audio" : "video");
      tempEl.preload = "metadata";
      tempEl.src = url;
      const detectedDuration = await new Promise<number>((resolve) => {
        const timer = window.setTimeout(() => resolve(20), 6000);
        tempEl.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve(Number.isFinite(tempEl.duration) ? tempEl.duration : 20);
        };
        tempEl.onerror = () => {
          window.clearTimeout(timer);
          resolve(20);
        };
        try {
          tempEl.load();
        } catch {
          // ignore
        }
      });

      const { waveform, duration: wavDur } = await extractWaveformAndDuration(file, 800);
      const finalDur = Math.max(1, Number((wavDur || detectedDuration || 20).toFixed(2)));

      commitProject((prev) => ({
        ...prev,
        title: file.name.replace(/\.[^.]+$/, ""),
        media: {
          name: file.name,
          url,
          kind: isAudio ? "audio" : "video",
          mimeType: file.type || (isAudio ? "audio/mpeg" : "video/mp4"),
          duration: finalDur,
          sizeBytes: file.size,
        },
        clips: [
          {
            id: `clip-${Date.now()}`,
            sourceStart: 0,
            sourceEnd: finalDur,
            label: file.name.replace(/\.[^.]+$/, ""),
            deleted: false,
            transitionIn: "none",
            transitionDuration: 0.45,
          },
        ],
        waveform: waveform.length > 0 ? waveform : prev.waveform,
      }));

      setActiveTab("captions");
      notify(
        "success",
        `Mídia "${file.name}" carregada. Clique em Transcrever para gerar legendas com IA.`
      );

      // Non-blocking auto-analysis of inserted video frames to pick best cover & matching text
      if (!isAudio && coverEnabledRef.current) {
        window.setTimeout(() => {
          void autoAnalyzeCoverRef.current?.({
            cues: [],
            mediaUrl: url,
            mediaKind: "video",
            title: file.name.replace(/\.[^.]+$/, ""),
            silent: true,
          });
        }, 250);
      }
    },
    [commitProject, notify]
  );

  const handleUploadSubtitleFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const { cues, project: importedProj } = autoParseSubtitles(
          file.name,
          text,
          project.media.duration
        );
        if (importedProj && file.name.endsWith(".json")) {
          commitProject((prev) => ({
            ...prev,
            title: importedProj.title || prev.title,
            aspectRatio: importedProj.aspectRatio || prev.aspectRatio,
            style: { ...prev.style, ...(importedProj.style || {}) },
            cover: {
              ...prev.cover,
              ...(importedProj.cover || {}),
              kickerStyle: {
                ...prev.cover.kickerStyle,
                ...(importedProj.cover?.kickerStyle || {}),
              },
              titleStyle: {
                ...prev.cover.titleStyle,
                ...(importedProj.cover?.titleStyle || {}),
              },
              subtitleStyle: {
                ...prev.cover.subtitleStyle,
                ...(importedProj.cover?.subtitleStyle || {}),
              },
            },
            cues: cues.length > 0 ? cues : prev.cues,
          }));
          notify("success", `Projeto "${file.name}" restaurado.`);
          return;
        }
        if (cues.length === 0) {
          notify("error", "Nenhuma legenda válida encontrada neste arquivo.");
          return;
        }
        commitProject((prev) => ({ ...prev, cues }));
        setActiveTab("captions");
        notify("success", `${cues.length} legendas importadas de "${file.name}".`);
      } catch {
        notify("error", "Não foi possível ler o arquivo de legendas.");
      }
    },
    [project.media.duration, commitProject, notify]
  );

  const handleUploadCoverImage = useCallback(
    (file: File) => {
      const url = URL.createObjectURL(file);
      commitProject((prev) => ({
        ...prev,
        cover: { ...prev.cover, enabled: true, bgMode: "image", imageUrl: url },
      }));
      setTimelineTime(0);
      notify("success", "Imagem de capa atualizada.");
    },
    [commitProject, notify]
  );

  const handleCaptureCoverFromVideo = useCallback(async () => {
    setIsCapturingCover(true);
    try {
      const dataUrl = await previewRef.current?.captureFrame();
      if (!dataUrl) {
        notify("error", "Não foi possível capturar o quadro do vídeo.");
        return;
      }
      commitProject((prev) => ({
        ...prev,
        cover: { ...prev.cover, enabled: true, bgMode: "image", imageUrl: dataUrl },
      }));
      setIsPlaying(false);
      setTimelineTime(0);
      notify("success", "Capa gerada a partir do quadro do vídeo!");
    } finally {
      setIsCapturingCover(false);
    }
  }, [commitProject, notify]);

  const handleAnalyzeCoverWithAi = useCallback(
    async (opts?: {
      cues?: CaptionCue[];
      mediaUrl?: string | null;
      mediaKind?: ProjectState["media"]["kind"];
      title?: string;
      silent?: boolean;
    }) => {
      const targetCues = opts?.cues ?? project.cues;
      const targetUrl = opts?.mediaUrl !== undefined ? opts.mediaUrl : project.media.url;
      const targetKind = opts?.mediaKind ?? project.media.kind;
      const targetTitle = opts?.title ?? project.title;
      const silent = Boolean(opts?.silent);

      setIsAnalyzingCover(true);
      try {
        let sampledFrames: Awaited<ReturnType<typeof sampleVideoFrames>> = [];
        let fallbackFrames: Array<{ data: string; mimeType: string; timeSec: number }> = [];

        if (targetKind === "video" && targetUrl) {
          sampledFrames = await sampleVideoFrames(targetUrl, 5);
        } else {
          const thumb = await imageUrlToThumbBase64(project.cover.imageUrl || DEMO_SPEAKER_IMAGE);
          if (thumb) {
            fallbackFrames = [
              { data: thumb.thumbBase64, mimeType: thumb.mimeType, timeSec: 0 },
            ];
          }
        }

        const framesPayload =
          sampledFrames.length > 0
            ? sampledFrames.map((f) => ({
                data: f.thumbBase64,
                mimeType: f.mimeType,
                timeSec: f.timeSec,
              }))
            : fallbackFrames;

        const transcript = targetCues
          .map((c) => c.text.trim())
          .filter(Boolean)
          .join(" ");

        const data = await postJson<{
          bestFrameIndex?: number;
          kicker?: string;
          title?: string;
          subtitle?: string;
          accentColor?: string;
          textColor?: string;
          backdropColor?: string;
          scrimOpacity?: number;
          reason?: string;
        }>(
          "/api/ai/analyze-cover",
          {
            frames: framesPayload,
            transcript,
            title: targetTitle,
            aspectRatio: project.aspectRatio,
          },
          "Não foi possível analisar a capa com IA."
        );

        const chosenFrame =
          sampledFrames.length > 0
            ? sampledFrames[clamp(Number(data.bestFrameIndex) || 0, 0, sampledFrames.length - 1)]
            : null;

        commitProject((prev) => ({
          ...prev,
          cover: {
            ...prev.cover,
            enabled: true,
            bgMode: chosenFrame || prev.cover.imageUrl ? "image" : prev.cover.bgMode,
            imageUrl: chosenFrame ? chosenFrame.highResDataUrl : prev.cover.imageUrl,
            kicker: data.kicker || prev.cover.kicker,
            title: data.title || prev.cover.title,
            subtitle: data.subtitle ?? prev.cover.subtitle,
            accentColor: data.accentColor || prev.cover.accentColor,
            textColor: data.textColor || prev.cover.textColor,
            backdropColor: data.backdropColor || prev.cover.backdropColor,
            scrimOpacity:
              typeof data.scrimOpacity === "number" ? data.scrimOpacity : prev.cover.scrimOpacity,
            kickerStyle: {
              ...prev.cover.kickerStyle,
              color: data.accentColor || prev.cover.kickerStyle.color,
            },
            titleStyle: {
              ...prev.cover.titleStyle,
              color: data.textColor || prev.cover.titleStyle.color,
            },
          },
        }));

        if (data.reason) {
          setAiCoverReason(String(data.reason));
        }

        if (!silent) {
          notify(
            "success",
            chosenFrame
              ? "Capa e texto ajustados automaticamente pela IA com base no vídeo!"
              : "Texto da capa ajustado automaticamente pela IA!"
          );
        } else {
          notify("info", "Capa ajustada automaticamente conforme o contexto do vídeo.");
        }
      } catch (err) {
        if (!silent) {
          notify(
            "error",
            err instanceof Error ? err.message : "Erro ao ajustar capa automaticamente."
          );
        }
      } finally {
        setIsAnalyzingCover(false);
      }
    },
    [
      project.cues,
      project.media.url,
      project.media.kind,
      project.title,
      project.aspectRatio,
      project.cover.imageUrl,
      commitProject,
      notify,
    ]
  );

  autoAnalyzeCoverRef.current = handleAnalyzeCoverWithAi;

  // ---------- AI TRANSCRIPTION & ENHANCEMENT ----------
  const handleRunTranscription = useCallback(
    async (language: string, maxWords: number) => {
      if (!uploadedFile) {
        quickMediaInputRef.current?.click();
        notify("info", "Selecione um arquivo de vídeo ou áudio para transcrever com IA.");
        return;
      }

      setIsPlaying(false);
      setIsTranscribing(true);
      try {
        const { base64, mimeType, duration } = await fileToCompactWavBase64(uploadedFile, 240);
        const data = await postJson<{ cues?: CaptionCue[] }>(
          "/api/transcribe",
          {
            audioBase64: base64,
            mimeType,
            language,
            maxWordsPerCue: maxWords,
            durationSec: duration,
          },
          "Erro ao transcrever com a IA."
        );
        const cues = Array.isArray(data.cues) ? data.cues : [];
        if (cues.length === 0) {
          throw new Error("A IA não retornou legendas para este áudio.");
        }

        commitProject((prev) => ({
          ...prev,
          cues,
        }));

        // Gently wake video element & jump right to start of content if currently stuck past end
        window.setTimeout(() => {
          previewRef.current?.wakeMedia();
        }, 120);

        notify("success", `${cues.length} legendas geradas automaticamente com IA.`);

        // Non-blocking auto-update of cover image & text based on video frames + new transcript
        if (project.cover.enabled) {
          void handleAnalyzeCoverWithAi({
            cues,
            mediaUrl: project.media.url,
            mediaKind: project.media.kind,
            title: project.title,
            silent: true,
          });
        }
      } catch (err) {
        notify(
          "error",
          err instanceof Error ? err.message : "Falha na transcrição automática."
        );
      } finally {
        setIsTranscribing(false);
      }
    },
    [
      uploadedFile,
      commitProject,
      notify,
      project.cover.enabled,
      project.media.url,
      project.media.kind,
      project.title,
      handleAnalyzeCoverWithAi,
    ]
  );

  const handleRunAiEnhance = useCallback(
    async (
      action: "proofread" | "shorten" | "translate" | "cover_suggestions",
      targetLanguage?: string
    ) => {
      setIsEnhancing(true);
      try {
        const data = await postJson<{
          suggestions?: Array<{ kicker: string; title: string; subtitle: string }>;
          cues?: Array<{ id: string; text: string }>;
        }>(
          "/api/ai/enhance",
          {
            action,
            cues: project.cues.map((c) => ({ id: c.id, text: c.text })),
            targetLanguage,
          },
          "Erro ao processar com IA."
        );

        if (action === "cover_suggestions") {
          setAiSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
          notify("success", "Sugestões de capa geradas com IA.");
          return;
        }

        const updatedMap = new Map<string, string>();
        (data.cues || []).forEach((item: { id: string; text: string }) => {
          updatedMap.set(item.id, item.text);
        });

        commitProject((prev) => ({
          ...prev,
          cues: prev.cues.map((cue) => {
            const newText = updatedMap.get(cue.id);
            if (!newText) return cue;
            return {
              ...cue,
              text: newText,
              words: buildWordsForCue(newText, cue.start, cue.end),
            };
          }),
        }));

        notify(
          "success",
          action === "translate"
            ? `Legendas traduzidas para ${targetLanguage}.`
            : action === "shorten"
            ? "Legendas encurtadas para leitura dinâmica."
            : "Legendas revisadas pela IA."
        );
      } catch (err) {
        notify("error", err instanceof Error ? err.message : "Erro ao aplicar ajuste com IA.");
      } finally {
        setIsEnhancing(false);
      }
    },
    [project.cues, commitProject, notify]
  );

  // ---------- CUE / CLIP MUTATIONS ----------
  const handleUpdateCueText = (id: string, text: string) => {
    commitProject(
      (prev) => ({
        ...prev,
        cues: prev.cues.map((c) =>
          c.id === id ? { ...c, text, words: buildWordsForCue(text, c.start, c.end) } : c
        ),
      }),
      "grouped",
      `cue-text-${id}`
    );
  };

  const handleUpdateCueTiming = (id: string, start: number, end: number) => {
    commitProject(
      (prev) => ({
        ...prev,
        cues: prev.cues
          .map((c) => {
            if (c.id !== id) return c;
            const s = clamp(start, 0, Math.max(0, prev.media.duration - 0.3));
            const e = clamp(end, s + 0.3, prev.media.duration);
            const safeS = Number(s.toFixed(2));
            const safeE = Number(e.toFixed(2));
            return {
              ...c,
              start: safeS,
              end: safeE,
              words: remapWordsToCueTiming(c.words, c.text, c.start, c.end, safeS, safeE),
            };
          })
          .sort((a, b) => a.start - b.start),
      }),
      "grouped",
      `cue-time-${id}`
    );
  };

  const handleMoveCueJoint = (leftId: string, rightId: string, boundaryTime: number) => {
    commitProject(
      (prev) => {
        const left = prev.cues.find((c) => c.id === leftId);
        const right = prev.cues.find((c) => c.id === rightId);
        if (!left || !right) return prev;
        const safeBoundary = Number(
          clamp(boundaryTime, left.start + 0.3, right.end - 0.3).toFixed(2)
        );
        return {
          ...prev,
          cues: prev.cues
            .map((c) => {
              if (c.id === leftId) {
                return {
                  ...c,
                  end: safeBoundary,
                  words: remapWordsToCueTiming(
                    c.words,
                    c.text,
                    c.start,
                    c.end,
                    c.start,
                    safeBoundary
                  ),
                };
              }
              if (c.id === rightId) {
                return {
                  ...c,
                  start: safeBoundary,
                  words: remapWordsToCueTiming(
                    c.words,
                    c.text,
                    c.start,
                    c.end,
                    safeBoundary,
                    c.end
                  ),
                };
              }
              return c;
            })
            .sort((a, b) => a.start - b.start),
        };
      },
      "grouped",
      `cue-joint-${leftId}-${rightId}`
    );
  };

  const handleUpdateWordTiming = (
    cueId: string,
    wordIndex: number,
    newStart: number,
    newEnd?: number
  ) => {
    commitProject(
      (prev) => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId) return c;
          const baseWords =
            c.words && c.words.length > 0
              ? c.words.map((w) => ({ ...w }))
              : buildWordsForCue(c.text, c.start, c.end);
          if (wordIndex < 0 || wordIndex >= baseWords.length) return c;

          const minWordDur = 0.06;
          const prevWord = wordIndex > 0 ? baseWords[wordIndex - 1] : null;
          const nextWord = wordIndex < baseWords.length - 1 ? baseWords[wordIndex + 1] : null;

          const minStart = prevWord ? prevWord.start + minWordDur : c.start;
          const maxStart = baseWords[wordIndex].end - minWordDur;
          const clampedStart = Number(
            clamp(newStart, minStart, Math.max(minStart, maxStart)).toFixed(3)
          );

          baseWords[wordIndex].start = clampedStart;
          if (prevWord) {
            prevWord.end = clampedStart;
          }

          if (typeof newEnd === "number") {
            const minEnd = clampedStart + minWordDur;
            const maxEnd = nextWord ? nextWord.end - minWordDur : c.end;
            const clampedEnd = Number(
              clamp(newEnd, minEnd, Math.max(minEnd, maxEnd)).toFixed(3)
            );
            baseWords[wordIndex].end = clampedEnd;
            if (nextWord) {
              nextWord.start = clampedEnd;
            }
          }

          return { ...c, words: baseWords };
        }),
      }),
      "grouped",
      `word-time-${cueId}-${wordIndex}`
    );
  };

  const handleResetCueWords = (cueId: string) => {
    commitProject((prev) => ({
      ...prev,
      cues: prev.cues.map((c) =>
        c.id === cueId ? { ...c, words: buildWordsForCue(c.text, c.start, c.end) } : c
      ),
    }));
  };

  const handleAddCue = () => {
    const start = Number(
      clamp(currentSourceTime, 0, Math.max(0, project.media.duration - 1.5)).toFixed(2)
    );
    const end = Number(Math.min(project.media.duration, start + 2.5).toFixed(2));
    const id = `cue-${Date.now()}`;
    const text = "Nova legenda";
    commitProject((prev) => ({
      ...prev,
      cues: [
        ...prev.cues,
        { id, start, end, text, words: buildWordsForCue(text, start, end) },
      ].sort((a, b) => a.start - b.start),
    }));
    setSelectedCueId(id);
    setActiveTab("captions");
    setFocusCueRequest({ id, nonce: Date.now() });
  };

  const handleMergeCueWithNext = (id: string) => {
    commitProject((prev) => {
      const idx = prev.cues.findIndex((c) => c.id === id);
      if (idx === -1 || idx >= prev.cues.length - 1) return prev;
      const curr = prev.cues[idx];
      const next = prev.cues[idx + 1];
      const mergedText = `${curr.text.trim()} ${next.text.trim()}`;
      const merged: CaptionCue = {
        ...curr,
        end: next.end,
        text: mergedText,
        words: buildWordsForCue(mergedText, curr.start, next.end),
      };
      const copy = [...prev.cues];
      copy.splice(idx, 2, merged);
      return { ...prev, cues: copy };
    });
  };

  const handleRestoreDeletedClips = () => {
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => ({ ...c, deleted: false })),
    }));
    notify("success", "Todos os trechos foram restaurados.");
  };

  const handleUpdateClipTransition = (
    clipId: string,
    transition: TransitionType,
    duration?: number
  ) => {
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) =>
        c.id === clipId
          ? {
              ...c,
              transitionIn: transition,
              transitionDuration: duration ?? c.transitionDuration,
            }
          : c
      ),
    }));
  };

  const handleApplyTransitionAll = (transition: TransitionType, duration: number) => {
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c, idx) =>
        idx === 0 ? c : { ...c, transitionIn: transition, transitionDuration: duration }
      ),
    }));
    notify("success", "Transição aplicada a todos os cortes.");
  };

  const handleApplyPreset = (presetId: string) => {
    const found = CAPTION_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(presetId);
    commitProject((prev) => ({
      ...prev,
      style: {
        ...prev.style,
        ...found.style,
        preset: found.animation,
      },
    }));
  };

  const handleUpdateStyle = (patch: Partial<CaptionStyle>) => {
    commitProject(
      (prev) => ({
        ...prev,
        style: { ...prev.style, ...patch },
      }),
      "grouped",
      "style"
    );
  };

  const handleUpdateCover = (patch: Partial<CoverConfig>) => {
    commitProject(
      (prev) => ({
        ...prev,
        cover: { ...prev.cover, ...patch },
      }),
      "grouped",
      "cover"
    );
  };

  const handleSeekToSourceTime = (srcT: number) => {
    const seg = segments.find((s) => srcT >= s.clip.sourceStart && srcT <= s.clip.sourceEnd);
    if (seg) {
      setTimelineTime(seg.timelineStart + (srcT - seg.clip.sourceStart));
    } else {
      setTimelineTime(coverDuration + srcT);
    }
  };

  const handleQuickExportCoverPng = async () => {
    try {
      const blob = await exportCoverPng(project.cover, project.aspectRatio);
      downloadBlob("capstudio-capa.png", blob);
      notify("success", "Capa PNG baixada em alta resolução.");
    } catch {
      notify("error", "Falha ao exportar imagem de capa.");
    }
  };

  const handleUpdateOutro = (patch: Partial<OutroConfig>) => {
    commitProject(
      (prev) => ({
        ...prev,
        outro: { ...prev.outro, ...patch },
      }),
      "grouped",
      "outro"
    );
  };

  const handleUploadOutroVideo = useCallback(
    async (file: File) => {
      const url = URL.createObjectURL(file);
      const temp = document.createElement("video");
      temp.preload = "metadata";
      temp.src = url;
      const detectedDur = await new Promise<number>((resolve) => {
        const timer = window.setTimeout(() => resolve(5), 5000);
        temp.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve(Number.isFinite(temp.duration) && temp.duration > 0 ? temp.duration : 5);
        };
        temp.onerror = () => {
          window.clearTimeout(timer);
          resolve(5);
        };
        try {
          temp.load();
        } catch {
          // ignore
        }
      });
      const finalDur = Number(clamp(detectedDur, 1, 60).toFixed(2));
      commitProject((prev) => ({
        ...prev,
        outro: {
          ...prev.outro,
          enabled: true,
          mode: "video",
          videoUrl: url,
          videoName: file.name,
          duration: finalDur,
        },
      }));
      setActiveTab("outro");
      setTimelineTime(outroStart);
      notify("success", `Vídeo de CTA "${file.name}" adicionado ao final!`);
    },
    [commitProject, notify, outroStart]
  );

  const handleUploadOutroImage = useCallback(
    (file: File) => {
      const url = URL.createObjectURL(file);
      commitProject((prev) => ({
        ...prev,
        outro: {
          ...prev.outro,
          enabled: true,
          mode: "image",
          bgMode: "image",
          imageUrl: url,
        },
      }));
      setActiveTab("outro");
      setTimelineTime(outroStart);
      notify("success", "Imagem de finalização CTA atualizada.");
    },
    [commitProject, notify, outroStart]
  );

  const handleChooseOutroMode = (mode: OutroMode) => {
    commitProject((prev) => ({
      ...prev,
      outro: {
        ...prev.outro,
        enabled: true,
        mode,
        ...(mode === "image" ? { bgMode: "image" } : {}),
        ...(mode === "text" && prev.outro.bgMode === "image" ? { bgMode: "gradient" } : {}),
      },
    }));
    setActiveTab("outro");
    setTimelineTime(outroStart);
    if (mode === "video" && !project.outro.videoUrl) {
      outroVideoInputRef.current?.click();
    } else if (mode === "image" && !project.outro.imageUrl) {
      outroImageInputRef.current?.click();
    }
  };

  const handleRemoveOutro = () => {
    commitProject((prev) => ({
      ...prev,
      outro: { ...prev.outro, enabled: false },
    }));
    if (activeTab === "outro") setActiveTab("captions");
    if (timelineTime >= outroStart) {
      setTimelineTime(Math.max(0, outroStart - 0.1));
    }
    notify("success", "Finalização CTA removida. Use Ctrl+Z para desfazer.");
  };

  const handleQuickExportOutroPng = async () => {
    try {
      const blob = await exportOutroPng(project.outro, project.aspectRatio);
      downloadBlob("capstudio-cta.png", blob);
      notify("success", "CTA PNG baixado em alta resolução.");
    } catch {
      notify("error", "Falha ao exportar imagem do CTA.");
    }
  };

  // ---------- SOUNDTRACK, SFX & MAIN AUDIO VOLUME ENVELOPES ----------
  const handleUploadSoundtrackFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    const prevUrl = projectRef.current.soundtrack?.url;
    if (prevUrl && prevUrl.startsWith("blob:")) {
      URL.revokeObjectURL(prevUrl);
    }

    const { waveform, duration } = await extractWaveformAndDuration(file, 600);
    const safeDur = duration && Number.isFinite(duration) ? Number(duration.toFixed(2)) : totalDuration;

    commitProject((prev) => ({
      ...prev,
      soundtrack: {
        ...createDefaultSoundtrack(),
        ...(prev.soundtrack || {}),
        name: file.name,
        url,
        mimeType: file.type || "audio/mpeg",
        duration: safeDur,
        muted: false,
        waveform,
        keyframes: [],
      },
    }));
    notify("success", `Trilha "${file.name}" adicionada. Arraste a linha ou clique duplo para ajustar volume.`);
  };

  const handleClearSoundtrack = useCallback(() => {
    const prevUrl = projectRef.current.soundtrack?.url;
    if (prevUrl && prevUrl.startsWith("blob:")) {
      URL.revokeObjectURL(prevUrl);
    }
    commitProject((prev) => ({
      ...prev,
      soundtrack: createDefaultSoundtrack(),
    }));
    notify("info", "Trilha sonora removida.");
  }, [commitProject, notify]);

  const handleUploadSfxFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    const prevUrl = projectRef.current.sfx?.url;
    if (prevUrl && prevUrl.startsWith("blob:")) {
      URL.revokeObjectURL(prevUrl);
    }

    const { waveform, duration } = await extractWaveformAndDuration(file, 600);
    const safeDur = duration && Number.isFinite(duration) ? Number(duration.toFixed(2)) : totalDuration;

    commitProject((prev) => ({
      ...prev,
      sfx: {
        ...createDefaultSfx(),
        ...(prev.sfx || {}),
        name: file.name,
        url,
        mimeType: file.type || "audio/mpeg",
        duration: safeDur,
        muted: false,
        waveform,
        keyframes: [],
      },
    }));
    notify("success", `Efeito "${file.name}" adicionado. Arraste a linha ou clique duplo para ajustar volume.`);
  };

  const handleClearSfx = useCallback(() => {
    const prevUrl = projectRef.current.sfx?.url;
    if (prevUrl && prevUrl.startsWith("blob:")) {
      URL.revokeObjectURL(prevUrl);
    }
    commitProject((prev) => ({
      ...prev,
      sfx: createDefaultSfx(),
    }));
    notify("info", "Faixa de efeitos removida.");
  }, [commitProject, notify]);

  const updateTrackEnvelope = useCallback(
    (
      track: AudioTrackKind,
      updater: (env: { volume: number; muted: boolean; keyframes: VolumeKeyframe[] }) => {
        volume: number;
        muted: boolean;
        keyframes: VolumeKeyframe[];
      },
      recordHistory: boolean | "grouped" = true,
      groupKey = "audio-env"
    ) => {
      commitProject(
        (prev) => {
          if (track === "main") {
            const current = prev.mainAudio || createDefaultMainAudio();
            return { ...prev, mainAudio: updater(current) };
          }
          if (track === "soundtrack") {
            const current = prev.soundtrack || createDefaultSoundtrack();
            return { ...prev, soundtrack: { ...current, ...updater(current) } };
          }
          const current = prev.sfx || createDefaultSfx();
          return { ...prev, sfx: { ...current, ...updater(current) } };
        },
        recordHistory,
        groupKey
      );
    },
    [commitProject]
  );

  const handleToggleAudioMute = useCallback(
    (track: AudioTrackKind) => {
      updateTrackEnvelope(track, (env) => ({ ...env, muted: !env.muted }), true);
    },
    [updateTrackEnvelope]
  );

  const handleSetAudioBaseVolume = useCallback(
    (track: AudioTrackKind, volume: number) => {
      const safeVol = clamp(Number(volume.toFixed(2)), 0, 1);
      updateTrackEnvelope(
        track,
        (env) => ({ ...env, volume: safeVol }),
        "grouped",
        `${track}-vol`
      );
    },
    [updateTrackEnvelope]
  );

  const handleAppendVideoFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const proj = projectRef.current;
      let rest = files;

      if (!proj.media.url || proj.clips.length === 0) {
        await handleUploadMediaFile(files[0]);
        rest = files.slice(1);
        if (rest.length === 0) return;
      }

      const appendedClips: ProjectState["clips"] = [];
      for (const file of rest) {
        const url = URL.createObjectURL(file);
        const tempEl = document.createElement("video");
        tempEl.preload = "metadata";
        tempEl.src = url;
        const detectedDuration = await new Promise<number>((resolve) => {
          const timer = window.setTimeout(() => resolve(10), 6000);
          tempEl.onloadedmetadata = () => {
            window.clearTimeout(timer);
            resolve(Number.isFinite(tempEl.duration) && tempEl.duration > 0 ? tempEl.duration : 10);
          };
          tempEl.onerror = () => {
            window.clearTimeout(timer);
            resolve(10);
          };
          try {
            tempEl.load();
          } catch {
            // ignore
          }
        });
        const { waveform, duration: wavDur } = await extractWaveformAndDuration(file, 600);
        const finalDur = Math.max(0.5, Number((wavDur || detectedDuration || 10).toFixed(2)));
        appendedClips.push({
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourceStart: 0,
          sourceEnd: finalDur,
          label: file.name.replace(/\.[^.]+$/, ""),
          deleted: false,
          transitionIn: "none",
          transitionDuration: 0.45,
          mediaUrl: url,
          mediaKind: "video",
          mediaDuration: finalDur,
          waveform,
        });
      }

      if (appendedClips.length > 0) {
        commitProject((prev) => ({
          ...prev,
          clips: [...prev.clips, ...appendedClips],
        }));
        notify(
          "success",
          appendedClips.length === 1
            ? `Vídeo "${appendedClips[0].label}" adicionado à timeline.`
            : `${appendedClips.length} vídeos adicionados à timeline.`
        );
      }
    },
    [handleUploadMediaFile, commitProject, notify]
  );

  const handleAddAudioKeyframe = useCallback(
    (track: AudioTrackKind, time: number, volume: number): string => {
      const safeTime = Number(clamp(time, 0, Math.max(0.1, totalDuration)).toFixed(2));
      const safeVol = Number(clamp(volume, 0, 1).toFixed(2));
      const env =
        track === "main"
          ? projectRef.current.mainAudio
          : track === "soundtrack"
          ? projectRef.current.soundtrack
          : projectRef.current.sfx;
      const nearby = (env?.keyframes || []).find((kf) => Math.abs(kf.time - safeTime) < 0.06);
      if (nearby) {
        updateTrackEnvelope(
          track,
          (cur) => ({
            ...cur,
            keyframes: (cur.keyframes || [])
              .map((kf) => (kf.id === nearby.id ? { ...kf, volume: safeVol } : kf))
              .sort((a, b) => a.time - b.time),
          }),
          true
        );
        return nearby.id;
      }

      const id = `kf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      updateTrackEnvelope(
        track,
        (cur) => ({
          ...cur,
          keyframes: [...(cur.keyframes || []), { id, time: safeTime, volume: safeVol }].sort(
            (a, b) => a.time - b.time
          ),
        }),
        true
      );
      return id;
    },
    [updateTrackEnvelope, totalDuration]
  );

  const handleUpdateAudioKeyframe = useCallback(
    (track: AudioTrackKind, id: string, time: number, volume: number) => {
      const safeTime = Number(clamp(time, 0, Math.max(0.1, totalDuration)).toFixed(2));
      const safeVol = Number(clamp(volume, 0, 1).toFixed(2));
      updateTrackEnvelope(
        track,
        (env) => ({
          ...env,
          keyframes: (env.keyframes || [])
            .map((kf) => (kf.id === id ? { ...kf, time: safeTime, volume: safeVol } : kf))
            .sort((a, b) => a.time - b.time),
        }),
        "grouped",
        `${track}-kf-${id}`
      );
    },
    [updateTrackEnvelope, totalDuration]
  );

  const handleUpdateAudioKeyframes = useCallback(
    (track: AudioTrackKind, keyframes: VolumeKeyframe[]) => {
      updateTrackEnvelope(
        track,
        (env) => ({
          ...env,
          keyframes: [...keyframes].sort((a, b) => a.time - b.time),
        }),
        "grouped",
        `${track}-line`
      );
    },
    [updateTrackEnvelope]
  );

  const handleDeleteAudioKeyframe = useCallback(
    (track: AudioTrackKind, id: string) => {
      updateTrackEnvelope(
        track,
        (env) => ({
          ...env,
          keyframes: (env.keyframes || []).filter((kf) => kf.id !== id),
        }),
        true
      );
    },
    [updateTrackEnvelope]
  );

  const handleAddOverlay = useCallback(
    (input: OverlayDraftInput) => {
      const id = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const safeDur = Math.max(0.5, totalDuration);
      const start = Number(clamp(timelineTime, 0, Math.max(0, safeDur - 0.5)).toFixed(2));
      const end = Number(clamp(start + 3, start + 0.5, safeDur).toFixed(2));
      const newOv: OverlayItem = {
        id,
        name: input.name || "Sobreposição",
        url: input.url,
        source: input.source,
        kind: input.kind,
        start,
        end,
        x: 50,
        y: 40,
        scale: 0.3,
        rotation: 0,
        opacity: 1,
        aspectRatio: input.aspectRatio || 1,
      };
      commitProject((prev) => ({
        ...prev,
        overlays: [...(prev.overlays || []), newOv],
      }));
      setSelectedOverlayId(id);
      setSelectedCueId(null);
      setSelectedClipId(null);
      setSelectedKeyframe(null);
      notify("success", `"${newOv.name}" adicionado! Arraste no vídeo para posicionar, escalar ou girar.`);
    },
    [timelineTime, totalDuration, commitProject, notify]
  );

  const handleUpdateOverlay = useCallback(
    (id: string, patch: Partial<OverlayItem>) => {
      commitProject(
        (prev) => ({
          ...prev,
          overlays: (prev.overlays || []).map((ov) => (ov.id === id ? { ...ov, ...patch } : ov)),
        }),
        "grouped",
        `ov-${id}`
      );
    },
    [commitProject]
  );

  const handleUpdateOverlayTiming = useCallback(
    (id: string, newStart: number, newEnd: number) => {
      commitProject(
        (prev) => ({
          ...prev,
          overlays: (prev.overlays || []).map((ov) =>
            ov.id === id ? { ...ov, start: newStart, end: newEnd } : ov
          ),
        }),
        "grouped",
        `ov-time-${id}`
      );
    },
    [commitProject]
  );

  const handleDeleteOverlay = useCallback(
    (id: string) => {
      commitProject((prev) => ({
        ...prev,
        overlays: (prev.overlays || []).filter((ov) => ov.id !== id),
      }));
      setSelectedOverlayId((prev) => (prev === id ? null : prev));
      notify("success", "Sobreposição removida.");
    },
    [commitProject, notify]
  );

  const handleClearOverlays = useCallback(() => {
    if ((project.overlays?.length ?? 0) === 0) return;
    commitProject((prev) => ({ ...prev, overlays: [] }));
    setSelectedOverlayId(null);
    notify("success", "Sobreposições removidas. Use Ctrl+Z para desfazer.");
  }, [project.overlays, commitProject, notify]);

  return (
    <div className="min-h-dvh lg:h-screen w-full lg:w-screen flex flex-col bg-[#0D0E11] text-zinc-100 overflow-x-hidden lg:overflow-hidden">
      <input
        ref={outroVideoInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) await handleUploadOutroVideo(f);
          e.target.value = "";
        }}
      />
      <input
        ref={outroImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadOutroImage(f);
          e.target.value = "";
        }}
      />
      <input
        ref={quickMediaInputRef}
        type="file"
        accept="video/*,audio/*,.mp4,.webm,.mov,.mkv,.mp3,.wav,.m4a,.ogg"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            await handleUploadMediaFile(f);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={appendVideoInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv"
        multiple
        className="hidden"
        onChange={async (e) => {
          const list = e.target.files ? Array.from(e.target.files) : [];
          if (list.length > 0) {
            await handleAppendVideoFiles(list);
          }
          e.target.value = "";
        }}
      />

      <input
        ref={projectFileInputRef}
        type="file"
        accept=".json,.capstudio.json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            await handleLoadProjectLocal(f);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={soundtrackInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            await handleUploadSoundtrackFile(f);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={sfxInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            await handleUploadSfxFile(f);
          }
          e.target.value = "";
        }}
      />

      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 lg:static z-40 h-14 shrink-0 px-3 sm:px-5 border-b border-white/[0.08] bg-[#111317] flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <span
            className="preserve-dark w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center shadow-sm shrink-0"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              className="w-3.5 h-3.5 sm:w-4 sm:h-4"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d="M9.2 6.8L16.4 10.7L9.2 14.6V6.8Z" fill="#09090B" />
              <rect x="5" y="16.8" width="9.5" height="2.2" rx="1.1" fill="#09090B" />
              <rect x="16" y="16.8" width="3" height="2.2" rx="1.1" fill="#09090B" />
            </svg>
          </span>
          <span className="text-sm sm:text-base font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
            CapStudio
          </span>

          <div className="w-px h-5 bg-white/[0.12] mx-0.5 hidden sm:block shrink-0" />

          <input
            type="text"
            value={project.title}
            onChange={(e) =>
              commitProject(
                (prev) => ({ ...prev, title: e.target.value }),
                "grouped",
                "project-title"
              )
            }
            placeholder="Nome do Projeto"
            aria-label="Nome do Projeto"
            className="w-28 sm:w-44 md:w-52 px-2.5 py-1.5 rounded-lg bg-[#0D0E11] border border-white/[0.1] hover:border-white/[0.2] focus:border-amber-400/70 text-xs font-medium text-zinc-100 placeholder:text-zinc-400/55 focus:outline-none transition-colors truncate"
          />

          <button
            onClick={() => projectFileInputRef.current?.click()}
            className="p-2 sm:px-2.5 sm:py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            title="Abrir projeto salvo localmente (.capstudio.json)"
            aria-label="Abrir projeto"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Abrir</span>
          </button>
          <button
            onClick={handleSaveProjectLocal}
            className="p-2 sm:px-2.5 sm:py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            title="Salvar projeto localmente (.capstudio.json)"
            aria-label="Salvar projeto"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Salvar</span>
          </button>
        </div>

        <nav className="hidden xl:flex items-center gap-5 text-sm font-medium text-zinc-400">
          <button
            onClick={() => setActiveTab("captions")}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              activeTab === "captions" ? "text-zinc-100" : "hover:text-zinc-200"
            }`}
          >
            Legendas
          </button>
          <button
            onClick={() => setActiveTab("style")}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              activeTab === "style" ? "text-zinc-100" : "hover:text-zinc-200"
            }`}
          >
            Estilo
          </button>
          <button
            onClick={() => setActiveTab("cover")}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              activeTab === "cover" ? "text-zinc-100" : "hover:text-zinc-200"
            }`}
          >
            Capa
          </button>
          <button
            onClick={() => setActiveTab("media")}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              activeTab === "media" ? "text-zinc-100" : "hover:text-zinc-200"
            }`}
          >
            Importar
          </button>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={() => setExportOpen(true)}
            className="px-2.5 sm:px-4 py-2 rounded-lg bg-zinc-100 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Exportar</span>
          </button>

          {/* Layout Color Theme Swatches (right after Exportar) */}
          <div
            className="flex items-center gap-1.5 pl-1.5 sm:pl-2 ml-0.5 sm:ml-1 border-l border-white/[0.12] shrink-0"
            role="group"
            aria-label="Cores do layout"
          >
            {THEME_OPTIONS.map((opt) => {
              const active = layoutTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayoutTheme(opt.id)}
                  title={`Layout ${opt.label}`}
                  aria-label={`Layout ${opt.label}`}
                  aria-pressed={active}
                  className={`preserve-dark w-5 h-5 sm:w-5.5 sm:h-5.5 rounded-full border transition-all shrink-0 ${
                    opt.swatchClass
                  } ${
                    active
                      ? "ring-2 ring-amber-400 scale-110"
                      : "opacity-80 hover:opacity-100 hover:scale-105"
                  }`}
                />
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Studio Workspace (single CSS Grid keeps panels mounted across dock toggles) */}
      <div
        className={`flex-1 min-h-0 flex flex-col lg:grid lg:grid-rows-[minmax(0,1fr)_auto] lg:overflow-hidden ${
          previewDockedRight
            ? "lg:grid-cols-[minmax(0,1fr)_clamp(340px,36vw,520px)]"
            : "lg:grid-cols-[360px_minmax(0,1fr)]"
        }`}
      >
        <LeftPanel
          dockedRight={previewDockedRight}
          activeTab={activeTab}
          project={project}
          selectedCueId={selectedCueId}
          focusCueRequest={focusCueRequest}
          sourceTime={currentSourceTime}
          isTranscribing={isTranscribing}
          isEnhancing={isEnhancing}
          isCapturingCover={isCapturingCover}
          isAnalyzingCover={isAnalyzingCover}
          aiCoverReason={aiCoverReason}
          hasUploadedMedia={Boolean(uploadedFile)}
          aiSuggestions={aiSuggestions}
          onSelectTab={setActiveTab}
          onSelectCue={setSelectedCueId}
          onSeekToSourceTime={handleSeekToSourceTime}
          onUpdateCueText={handleUpdateCueText}
          onUpdateCueTiming={handleUpdateCueTiming}
          onUpdateWordTiming={handleUpdateWordTiming}
          onResetCueWords={handleResetCueWords}
          onDeleteCue={handleDeleteCue}
          onClearAllCues={handleClearAllCues}
          onMergeCueWithNext={handleMergeCueWithNext}
          onAddCue={handleAddCue}
          onOpenExportModal={() => setExportOpen(true)}
          onOpenMediaPicker={() => quickMediaInputRef.current?.click()}
          activePresetId={activePresetId}
          onApplyPreset={handleApplyPreset}
          onUpdateStyle={handleUpdateStyle}
          onUpdateCover={handleUpdateCover}
          onUploadCoverImage={handleUploadCoverImage}
          onCaptureCoverFromVideo={handleCaptureCoverFromVideo}
          onAnalyzeCoverWithAi={() => void handleAnalyzeCoverWithAi()}
          onExportCoverPng={handleQuickExportCoverPng}
          onUploadMediaFile={handleUploadMediaFile}
          onUploadSubtitleFile={handleUploadSubtitleFile}
          onRunTranscription={handleRunTranscription}
          onRunAiEnhance={handleRunAiEnhance}
          previewFontFamily={previewFontFamily}
          onPreviewFont={setPreviewFontFamily}
          onPreviewCoverFont={setPreviewCoverFont}
          onUpdateOutro={handleUpdateOutro}
          onUploadOutroVideo={handleUploadOutroVideo}
          onUploadOutroImage={handleUploadOutroImage}
          onRemoveOutro={handleRemoveOutro}
          onExportOutroPng={handleQuickExportOutroPng}
          onPreviewOutroFont={setPreviewOutroFont}
        />

        <main
          className={`order-1 lg:order-2 lg:col-start-2 lg:row-start-1 min-w-0 min-h-[290px] sm:min-h-[360px] lg:min-h-0 flex flex-col ${
            previewDockedRight
              ? "lg:row-span-2 border-b lg:border-b-0 lg:border-l border-white/[0.08]"
              : ""
          }`}
        >
          <VideoPreview
            ref={previewRef}
            project={project}
            timelineTime={timelineTime}
            totalDuration={totalDuration}
            coverDuration={coverDuration}
            outroStart={outroStart}
            outroDuration={outroDuration}
            segments={segments}
            isPlaying={isPlaying}
            muted={muted}
            showSafeZones={showSafeZones}
            onTogglePlay={() => {
              if (!isPlaying && timelineTime >= totalDuration - 0.05) {
                setTimelineTime(0);
              }
              setIsPlaying((p) => !p);
            }}
            onSeek={(t) => setTimelineTime(clamp(t, 0, totalDuration))}
            onSyncFromMedia={handleSyncFromMedia}
            onToggleMute={() => setMuted((m) => !m)}
            onToggleSafeZones={() => setShowSafeZones((s) => !s)}
            onChangeAspectRatio={(ratio: AspectRatio) =>
              commitProject((prev) => ({ ...prev, aspectRatio: ratio }))
            }
            onUpdateStylePositionY={(y) => handleUpdateStyle({ positionY: y })}
            onDoubleClickCaption={handleJumpToCueEditor}
            onOpenMediaPicker={() => quickMediaInputRef.current?.click()}
            onOpenOutroVideoPicker={() => outroVideoInputRef.current?.click()}
            selectedOverlayId={selectedOverlayId}
            onSelectOverlay={setSelectedOverlayId}
            onUpdateOverlay={handleUpdateOverlay}
            onDeleteOverlay={handleDeleteOverlay}
            previewFontFamily={previewFontFamily}
            previewCoverFont={previewCoverFont}
            previewOutroFont={previewOutroFont}
            previewDockedRight={previewDockedRight}
            onToggleDockRight={() => setPreviewDockedRight((v) => !v)}
          />
        </main>

        {/* Bottom Multi-Track Timeline */}
        <Timeline
          className={
            previewDockedRight
              ? "order-3 lg:col-start-1 lg:row-start-2"
              : "order-3 lg:col-span-2 lg:row-start-2"
          }
          previewDockedRight={previewDockedRight}
          onRestoreDefaultLayout={() => setPreviewDockedRight(false)}
          project={project}
        theme={layoutTheme}
        segments={segments}
        coverDuration={coverDuration}
        outroStart={outroStart}
        outroDuration={outroDuration}
        totalDuration={totalDuration}
        timelineTime={timelineTime}
        selectedCueId={selectedCueId}
        selectedClipId={selectedClipId}
        selectedOverlayId={selectedOverlayId}
        onSelectOverlay={setSelectedOverlayId}
        selectedKeyframe={selectedKeyframe}
        onSelectKeyframe={setSelectedKeyframe}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onSeek={(t) => setTimelineTime(clamp(t, 0, totalDuration))}
        onScrub={handleScrubTimeline}
        onScrubEnd={stopAllScrubGrains}
        onSelectCue={handleSelectCueFromTimeline}
        onDoubleClickCue={handleJumpToCueEditor}
        onSelectClip={setSelectedClipId}
        onSplitClipAtPlayhead={handleSplitClipAtPlayhead}
        onDeleteSelected={handleDeleteSelected}
        onClearVideoTrack={handleClearVideoTrack}
        onClearMainAudio={handleClearMainAudio}
        onOpenMediaPicker={() => quickMediaInputRef.current?.click()}
        onAppendVideo={() => appendVideoInputRef.current?.click()}
        onOpenOverlayPicker={() => setOverlayPickerOpen(true)}
        onUpdateOverlayTiming={handleUpdateOverlayTiming}
        onClearOverlays={handleClearOverlays}
        onRestoreDeletedClips={handleRestoreDeletedClips}
        onUpdateClipTransition={handleUpdateClipTransition}
        onApplyTransitionAll={handleApplyTransitionAll}
        onAddCueAtPlayhead={handleAddCue}
        onSplitCueAtPlayhead={handleSplitCueAtPlayhead}
        onClearAllCues={handleClearAllCues}
        onMoveOrResizeCue={handleUpdateCueTiming}
        onMoveCueJoint={handleMoveCueJoint}
        onDuplicateCue={handleDuplicateCue}
        onUpdateCueText={handleUpdateCueText}
        onDeleteCue={handleDeleteCue}
        onResizeCover={(dur) => handleUpdateCover({ duration: dur })}
        onUpdateCoverTransition={(transition: CoverTransition) =>
          handleUpdateCover({ transition })
        }
        onToggleCoverEnabled={(enabled: boolean) => {
          handleUpdateCover({ enabled });
          if (!enabled && timelineTime < coverDuration) setTimelineTime(0);
        }}
        onChooseOutroMode={handleChooseOutroMode}
        onOpenOutroEditor={() => setActiveTab("outro")}
        onResizeOutro={(dur) => handleUpdateOutro({ duration: dur })}
        onUpdateOutroTransition={(transition: CoverTransition) =>
          handleUpdateOutro({ transition })
        }
        onRemoveOutro={handleRemoveOutro}
        onOpenSoundtrackPicker={() => soundtrackInputRef.current?.click()}
        onClearSoundtrack={handleClearSoundtrack}
        onOpenSfxPicker={() => sfxInputRef.current?.click()}
        onClearSfx={handleClearSfx}
        onToggleAudioMute={handleToggleAudioMute}
        onSetAudioBaseVolume={handleSetAudioBaseVolume}
        onAddAudioKeyframe={handleAddAudioKeyframe}
        onUpdateAudioKeyframe={handleUpdateAudioKeyframe}
        onUpdateAudioKeyframes={handleUpdateAudioKeyframes}
        onDeleteAudioKeyframe={handleDeleteAudioKeyframe}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />
      </div>

      <ExportModal
        open={exportOpen}
        project={project}
        onClose={() => setExportOpen(false)}
        onNotify={notify}
      />

      <OverlayPickerModal
        open={overlayPickerOpen}
        onClose={() => setOverlayPickerOpen(false)}
        onAddOverlay={handleAddOverlay}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
