import { useEffect, useMemo, useRef, useState } from "react";
import {
  Scissors,
  Plus,
  Trash2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Undo2,
  Redo2,
  Image as ImageIcon,
  Film,
  Type,
  AudioLines,
  ArrowRightLeft,
  X,
  Music,
  Volume2,
  VolumeX,
  Sparkles,
  Layers,
  PanelBottom,
} from "lucide-react";
import type {
  AudioVolumeEnvelope,
  CaptionCue,
  CoverTransition,
  OutroMode,
  OverlayItem,
  ProjectState,
  TimelineSegmentMap,
  TransitionType,
  VolumeKeyframe,
} from "../types";
import { COVER_TRANSITION_OPTIONS, TRANSITION_OPTIONS } from "../constants/presets";
import { clamp, formatRulerTime } from "../utils/time";
import { getEnvelopeVolumeAtTime, sortVolumeKeyframes } from "../utils/soundtrack";

export type AudioTrackKind = "main" | "soundtrack" | "sfx";

interface TimelineProps {
  project: ProjectState;
  theme?: "light" | "gray" | "dark";
  className?: string;
  previewDockedRight?: boolean;
  onRestoreDefaultLayout?: () => void;
  segments: TimelineSegmentMap[];
  coverDuration: number;
  outroStart: number;
  outroDuration: number;
  totalDuration: number;
  timelineTime: number;
  selectedCueId: string | null;
  selectedClipId: string | null;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  selectedKeyframe: { track: AudioTrackKind; id: string } | null;
  onSelectKeyframe: (kf: { track: AudioTrackKind; id: string } | null) => void;
  canUndo: boolean;
  canRedo: boolean;
  onSeek: (t: number) => void;
  onScrub?: (t: number) => void;
  onScrubEnd?: () => void;
  onSelectCue: (id: string | null) => void;
  onDoubleClickCue: (id: string) => void;
  onSelectClip: (id: string | null) => void;
  onSplitClipAtPlayhead: () => void;
  onDeleteSelected: () => void;
  onClearVideoTrack: () => void;
  onClearMainAudio: () => void;
  onOpenMediaPicker: () => void;
  onAppendVideo: () => void;
  onOpenOverlayPicker: () => void;
  onUpdateOverlayTiming: (id: string, newStart: number, newEnd: number) => void;
  onClearOverlays: () => void;
  onRestoreDeletedClips: () => void;
  onUpdateClipTransition: (clipId: string, transition: TransitionType, duration?: number) => void;
  onApplyTransitionAll: (transition: TransitionType, duration: number) => void;
  onAddCueAtPlayhead: () => void;
  onSplitCueAtPlayhead: () => void;
  onClearAllCues: () => void;
  onMoveOrResizeCue: (id: string, newStart: number, newEnd: number) => void;
  onMoveCueJoint: (leftId: string, rightId: string, newBoundary: number) => void;
  onDuplicateCue: (sourceId: string, newId: string) => void;
  onUpdateCueText: (id: string, text: string) => void;
  onDeleteCue: (id: string) => void;
  onResizeCover: (newDuration: number) => void;
  onUpdateCoverTransition: (transition: CoverTransition) => void;
  onToggleCoverEnabled: (enabled: boolean) => void;
  onChooseOutroMode: (mode: OutroMode) => void;
  onOpenOutroEditor: () => void;
  onResizeOutro: (newDuration: number) => void;
  onUpdateOutroTransition: (transition: CoverTransition) => void;
  onRemoveOutro: () => void;
  onOpenSoundtrackPicker: () => void;
  onClearSoundtrack: () => void;
  onOpenSfxPicker: () => void;
  onClearSfx: () => void;
  onToggleAudioMute: (track: AudioTrackKind) => void;
  onSetAudioBaseVolume: (track: AudioTrackKind, volume: number) => void;
  onAddAudioKeyframe: (track: AudioTrackKind, time: number, volume: number) => string;
  onUpdateAudioKeyframe: (track: AudioTrackKind, id: string, time: number, volume: number) => void;
  onUpdateAudioKeyframes: (track: AudioTrackKind, keyframes: VolumeKeyframe[]) => void;
  onDeleteAudioKeyframe: (track: AudioTrackKind, id: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const TRACK_HEADER_W = 128;

export function Timeline({
  project,
  theme = "dark",
  className = "",
  previewDockedRight = false,
  onRestoreDefaultLayout,
  segments,
  coverDuration,
  outroStart,
  outroDuration,
  totalDuration,
  timelineTime,
  selectedCueId,
  selectedClipId,
  selectedOverlayId,
  onSelectOverlay,
  selectedKeyframe,
  onSelectKeyframe,
  canUndo,
  canRedo,
  onSeek,
  onScrub,
  onScrubEnd,
  onSelectCue,
  onDoubleClickCue,
  onSelectClip,
  onSplitClipAtPlayhead,
  onDeleteSelected,
  onClearVideoTrack,
  onClearMainAudio,
  onOpenMediaPicker,
  onAppendVideo,
  onOpenOverlayPicker,
  onUpdateOverlayTiming,
  onClearOverlays,
  onRestoreDeletedClips,
  onUpdateClipTransition,
  onApplyTransitionAll,
  onAddCueAtPlayhead,
  onSplitCueAtPlayhead,
  onClearAllCues,
  onMoveOrResizeCue,
  onMoveCueJoint,
  onDuplicateCue,
  onUpdateCueText,
  onDeleteCue,
  onResizeCover,
  onUpdateCoverTransition,
  onToggleCoverEnabled,
  onChooseOutroMode,
  onOpenOutroEditor,
  onResizeOutro,
  onUpdateOutroTransition,
  onRemoveOutro,
  onOpenSoundtrackPicker,
  onClearSoundtrack,
  onOpenSfxPicker,
  onClearSfx,
  onToggleAudioMute,
  onSetAudioBaseVolume,
  onAddAudioKeyframe,
  onUpdateAudioKeyframe,
  onUpdateAudioKeyframes,
  onDeleteAudioKeyframe,
  onUndo,
  onRedo,
}: TimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const tracksCanvasRef = useRef<HTMLDivElement>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);
  const mainAudioLaneRef = useRef<HTMLDivElement>(null);
  const soundtrackCanvasRef = useRef<HTMLCanvasElement>(null);
  const soundtrackLaneRef = useRef<HTMLDivElement>(null);
  const sfxCanvasRef = useRef<HTMLCanvasElement>(null);
  const sfxLaneRef = useRef<HTMLDivElement>(null);
  const [pxPerSec, setPxPerSec] = useState(56);
  const pxPerSecRef = useRef(pxPerSec);
  pxPerSecRef.current = pxPerSec;
  const [audioHeight, setAudioHeight] = useState(68);
  const [audioHoverTime, setAudioHoverTime] = useState<number | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [openTransClipId, setOpenTransClipId] = useState<string | null>(null);
  const [openCoverTrans, setOpenCoverTrans] = useState(false);
  const [openOutroMenu, setOpenOutroMenu] = useState(false);
  const [openOutroTrans, setOpenOutroTrans] = useState(false);
  const [editingCueId, setEditingCueId] = useState<string | null>(null);
  const setSelectedKeyframe = onSelectKeyframe;
  const [hoveredLineSeg, setHoveredLineSeg] = useState<{
    track: AudioTrackKind;
    segIdx: number;
  } | null>(null);
  const [lineDragBadge, setLineDragBadge] = useState<{
    track: AudioTrackKind;
    x: number;
    vol: number;
  } | null>(null);
  const editCueTextareaRef = useRef<HTMLTextAreaElement>(null);

  const mainAudio = useMemo<AudioVolumeEnvelope>(
    () => project.mainAudio || { volume: 1, muted: false, keyframes: [] },
    [project.mainAudio]
  );
  const soundtrack = project.soundtrack;
  const hasSoundtrack = Boolean(soundtrack?.url);
  const soundtrackHeight = hasSoundtrack ? 62 : 40;
  const sfx = project.sfx;
  const hasSfx = Boolean(sfx?.url);
  const sfxHeight = hasSfx ? 62 : 40;

  const sortedMainKfs = useMemo<VolumeKeyframe[]>(
    () => sortVolumeKeyframes(mainAudio.keyframes || []),
    [mainAudio.keyframes]
  );
  const sortedSoundtrackKfs = useMemo<VolumeKeyframe[]>(
    () => sortVolumeKeyframes(soundtrack?.keyframes || []),
    [soundtrack?.keyframes]
  );
  const sortedSfxKfs = useMemo<VolumeKeyframe[]>(
    () => sortVolumeKeyframes(sfx?.keyframes || []),
    [sfx?.keyframes]
  );

  const selectedSoundtrackKf =
    selectedKeyframe?.track === "soundtrack"
      ? sortedSoundtrackKfs.find((kf) => kf.id === selectedKeyframe.id) || null
      : null;
  const selectedSfxKf =
    selectedKeyframe?.track === "sfx"
      ? sortedSfxKfs.find((kf) => kf.id === selectedKeyframe.id) || null
      : null;

  useEffect(() => {
    if (!editingCueId) return;
    const el = editCueTextareaRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editingCueId]);
  const [dragState, setDragState] = useState<{
    kind:
      | "playhead"
      | "cue-move"
      | "cue-left"
      | "cue-right"
      | "cue-joint"
      | "cover-end"
      | "outro-end"
      | "audio-height"
      | "audio-kf"
      | "volume-line"
      | "overlay-move"
      | "overlay-left"
      | "overlay-right";
    cueId?: string;
    overlayId?: string;
    nextCueId?: string;
    kfId?: string;
    trackKind?: AudioTrackKind;
    segIdx?: number;
    laneHeight?: number;
    origKeyframes?: VolumeKeyframe[];
    isAltDuplicate?: boolean;
    startX: number;
    startY?: number;
    origStart: number;
    origEnd: number;
    origNextStart?: number;
    origNextEnd?: number;
  } | null>(null);

  const hasDeletedClips = project.clips.some((c) => c.deleted);
  const trackWidth = Math.max(760, Math.ceil((totalDuration + 3.5) * pxPerSec));

  const sourceToTimelineTime = (srcT: number): number => {
    for (const seg of segments) {
      if (srcT >= seg.clip.sourceStart && srcT <= seg.clip.sourceEnd) {
        return seg.timelineStart + (srcT - seg.clip.sourceStart);
      }
    }
    return coverDuration + srcT;
  };

  const timelineToSourceTime = (tlT: number): number | null => {
    if (segments.length === 0) return null;
    if (tlT <= coverDuration) return 0;
    for (const seg of segments) {
      if (tlT >= seg.timelineStart && tlT <= seg.timelineEnd) {
        return Number((seg.clip.sourceStart + (tlT - seg.timelineStart)).toFixed(2));
      }
    }
    const lastSeg = segments[segments.length - 1];
    if (tlT >= lastSeg.timelineEnd) {
      return Number(lastSeg.clip.sourceEnd.toFixed(2));
    }
    return null;
  };

  const rulerTicks = useMemo(() => {
    const step = pxPerSec >= 120 ? 0.5 : pxPerSec >= 80 ? 1 : pxPerSec >= 40 ? 2 : 5;
    const ticks: number[] = [];
    for (let t = 0; t <= Math.ceil(totalDuration + 2); t += step) {
      ticks.push(Number(t.toFixed(1)));
    }
    return ticks;
  }, [totalDuration, pxPerSec]);

  // Smooth mouse-wheel zoom anchored at cursor position on the timeline
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    const onWheel = (e: WheelEvent) => {
      // Allow horizontal trackpad swiping or Shift+wheel horizontal scrolling
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (e.deltaY === 0) return;

      e.preventDefault();
      const rect = scroller.getBoundingClientRect();
      const headerW = window.innerWidth < 640 ? 92 : TRACK_HEADER_W;
      const mouseXInTracks = Math.max(0, e.clientX - rect.left - headerW);
      const oldZoom = pxPerSecRef.current;
      const anchorTime = (scroller.scrollLeft + mouseXInTracks) / oldZoom;

      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      const nextZoom = clamp(Math.round(oldZoom * factor), 18, 220);
      if (nextZoom === oldZoom) return;

      pxPerSecRef.current = nextZoom;
      setPxPerSec(nextZoom);

      requestAnimationFrame(() => {
        if (!scrollRef.current) return;
        scrollRef.current.scrollLeft = Math.max(0, anchorTime * nextZoom - mouseXInTracks);
      });
    };

    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", onWheel);
  }, []);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const t = clamp(x / pxPerSec, 0, totalDuration);
    if (onScrub) onScrub(t);
    else onSeek(t);
    setDragState({
      kind: "playhead",
      startX: e.clientX,
      origStart: t,
      origEnd: t,
    });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic or unsupported pointer capture errors
    }
  };

  const startPlayheadDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const container = tracksCanvasRef.current;
    const rect = container ? container.getBoundingClientRect() : e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const t = clamp(x / pxPerSec, 0, totalDuration);
    if (onScrub) onScrub(t);
    else onSeek(t);
    setDragState({
      kind: "playhead",
      startX: e.clientX,
      origStart: t,
      origEnd: t,
    });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic or unsupported pointer capture errors
    }
  };

  const getLaneRef = (kind: AudioTrackKind) =>
    kind === "main"
      ? mainAudioLaneRef.current
      : kind === "soundtrack"
      ? soundtrackLaneRef.current
      : sfxLaneRef.current;

  const getMaxTrackDuration = (kind: AudioTrackKind) => {
    if (kind === "soundtrack") {
      return Math.max(0.1, Math.min(totalDuration, soundtrack?.duration || totalDuration));
    }
    if (kind === "sfx") {
      return Math.max(0.1, Math.min(totalDuration, sfx?.duration || totalDuration));
    }
    return Math.max(0.1, totalDuration);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    if (dragState.kind === "audio-height") {
      const deltaY = (dragState.startY ?? e.clientY) - e.clientY;
      setAudioHeight(clamp(Math.round(dragState.origStart + deltaY), 48, 220));
      return;
    }

    if (dragState.kind === "audio-kf" && dragState.kfId && dragState.trackKind) {
      const movedX = Math.abs(e.clientX - dragState.startX);
      const movedY = Math.abs(e.clientY - (dragState.startY ?? e.clientY));
      if (movedX < 4 && movedY < 4) return;
      const lane = getLaneRef(dragState.trackKind);
      if (!lane) return;
      const rect = lane.getBoundingClientRect();
      const padY = 10;
      const innerH = Math.max(12, rect.height - padY * 2);
      const maxKfT = getMaxTrackDuration(dragState.trackKind);
      const newTime = clamp((e.clientX - rect.left) / pxPerSec, 0, maxKfT);
      const relY = clamp((e.clientY - rect.top - padY) / innerH, 0, 1);
      const newVol = Number((1 - relY).toFixed(2));
      onUpdateAudioKeyframe(dragState.trackKind, dragState.kfId, Number(newTime.toFixed(2)), newVol);
      return;
    }

    if (dragState.kind === "volume-line" && dragState.trackKind) {
      const lane = getLaneRef(dragState.trackKind);
      const padY = 8;
      const height = dragState.laneHeight ?? lane?.getBoundingClientRect().height ?? 62;
      const innerH = Math.max(12, height - padY * 2);
      const deltaY = (dragState.startY ?? e.clientY) - e.clientY;
      const deltaVol = deltaY / innerH;
      const origKfs = dragState.origKeyframes || [];
      const xInLane = lane
        ? clamp(e.clientX - lane.getBoundingClientRect().left, 16, trackWidth - 16)
        : 40;

      if (origKfs.length === 0) {
        const nextVol = Number(clamp(dragState.origStart + deltaVol, 0, 1).toFixed(2));
        onSetAudioBaseVolume(dragState.trackKind, nextVol);
        setLineDragBadge({ track: dragState.trackKind, x: xInLane, vol: nextVol });
        return;
      }

      const segIdx = dragState.segIdx ?? 0;
      const targetIds = new Set<string>();
      if (segIdx <= 0) {
        targetIds.add(origKfs[0].id);
      } else if (segIdx >= origKfs.length) {
        targetIds.add(origKfs[origKfs.length - 1].id);
      } else {
        targetIds.add(origKfs[segIdx - 1].id);
        targetIds.add(origKfs[segIdx].id);
      }

      const updated = origKfs.map((kf) =>
        targetIds.has(kf.id)
          ? { ...kf, volume: Number(clamp(kf.volume + deltaVol, 0, 1).toFixed(2)) }
          : kf
      );
      const sampleTarget = updated.find((kf) => targetIds.has(kf.id)) || updated[0];
      onUpdateAudioKeyframes(dragState.trackKind, updated);
      setLineDragBadge({
        track: dragState.trackKind,
        x: xInLane,
        vol: sampleTarget ? sampleTarget.volume : clamp(dragState.origStart + deltaVol, 0, 1),
      });
      return;
    }

    const deltaX = e.clientX - dragState.startX;
    const deltaT = deltaX / pxPerSec;

    if (dragState.kind === "playhead") {
      const nextT = clamp(dragState.origStart + deltaT, 0, totalDuration);
      if (onScrub) onScrub(nextT);
      else onSeek(nextT);
      return;
    }

    if (dragState.kind === "cover-end") {
      onResizeCover(Number(clamp(dragState.origEnd + deltaT, 0.5, 15.0).toFixed(2)));
      return;
    }

    if (dragState.kind === "outro-end") {
      const maxDur = project.outro?.mode === "video" ? 60 : 15;
      onResizeOutro(Number(clamp(dragState.origEnd + deltaT, 1.0, maxDur).toFixed(2)));
      return;
    }

    if (dragState.overlayId) {
      const len = Math.max(0.3, dragState.origEnd - dragState.origStart);
      if (dragState.kind === "overlay-move") {
        const nextStart = Number(clamp(dragState.origStart + deltaT, 0, Math.max(0, totalDuration - len)).toFixed(2));
        onUpdateOverlayTiming(dragState.overlayId, nextStart, Number((nextStart + len).toFixed(2)));
      } else if (dragState.kind === "overlay-left") {
        const nextStart = Number(clamp(dragState.origStart + deltaT, 0, dragState.origEnd - 0.3).toFixed(2));
        onUpdateOverlayTiming(dragState.overlayId, nextStart, dragState.origEnd);
      } else if (dragState.kind === "overlay-right") {
        const nextEnd = Number(clamp(dragState.origEnd + deltaT, dragState.origStart + 0.3, totalDuration).toFixed(2));
        onUpdateOverlayTiming(dragState.overlayId, dragState.origStart, nextEnd);
      }
      return;
    }

    if (dragState.cueId) {
      const snapSec = Math.max(0.08, 12 / pxPerSec);
      const playheadSrc = timelineToSourceTime(timelineTime);
      let nextSnapGuide: number | null = null;

      // Rolling edit: drag shared seam between two touching caption cues together
      if (dragState.kind === "cue-joint" && dragState.nextCueId) {
        const minJoint = Number((dragState.origStart + 0.3).toFixed(2));
        const maxJoint = Number(((dragState.origNextEnd ?? dragState.origEnd + 0.3) - 0.3).toFixed(2));
        if (maxJoint < minJoint) {
          setSnapGuideTime(null);
          return;
        }
        let nextBoundary = clamp(dragState.origEnd + deltaT, minJoint, maxJoint);
        if (
          playheadSrc !== null &&
          playheadSrc >= minJoint &&
          playheadSrc <= maxJoint &&
          Math.abs(playheadSrc - nextBoundary) <= snapSec
        ) {
          nextBoundary = playheadSrc;
          nextSnapGuide = timelineTime;
        }
        setSnapGuideTime(nextSnapGuide);
        onMoveCueJoint(dragState.cueId, dragState.nextCueId, Number(nextBoundary.toFixed(2)));
        return;
      }

      const duration = project.media.duration;
      const others = project.cues.filter((c) => c.id !== dragState.cueId);
      const prevCue = others
        .filter((c) => c.end <= dragState.origStart + 0.01)
        .sort((a, b) => b.end - a.end)[0];
      const nextCue = others
        .filter((c) => c.start >= dragState.origEnd - 0.01)
        .sort((a, b) => a.start - b.start)[0];

      // Alt+drag duplicates can slide freely forward or backward past other cues.
      const minBound = dragState.isAltDuplicate
        ? 0
        : prevCue
        ? Number(prevCue.end.toFixed(2))
        : 0;
      const maxBound = dragState.isAltDuplicate
        ? Number(duration.toFixed(2))
        : nextCue
        ? Number(nextCue.start.toFixed(2))
        : Number(duration.toFixed(2));

      if (dragState.kind === "cue-move") {
        const len = Number((dragState.origEnd - dragState.origStart).toFixed(2));
        const maxStart = Number((maxBound - len).toFixed(2));
        if (maxStart < minBound) {
          setSnapGuideTime(null);
          return;
        }
        let nextStart = clamp(dragState.origStart + deltaT, minBound, maxStart);
        let nextEnd = nextStart + len;

        // Collect all magnetic snap targets (adjacent cues AND playhead at any position)
        const candidates: Array<{ dist: number; start: number; guide: number }> = [];
        if (dragState.isAltDuplicate) {
          for (const oc of others) {
            if (oc.end >= minBound && oc.end <= maxStart) {
              candidates.push({
                dist: Math.abs(nextStart - oc.end),
                start: oc.end,
                guide: sourceToTimelineTime(oc.end),
              });
            }
            const startBeforeOther = oc.start - len;
            if (startBeforeOther >= minBound && startBeforeOther <= maxStart) {
              candidates.push({
                dist: Math.abs(nextEnd - oc.start),
                start: startBeforeOther,
                guide: sourceToTimelineTime(oc.start),
              });
            }
          }
        } else {
          if (prevCue) {
            candidates.push({
              dist: Math.abs(nextStart - minBound),
              start: minBound,
              guide: sourceToTimelineTime(minBound),
            });
          }
          if (nextCue) {
            candidates.push({
              dist: Math.abs(maxBound - nextEnd),
              start: maxStart,
              guide: sourceToTimelineTime(maxBound),
            });
          }
        }
        if (playheadSrc !== null) {
          // Snap cue START edge to playhead
          if (playheadSrc >= minBound && playheadSrc <= maxStart) {
            candidates.push({
              dist: Math.abs(nextStart - playheadSrc),
              start: playheadSrc,
              guide: timelineTime,
            });
          }
          // Snap cue END edge to playhead
          const startFromPlayheadEnd = playheadSrc - len;
          if (startFromPlayheadEnd >= minBound && startFromPlayheadEnd <= maxStart) {
            candidates.push({
              dist: Math.abs(nextEnd - playheadSrc),
              start: startFromPlayheadEnd,
              guide: timelineTime,
            });
          }
        }

        const best = candidates
          .filter((c) => c.dist <= snapSec)
          .sort((a, b) => a.dist - b.dist)[0];

        if (best) {
          nextStart = best.start;
          nextEnd = best.start + len;
          nextSnapGuide = best.guide;
        }

        const safeEnd = Number(clamp(nextEnd, minBound + 0.3, maxBound).toFixed(2));
        const safeStart = Number(clamp(nextStart, minBound, safeEnd - 0.3).toFixed(2));
        setSnapGuideTime(nextSnapGuide);
        onMoveOrResizeCue(dragState.cueId, safeStart, safeEnd);
      } else if (dragState.kind === "cue-left") {
        const maxLeft = dragState.origEnd - 0.3;
        if (maxLeft < minBound) {
          setSnapGuideTime(null);
          return;
        }
        let nextStart = clamp(dragState.origStart + deltaT, minBound, maxLeft);
        const candidates: Array<{ dist: number; val: number; guide: number }> = [];
        if (prevCue) {
          candidates.push({
            dist: Math.abs(nextStart - minBound),
            val: minBound,
            guide: sourceToTimelineTime(minBound),
          });
        }
        if (playheadSrc !== null && playheadSrc >= minBound && playheadSrc <= maxLeft) {
          candidates.push({
            dist: Math.abs(nextStart - playheadSrc),
            val: playheadSrc,
            guide: timelineTime,
          });
        }
        const best = candidates
          .filter((c) => c.dist <= snapSec)
          .sort((a, b) => a.dist - b.dist)[0];
        if (best) {
          nextStart = best.val;
          nextSnapGuide = best.guide;
        }
        setSnapGuideTime(nextSnapGuide);
        onMoveOrResizeCue(dragState.cueId, Number(nextStart.toFixed(2)), dragState.origEnd);
      } else if (dragState.kind === "cue-right") {
        const minRight = dragState.origStart + 0.3;
        if (maxBound < minRight) {
          setSnapGuideTime(null);
          return;
        }
        let nextEnd = clamp(dragState.origEnd + deltaT, minRight, maxBound);
        const candidates: Array<{ dist: number; val: number; guide: number }> = [];
        if (nextCue) {
          candidates.push({
            dist: Math.abs(maxBound - nextEnd),
            val: maxBound,
            guide: sourceToTimelineTime(maxBound),
          });
        }
        if (playheadSrc !== null && playheadSrc >= minRight && playheadSrc <= maxBound) {
          candidates.push({
            dist: Math.abs(nextEnd - playheadSrc),
            val: playheadSrc,
            guide: timelineTime,
          });
        }
        const best = candidates
          .filter((c) => c.dist <= snapSec)
          .sort((a, b) => a.dist - b.dist)[0];
        if (best) {
          nextEnd = best.val;
          nextSnapGuide = best.guide;
        }
        setSnapGuideTime(nextSnapGuide);
        onMoveOrResizeCue(dragState.cueId, dragState.origStart, Number(nextEnd.toFixed(2)));
      }
    }
  };

  const handlePointerUp = () => {
    if (dragState?.kind === "playhead") {
      onScrubEnd?.();
    }
    setDragState(null);
    setSnapGuideTime(null);
    setLineDragBadge(null);
  };

  const startAudioHeightResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setDragState({
      kind: "audio-height",
      startX: e.clientX,
      startY: e.clientY,
      origStart: audioHeight,
      origEnd: audioHeight,
    });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Draw crisp, high-precision DPR-aware audio waveform aligned to active clip segments
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = trackWidth;
    const height = audioHeight;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const isLight = theme === "light";
    // Subtle horizontal amplitude reference lines (±50% and 0dB center)
    const midY = height / 2;
    ctx.strokeStyle = isLight ? "rgba(24,24,27,0.06)" : "rgba(255,255,255,0.045)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height * 0.25);
    ctx.lineTo(width, height * 0.25);
    ctx.moveTo(0, height * 0.75);
    ctx.lineTo(width, height * 0.75);
    ctx.stroke();

    ctx.strokeStyle = isLight ? "rgba(24,24,27,0.14)" : "rgba(255,255,255,0.1)";
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Vertical time gridlines aligned with ruler
    ctx.strokeStyle = isLight ? "rgba(24,24,27,0.07)" : "rgba(255,255,255,0.04)";
    rulerTicks.forEach((sec) => {
      const x = Math.round(sec * pxPerSec) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    });

    const hasAnyClipWf = segments.some((s) => (s.clip.waveform?.length ?? 0) > 0);
    if ((project.waveform.length === 0 && !hasAnyClipWf) || segments.length === 0) {
      ctx.restore();
      return;
    }

    const barPitch = 3; // 2px bar + 1px crisp gap for clear transient separation
    const barW = 2;
    const maxHalfH = Math.max(8, midY - 6);
    const playheadX = timelineTime * pxPerSec;

    for (const seg of segments) {
      const segWf = seg.clip.waveform && seg.clip.waveform.length > 0 ? seg.clip.waveform : project.waveform;
      const segMediaDur = Math.max(0.01, seg.clip.mediaDuration || project.media.duration);
      const segStartX = seg.timelineStart * pxPerSec;
      const segEndX = seg.timelineEnd * pxPerSec;
      const srcStartRatio = clamp(seg.clip.sourceStart / segMediaDur, 0, 1);
      const srcEndRatio = clamp(seg.clip.sourceEnd / segMediaDur, 0, 1);

      // Subtle clip region backdrop on audio lane
      ctx.fillStyle = isLight ? "rgba(24,24,27,0.03)" : "rgba(255,255,255,0.025)";
      ctx.fillRect(segStartX, 2, Math.max(0, segEndX - segStartX - 1), height - 4);
      if (segWf.length === 0) {
        ctx.fillStyle = isLight ? "rgba(24,24,27,0.18)" : "rgba(255,255,255,0.14)";
        ctx.fillRect(segStartX, 0, 1, height);
        continue;
      }

      const firstBarX = Math.floor(segStartX / barPitch) * barPitch;
      for (let x = firstBarX; x < segEndX - 1; x += barPitch) {
        if (x < segStartX) continue;
        const tFrac = clamp((x - segStartX) / Math.max(1, segEndX - segStartX), 0, 1);
        const sRatio = srcStartRatio + tFrac * (srcEndRatio - srcStartRatio);
        // Sample max amplitude in this pixel bucket so sharp transients never vanish
        const iCenter = Math.floor(sRatio * (segWf.length - 1));
        const nextFrac = clamp((x + barPitch - segStartX) / Math.max(1, segEndX - segStartX), 0, 1);
        const nextRatio = srcStartRatio + nextFrac * (srcEndRatio - srcStartRatio);
        const iEnd = Math.min(
          segWf.length - 1,
          Math.max(iCenter, Math.floor(nextRatio * (segWf.length - 1)))
        );
        let amp = segWf[iCenter] || 0;
        for (let k = iCenter; k <= iEnd; k++) {
          if (segWf[k] > amp) amp = segWf[k];
        }

        const barTime = x / pxPerSec;
        const envVol = mainAudio.muted ? 0 : getEnvelopeVolumeAtTime(mainAudio, barTime, 1);
        const halfH = Math.max(envVol <= 0.01 ? 0.8 : 1.2, amp * envVol * maxHalfH);
        const isPlayed = x <= playheadX;
        const isPeak = amp * envVol > 0.72;
        const isSilenced = mainAudio.muted || envVol <= 0.02;

        if (isSilenced) {
          ctx.fillStyle = isLight
            ? "rgba(100, 116, 139, 0.2)"
            : "rgba(148, 163, 184, 0.16)";
        } else if (isPlayed) {
          ctx.fillStyle = isLight
            ? isPeak
              ? "rgba(180, 83, 9, 0.92)"
              : "rgba(217, 119, 6, 0.78)"
            : isPeak
            ? "rgba(251, 191, 36, 0.92)"
            : "rgba(245, 158, 11, 0.72)";
        } else {
          ctx.fillStyle = isLight
            ? isPeak
              ? "rgba(51, 65, 85, 0.78)"
              : "rgba(100, 116, 139, 0.48)"
            : isPeak
            ? "rgba(212, 212, 216, 0.72)"
            : "rgba(148, 163, 184, 0.44)";
        }
        ctx.fillRect(x, midY - halfH, barW, halfH * 2);
      }

      // Vertical cut divider matching video lane
      ctx.fillStyle = isLight ? "rgba(24,24,27,0.18)" : "rgba(255,255,255,0.14)";
      ctx.fillRect(segStartX, 0, 1, height);
    }

    ctx.restore();
  }, [
    project.waveform,
    project.media.duration,
    mainAudio,
    segments,
    trackWidth,
    audioHeight,
    pxPerSec,
    rulerTicks,
    timelineTime,
    theme,
  ]);

  // Shared helper to draw real-time volume-scaled waveform for Trilha & Efeitos tracks
  const drawAudioTrackWaveform = (
    canvas: HTMLCanvasElement | null,
    track: ProjectState["soundtrack"] | undefined,
    height: number,
    defaultVol: number,
    playedRgb: [number, number, number],
    unplayedRgb: [number, number, number],
    endColor: string
  ) => {
    if (!canvas || !track?.url) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = trackWidth;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const isLight = theme === "light";
    const midY = height / 2;
    const wf = track.waveform || [];
    const dur = Math.max(0.1, track.duration || totalDuration);
    const trackEndX = Math.min(width, dur * pxPerSec);
    const playheadX = timelineTime * pxPerSec;

    if (wf.length > 0) {
      const barPitch = 3;
      const barW = 2;
      const maxHalfH = Math.max(6, midY - 9);
      for (let x = 0; x < trackEndX; x += barPitch) {
        const ratio = clamp(x / Math.max(1, dur * pxPerSec), 0, 1);
        const idx = Math.floor(ratio * (wf.length - 1));
        const amp = wf[idx] || 0;
        const barTime = x / pxPerSec;
        const envVol = track.muted ? 0 : getEnvelopeVolumeAtTime(track, barTime, defaultVol);
        const halfH = Math.max(envVol <= 0.01 ? 0.8 : 1.1, amp * envVol * maxHalfH);
        const isSilenced = track.muted || envVol <= 0.02;
        const isPlayed = x <= playheadX;

        if (isSilenced) {
          ctx.fillStyle = isLight
            ? "rgba(100,116,139,0.2)"
            : "rgba(148,163,184,0.16)";
        } else if (isPlayed) {
          ctx.fillStyle = `rgba(${playedRgb[0]},${playedRgb[1]},${playedRgb[2]},${isLight ? 0.65 : 0.58})`;
        } else {
          ctx.fillStyle = `rgba(${unplayedRgb[0]},${unplayedRgb[1]},${unplayedRgb[2]},${isLight ? 0.38 : 0.32})`;
        }
        ctx.fillRect(x, midY - halfH, barW, halfH * 2);
      }
    }

    if (dur < totalDuration) {
      ctx.fillStyle = endColor;
      ctx.fillRect(trackEndX, 0, 1, height);
    }

    ctx.restore();
  };

  // Draw background soundtrack waveform scaled in real time by volume envelope
  useEffect(() => {
    if (!hasSoundtrack) return;
    const isLight = theme === "light";
    drawAudioTrackWaveform(
      soundtrackCanvasRef.current,
      soundtrack,
      soundtrackHeight,
      0.35,
      isLight ? [4, 120, 87] : [52, 211, 153],
      isLight ? [5, 150, 105] : [52, 211, 153],
      isLight ? "rgba(5,150,105,0.35)" : "rgba(52,211,153,0.35)"
    );
  });

  // Draw SFX effects waveform scaled in real time by volume envelope
  useEffect(() => {
    if (!hasSfx) return;
    const isLight = theme === "light";
    drawAudioTrackWaveform(
      sfxCanvasRef.current,
      sfx,
      sfxHeight,
      0.75,
      isLight ? [3, 105, 161] : [56, 189, 248],
      isLight ? [2, 132, 199] : [56, 189, 248],
      isLight ? "rgba(2,132,199,0.35)" : "rgba(56,189,248,0.35)"
    );
  });

  const startCueDrag = (
    e: React.PointerEvent,
    cue: CaptionCue,
    kind: "cue-move" | "cue-left" | "cue-right"
  ) => {
    e.stopPropagation();
    if (kind === "cue-move" && e.altKey) {
      const newId = `cue-dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      onDuplicateCue(cue.id, newId);
      onSelectCue(newId);
      onSelectClip(null);
      setDragState({
        kind: "cue-move",
        cueId: newId,
        isAltDuplicate: true,
        startX: e.clientX,
        origStart: cue.start,
        origEnd: cue.end,
      });
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    onSelectCue(cue.id);
    onSelectClip(null);
    setDragState({
      kind,
      cueId: cue.id,
      startX: e.clientX,
      origStart: cue.start,
      origEnd: cue.end,
    });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const startCueJointDrag = (
    e: React.PointerEvent,
    leftCue: CaptionCue,
    rightCue: CaptionCue
  ) => {
    e.stopPropagation();
    onSelectCue(leftCue.id);
    onSelectClip(null);
    setDragState({
      kind: "cue-joint",
      cueId: leftCue.id,
      nextCueId: rightCue.id,
      startX: e.clientX,
      origStart: leftCue.start,
      origEnd: leftCue.end,
      origNextStart: rightCue.start,
      origNextEnd: rightCue.end,
    });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const startCoverResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    setDragState({
      kind: "cover-end",
      startX: e.clientX,
      origStart: 0,
      origEnd: coverDuration,
    });
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const fitTimeline = () => {
    if (!scrollRef.current) return;
    const headerW = window.innerWidth < 640 ? 92 : TRACK_HEADER_W;
    const avail = Math.max(260, scrollRef.current.clientWidth - headerW - 32);
    setPxPerSec(clamp(Math.floor(avail / Math.max(4, totalDuration)), 18, 120));
  };

  // Show transition popover for clicked cut junction OR selected non-first clip
  const activeTransitionClip = openTransClipId
    ? project.clips.find((c) => c.id === openTransClipId) || null
    : null;

  const editingCue = editingCueId
    ? project.cues.find((c) => c.id === editingCueId) || null
    : null;

  const selectedSegmentIdx = selectedClipId
    ? segments.findIndex((s) => s.clip.id === selectedClipId)
    : -1;
  const toolbarTransitionClip =
    selectedSegmentIdx > 0 ? segments[selectedSegmentIdx]?.clip || null : null;

  const renderVolumeEnvelopeOverlay = (
    trackKind: AudioTrackKind,
    envelope: AudioVolumeEnvelope,
    sortedKfs: VolumeKeyframe[],
    laneHeight: number,
    maxDur: number,
    defaultVol: number,
    palette: {
      strokeLight: string;
      strokeDark: string;
      fillLight: string;
      fillDark: string;
      diamondBg: string;
    }
  ) => {
    const padY = 10;
    const innerH = Math.max(12, laneHeight - padY * 2);
    const endX = Math.min(trackWidth, Math.max(0.1, maxDur) * pxPerSec);
    const baseVol = clamp(envelope.volume ?? defaultVol, 0, 1);
    const volToY = (v: number) => padY + (1 - clamp(v, 0, 1)) * innerH;

    const linePoints: Array<{ x: number; y: number }> =
      sortedKfs.length === 0
        ? [
            { x: 0, y: volToY(baseVol) },
            { x: endX, y: volToY(baseVol) },
          ]
        : [
            { x: 0, y: volToY(sortedKfs[0].volume) },
            ...sortedKfs.map((kf) => ({
              x: clamp(kf.time * pxPerSec, 0, endX),
              y: volToY(kf.volume),
            })),
            {
              x: endX,
              y: volToY(sortedKfs[sortedKfs.length - 1].volume),
            },
          ];

    const polylinePts = linePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPts = `0,${laneHeight} ${polylinePts} ${endX.toFixed(1)},${laneHeight}`;
    const strokeColor = envelope.muted
      ? "#64748B"
      : theme === "light"
      ? palette.strokeLight
      : palette.strokeDark;
    const fillColor = envelope.muted
      ? "rgba(100,116,139,0.06)"
      : theme === "light"
      ? palette.fillLight
      : palette.fillDark;

    return (
      <>
        {/* 50% Guide */}
        <div
          className="absolute left-0 right-0 border-t border-dashed border-white/[0.06] pointer-events-none"
          style={{ top: `${volToY(0.5)}px` }}
        />
        {/* Volume Automation SVG Area + Visible Line + Draggable Segment Hit Targets */}
        <svg
          width={trackWidth}
          height={laneHeight}
          className="absolute inset-0 pointer-events-none"
        >
          <polygon points={areaPts} fill={fillColor} />
          <polyline
            points={polylinePts}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          {linePoints.slice(0, -1).map((p1, idx) => {
            const p2 = linePoints[idx + 1];
            const isHovered =
              hoveredLineSeg?.track === trackKind && hoveredLineSeg.segIdx === idx;
            const isDraggingThis =
              dragState?.kind === "volume-line" &&
              dragState.trackKind === trackKind &&
              dragState.segIdx === idx;

            return (
              <g key={`${trackKind}-seg-${idx}`}>
                {(isHovered || isDraggingThis) && (
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={strokeColor}
                    strokeWidth={4}
                    strokeOpacity={0.55}
                    className="pointer-events-none"
                  />
                )}
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="transparent"
                  strokeWidth={14}
                  className="pointer-events-auto cursor-ns-resize"
                  onPointerEnter={() => setHoveredLineSeg({ track: trackKind, segIdx: idx })}
                  onPointerLeave={() =>
                    setHoveredLineSeg((prev) =>
                      prev && prev.track === trackKind && prev.segIdx === idx ? null : prev
                    )
                  }
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setSelectedKeyframe(null);
                    setDragState({
                      kind: "volume-line",
                      trackKind,
                      segIdx: idx,
                      laneHeight,
                      origKeyframes: sortedKfs.map((kf) => ({ ...kf })),
                      startX: e.clientX,
                      startY: e.clientY,
                      origStart: baseVol,
                      origEnd: baseVol,
                    });
                    const rect = getLaneRef(trackKind)?.getBoundingClientRect();
                    setLineDragBadge({
                      track: trackKind,
                      x: rect ? clamp(e.clientX - rect.left, 16, trackWidth - 16) : 40,
                      vol:
                        sortedKfs.length === 0
                          ? baseVol
                          : idx <= 0
                          ? sortedKfs[0].volume
                          : idx >= sortedKfs.length
                          ? sortedKfs[sortedKfs.length - 1].volume
                          : (sortedKfs[idx - 1].volume + sortedKfs[idx].volume) / 2,
                    });
                    try {
                      (e.currentTarget as unknown as HTMLElement).setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }}
                />
              </g>
            );
          })}
        </svg>

        {/* Live Vertical Line Drag Readout */}
        {lineDragBadge?.track === trackKind && (
          <div
            className="absolute top-1 z-30 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/85 border border-white/15 font-mono-tabular text-[9px] text-amber-200 pointer-events-none whitespace-nowrap"
            style={{ left: `${lineDragBadge.x}px` }}
          >
            {Math.round(lineDragBadge.vol * 100)}%
          </div>
        )}

        {/* Interactive Draggable Keyframe Diamonds (above playhead hitbox z-40 so always clickable/deletable) */}
        {sortedKfs.map((kf) => {
          const left = clamp(kf.time * pxPerSec, 7, Math.max(7, endX));
          const top = volToY(kf.volume);
          const isSel =
            selectedKeyframe?.track === trackKind && selectedKeyframe.id === kf.id;
          const isDragging =
            dragState?.kind === "audio-kf" &&
            dragState.trackKind === trackKind &&
            dragState.kfId === kf.id;
          const showBelow = top < 28;
          const badgeOffsetX = Math.max(40, Math.min(trackWidth - 44, left));

          return (
            <div key={kf.id}>
              <div
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  e.preventDefault();
                  setSelectedKeyframe({ track: trackKind, id: kf.id });
                  onSelectCue(null);
                  onSelectClip(null);
                  setDragState({
                    kind: "audio-kf",
                    trackKind,
                    kfId: kf.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origStart: kf.time,
                    origEnd: kf.volume,
                  });
                  try {
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setDragState(null);
                  onDeleteAudioKeyframe(trackKind, kf.id);
                  if (isSel) setSelectedKeyframe(null);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragState(null);
                  onDeleteAudioKeyframe(trackKind, kf.id);
                  if (isSel) setSelectedKeyframe(null);
                }}
                className={`absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rotate-45 rounded-[2px] border z-[45] cursor-move transition-transform ${
                  isDragging
                    ? "bg-amber-400 border-amber-100 scale-125 shadow-[0_0_8px_rgba(251,191,36,0.9)]"
                    : isSel
                    ? "bg-amber-400 border-white scale-115 shadow-[0_0_6px_rgba(251,191,36,0.6)]"
                    : `${palette.diamondBg} border-zinc-950 hover:scale-125 hover:bg-amber-300`
                }`}
                style={{ left: `${left}px`, top: `${top}px` }}
                title={`Volume: ${Math.round(kf.volume * 100)}% em ${kf.time.toFixed(2)}s — arraste para ajustar · Delete/duplo clique/botão direito remove`}
              />
              {(isDragging || isSel) && (
                <div
                  className="absolute -translate-x-1/2 z-[46] flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/90 border border-white/15 font-mono-tabular text-[9px] text-amber-200 whitespace-nowrap shadow-lg"
                  style={{
                    left: `${badgeOffsetX}px`,
                    top: showBelow ? `${top + 11}px` : `${top - 25}px`,
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <span>
                    {Math.round(kf.volume * 100)}% · {kf.time.toFixed(1)}s
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteAudioKeyframe(trackKind, kf.id);
                      setSelectedKeyframe(null);
                    }}
                    className="p-0.5 -mr-0.5 rounded text-rose-400 hover:text-rose-200 hover:bg-rose-500/20 transition-colors"
                    title="Remover keyframe"
                    aria-label="Remover keyframe"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </>
    );
  };

  const overlaysList: OverlayItem[] = project.overlays || [];
  const hasSelection = Boolean(selectedCueId || selectedClipId || selectedOverlayId || selectedKeyframe);

  return (
    <div
      className={`flex flex-col bg-[#111317] border-t border-white/[0.08] select-none shrink-0 relative ${className}`}
      style={{
        height: `${238 + audioHeight + soundtrackHeight + sfxHeight}px`,
        maxHeight: "68vh",
      }}
      onPointerDownCapture={(e) => {
        if (!editingCueId) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-cue-editor="true"]')) return;
        setEditingCueId(null);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Top Drag Handle to Resize Audio Timeline Height */}
      <div
        onPointerDown={startAudioHeightResize}
        onDoubleClick={() => setAudioHeight(64)}
        className="absolute -top-1 left-0 right-0 h-2 cursor-ns-resize z-40 group flex items-center justify-center"
        title="Arraste para ajustar a altura da timeline de áudio (clique duplo restaura)"
      >
        <div className="w-16 h-0.5 rounded-full bg-white/0 group-hover:bg-amber-400/70 transition-colors" />
      </div>
      {/* Floating CTA Outro Chooser Popover (triggered by "+" at end of Video track) */}
      {openOutroMenu && (
        <div
          className="fixed sm:absolute bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-[calc(100%+8px)] z-50 sm:w-72 p-3.5 rounded-xl bg-[#171A21] border border-white/[0.12] shadow-2xl space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              Finalização de vídeo (CTA)
            </span>
            <button
              onClick={() => setOpenOutroMenu(false)}
              className="text-zinc-500 hover:text-zinc-200 p-0.5"
              aria-label="Fechar opções de finalização"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-zinc-400 leading-snug">
            Escolha como encerrar seu vídeo com uma chamada para ação:
          </p>
          <div className="grid grid-cols-1 gap-1.5">
            <button
              onClick={() => {
                setOpenOutroMenu(false);
                onChooseOutroMode("video");
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#0F1115] border border-white/[0.08] hover:border-emerald-400/70 text-left transition-colors"
            >
              <Film className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <p className="text-xs font-medium text-zinc-100">Outro vídeo</p>
                <p className="text-[10px] text-zinc-400">Anexar clipe de encerramento ou vinheta</p>
              </div>
            </button>
            <button
              onClick={() => {
                setOpenOutroMenu(false);
                onChooseOutroMode("image");
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#0F1115] border border-white/[0.08] hover:border-emerald-400/70 text-left transition-colors"
            >
              <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <p className="text-xs font-medium text-zinc-100">Imagem</p>
                <p className="text-[10px] text-zinc-400">Card com foto ou arte + texto opcional</p>
              </div>
            </button>
            <button
              onClick={() => {
                setOpenOutroMenu(false);
                onChooseOutroMode("text");
              }}
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#0F1115] border border-white/[0.08] hover:border-emerald-400/70 text-left transition-colors"
            >
              <Type className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <p className="text-xs font-medium text-zinc-100">Texto (estilo capa)</p>
                <p className="text-[10px] text-zinc-400">Fontes, cores, fundos e texturas independentes</p>
              </div>
            </button>
          </div>
          {project.outro?.enabled && (
            <button
              onClick={() => {
                setOpenOutroMenu(false);
                onRemoveOutro();
              }}
              className="w-full py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/15 text-zinc-300 hover:text-rose-300 text-xs font-medium transition-colors"
            >
              Remover finalização CTA
            </button>
          )}
        </div>
      )}

      {/* Floating Video -> CTA Transition Popover */}
      {openOutroTrans && project.outro?.enabled && (
        <div
          className="fixed sm:absolute bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-[calc(100%+8px)] z-50 sm:w-72 p-3.5 rounded-xl bg-[#171A21] border border-white/[0.12] shadow-2xl space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
              Transição para o CTA final
            </span>
            <button
              onClick={() => setOpenOutroTrans(false)}
              className="text-zinc-500 hover:text-zinc-200 p-0.5"
              aria-label="Fechar transição do CTA"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {COVER_TRANSITION_OPTIONS.map((t) => {
              const isActive = project.outro.transition === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => onUpdateOutroTransition(t.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium text-left border transition-colors ${
                    isActive
                      ? "bg-amber-500/20 border-amber-400/70 text-amber-200"
                      : "bg-[#0F1115] border-white/[0.07] text-zinc-300 hover:border-white/25"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating Caption Text Editor Popover (double-click on timeline caption) */}
      {editingCue && (
        <div
          data-cue-editor="true"
          className="fixed sm:absolute bottom-3 left-3 right-3 sm:left-36 sm:right-auto sm:bottom-[calc(100%+8px)] z-50 sm:w-80 p-3.5 rounded-xl bg-[#171A21] border border-white/[0.12] shadow-2xl space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-indigo-400" />
              Editar legenda
            </span>
            <button
              type="button"
              onClick={() => setEditingCueId(null)}
              className="text-zinc-500 hover:text-zinc-200 p-0.5"
              aria-label="Fechar editor rápido de legenda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <textarea
            ref={editCueTextareaRef}
            rows={3}
            value={editingCue.text}
            onChange={(e) => onUpdateCueText(editingCue.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setEditingCueId(null);
              } else if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                setEditingCueId(null);
              }
            }}
            placeholder="Digite o texto da legenda..."
            className="w-full rounded-lg bg-[#0F1115] border border-white/[0.1] px-2.5 py-2 text-sm text-zinc-100 leading-snug resize-none focus:outline-none focus:border-indigo-400/80"
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] text-zinc-400">
              <input
                type="number"
                step="0.1"
                min="0"
                value={editingCue.start}
                onChange={(e) =>
                  onMoveOrResizeCue(editingCue.id, Number(e.target.value), editingCue.end)
                }
                className="w-14 bg-[#0F1115] border border-white/[0.08] rounded px-1.5 py-1 text-zinc-200 focus:outline-none focus:border-indigo-400/70"
                aria-label="Início da legenda"
              />
              <span className="text-zinc-600">→</span>
              <input
                type="number"
                step="0.1"
                min="0.2"
                value={editingCue.end}
                onChange={(e) =>
                  onMoveOrResizeCue(editingCue.id, editingCue.start, Number(e.target.value))
                }
                className="w-14 bg-[#0F1115] border border-white/[0.08] rounded px-1.5 py-1 text-zinc-200 focus:outline-none focus:border-indigo-400/70"
                aria-label="Fim da legenda"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onDeleteCue(editingCue.id);
                  setEditingCueId(null);
                }}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                title="Excluir legenda"
                aria-label="Excluir legenda"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditingCueId(null)}
                className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors"
              >
                Concluir
              </button>
            </div>
          </div>
          <p className="text-[10px] text-zinc-500 leading-none">
            Enter para concluir · Shift+Enter nova linha · Esc fechar
          </p>
        </div>
      )}

      {/* Floating Cover -> Video Transition Popover */}
      {openCoverTrans && project.cover.enabled && (
        <div
          className="fixed sm:absolute bottom-3 left-3 right-3 sm:left-36 sm:right-auto sm:bottom-[calc(100%+8px)] z-50 sm:w-72 p-3.5 rounded-xl bg-[#171A21] border border-white/[0.12] shadow-2xl space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5 text-amber-400" />
              Transição da capa para o vídeo
            </span>
            <button
              onClick={() => setOpenCoverTrans(false)}
              className="text-zinc-500 hover:text-zinc-200 p-0.5"
              aria-label="Fechar painel de transição da capa"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {COVER_TRANSITION_OPTIONS.map((t) => {
              const isActive = project.cover.transition === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => onUpdateCoverTransition(t.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium text-left border transition-colors ${
                    isActive
                      ? "bg-amber-500/20 border-amber-400/70 text-amber-200"
                      : "bg-[#0F1115] border-white/[0.07] text-zinc-300 hover:border-white/25"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => {
              onToggleCoverEnabled(false);
              setOpenCoverTrans(false);
            }}
            className="w-full py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/15 text-zinc-300 hover:text-rose-300 text-xs font-medium transition-colors"
          >
            Remover capa (sem capa)
          </button>
        </div>
      )}

      {/* Floating Transition Editor Popover */}
      {activeTransitionClip && (
        <div
          className="fixed sm:absolute bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-[calc(100%+8px)] z-50 sm:w-72 p-3.5 rounded-lg bg-[#171A21] border border-white/[0.12] shadow-2xl space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5 text-amber-400" />
              Transição do corte
            </span>
            <button
              onClick={() => setOpenTransClipId(null)}
              className="text-zinc-500 hover:text-zinc-200 p-0.5"
              aria-label="Fechar painel de transição"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {TRANSITION_OPTIONS.map((t) => {
              const isActive = activeTransitionClip.transitionIn === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() =>
                    onUpdateClipTransition(
                      activeTransitionClip.id,
                      t.id,
                      activeTransitionClip.transitionDuration
                    )
                  }
                  className={`px-2.5 py-1.5 rounded text-xs font-medium text-left border transition-colors ${
                    isActive
                      ? "bg-amber-500/20 border-amber-400/70 text-amber-200"
                      : "bg-[#0F1115] border-white/[0.07] text-zinc-300 hover:border-white/25"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {activeTransitionClip.transitionIn !== "none" && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-zinc-400">Duração</span>
                <span className="font-mono-tabular text-zinc-200">
                  {activeTransitionClip.transitionDuration.toFixed(2)}s
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.2}
                step={0.05}
                value={activeTransitionClip.transitionDuration}
                onChange={(e) =>
                  onUpdateClipTransition(
                    activeTransitionClip.id,
                    activeTransitionClip.transitionIn,
                    Number(e.target.value)
                  )
                }
                className="studio-range w-full"
              />
            </div>
          )}

          <button
            onClick={() => {
              onApplyTransitionAll(
                activeTransitionClip.transitionIn,
                activeTransitionClip.transitionDuration
              );
              setOpenTransClipId(null);
            }}
            className="w-full py-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 text-xs font-medium transition-colors"
          >
            Aplicar a todos os cortes
          </button>
        </div>
      )}

      {/* Timeline Action Toolbar */}
      <div className="h-10 px-2 sm:px-3 border-b border-white/[0.06] flex items-center justify-between gap-2 sm:gap-3 shrink-0 bg-[#14161B]">
        <div className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-30 transition-colors"
            title="Desfazer (Ctrl+Z)"
            aria-label="Desfazer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-30 transition-colors"
            title="Refazer (Ctrl+Y / Ctrl+Shift+Z)"
            aria-label="Refazer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-white/10 mx-1.5" />

          <button
            onClick={onSplitClipAtPlayhead}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0"
            title="Cortar clipe no cursor (atalho C)"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            Cortar <span className="text-zinc-500 font-mono-tabular text-[10px]">C</span>
          </button>

          <button
            onClick={onSplitCueAtPlayhead}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-zinc-300 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0"
            title="Dividir legenda no cursor (atalho T)"
          >
            <Type className="w-3.5 h-3.5 text-zinc-400" />
            Dividir <span className="text-zinc-500 font-mono-tabular text-[10px]">T</span>
          </button>

          <button
            onClick={onAddCueAtPlayhead}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-zinc-300 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-zinc-400" />
            Legenda
          </button>

          <button
            onClick={onDeleteSelected}
            disabled={!hasSelection}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-rose-300 hover:bg-rose-500/15 disabled:opacity-30 transition-colors whitespace-nowrap shrink-0"
            title="Deletar item selecionado (atalho Delete)"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Deletar <span className="text-rose-400/70 font-mono-tabular text-[10px]">Del</span>
          </button>

          {toolbarTransitionClip && (
            <button
              onClick={() =>
                setOpenTransClipId(
                  openTransClipId === toolbarTransitionClip.id ? null : toolbarTransitionClip.id
                )
              }
              className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0"
              title="Alterar transição de entrada deste corte"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              {TRANSITION_OPTIONS.find((t) => t.id === toolbarTransitionClip.transitionIn)?.label ||
                "Transição"}
            </button>
          )}

          {hasDeletedClips && (
            <button
              onClick={onRestoreDeletedClips}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-amber-300 hover:bg-amber-500/15 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar cortes
            </button>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {segments.length > 1 && (
            <button
              onClick={() => {
                const target = segments[1]?.clip;
                if (target) {
                  setOpenTransClipId(openTransClipId === target.id ? null : target.id);
                }
              }}
              className="hidden sm:flex items-center gap-1 px-2 py-0.5 mr-1 text-[11px] font-medium text-zinc-300 hover:text-amber-300 rounded hover:bg-white/[0.06] whitespace-nowrap shrink-0"
              title="Abrir opções de transição nos cortes"
            >
              <ArrowRightLeft className="w-3 h-3" />
              Transições
            </button>
          )}
          <button
            onClick={() => setPxPerSec((p) => clamp(p - 12, 18, 160))}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
            aria-label="Diminuir zoom"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={fitTimeline}
            className="px-2 py-0.5 text-[11px] font-medium text-zinc-400 hover:text-zinc-100 rounded hover:bg-white/[0.06]"
          >
            Ajustar
          </button>
          <button
            onClick={() => setPxPerSec((p) => clamp(p + 12, 18, 220))}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
            aria-label="Aumentar zoom"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {previewDockedRight && onRestoreDefaultLayout && (
            <>
              <div className="hidden lg:block w-px h-4 bg-white/10 mx-1 shrink-0" />
              <button
                onClick={onRestoreDefaultLayout}
                className="hidden lg:flex items-center justify-center p-1 rounded text-amber-400 bg-amber-400/15 hover:bg-amber-400/25 transition-colors shrink-0"
                title="Restaurar layout padrão"
                aria-label="Restaurar layout padrão"
              >
                <PanelBottom className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Scrollable Multi-Track Body */}
      <div ref={scrollRef} className="flex-1 overflow-auto relative flex">
        {/* Track Labels Sticky Column */}
        <div className="sticky left-0 z-30 shrink-0 w-[92px] sm:w-[128px] bg-[#14161B] border-r border-white/[0.07] flex flex-col">
          <div className="h-6 border-b border-white/[0.06]" />
          <div className="h-9 px-2 sm:px-3 border-b border-white/[0.05] flex items-center gap-1.5 sm:gap-2 text-[11px] font-medium text-zinc-400">
            <ImageIcon className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span className="truncate">Capa</span>
          </div>
          <div className="h-9 px-2 sm:px-2.5 border-b border-white/[0.05] bg-violet-500/[0.06] flex items-center justify-between gap-1 text-[11px] font-medium text-violet-300">
            <span className="flex items-center gap-1 sm:gap-1.5 min-w-0">
              <Layers className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span className="truncate">Sobrep.</span>
            </span>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                onClick={onOpenOverlayPicker}
                className="p-0.5 rounded text-violet-300 hover:text-violet-100 hover:bg-violet-500/20 transition-colors"
                title="Adicionar PNG, GIF ou buscar no Giphy"
                aria-label="Adicionar sobreposição"
              >
                <Plus className="w-3 h-3" />
              </button>
              {overlaysList.length > 0 && (
                <button
                  onClick={onClearOverlays}
                  className="p-0.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  title="Limpar sobreposições"
                  aria-label="Limpar sobreposições"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          <div className="h-11 px-2 sm:px-3 border-b border-white/[0.05] flex items-center justify-between gap-1 text-[11px] font-medium text-zinc-400">
            <span className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <Film className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="truncate">Vídeo</span>
            </span>
            {(project.clips.length > 0 || project.media.url !== null) && (
              <button
                onClick={onClearVideoTrack}
                className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                title="Limpar faixa de vídeo"
                aria-label="Limpar faixa de vídeo"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="h-11 px-2 sm:px-3 border-b border-white/[0.05] bg-indigo-500/[0.07] flex items-center justify-between gap-1 text-[11px] font-medium text-indigo-300">
            <span className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <Type className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">Legendas</span>
            </span>
            {project.cues.length > 0 && (
              <button
                onClick={onClearAllCues}
                className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                title="Limpar toda a faixa de legendas"
                aria-label="Limpar toda a faixa de legendas"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          <div
            className="px-2 sm:px-2.5 border-b border-white/[0.05] flex flex-col justify-center gap-1.5 text-[11px] font-medium text-zinc-400"
            style={{ height: `${audioHeight}px` }}
          >
            <div className="flex items-center justify-between gap-0.5 sm:gap-1">
              <span className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <AudioLines className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                <span className="truncate">Áudio</span>
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  onClick={() => onToggleAudioMute("main")}
                  className={`p-0.5 rounded transition-colors ${
                    mainAudio.muted
                      ? "text-rose-400 bg-rose-500/15"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]"
                  }`}
                  title={mainAudio.muted ? "Ativar som do vídeo" : "Silenciar áudio do vídeo"}
                  aria-label={mainAudio.muted ? "Ativar som do vídeo" : "Silenciar áudio do vídeo"}
                >
                  {mainAudio.muted ? (
                    <VolumeX className="w-3 h-3" />
                  ) : (
                    <Volume2 className="w-3 h-3" />
                  )}
                </button>
                <button
                  onClick={onClearMainAudio}
                  className="p-0.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  title="Deletar áudio da faixa"
                  aria-label="Deletar áudio da faixa"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1 pl-0.5" title="Volume do áudio do vídeo">
              <span className="font-mono-tabular text-[9px] text-zinc-400 w-7 shrink-0 leading-none">
                {Math.round((mainAudio.volume ?? 1) * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={mainAudio.volume ?? 1}
                onChange={(e) => onSetAudioBaseVolume("main", Number(e.target.value))}
                className="studio-range flex-1 min-w-0"
                aria-label="Volume do áudio do vídeo"
              />
            </div>
          </div>

          {/* Track 5 Header: Trilha (Música / Keyframes de Volume) */}
          <div
            className="px-2 sm:px-2.5 border-b border-white/[0.05] flex flex-col justify-center gap-1 text-[11px] font-medium text-emerald-300/90 bg-emerald-500/[0.05]"
            style={{ height: `${soundtrackHeight}px` }}
          >
            <div className="flex items-center justify-between gap-0.5 sm:gap-1">
              <span className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">Trilha</span>
              </span>
              {hasSoundtrack ? (
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() => onToggleAudioMute("soundtrack")}
                    className={`p-0.5 rounded transition-colors ${
                      soundtrack?.muted
                        ? "text-rose-400 bg-rose-500/15"
                        : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]"
                    }`}
                    title={soundtrack?.muted ? "Ativar som da trilha" : "Silenciar trilha"}
                    aria-label={soundtrack?.muted ? "Ativar som da trilha" : "Silenciar trilha"}
                  >
                    {soundtrack?.muted ? (
                      <VolumeX className="w-3 h-3" />
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    onClick={() => {
                      if (selectedKeyframe?.track === "soundtrack") setSelectedKeyframe(null);
                      onClearSoundtrack();
                    }}
                    className="p-0.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    title="Remover trilha"
                    aria-label="Remover trilha"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={onOpenSoundtrackPicker}
                  className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 transition-colors shrink-0"
                  title="Inserir áudio de trilha sonora"
                >
                  + Áudio
                </button>
              )}
            </div>
            {hasSoundtrack && (
              <div className="flex items-center justify-between gap-1 pl-0.5">
                {selectedSoundtrackKf ? (
                  <>
                    <span className="font-mono-tabular text-[9px] text-emerald-200 leading-none">
                      KF {Math.round(selectedSoundtrackKf.volume * 100)}%
                    </span>
                    <button
                      onClick={() => {
                        onDeleteAudioKeyframe("soundtrack", selectedSoundtrackKf.id);
                        setSelectedKeyframe(null);
                      }}
                      className="text-[9px] text-rose-400 hover:text-rose-300 leading-none"
                      title="Remover keyframe selecionado"
                    >
                      remover
                    </button>
                  </>
                ) : (
                  <label className="flex items-center gap-1 w-full" title="Volume base da trilha">
                    <span className="font-mono-tabular text-[9px] text-zinc-400 w-7 shrink-0 leading-none">
                      {Math.round((soundtrack?.volume ?? 0.35) * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={soundtrack?.volume ?? 0.35}
                      onChange={(e) => onSetAudioBaseVolume("soundtrack", Number(e.target.value))}
                      className="studio-range flex-1 min-w-0"
                    />
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Track 6 Header: Efeitos (SFX / Keyframes de Volume) */}
          <div
            className="px-2 sm:px-2.5 flex flex-col justify-center gap-1 text-[11px] font-medium text-sky-300/90 bg-sky-500/[0.05]"
            style={{ height: `${sfxHeight}px` }}
          >
            <div className="flex items-center justify-between gap-0.5 sm:gap-1">
              <span className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="truncate">Efeitos</span>
              </span>
              {hasSfx ? (
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() => onToggleAudioMute("sfx")}
                    className={`p-0.5 rounded transition-colors ${
                      sfx?.muted
                        ? "text-rose-400 bg-rose-500/15"
                        : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]"
                    }`}
                    title={sfx?.muted ? "Ativar som dos efeitos" : "Silenciar efeitos"}
                    aria-label={sfx?.muted ? "Ativar som dos efeitos" : "Silenciar efeitos"}
                  >
                    {sfx?.muted ? (
                      <VolumeX className="w-3 h-3" />
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    onClick={() => {
                      if (selectedKeyframe?.track === "sfx") setSelectedKeyframe(null);
                      onClearSfx();
                    }}
                    className="p-0.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    title="Remover efeitos"
                    aria-label="Remover efeitos"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={onOpenSfxPicker}
                  className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 transition-colors shrink-0"
                  title="Inserir áudio de efeitos sonoros"
                >
                  + Áudio
                </button>
              )}
            </div>
            {hasSfx && (
              <div className="flex items-center justify-between gap-1 pl-0.5">
                {selectedSfxKf ? (
                  <>
                    <span className="font-mono-tabular text-[9px] text-sky-200 leading-none">
                      KF {Math.round(selectedSfxKf.volume * 100)}%
                    </span>
                    <button
                      onClick={() => {
                        onDeleteAudioKeyframe("sfx", selectedSfxKf.id);
                        setSelectedKeyframe(null);
                      }}
                      className="text-[9px] text-rose-400 hover:text-rose-300 leading-none"
                      title="Remover keyframe selecionado"
                    >
                      remover
                    </button>
                  </>
                ) : (
                  <label className="flex items-center gap-1 w-full" title="Volume base dos efeitos">
                    <span className="font-mono-tabular text-[9px] text-zinc-400 w-7 shrink-0 leading-none">
                      {Math.round((sfx?.volume ?? 0.75) * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={sfx?.volume ?? 0.75}
                      onChange={(e) => onSetAudioBaseVolume("sfx", Number(e.target.value))}
                      className="studio-range flex-1 min-w-0"
                    />
                  </label>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Tracks Canvas */}
        <div ref={tracksCanvasRef} className="relative flex-1" style={{ minWidth: `${trackWidth}px` }}>
          {/* Ruler */}
          <div
            onPointerDown={handleRulerPointerDown}
            className="h-6 border-b border-white/[0.06] relative cursor-ew-resize bg-[#0F1115]"
          >
            {rulerTicks.map((sec) => (
              <div
                key={sec}
                className="absolute top-0 bottom-0 flex flex-col justify-between"
                style={{ left: `${sec * pxPerSec}px` }}
              >
                <span className="font-mono-tabular text-[10px] text-zinc-500 pl-1 leading-none pt-1">
                  {formatRulerTime(sec)}
                </span>
                <div className="w-px h-2 bg-white/15" />
              </div>
            ))}
          </div>

          {/* Track 1: Capa */}
          <div className="h-9 border-b border-white/[0.05] relative bg-[#0D0E11]/60">
            {project.cover.enabled ? (
              <>
                <div
                  onClick={() => onSeek(0)}
                  className="absolute top-1.5 bottom-1.5 left-0 rounded-md bg-amber-500/20 border border-amber-400/50 flex items-center px-2.5 text-[11px] font-medium text-amber-200 overflow-hidden cursor-pointer"
                  style={{ width: `${Math.max(48, coverDuration * pxPerSec)}px` }}
                >
                  <span className="truncate pr-3">Capa ({coverDuration.toFixed(1)}s)</span>
                  <div
                    onPointerDown={startCoverResize}
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60"
                    title="Arrastar para alterar duração da capa"
                  />
                </div>
                {/* Clickable Cover -> Video Transition Junction */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenTransClipId(null);
                    setOpenCoverTrans((v) => !v);
                  }}
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-6 h-6 rounded flex items-center justify-center border transition-colors ${
                    project.cover.transition !== "none"
                      ? "bg-amber-500 text-zinc-950 border-amber-300"
                      : "bg-[#1B1E25] text-zinc-300 border-white/25 hover:border-amber-400 hover:text-amber-300"
                  }`}
                  style={{ left: `${Math.max(48, coverDuration * pxPerSec)}px` }}
                  title={`Transição da capa: ${
                    COVER_TRANSITION_OPTIONS.find((t) => t.id === project.cover.transition)
                      ?.label || "Fade suave"
                  } (clique para alterar)`}
                  aria-label="Editar transição da capa para o vídeo"
                >
                  <ArrowRightLeft className="w-3 h-3" />
                </button>
              </>
            ) : (
              <div className="h-full flex items-center px-3 gap-2 text-[11px] text-zinc-500">
                <span>Sem capa</span>
                <button
                  onClick={() => onToggleCoverEnabled(true)}
                  className="text-amber-400 hover:text-amber-300 font-medium"
                >
                  + Ativar capa
                </button>
              </div>
            )}
          </div>

          {/* Track 1.5: Sobreposições (PNG, GIF, Stickers, Giphy) */}
          <div className="h-9 border-b border-white/[0.05] relative bg-violet-500/[0.03]">
            {overlaysList.length === 0 ? (
              <button
                type="button"
                onClick={onOpenOverlayPicker}
                className="w-full h-full px-3 flex items-center gap-1.5 text-[11px] text-violet-300/75 hover:text-violet-200 hover:bg-violet-500/[0.06] transition-colors text-left"
              >
                <Plus className="w-3 h-3 shrink-0" />
                <span className="truncate">Adicionar PNG, GIF ou Giphy</span>
              </button>
            ) : (
              overlaysList.map((ov) => {
                const isSel = selectedOverlayId === ov.id;
                const left = ov.start * pxPerSec;
                const width = Math.max(30, (ov.end - ov.start) * pxPerSec);
                return (
                  <div
                    key={ov.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectOverlay(ov.id);
                      onSelectCue(null);
                      onSelectClip(null);
                      setSelectedKeyframe(null);
                      if (timelineTime < ov.start || timelineTime > ov.end) {
                        onSeek(ov.start + Math.min(0.1, (ov.end - ov.start) / 2));
                      }
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectOverlay(ov.id);
                      onSelectCue(null);
                      onSelectClip(null);
                      setSelectedKeyframe(null);
                      setDragState({
                        kind: "overlay-move",
                        overlayId: ov.id,
                        startX: e.clientX,
                        origStart: ov.start,
                        origEnd: ov.end,
                      });
                      try {
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }}
                    className={`absolute top-1 bottom-1 rounded-md border px-1.5 flex items-center gap-1.5 text-[10px] font-medium overflow-hidden cursor-grab active:cursor-grabbing transition-colors ${
                      isSel
                        ? "bg-violet-500/35 border-violet-300 text-violet-50 z-10 shadow-sm"
                        : "bg-violet-500/20 border-violet-400/50 text-violet-100 hover:border-violet-300"
                    }`}
                    style={{ left: `${left}px`, width: `${width}px` }}
                    title={`${ov.name} (${ov.start.toFixed(1)}s – ${ov.end.toFixed(1)}s) — arraste para mover ou nas bordas para ajustar duração`}
                  >
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectOverlay(ov.id);
                        setDragState({
                          kind: "overlay-left",
                          overlayId: ov.id,
                          startX: e.clientX,
                          origStart: ov.start,
                          origEnd: ov.end,
                        });
                        try {
                          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        } catch {
                          // ignore
                        }
                      }}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-violet-300/60"
                    />
                    <img
                      src={ov.url}
                      alt=""
                      className="w-5 h-5 rounded-sm object-contain bg-black/30 shrink-0 pointer-events-none"
                    />
                    <span className="truncate flex-1">{ov.name}</span>
                    <span className="font-mono-tabular text-[9px] opacity-75 shrink-0 pr-1">
                      {(ov.end - ov.start).toFixed(1)}s
                    </span>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectOverlay(ov.id);
                        setDragState({
                          kind: "overlay-right",
                          overlayId: ov.id,
                          startX: e.clientX,
                          origStart: ov.start,
                          origEnd: ov.end,
                        });
                        try {
                          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        } catch {
                          // ignore
                        }
                      }}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-violet-300/60"
                    />
                  </div>
                );
              })
            )}
          </div>

          {/* Track 2: Vídeo / Clipes com cortes e transições */}
          <div className="h-11 border-b border-white/[0.05] relative bg-[#0D0E11]/40">
            {segments.length === 0 ? (
              <div className="h-full flex items-center px-3 gap-2 text-[11px] text-zinc-500">
                <span>Sem vídeo</span>
                <button
                  onClick={onOpenMediaPicker}
                  className="text-amber-400 hover:text-amber-300 font-medium"
                >
                  + Importar vídeo
                </button>
              </div>
            ) : null}
            {segments.map((seg, idx) => {
              const isSelected = selectedClipId === seg.clip.id;
              const left = seg.timelineStart * pxPerSec;
              const width = Math.max(24, seg.duration * pxPerSec);
              const hasTrans = seg.clip.transitionIn !== "none";

              return (
                <div key={seg.clip.id}>
                  <div
                    onClick={() => {
                      onSelectClip(seg.clip.id);
                      onSelectCue(null);
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md border px-2.5 flex items-center justify-between text-xs overflow-hidden cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-zinc-700/80 border-amber-400 text-zinc-50"
                        : "bg-[#1D2029] border-white/[0.1] text-zinc-200 hover:border-white/25"
                    }`}
                    style={{ left: `${left}px`, width: `${width - 2}px` }}
                  >
                    <span className="truncate font-medium text-[11px]">{seg.clip.label}</span>
                    <span className="font-mono-tabular text-[10px] text-zinc-400 ml-2 shrink-0">
                      {seg.duration.toFixed(1)}s
                    </span>
                  </div>

                  {/* Clickable Transition Junction */}
                  {idx > 0 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenTransClipId(openTransClipId === seg.clip.id ? null : seg.clip.id);
                      }}
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-6 h-6 rounded flex items-center justify-center border transition-colors ${
                        hasTrans
                          ? "bg-amber-500 text-zinc-950 border-amber-300"
                          : "bg-[#1B1E25] text-zinc-300 border-white/25 hover:border-amber-400 hover:text-amber-300"
                      }`}
                      style={{ left: `${left}px` }}
                      title={`Transição: ${
                        TRANSITION_OPTIONS.find((t) => t.id === seg.clip.transitionIn)?.label ||
                        "Corte seco"
                      } (clique para editar)`}
                      aria-label="Editar transição entre clipes"
                    >
                      <ArrowRightLeft className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* CTA Outro Block (if enabled) */}
            {project.outro?.enabled && outroDuration > 0 && (
              <>
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(outroStart);
                    onOpenOutroEditor();
                  }}
                  className="absolute top-1.5 bottom-1.5 rounded-md bg-emerald-500/20 border border-emerald-400/60 px-2.5 flex items-center justify-between text-[11px] font-medium text-emerald-200 overflow-hidden cursor-pointer hover:border-emerald-300 transition-colors"
                  style={{
                    left: `${outroStart * pxPerSec}px`,
                    width: `${Math.max(54, outroDuration * pxPerSec)}px`,
                  }}
                  title="Clique para editar a finalização CTA"
                >
                  <span className="truncate pr-2">
                    CTA ·{" "}
                    {project.outro.mode === "video"
                      ? "Vídeo"
                      : project.outro.mode === "image"
                      ? "Imagem"
                      : "Texto"}
                  </span>
                  <span className="font-mono-tabular text-[10px] opacity-80 shrink-0 pr-1.5">
                    {outroDuration.toFixed(1)}s
                  </span>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragState({
                        kind: "outro-end",
                        startX: e.clientX,
                        origStart: outroStart,
                        origEnd: outroDuration,
                      });
                      try {
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }}
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-emerald-400/60"
                    title="Arrastar para alterar duração do CTA"
                  />
                </div>

                {/* Clickable Video -> CTA Transition Junction */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenCoverTrans(false);
                    setOpenTransClipId(null);
                    setOpenOutroMenu(false);
                    setOpenOutroTrans((v) => !v);
                  }}
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-6 h-6 rounded flex items-center justify-center border transition-colors ${
                    project.outro.transition !== "none"
                      ? "bg-emerald-500 text-zinc-950 border-emerald-300"
                      : "bg-[#1B1E25] text-zinc-300 border-white/25 hover:border-emerald-400 hover:text-emerald-300"
                  }`}
                  style={{ left: `${outroStart * pxPerSec}px` }}
                  title={`Transição para o CTA: ${
                    COVER_TRANSITION_OPTIONS.find((t) => t.id === project.outro.transition)?.label ||
                    "Fade suave"
                  } (clique para alterar)`}
                  aria-label="Editar transição para o CTA final"
                >
                  <ArrowRightLeft className="w-3 h-3" />
                </button>
              </>
            )}

            {/* "+" Button Before CTA Outro to Add More Videos */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onAppendVideo();
              }}
              className="absolute top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-lg bg-[#1B1E25] hover:bg-amber-500/25 border border-dashed border-amber-400/60 hover:border-amber-300 text-amber-300 flex items-center justify-center transition-colors shadow-sm"
              style={{
                left: `${
                  (project.outro?.enabled
                    ? outroStart + Math.max(54 / pxPerSec, outroDuration)
                    : outroStart) *
                    pxPerSec +
                  10
                }px`,
              }}
              title="Adicionar mais vídeos na timeline"
              aria-label="Adicionar mais vídeos na timeline"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            {/* "+" Button at End of Video Track to Add / Switch CTA Outro */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setOpenCoverTrans(false);
                setOpenTransClipId(null);
                setOpenOutroTrans(false);
                setOpenOutroMenu((v) => !v);
              }}
              className="absolute top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-lg bg-[#1B1E25] hover:bg-emerald-500/25 border border-dashed border-emerald-400/60 hover:border-emerald-300 text-emerald-300 flex items-center justify-center transition-colors shadow-sm"
              style={{
                left: `${
                  (project.outro?.enabled
                    ? outroStart + Math.max(54 / pxPerSec, outroDuration)
                    : outroStart) *
                    pxPerSec +
                  44
                }px`,
              }}
              title="Adicionar finalização de vídeo com CTA (vídeo, imagem ou texto)"
              aria-label="Adicionar finalização de vídeo com CTA"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Track 3: Legendas (Highlighted Indigo Lane · Draggable + Magnetic Snap + Double-Click!) */}
          <div
            className="h-11 border-b border-white/[0.05] relative bg-indigo-500/[0.07]"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                const rect = e.currentTarget.getBoundingClientRect();
                const tlT = (e.clientX - rect.left) / pxPerSec;
                onSeek(clamp(tlT, 0, totalDuration));
              }
            }}
          >
            {(() => {
              const sortedCues = [...project.cues].sort((a, b) => a.start - b.start);
              return sortedCues.map((cue, idx) => {
                const prevCue = idx > 0 ? sortedCues[idx - 1] : null;
                const nextCue = idx < sortedCues.length - 1 ? sortedCues[idx + 1] : null;
                const touchesPrev = Boolean(prevCue && Math.abs(cue.start - prevCue.end) <= 0.12);
                const touchesNext = Boolean(nextCue && Math.abs(nextCue.start - cue.end) <= 0.12);

                const tlStart = sourceToTimelineTime(cue.start);
                const tlEnd = sourceToTimelineTime(cue.end);
                const left = tlStart * pxPerSec;
                const width = Math.max(26, (tlEnd - tlStart) * pxPerSec);
                const isSelected = selectedCueId === cue.id;
                const isJointDragging =
                  dragState?.kind === "cue-joint" && dragState.cueId === cue.id;
                const seamLeft = nextCue
                  ? sourceToTimelineTime((cue.end + nextCue.start) / 2) * pxPerSec
                  : 0;

                return (
                  <div key={cue.id}>
                    <div
                      onPointerDown={(e) => startCueDrag(e, cue, "cue-move")}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setOpenCoverTrans(false);
                        setOpenTransClipId(null);
                        setOpenOutroMenu(false);
                        setOpenOutroTrans(false);
                        onSelectCue(cue.id);
                        setEditingCueId(cue.id);
                      }}
                      className={`group absolute top-1.5 bottom-1.5 rounded-md border px-2 flex items-center text-[11px] font-medium overflow-hidden cursor-grab active:cursor-grabbing transition-colors ${
                        dragState?.isAltDuplicate && dragState.cueId === cue.id
                          ? "z-20 bg-amber-500/45 border-amber-300 text-white ring-2 ring-amber-300/70"
                          : isSelected
                          ? "bg-indigo-500/50 border-indigo-300 text-white ring-1 ring-indigo-300/60"
                          : "bg-indigo-500/25 border-indigo-400/60 text-indigo-100 hover:bg-indigo-500/35 hover:border-indigo-300/80"
                      }`}
                      style={{ left: `${left}px`, width: `${width}px` }}
                      title={`${cue.text} — duplo clique editar · Alt+arrastar duplicar · Ctrl+C/V copiar/colar`}
                    >
                      {!touchesPrev && (
                        <div
                          onPointerDown={(e) => startCueDrag(e, cue, "cue-left")}
                          className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-indigo-300/80"
                        />
                      )}
                      <span className="truncate px-1">{cue.text}</span>
                      {!touchesNext && (
                        <div
                          onPointerDown={(e) => startCueDrag(e, cue, "cue-right")}
                          className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-indigo-300/80"
                        />
                      )}
                    </div>

                    {/* Shared Rolling Junction Handle (moves both touching captions simultaneously) */}
                    {touchesNext && nextCue && (
                      <div
                        onPointerDown={(e) => startCueJointDrag(e, cue, nextCue)}
                        className="group/joint absolute top-0.5 bottom-0.5 w-3 -ml-1.5 z-20 cursor-col-resize flex items-center justify-center"
                        style={{ left: `${seamLeft}px` }}
                        title="Arrastar encontro das duas legendas ao mesmo tempo (cola na agulha)"
                        aria-label="Arrastar encontro das duas legendas"
                      >
                        <div
                          className={`w-[3px] h-6 rounded-full transition-all ${
                            isJointDragging
                              ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)] scale-y-110"
                              : "bg-indigo-200/45 group-hover/joint:bg-amber-300 group-hover/joint:w-[4px] group-hover/joint:shadow-[0_0_6px_rgba(251,191,36,0.75)]"
                          }`}
                        />
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>

          {/* Track 4: Áudio do Vídeo / Forma de Onda com Keyframes de Volume */}
          <div
            ref={mainAudioLaneRef}
            className="relative bg-[#0B0C0F] border-b border-white/[0.05] cursor-crosshair overflow-hidden"
            style={{ height: `${audioHeight}px` }}
            onPointerDown={(e) => {
              if (e.detail >= 2) return;
              if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "CANVAS") {
                if (selectedKeyframe?.track === "main") setSelectedKeyframe(null);
                handleRulerPointerDown(e);
              }
            }}
            onDoubleClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const padY = 10;
              const innerH = Math.max(12, rect.height - padY * 2);
              const clickT = Number(clamp((e.clientX - rect.left) / pxPerSec, 0, Math.max(0.1, totalDuration)).toFixed(2));
              const relY = clamp((e.clientY - rect.top - padY) / innerH, 0, 1);
              const clickVol = Number((1 - relY).toFixed(2));
              const newId = onAddAudioKeyframe("main", clickT, clickVol);
              setSelectedKeyframe({ track: "main", id: newId });
            }}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const t = clamp((e.clientX - rect.left) / pxPerSec, 0, totalDuration);
              setAudioHoverTime(t);
            }}
            onMouseLeave={() => setAudioHoverTime(null)}
          >
            <canvas
              ref={waveformCanvasRef}
              className="block"
              style={{ width: `${trackWidth}px`, height: `${audioHeight}px` }}
            />
            {project.waveform.length === 0 && (
              <div className="absolute inset-0 flex items-center px-3 text-[11px] text-zinc-600 pointer-events-none">
                Sem áudio
              </div>
            )}
            {renderVolumeEnvelopeOverlay(
              "main",
              mainAudio,
              sortedMainKfs,
              audioHeight,
              totalDuration,
              1,
              {
                strokeLight: "#D97706",
                strokeDark: "#FBBF24",
                fillLight: "rgba(217,119,6,0.08)",
                fillDark: "rgba(251,191,36,0.08)",
                diamondBg: "bg-amber-400",
              }
            )}
            <div className="absolute bottom-1 right-2 text-[9px] text-zinc-500/80 pointer-events-none hidden sm:block">
              Arraste a linha para ajustar volume · duplo clique adiciona keyframe
            </div>
            {audioHoverTime !== null && !dragState && (
              <div
                className="absolute top-0 bottom-0 w-px bg-white/30 pointer-events-none"
                style={{ left: `${audioHoverTime * pxPerSec}px` }}
              >
                <span className="absolute top-1 left-1.5 px-1 py-0.5 rounded bg-black/80 border border-white/10 font-mono-tabular text-[9px] text-zinc-200 whitespace-nowrap leading-none">
                  {audioHoverTime.toFixed(2)}s
                </span>
              </div>
            )}
          </div>

          {/* Track 5: Trilha Sonora com Faixa de Volume por Keyframes */}
          <div
            ref={soundtrackLaneRef}
            className="relative bg-[#090D0B] border-b border-white/[0.05] overflow-hidden"
            style={{ height: `${soundtrackHeight}px` }}
            onClick={(e) => {
              if (!hasSoundtrack) return;
              if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "CANVAS") {
                if (selectedKeyframe?.track === "soundtrack") setSelectedKeyframe(null);
              }
            }}
            onDoubleClick={(e) => {
              if (!hasSoundtrack || !soundtrack) {
                onOpenSoundtrackPicker();
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const padY = 10;
              const innerH = Math.max(12, rect.height - padY * 2);
              const maxKfT = getMaxTrackDuration("soundtrack");
              const clickT = Number(clamp((e.clientX - rect.left) / pxPerSec, 0, maxKfT).toFixed(2));
              const relY = clamp((e.clientY - rect.top - padY) / innerH, 0, 1);
              const clickVol = Number((1 - relY).toFixed(2));
              const newId = onAddAudioKeyframe("soundtrack", clickT, clickVol);
              setSelectedKeyframe({ track: "soundtrack", id: newId });
            }}
          >
            {!hasSoundtrack ? (
              <button
                type="button"
                onClick={onOpenSoundtrackPicker}
                className="w-full h-full px-3 flex items-center gap-2 text-[11px] text-emerald-400/80 hover:text-emerald-300 hover:bg-emerald-500/[0.06] transition-colors text-left"
              >
                <Music className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Clique para inserir trilha sonora
                </span>
              </button>
            ) : (
              soundtrack && (
                <>
                  <canvas
                    ref={soundtrackCanvasRef}
                    className="block pointer-events-none"
                    style={{ width: `${trackWidth}px`, height: `${soundtrackHeight}px` }}
                  />
                  {renderVolumeEnvelopeOverlay(
                    "soundtrack",
                    soundtrack,
                    sortedSoundtrackKfs,
                    soundtrackHeight,
                    getMaxTrackDuration("soundtrack"),
                    0.35,
                    {
                      strokeLight: "#059669",
                      strokeDark: "#34D399",
                      fillLight: "rgba(5,150,105,0.12)",
                      fillDark: "rgba(52,211,153,0.14)",
                      diamondBg: "bg-emerald-400",
                    }
                  )}
                  <div className="absolute top-1 left-2 px-1.5 py-0.5 rounded bg-black/55 text-[9px] text-emerald-200/90 pointer-events-none flex items-center gap-1 max-w-[200px]">
                    <span className="truncate">{soundtrack.name || "Trilha sonora"}</span>
                    <span className="font-mono-tabular text-zinc-400 shrink-0">
                      {sortedSoundtrackKfs.length > 0
                        ? `${sortedSoundtrackKfs.length} KF`
                        : `${Math.round(clamp(soundtrack.volume ?? 0.35, 0, 1) * 100)}%`}
                    </span>
                  </div>
                  <div className="absolute bottom-1 right-2 text-[9px] text-zinc-500/80 pointer-events-none hidden sm:block">
                    Arraste a linha para volume · duplo clique adiciona KF · botão direito remove
                  </div>
                </>
              )
            )}
          </div>

          {/* Track 6: Efeitos Sonoros (SFX) com Faixa de Volume por Keyframes */}
          <div
            ref={sfxLaneRef}
            className="relative bg-[#090C0F] overflow-hidden"
            style={{ height: `${sfxHeight}px` }}
            onClick={(e) => {
              if (!hasSfx) return;
              if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "CANVAS") {
                if (selectedKeyframe?.track === "sfx") setSelectedKeyframe(null);
              }
            }}
            onDoubleClick={(e) => {
              if (!hasSfx || !sfx) {
                onOpenSfxPicker();
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const padY = 10;
              const innerH = Math.max(12, rect.height - padY * 2);
              const maxKfT = getMaxTrackDuration("sfx");
              const clickT = Number(clamp((e.clientX - rect.left) / pxPerSec, 0, maxKfT).toFixed(2));
              const relY = clamp((e.clientY - rect.top - padY) / innerH, 0, 1);
              const clickVol = Number((1 - relY).toFixed(2));
              const newId = onAddAudioKeyframe("sfx", clickT, clickVol);
              setSelectedKeyframe({ track: "sfx", id: newId });
            }}
          >
            {!hasSfx ? (
              <button
                type="button"
                onClick={onOpenSfxPicker}
                className="w-full h-full px-3 flex items-center gap-2 text-[11px] text-sky-400/80 hover:text-sky-300 hover:bg-sky-500/[0.06] transition-colors text-left"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Clique para inserir efeitos sonoros
                </span>
              </button>
            ) : (
              sfx && (
                <>
                  <canvas
                    ref={sfxCanvasRef}
                    className="block pointer-events-none"
                    style={{ width: `${trackWidth}px`, height: `${sfxHeight}px` }}
                  />
                  {renderVolumeEnvelopeOverlay(
                    "sfx",
                    sfx,
                    sortedSfxKfs,
                    sfxHeight,
                    getMaxTrackDuration("sfx"),
                    0.75,
                    {
                      strokeLight: "#0284C7",
                      strokeDark: "#38BDF8",
                      fillLight: "rgba(2,132,199,0.12)",
                      fillDark: "rgba(56,189,248,0.14)",
                      diamondBg: "bg-sky-400",
                    }
                  )}
                  <div className="absolute top-1 left-2 px-1.5 py-0.5 rounded bg-black/55 text-[9px] text-sky-200/90 pointer-events-none flex items-center gap-1 max-w-[200px]">
                    <span className="truncate">{sfx.name || "Efeitos sonoros"}</span>
                    <span className="font-mono-tabular text-zinc-400 shrink-0">
                      {sortedSfxKfs.length > 0
                        ? `${sortedSfxKfs.length} KF`
                        : `${Math.round(clamp(sfx.volume ?? 0.75, 0, 1) * 100)}%`}
                    </span>
                  </div>
                  <div className="absolute bottom-1 right-2 text-[9px] text-zinc-500/80 pointer-events-none hidden sm:block">
                    Arraste a linha para volume · duplo clique adiciona KF · botão direito remove
                  </div>
                </>
              )
            )}
          </div>

          {/* Magnetic Snap Guide Line */}
          {snapGuideTime !== null && (
            <div
              className="absolute top-6 bottom-0 w-px bg-amber-300/90 pointer-events-none z-30 shadow-[0_0_6px_rgba(251,191,36,0.75)]"
              style={{ left: `${snapGuideTime * pxPerSec}px` }}
            />
          )}

          {/* Vertical Playhead Line (head + full body draggable inside timeline) */}
          <div
            onPointerDown={startPlayheadDrag}
            className="absolute top-0 bottom-0 w-3 -ml-[6px] z-40 cursor-ew-resize group/playhead"
            style={{ left: `${timelineTime * pxPerSec}px` }}
            title="Arraste a agulha para navegar na timeline"
          >
            <div className="w-2.5 h-2.5 bg-amber-400 rotate-45 -mt-1 rounded-[1px] mx-auto pointer-events-none transition-transform group-hover/playhead:scale-125" />
            <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-px bg-amber-400 pointer-events-none transition-all group-hover/playhead:w-[2px] group-hover/playhead:shadow-[0_0_8px_rgba(251,191,36,0.9)]" />
          </div>
        </div>
      </div>
    </div>
  );
}
