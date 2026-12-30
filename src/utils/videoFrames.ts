/**
 * Cross-browser video frame sampler for AI cover analysis.
 * Samples evenly spaced frames from an off-screen <video> element without disturbing playback.
 */

export interface SampledVideoFrame {
  timeSec: number;
  thumbBase64: string;
  mimeType: "image/jpeg";
  highResDataUrl: string;
}

function isRemoteHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function drawScaledToDataUrl(
  video: HTMLVideoElement,
  maxWidth: number,
  quality: number
): string | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const scale = Math.min(1, maxWidth / vw);
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  try {
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    return null;
  }
}

export async function sampleVideoFrames(
  videoUrl: string,
  count = 5
): Promise<SampledVideoFrame[]> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  video.setAttribute("webkit-playsinline", "true");
  video.preload = "auto";
  if (isRemoteHttpUrl(videoUrl)) {
    video.crossOrigin = "anonymous";
  }
  video.src = videoUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Tempo esgotado ao ler vídeo.")), 8000);
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener("loadedmetadata", onReady);
        video.removeEventListener("loadeddata", onReady);
        video.removeEventListener("error", onError);
      };
      const onReady = () => {
        if (video.duration > 0 && Number.isFinite(video.duration)) {
          cleanup();
          resolve();
        }
      };
      const onError = () => {
        cleanup();
        reject(new Error("Falha ao decodificar vídeo para análise."));
      };
      video.addEventListener("loadedmetadata", onReady);
      video.addEventListener("loadeddata", onReady);
      video.addEventListener("error", onError);
      // Safari sometimes needs an explicit load() kick for off-screen blob video elements
      try {
        video.load();
      } catch {
        // ignore
      }
    });

    const duration = Math.max(0.5, video.duration || 10);
    const ratios =
      count <= 1
        ? [0.25]
        : Array.from({ length: count }, (_, i) => 0.1 + (0.76 * i) / (count - 1));
    const results: SampledVideoFrame[] = [];

    for (const ratio of ratios) {
      const targetTime = Math.min(Math.max(0.1, duration - 0.15), Math.max(0.1, duration * ratio));
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        const onSeeked = () => {
          window.clearTimeout(timer);
          video.removeEventListener("seeked", onSeeked);
          video.removeEventListener("loadeddata", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked, { once: true });
        video.addEventListener("loadeddata", onSeeked, { once: true });
        try {
          video.currentTime = targetTime;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });

      const highRes = drawScaledToDataUrl(video, 1280, 0.88);
      const thumb = drawScaledToDataUrl(video, 480, 0.68);
      if (highRes && thumb) {
        const commaIdx = thumb.indexOf(",");
        results.push({
          timeSec: Number(targetTime.toFixed(1)),
          thumbBase64: commaIdx >= 0 ? thumb.slice(commaIdx + 1) : thumb,
          mimeType: "image/jpeg",
          highResDataUrl: highRes,
        });
      }
    }

    return results;
  } catch {
    return [];
  } finally {
    try {
      video.pause();
      video.removeAttribute("src");
      video.load();
    } catch {
      // ignore cleanup errors
    }
  }
}

export async function imageUrlToThumbBase64(
  imageUrl: string,
  maxWidth = 480
): Promise<{ thumbBase64: string; mimeType: "image/jpeg" } | null> {
  try {
    const img = new Image();
    if (isRemoteHttpUrl(imageUrl)) {
      img.crossOrigin = "anonymous";
    }
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("timeout")), 5000);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("error"));
      };
      img.src = imageUrl;
    });
    const w0 = img.naturalWidth || 640;
    const h0 = img.naturalHeight || 360;
    const scale = Math.min(1, maxWidth / w0);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    const commaIdx = dataUrl.indexOf(",");
    return {
      thumbBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      mimeType: "image/jpeg",
    };
  } catch {
    return null;
  }
}
