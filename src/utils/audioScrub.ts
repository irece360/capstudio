// Lightweight Web Audio API grain scrubber for real-time multi-track timeline scrubbing.

let scrubCtx: AudioContext | null = null;
const bufferCache = new Map<string, AudioBuffer | null>();
const inflightDecodes = new Map<string, Promise<AudioBuffer | null>>();

interface ActiveGrain {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

const activeGrains = new Map<string, ActiveGrain>();
const lastTriggerAt = new Map<string, number>();

const MAX_CACHE_ENTRIES = 8;

function getScrubContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!scrubCtx || scrubCtx.state === "closed") {
    scrubCtx = new AudioCtx();
  }
  if (scrubCtx.state === "suspended") {
    void scrubCtx.resume().catch(() => {});
  }
  return scrubCtx;
}

export function unlockScrubAudio(): void {
  getScrubContext();
}

export async function preloadScrubAudio(url: string | null | undefined): Promise<AudioBuffer | null> {
  if (!url) return null;
  if (bufferCache.has(url)) return bufferCache.get(url) ?? null;

  const existing = inflightDecodes.get(url);
  if (existing) return existing;

  const task = (async () => {
    try {
      const ctx = getScrubContext();
      if (!ctx) return null;
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const arr = await resp.arrayBuffer();
      if (arr.byteLength === 0) return null;
      const decoded = await ctx.decodeAudioData(arr.slice(0));

      if (bufferCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = bufferCache.keys().next().value;
        if (oldestKey) bufferCache.delete(oldestKey);
      }
      bufferCache.set(url, decoded);
      return decoded;
    } catch {
      bufferCache.set(url, null);
      return null;
    } finally {
      inflightDecodes.delete(url);
    }
  })();

  inflightDecodes.set(url, task);
  return task;
}

function stopTrackGrain(trackKey: string): void {
  const prev = activeGrains.get(trackKey);
  if (!prev) return;
  activeGrains.delete(trackKey);
  try {
    const ctx = scrubCtx;
    if (ctx && ctx.state === "running") {
      const now = ctx.currentTime;
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
      prev.gain.gain.linearRampToValueAtTime(0, now + 0.008);
      prev.source.stop(now + 0.012);
    } else {
      prev.source.stop();
    }
  } catch {
    // ignore already stopped nodes
  }
}

export function stopAllScrubGrains(): void {
  for (const key of [...activeGrains.keys()]) {
    stopTrackGrain(key);
  }
}

export function playScrubGrain(
  trackKey: string,
  url: string | null | undefined,
  offsetSec: number,
  volume: number,
  opts?: { grainDurationSec?: number; minIntervalMs?: number }
): void {
  if (!url || volume <= 0.005 || offsetSec < 0) {
    stopTrackGrain(trackKey);
    return;
  }

  const nowMs = performance.now();
  const minInterval = opts?.minIntervalMs ?? 48;
  const lastMs = lastTriggerAt.get(trackKey) ?? 0;
  if (nowMs - lastMs < minInterval) return;
  lastTriggerAt.set(trackKey, nowMs);

  const ctx = getScrubContext();
  if (!ctx) return;

  const buffer = bufferCache.get(url);
  if (buffer === undefined) {
    // Start lazy decode so subsequent scrub movements immediately play audio
    void preloadScrubAudio(url);
    return;
  }
  if (!buffer || buffer.duration <= 0.02 || offsetSec >= buffer.duration - 0.01) {
    stopTrackGrain(trackKey);
    return;
  }

  stopTrackGrain(trackKey);

  try {
    const safeOffset = Math.max(0, Math.min(buffer.duration - 0.015, offsetSec));
    const grainDur = Math.min(opts?.grainDurationSec ?? 0.11, buffer.duration - safeOffset);
    if (grainDur <= 0.01) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    const safeVol = Math.max(0, Math.min(1, volume));
    const now = ctx.currentTime;
    const fadeIn = Math.min(0.01, grainDur * 0.25);
    const fadeOut = Math.min(0.025, grainDur * 0.45);

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(safeVol, now + fadeIn);
    if (grainDur > fadeIn + fadeOut) {
      gain.gain.setValueAtTime(safeVol, now + grainDur - fadeOut);
    }
    gain.gain.linearRampToValueAtTime(0, now + grainDur);

    source.connect(gain);
    gain.connect(ctx.destination);
    source.onended = () => {
      if (activeGrains.get(trackKey)?.source === source) {
        activeGrains.delete(trackKey);
      }
    };

    activeGrains.set(trackKey, { source, gain });
    source.start(now, safeOffset, grainDur);
  } catch {
    // ignore transient Web Audio scheduling errors
  }
}
