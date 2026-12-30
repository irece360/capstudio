import type { AudioVolumeEnvelope, SoundtrackConfig, VolumeKeyframe } from "../types";

export function createDefaultMainAudio(): AudioVolumeEnvelope {
  return {
    volume: 1,
    muted: false,
    keyframes: [],
  };
}

export function createDefaultSoundtrack(): SoundtrackConfig {
  return {
    name: "",
    url: null,
    mimeType: "audio/mpeg",
    duration: 0,
    volume: 0.35,
    muted: false,
    waveform: [],
    keyframes: [],
  };
}

export function createDefaultSfx(): SoundtrackConfig {
  return {
    name: "",
    url: null,
    mimeType: "audio/mpeg",
    duration: 0,
    volume: 0.75,
    muted: false,
    waveform: [],
    keyframes: [],
  };
}

export function sortVolumeKeyframes(keyframes: VolumeKeyframe[]): VolumeKeyframe[] {
  return [...keyframes].sort((a, b) => a.time - b.time);
}

/**
 * Computes interpolated volume gain (0..1) at a given timeline timestamp for any audio envelope.
 * Shared across live preview playback, real-time waveform scaling, SVG envelope lines, and export.
 */
export function getEnvelopeVolumeAtTime(
  envelope: AudioVolumeEnvelope | undefined,
  timelineTime: number,
  defaultVolume = 1
): number {
  if (!envelope) return Math.max(0, Math.min(1, defaultVolume));
  if (envelope.muted) return 0;

  const fallback = Math.max(0, Math.min(1, envelope.volume ?? defaultVolume));
  const kfs = envelope.keyframes;
  if (!kfs || kfs.length === 0) return fallback;

  const sorted = sortVolumeKeyframes(kfs);
  if (timelineTime <= sorted[0].time) {
    return Math.max(0, Math.min(1, sorted[0].volume));
  }
  const last = sorted[sorted.length - 1];
  if (timelineTime >= last.time) {
    return Math.max(0, Math.min(1, last.volume));
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (timelineTime >= a.time && timelineTime <= b.time) {
      const span = b.time - a.time;
      if (span <= 0.0001) return Math.max(0, Math.min(1, b.volume));
      const t = (timelineTime - a.time) / span;
      return Math.max(0, Math.min(1, a.volume + (b.volume - a.volume) * t));
    }
  }

  return fallback;
}

export function getSoundtrackVolumeAtTime(
  soundtrack: SoundtrackConfig | undefined,
  timelineTime: number
): number {
  if (!soundtrack || soundtrack.muted || !soundtrack.url) return 0;
  return getEnvelopeVolumeAtTime(soundtrack, timelineTime, 0.35);
}

/**
 * Schedules a Web Audio GainNode automation curve for a full-timeline or segment slice.
 */
export function scheduleGainEnvelope(
  gainParam: AudioParam,
  envelope: AudioVolumeEnvelope | undefined,
  timelineStart: number,
  playDur: number,
  defaultVolume = 1,
  microFade = 0
): void {
  const safeStart = Math.max(0, timelineStart);
  const safeEnd = safeStart + Math.max(0.01, playDur);
  const volAt = (t: number) => getEnvelopeVolumeAtTime(envelope, t, defaultVolume);
  const sorted = sortVolumeKeyframes(envelope?.keyframes || []);

  if (microFade > 0) {
    const fade = Math.min(microFade, playDur / 4);
    const afterFadeVol = volAt(safeStart + fade);
    const beforeEndFadeVol = volAt(Math.max(safeStart + fade, safeEnd - fade));

    gainParam.setValueAtTime(0, safeStart);
    gainParam.linearRampToValueAtTime(afterFadeVol, safeStart + fade);

    for (const kf of sorted) {
      if (kf.time > safeStart + fade + 0.001 && kf.time < safeEnd - fade - 0.001) {
        gainParam.linearRampToValueAtTime(volAt(kf.time), kf.time);
      }
    }

    if (safeEnd - fade > safeStart + fade + 0.001) {
      gainParam.linearRampToValueAtTime(beforeEndFadeVol, safeEnd - fade);
    }
    gainParam.linearRampToValueAtTime(0, safeEnd);
    return;
  }

  gainParam.setValueAtTime(volAt(safeStart), safeStart);
  for (const kf of sorted) {
    if (kf.time > safeStart + 0.001 && kf.time < safeEnd - 0.001) {
      gainParam.linearRampToValueAtTime(volAt(kf.time), kf.time);
    }
  }
  gainParam.linearRampToValueAtTime(volAt(safeEnd), safeEnd);
}
