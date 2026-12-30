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
  Minus,
} from "lucide-react";
import type {
  CaptionCue,
  CoverTransition,
  OutroMode,
  ProjectState,
  TimelineSegmentMap,
  TransitionType,
} from "../types";
import { COVER_TRANSITION_OPTIONS, TRANSITION_OPTIONS } from "../constants/presets";
import { clamp, formatRulerTime } from "../utils/time";

interface TimelineProps {
  project: ProjectState;
  theme?: "light" | "gray" | "dark";
  segments: TimelineSegmentMap[];
  coverDuration: number;
  outroStart: number;
  outroDuration: number;
  totalDuration: number;
  timelineTime: number;
  selectedCueId: string | null;
  selectedClipId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onSeek: (t: number) => void;
  onSelectCue: (id: string | null) => void;
  onDoubleClickCue: (id: string) => void;
  onSelectClip: (id: string | null) => void;
  onSplitClipAtPlayhead: () => void;
  onDeleteSelected: () => void;
  onClearVideoTrack: () => void;
  onOpenMediaPicker: () => void;
  onRestoreDeletedClips: () => void;
  onUpdateClipTransition: (clipId: string, transition: TransitionType, duration?: number) => void;
  onApplyTransitionAll: (transition: TransitionType, duration: number) => void;
  onAddCueAtPlayhead: () => void;
  onSplitCueAtPlayhead: () => void;
  onClearAllCues: () => void;
  onMoveOrResizeCue: (id: string, newStart: number, newEnd: number) => void;
  onMoveCueJoint: (leftId: string, rightId: string, newBoundary: number) => void;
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
  onUndo: () => void;
  onRedo: () => void;
}

const TRACK_HEADER_W = 128;

export function Timeline({
  project,
  theme = "dark",
  segments,
  coverDuration,
  outroStart,
  outroDuration,
  totalDuration,
  timelineTime,
  selectedCueId,
  selectedClipId,
  canUndo,
  canRedo,
  onSeek,
  onSelectCue,
  onDoubleClickCue,
  onSelectClip,
  onSplitClipAtPlayhead,
  onDeleteSelected,
  onClearVideoTrack,
  onOpenMediaPicker,
  onRestoreDeletedClips,
  onUpdateClipTransition,
  onApplyTransitionAll,
  onAddCueAtPlayhead,
  onSplitCueAtPlayhead,
  onClearAllCues,
  onMoveOrResizeCue,
  onMoveCueJoint,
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
  onUndo,
  onRedo,
}: TimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);
  const [pxPerSec, setPxPerSec] = useState(56);
  const pxPerSecRef = useRef(pxPerSec);
  pxPerSecRef.current = pxPerSec;
  const [audioHeight, setAudioHeight] = useState(64);
  const [audioHoverTime, setAudioHoverTime] = useState<number | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [openTransClipId, setOpenTransClipId] = useState<string | null>(null);
  const [openCoverTrans, setOpenCoverTrans] = useState(false);
  const [openOutroMenu, setOpenOutroMenu] = useState(false);
  const [openOutroTrans, setOpenOutroTrans] = useState(false);
  const [editingCueId, setEditingCueId] = useState<string | null>(null);
  const editCueTextareaRef = useRef<HTMLTextAreaElement>(null);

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
      | "audio-height";
    cueId?: string;
    nextCueId?: string;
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
    onSeek(t);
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

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    if (dragState.kind === "audio-height") {
      const deltaY = (dragState.startY ?? e.clientY) - e.clientY;
      setAudioHeight(clamp(Math.round(dragState.origStart + deltaY), 44, 220));
      return;
    }

    const deltaX = e.clientX - dragState.startX;
    const deltaT = deltaX / pxPerSec;

    if (dragState.kind === "playhead") {
      onSeek(clamp(dragState.origStart + deltaT, 0, totalDuration));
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

      const minBound = prevCue ? Number(prevCue.end.toFixed(2)) : 0;
      const maxBound = nextCue ? Number(nextCue.start.toFixed(2)) : Number(duration.toFixed(2));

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
    setDragState(null);
    setSnapGuideTime(null);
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

    const wf = project.waveform;
    const mediaDur = Math.max(0.01, project.media.duration);
    if (wf.length === 0 || segments.length === 0) {
      ctx.restore();
      return;
    }

    const barPitch = 3; // 2px bar + 1px crisp gap for clear transient separation
    const barW = 2;
    const maxHalfH = Math.max(8, midY - 6);
    const playheadX = timelineTime * pxPerSec;

    for (const seg of segments) {
      const segStartX = seg.timelineStart * pxPerSec;
      const segEndX = seg.timelineEnd * pxPerSec;
      const srcStartRatio = clamp(seg.clip.sourceStart / mediaDur, 0, 1);
      const srcEndRatio = clamp(seg.clip.sourceEnd / mediaDur, 0, 1);

      // Subtle clip region backdrop on audio lane
      ctx.fillStyle = isLight ? "rgba(24,24,27,0.03)" : "rgba(255,255,255,0.025)";
      ctx.fillRect(segStartX, 2, Math.max(0, segEndX - segStartX - 1), height - 4);

      const firstBarX = Math.floor(segStartX / barPitch) * barPitch;
      for (let x = firstBarX; x < segEndX - 1; x += barPitch) {
        if (x < segStartX) continue;
        const tFrac = clamp((x - segStartX) / Math.max(1, segEndX - segStartX), 0, 1);
        const sRatio = srcStartRatio + tFrac * (srcEndRatio - srcStartRatio);
        // Sample max amplitude in this pixel bucket so sharp transients never vanish
        const iCenter = Math.floor(sRatio * (wf.length - 1));
        const nextFrac = clamp((x + barPitch - segStartX) / Math.max(1, segEndX - segStartX), 0, 1);
        const nextRatio = srcStartRatio + nextFrac * (srcEndRatio - srcStartRatio);
        const iEnd = Math.min(wf.length - 1, Math.max(iCenter, Math.floor(nextRatio * (wf.length - 1))));
        let amp = wf[iCenter] || 0;
        for (let k = iCenter; k <= iEnd; k++) {
          if (wf[k] > amp) amp = wf[k];
        }

        const halfH = Math.max(1.5, amp * maxHalfH);
        const isPlayed = x <= playheadX;
        const isPeak = amp > 0.72;

        if (isPlayed) {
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
    segments,
    trackWidth,
    audioHeight,
    pxPerSec,
    rulerTicks,
    timelineTime,
    theme,
  ]);

  const startCueDrag = (
    e: React.PointerEvent,
    cue: CaptionCue,
    kind: "cue-move" | "cue-left" | "cue-right"
  ) => {
    e.stopPropagation();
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

  const hasSelection = Boolean(selectedCueId || selectedClipId);

  return (
    <div
      className="flex flex-col bg-[#111317] border-t border-white/[0.08] select-none shrink-0 relative"
      style={{ height: `${202 + audioHeight}px`, maxHeight: "56vh" }}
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
            className="px-2 sm:px-2.5 flex flex-col justify-center gap-1.5 text-[11px] font-medium text-zinc-400"
            style={{ height: `${audioHeight}px` }}
          >
            <div className="flex items-center justify-between gap-0.5 sm:gap-1">
              <span className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <AudioLines className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                <span className="truncate">Áudio</span>
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  onClick={() => setAudioHeight((h) => clamp(h - 24, 44, 220))}
                  className="p-0.5 rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors"
                  title="Diminuir altura da faixa de áudio"
                  aria-label="Diminuir altura da faixa de áudio"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  onClick={() => setAudioHeight((h) => clamp(h + 24, 44, 220))}
                  className="p-0.5 rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors"
                  title="Aumentar altura da faixa de áudio"
                  aria-label="Aumentar altura da faixa de áudio"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
            {audioHeight >= 60 && (
              <span className="text-[9px] font-mono-tabular text-zinc-600 pl-5 leading-none">
                {audioHeight}px
              </span>
            )}
          </div>
        </div>

        {/* Tracks Canvas */}
        <div className="relative flex-1" style={{ minWidth: `${trackWidth}px` }}>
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
                  10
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
                        isSelected
                          ? "bg-indigo-500/50 border-indigo-300 text-white ring-1 ring-indigo-300/60"
                          : "bg-indigo-500/25 border-indigo-400/60 text-indigo-100 hover:bg-indigo-500/35 hover:border-indigo-300/80"
                      }`}
                      style={{ left: `${left}px`, width: `${width}px` }}
                      title={`${cue.text} — clique duas vezes para editar o texto aqui`}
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

          {/* Track 4: Áudio / Forma de Onda de Alta Precisão */}
          <div
            className="relative bg-[#0B0C0F] cursor-crosshair"
            style={{ height: `${audioHeight}px` }}
            onPointerDown={handleRulerPointerDown}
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
            {audioHoverTime !== null && (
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

          {/* Magnetic Snap Guide Line */}
          {snapGuideTime !== null && (
            <div
              className="absolute top-6 bottom-0 w-px bg-amber-300/90 pointer-events-none z-30 shadow-[0_0_6px_rgba(251,191,36,0.75)]"
              style={{ left: `${snapGuideTime * pxPerSec}px` }}
            />
          )}

          {/* Vertical Playhead Line */}
          <div
            className="absolute top-0 bottom-0 w-px bg-amber-400 pointer-events-none z-40"
            style={{ left: `${timelineTime * pxPerSec}px` }}
          >
            <div className="w-2.5 h-2.5 -ml-[4.5px] bg-amber-400 rotate-45 -mt-1 rounded-[1px]" />
          </div>
        </div>
      </div>
    </div>
  );
}
