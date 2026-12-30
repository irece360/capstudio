export type AspectRatio = "16:9" | "9:16" | "1:1" | "4:5";

export type CaptionPresetId =
  | "classic"
  | "karaoke"
  | "pop"
  | "boxed"
  | "typewriter"
  | "slide"
  | "cinema"
  | "glow"
  | "word-bg";

export type TransitionType =
  | "none"
  | "crossfade"
  | "fade-black"
  | "zoom"
  | "slide-left"
  | "blur";

export type CoverTransition = "none" | "fade" | "fade-black" | "zoom" | "slide" | "blur";

export type TextAlignOption = "left" | "center" | "right";
export type TextCaseOption = "normal" | "uppercase" | "lowercase";

export interface CaptionWord {
  word: string;
  start: number;
  end: number;
}

export interface CaptionCue {
  id: string;
  start: number; // source-independent timeline seconds (after cover if desired? No: media-relative seconds, shifted visually on timeline when cover is active!)
  end: number;
  text: string;
  words?: CaptionWord[];
  speaker?: string;
}

export interface CaptionStyle {
  preset: CaptionPresetId;
  fontFamily: string;
  fontSize: number; // relative to 1080px height reference
  fontWeight: 400 | 600 | 700 | 800;
  textColor: string;
  highlightColor: string;
  bgColor: string;
  bgOpacity: number; // 0..1
  bgRadius: number;
  outlineColor: string;
  outlineWidth: number;
  shadowEnabled: boolean;
  align: TextAlignOption;
  textCase: TextCaseOption;
  positionY: number; // 0 (top) .. 100 (bottom)
  paddingX: number;
  paddingY: number;
  lineHeight: number;
  letterSpacing: number;
}

export interface VideoClip {
  id: string;
  sourceStart: number; // seconds inside clip's media
  sourceEnd: number;   // seconds inside clip's media
  label: string;
  deleted: boolean;
  transitionIn: TransitionType;
  transitionDuration: number; // seconds (0.2 - 1.2)
  mediaUrl?: string; // optional override URL for appended videos
  mediaKind?: "video" | "audio";
  mediaDuration?: number;
  waveform?: number[];
}

export type CoverBgMode = "image" | "color" | "gradient";
export type CoverTexture = "none" | "grain" | "grid" | "dots" | "stripes" | "vignette" | "paper";

export interface CoverTextStyle {
  fontFamily: string;
  fontWeight: 400 | 600 | 700 | 800;
  fontSize: number;
  color: string;
  textCase: TextCaseOption;
}

export interface CoverConfig {
  enabled: boolean;
  duration: number; // seconds
  bgMode: CoverBgMode;
  imageUrl: string | null;
  backdropColor: string;
  backdropColor2: string;
  accentGradient: string;
  texture: CoverTexture;
  textureIntensity: number; // 0.1..1
  kicker: string;
  title: string;
  subtitle: string;
  kickerStyle: CoverTextStyle;
  titleStyle: CoverTextStyle;
  subtitleStyle: CoverTextStyle;
  align: TextAlignOption;
  titleSize: number;
  textColor: string;
  accentColor: string;
  scrimOpacity: number; // 0..0.9
  transition: CoverTransition;
}

export type OutroMode = "video" | "image" | "text";

export interface OutroConfig {
  enabled: boolean;
  mode: OutroMode;
  duration: number; // seconds
  videoUrl: string | null;
  videoName: string | null;
  bgMode: CoverBgMode;
  imageUrl: string | null;
  backdropColor: string;
  backdropColor2: string;
  texture: CoverTexture;
  textureIntensity: number; // 0.1..1
  kicker: string;
  title: string;
  subtitle: string;
  kickerStyle: CoverTextStyle;
  titleStyle: CoverTextStyle;
  subtitleStyle: CoverTextStyle;
  align: TextAlignOption;
  scrimOpacity: number; // 0..0.9
  transition: CoverTransition;
}

export interface MediaSource {
  name: string;
  url: string | null; // blob URL for uploaded video/audio, or null for demo visual
  kind: "demo" | "video" | "audio";
  mimeType: string;
  duration: number;
  sizeBytes?: number;
}

export interface VolumeKeyframe {
  id: string;
  time: number; // timeline seconds (0..totalDuration)
  volume: number; // 0..1 (0%..100%)
}

export interface AudioVolumeEnvelope {
  volume: number; // base/fallback volume (0..1)
  muted: boolean;
  keyframes: VolumeKeyframe[];
}

export interface SoundtrackConfig extends AudioVolumeEnvelope {
  name: string;
  url: string | null; // blob URL for uploaded audio file
  mimeType: string;
  duration: number;
  waveform: number[];
}

export interface OverlayItem {
  id: string;
  name: string;
  url: string; // blob URL, data URL, or remote Giphy URL
  source: "upload" | "giphy";
  kind: "image" | "gif";
  start: number; // timeline seconds
  end: number;   // timeline seconds
  x: number;     // center X as % of frame width (0..100)
  y: number;     // center Y as % of frame height (0..100)
  scale: number; // width fraction relative to frame width (0.05..1.5)
  rotation: number; // degrees (-180..180)
  opacity?: number; // 0..1
  aspectRatio?: number; // naturalWidth / naturalHeight
}

export interface ProjectState {
  title: string;
  aspectRatio: AspectRatio;
  media: MediaSource;
  clips: VideoClip[];
  cues: CaptionCue[];
  style: CaptionStyle;
  cover: CoverConfig;
  outro: OutroConfig;
  mainAudio?: AudioVolumeEnvelope;
  soundtrack?: SoundtrackConfig;
  sfx?: SoundtrackConfig;
  overlays?: OverlayItem[];
  waveform: number[];
}

export type LeftTab = "captions" | "style" | "cover" | "media" | "outro";

export type SubtitleExportFormat = "srt" | "vtt" | "ass" | "sbv" | "txt" | "txt-time" | "json";

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info";
  text: string;
}

export interface TimelineSegmentMap {
  clip: VideoClip;
  timelineStart: number;
  timelineEnd: number;
  duration: number;
}
