/**
 * Extracts normalized waveform peaks and encodes a compact 16kHz mono WAV
 * base64 payload directly in the browser for fast AI transcription.
 * Always closes AudioContext cleanly in finally blocks so browser video playback never stalls.
 */

function readFileArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error("Falha ao ler arquivo."));
    reader.readAsArrayBuffer(file);
  });
}

function decodeAudioCompat(ctx: AudioContext, buffer: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    try {
      const maybePromise = ctx.decodeAudioData(
        buffer,
        (decoded) => resolve(decoded),
        (err) => reject(err || new Error("Falha ao decodificar áudio."))
      );
      if (maybePromise && typeof (maybePromise as Promise<AudioBuffer>).catch === "function") {
        (maybePromise as Promise<AudioBuffer>).catch(reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

export async function extractWaveformAndDuration(
  file: File,
  buckets = 800
): Promise<{ waveform: number[]; duration: number | null }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return { waveform: [], duration: null };
  let ctx: AudioContext | null = null;
  try {
    const arrayBuffer = await readFileArrayBuffer(file);
    ctx = new AudioCtx();
    const decoded = await decodeAudioCompat(ctx, arrayBuffer.slice(0));
    const channelData = decoded.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / buckets));
    const values: number[] = [];
    let maxVal = 0.001;

    for (let i = 0; i < buckets; i++) {
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      const step = Math.max(1, Math.floor((end - start) / 128));
      let sumSq = 0;
      let peak = 0;
      let count = 0;
      for (let j = start; j < end; j += step) {
        const s = Math.abs(channelData[j]);
        sumSq += s * s;
        if (s > peak) peak = s;
        count++;
      }
      const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
      const blended = rms * 0.6 + peak * 0.4;
      if (blended > maxVal) maxVal = blended;
      values.push(blended);
    }

    const normalized = values.map((v) => {
      const ratio = Math.max(0, Math.min(1, v / maxVal));
      // Mild power curve keeps low-volume syllables readable without clipping loud peaks
      const boosted = Math.pow(ratio, 0.8);
      return Number(Math.max(0.02, Math.min(1, boosted)).toFixed(3));
    });
    return { waveform: normalized, duration: decoded.duration };
  } catch {
    return { waveform: [], duration: null };
  } finally {
    if (ctx && ctx.state !== "closed") {
      await ctx.close().catch(() => {});
    }
  }
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeFloat32ToWavBase64(samples: Float32Array, sampleRate: number): string {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  const parts: string[] = [];
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

export async function fileToCompactWavBase64(
  file: File,
  maxSeconds = 240
): Promise<{ base64: string; mimeType: string; duration: number }> {
  const arrayBuffer = await readFileArrayBuffer(file);
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext | null = null;

  try {
    if (!AudioCtx) {
      throw new Error("Web Audio API indisponível neste navegador.");
    }
    ctx = new AudioCtx();
    // Copy slice so decodeAudioData can detach without affecting anything else
    const decoded = await decodeAudioCompat(ctx, arrayBuffer.slice(0));
    const targetDuration = Math.min(decoded.duration, maxSeconds);
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.floor(targetDuration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0, 0, targetDuration);
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);
    const base64 = encodeFloat32ToWavBase64(samples, targetRate);
    return { base64, mimeType: "audio/wav", duration: decoded.duration };
  } catch (err) {
    if (file.type.startsWith("audio/") && file.size <= 18 * 1024 * 1024) {
      const bytes = new Uint8Array(arrayBuffer);
      const parts: string[] = [];
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
      }
      return { base64: btoa(parts.join("")), mimeType: file.type, duration: 30 };
    }
    throw new Error(
      err instanceof Error
        ? `Não foi possível extrair o áudio deste arquivo: ${err.message}`
        : "Não foi possível extrair o áudio deste arquivo."
    );
  } finally {
    if (ctx && ctx.state !== "closed") {
      await ctx.close().catch(() => {});
    }
  }
}
