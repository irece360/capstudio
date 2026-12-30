import express from "express";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const app = express();

app.use(express.json({ limit: "45mb" }));

const configuredOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((item) => item.trim().replace(/\/+$/, ""))
  .filter(Boolean);

function isAllowedOrigin(origin: string): boolean {
  const normalized = origin.replace(/\/+$/, "");
  if (configuredOrigins.includes("*")) return true;
  if (configuredOrigins.includes(normalized)) return true;
  if (/^https:\/\/[a-z0-9-]+\.github\.io$/i.test(normalized)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) return true;
  return false;
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

// Shared standard Gemini client (gemini-helium for segmentation, refinement, translation & cover copy)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated audio client requiring v1beta for gemini-3.5-transcribe
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function extractApiErrorMessage(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string; error?: { message?: string } };
  const raw = e?.message || e?.error?.message || "Erro interno ao processar com a IA.";
  const status = typeof e?.status === "number" ? e.status : 500;

  if (/API_KEY_INVALID|PERMISSION_DENIED|api key/i.test(raw) || status === 401 || status === 403) {
    return {
      status: 403,
      message:
        "Chave da API Gemini inválida ou não configurada. Verifique a chave em Settings > Secrets.",
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw) || status === 429) {
    return {
      status: 429,
      message:
        "Limite de cota da API Gemini atingido. Aguarde alguns instantes ou verifique seu plano em Settings > Secrets.",
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: raw };
}

function estimateWordWeightServer(word: string): number {
  const clean = word.replace(/[.,!?;:"'()—–-]/g, "");
  if (!clean) return 1;
  const vowelGroups = clean
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[aeiouy]+/g);
  const syllables = vowelGroups ? vowelGroups.length : 1;
  const baseWeight = syllables * 1.15 + clean.length * 0.28;
  let pauseWeight = 0;
  if (/[.!?…]$/.test(word)) pauseWeight = 1.6;
  else if (/[,;:—–]$/.test(word)) pauseWeight = 0.85;
  return Math.max(0.8, baseWeight + pauseWeight);
}

function buildProportionalWords(text: string, start: number, end: number) {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [];
  const safeEnd = Math.max(start + 0.08, end);
  const duration = Math.max(0.08, safeEnd - start);
  const weights = tokens.map(estimateWordWeightServer);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cursor = start;
  return tokens.map((word, idx) => {
    const share = (weights[idx] / totalWeight) * duration;
    const wStart = Number(cursor.toFixed(3));
    const wEnd =
      idx === tokens.length - 1
        ? Number(safeEnd.toFixed(3))
        : Number(Math.min(safeEnd, cursor + share).toFixed(3));
    cursor += share;
    return { word, start: wStart, end: Math.max(wStart + 0.04, wEnd) };
  });
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    giphyConfigured: Boolean(process.env.GIPHY_API_KEY),
  });
});

app.get("/api/giphy/search", async (req, res) => {
  try {
    const apiKey = (process.env.GIPHY_API_KEY || "").trim();
    if (!apiKey) {
      return res.json({
        configured: false,
        items: [],
        error:
          "Chave da API do Giphy não configurada. Adicione GIPHY_API_KEY em Settings > Secrets para ativar a busca.",
      });
    }

    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    const rawType = typeof req.query.type === "string" ? req.query.type.toLowerCase() : "gifs";
    const type = rawType === "stickers" ? "stickers" : "gifs";
    const limit = Math.max(1, Math.min(36, Number(req.query.limit) || 24));
    const offset = Math.max(0, Math.min(400, Number(req.query.offset) || 0));

    const endpoint = q ? "search" : "trending";
    const params = new URLSearchParams({
      api_key: apiKey,
      limit: String(limit),
      offset: String(offset),
      rating: "g",
    });
    if (q) {
      params.set("q", q);
      params.set("lang", "pt");
    }

    const resp = await fetch(`https://api.giphy.com/v1/${type}/${endpoint}?${params.toString()}`);
    if (!resp.ok) {
      return res.status(resp.status === 401 || resp.status === 403 ? 403 : 502).json({
        configured: true,
        items: [],
        error:
          resp.status === 401 || resp.status === 403
            ? "Chave GIPHY_API_KEY inválida. Verifique o valor em Settings > Secrets."
            : "Não foi possível buscar no Giphy no momento.",
      });
    }

    const data = (await resp.json()) as {
      data?: Array<{
        id: string;
        title?: string;
        images?: {
          fixed_width_small?: { url?: string; width?: string; height?: string };
          fixed_width?: { url?: string; width?: string; height?: string };
          downsized_medium?: { url?: string; width?: string; height?: string };
          original?: { url?: string; width?: string; height?: string };
        };
      }>;
    };

    const items = (Array.isArray(data.data) ? data.data : [])
      .map((item) => {
        const preview =
          item.images?.fixed_width_small?.url ||
          item.images?.fixed_width?.url ||
          item.images?.original?.url ||
          "";
        const full =
          item.images?.downsized_medium?.url ||
          item.images?.fixed_width?.url ||
          item.images?.original?.url ||
          preview;
        const w = Number(item.images?.original?.width || item.images?.fixed_width?.width || 300) || 300;
        const h = Number(item.images?.original?.height || item.images?.fixed_width?.height || 300) || 300;
        if (!full) return null;
        return {
          id: String(item.id),
          title: String(item.title || "GIF").trim().slice(0, 80),
          previewUrl: preview || full,
          url: full,
          width: w,
          height: h,
          isSticker: type === "stickers",
        };
      })
      .filter(Boolean);

    return res.json({ configured: true, items });
  } catch {
    return res.status(502).json({
      configured: Boolean(process.env.GIPHY_API_KEY),
      items: [],
      error: "Erro ao consultar o Giphy.",
    });
  }
});

app.get("/api/proxy-image", async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
    if (!rawUrl) return res.status(400).send("URL ausente.");
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).send("URL inválida.");
    }
    const isAllowedHost =
      parsed.protocol === "https:" && /^(media\d*|i)\.giphy\.com$/i.test(parsed.hostname);
    if (!isAllowedHost) {
      return res.status(403).send("Domínio não permitido.");
    }

    const upstream = await fetch(parsed.toString());
    if (!upstream.ok) return res.status(upstream.status).send("Falha ao carregar imagem.");
    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    if (!contentType.startsWith("image/")) {
      return res.status(415).send("Conteúdo não é uma imagem.");
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.send(buf);
  } catch {
    return res.status(502).send("Erro ao obter imagem externa.");
  }
});

app.post("/api/transcribe", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(403).json({
        error:
          "A chave da API Gemini não está configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.",
      });
    }

    const { audioBase64, mimeType, language = "auto", maxWordsPerCue = 6, durationSec = 30 } =
      req.body || {};

    if (!audioBase64 || typeof audioBase64 !== "string") {
      return res.status(400).json({ error: "Áudio não enviado para transcrição." });
    }

    const safeMime =
      typeof mimeType === "string" && mimeType.startsWith("audio/") ? mimeType : "audio/wav";
    const safeDuration = Math.max(1, Math.min(3600, Number(durationSec) || 30));
    const safeMaxWords = Math.max(2, Math.min(16, Number(maxWordsPerCue) || 6));

    const languageInstruction =
      language === "auto"
        ? "Transcreva fielmente no idioma original falado, mantendo pontuação natural."
        : `Transcreva fielmente no idioma ${language}, mantendo pontuação natural.`;

    // Step 1: High-accuracy audio transcription WITH spoken phrase timestamps via gemini-3.5-transcribe
    const transcribeRes = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: audioBase64,
          mime_type: safeMime,
        },
        {
          type: "text",
          text: `${languageInstruction} Sempre que possível, separe cada frase ou pausa de fala em uma linha iniciando com os tempos exatos em segundos no formato [0.00 - 2.35] texto falado. Preserve fielmente o início e fim real da fala (incluindo silêncios). Não adicione comentários extras.`,
        },
      ],
      store: false,
    });

    const rawTranscriptText = (transcribeRes.output_text || "").trim();
    if (!rawTranscriptText) {
      return res.status(422).json({
        error: "Não foi possível detectar fala clara neste áudio.",
      });
    }

    // Clean plain text version (for display/context) while keeping raw timestamped anchors for Step 2
    const transcriptText = rawTranscriptText
      .replace(/^\s*\[\s*\d+(?:[.,:]\d+)*\s*[-–—]\s*\d+(?:[.,:]\d+)*\s*\]\s*/gm, "")
      .replace(/\s+/g, " ")
      .trim() || rawTranscriptText;

    // Step 2: Segment the transcript into well-paced caption cues aligned to the real audio timestamps
    const segmentRes = await ai.interactions.create({
      model: "gemini-helium",
      input: `Divida esta transcrição com marcações de tempo reais em legendas curtas e sincronizadas para vídeo com duração total de ${safeDuration.toFixed(
        2
      )} segundos.
Regras:
- Máximo de ${safeMaxWords} palavras por legenda.
- Use rigorosamente os intervalos [início - fim] detectados no áudio para posicionar cada legenda exatamente no momento falado (respeitando pausas e silêncios reais).
- Dentro de cada intervalo, divida proporcionalmente pela duração falada de cada sílaba/palavra.
- Sem sobreposição entre legendas; cada legenda deve ter start < end.
- Preserve exatamente o texto falado (sem inventar frases e sem incluir colchetes de tempo no campo text).

Transcrição marcada pelo áudio:
"""
${rawTranscriptText}
"""`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            language: { type: "string" },
            cues: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  start: { type: "number" },
                  end: { type: "number" },
                  text: { type: "string" },
                },
                required: ["start", "end", "text"],
              },
            },
          },
          required: ["cues"],
        },
      },
      generation_config: {
        thinking_level: "low",
      },
    });

    const rawJson = (segmentRes.output_text || "{}").trim();
    let parsed: { language?: string; cues?: Array<{ start: number; end: number; text: string }> } =
      {};
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      parsed = { cues: [] };
    }

    const rawCues = Array.isArray(parsed.cues) ? parsed.cues : [];
    const normalizedCues = rawCues
      .filter((c) => c && typeof c.text === "string" && c.text.trim().length > 0)
      .map((c, idx) => {
        const start = Math.max(0, Math.min(safeDuration - 0.2, Number(c.start) || 0));
        const end = Math.max(start + 0.3, Math.min(safeDuration, Number(c.end) || start + 2));
        const text = c.text.trim();
        return {
          id: `cue-ai-${Date.now()}-${idx}`,
          start: Number(start.toFixed(2)),
          end: Number(end.toFixed(2)),
          text,
          words: buildProportionalWords(text, start, end),
        };
      })
      .sort((a, b) => a.start - b.start);

    // Ensure no overlaps
    for (let i = 0; i < normalizedCues.length - 1; i++) {
      if (normalizedCues[i].end > normalizedCues[i + 1].start) {
        normalizedCues[i].end = Number(
          Math.max(normalizedCues[i].start + 0.2, normalizedCues[i + 1].start - 0.04).toFixed(2)
        );
        normalizedCues[i].words = buildProportionalWords(
          normalizedCues[i].text,
          normalizedCues[i].start,
          normalizedCues[i].end
        );
      }
    }

    return res.json({
      transcript: transcriptText,
      detectedLanguage: parsed.language || language,
      cues: normalizedCues,
    });
  } catch (err) {
    const { status, message } = extractApiErrorMessage(err);
    return res.status(status).json({ error: message });
  }
});

app.post("/api/ai/enhance", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(403).json({
        error:
          "A chave da API Gemini não está configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.",
      });
    }

    const { action, cues, targetLanguage = "en-US" } = req.body || {};
    if (!Array.isArray(cues) || cues.length === 0) {
      return res.status(400).json({ error: "Não há legendas para processar." });
    }

    const compactCues = cues.map((c: { id: string; text: string }) => ({
      id: String(c.id),
      text: String(c.text || ""),
    }));

    if (action === "cover_suggestions") {
      const fullText = compactCues.map((c) => c.text).join(" ");
      const coverRes = await ai.interactions.create({
        model: "gemini-helium",
        input: `Com base no roteiro de vídeo abaixo, crie 3 sugestões diretas e impactantes de capa em português brasileiro (kicker curto de 1-2 palavras, título de impacto até 6 palavras, subtítulo até 10 palavras).

Roteiro:
${fullText}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              suggestions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    kicker: { type: "string" },
                    title: { type: "string" },
                    subtitle: { type: "string" },
                  },
                  required: ["kicker", "title", "subtitle"],
                },
              },
            },
            required: ["suggestions"],
          },
        },
        generation_config: { thinking_level: "low" },
      });

      const parsed = JSON.parse((coverRes.output_text || '{"suggestions":[]}').trim());
      return res.json({ suggestions: parsed.suggestions || [] });
    }

    let taskPrompt = "Revise ortografia, acentuação e pontuação de cada legenda mantendo o sentido original e o mesmo número de itens.";
    if (action === "shorten") {
      taskPrompt =
        "Reescreva cada legenda de forma mais concisa e dinâmica para leitura rápida em vídeos curtos, mantendo o sentido essencial.";
    } else if (action === "translate") {
      taskPrompt = `Traduza cada legenda naturalmente para o idioma "${targetLanguage}", preservando o tom e o ritmo.`;
    }

    const enhanceRes = await ai.interactions.create({
      model: "gemini-helium",
      input: `${taskPrompt}
Retorne exatamente os mesmos "id"s recebidos.

Legendas:
${JSON.stringify(compactCues)}`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            cues: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  text: { type: "string" },
                },
                required: ["id", "text"],
              },
            },
          },
          required: ["cues"],
        },
      },
      generation_config: { thinking_level: "low" },
    });

    const parsed = JSON.parse((enhanceRes.output_text || '{"cues":[]}').trim());
    return res.json({ cues: parsed.cues || [] });
  } catch (err) {
    const { status, message } = extractApiErrorMessage(err);
    return res.status(status).json({ error: message });
  }
});

app.post("/api/ai/analyze-cover", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(403).json({
        error:
          "A chave da API Gemini não está configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.",
      });
    }

    const { frames = [], transcript = "", title = "", aspectRatio = "16:9" } = req.body || {};

    const validFrames = Array.isArray(frames)
      ? frames
          .filter(
            (f) =>
              f &&
              typeof f.data === "string" &&
              f.data.length > 50 &&
              typeof f.mimeType === "string" &&
              f.mimeType.startsWith("image/")
          )
          .slice(0, 6)
      : [];

    const safeTranscript = typeof transcript === "string" ? transcript.trim().slice(0, 6000) : "";
    const safeTitle = typeof title === "string" ? title.trim().slice(0, 140) : "";

    if (validFrames.length === 0 && !safeTranscript && !safeTitle) {
      return res.status(400).json({
        error: "Envie quadros do vídeo ou legendas para analisar a capa.",
      });
    }

    const inputBlocks: Array<
      | { type: "image"; mime_type: string; data: string }
      | { type: "text"; text: string }
    > = [];

    validFrames.forEach((f, idx) => {
      inputBlocks.push({
        type: "text",
        text: `Quadro índice ${idx} (tempo ${Number(f.timeSec || 0).toFixed(1)}s):`,
      });
      inputBlocks.push({
        type: "image",
        mime_type: f.mimeType,
        data: f.data,
      });
    });

    inputBlocks.push({
      type: "text",
      text: `Você é um diretor de arte especialista em capas de vídeo (thumbnails) de alta conversão.
Analise cuidadosamente as imagens dos quadros enviados (se houver) e o contexto textual do vídeo abaixo.

Formato do vídeo: ${aspectRatio}
Título do arquivo: ${safeTitle || "Não informado"}
Transcrição/Legendas:
"""
${safeTranscript || "Sem transcrição disponível — baseie-se principalmente no contexto visual dos quadros e no título do arquivo."}
"""

Tarefas obrigatórias:
1. Se houver quadros, escolha o melhor índice ("bestFrameIndex", inteiro de 0 a ${Math.max(
        0,
        validFrames.length - 1
      )}) para servir de imagem de capa: prefira foco nítido, boa iluminação, expressão engajante/ação relevante, enquadramento limpo e evite quadros borrados, escuros ou de transição.
2. Crie textos de capa em português brasileiro totalmente fiéis ao contexto real do vídeo:
   - "kicker": etiqueta curta de 1 a 2 palavras (ex: "GUIA RÁPIDO", "NOVO VÍDEO", "ANÁLISE")
   - "title": título impactante de 3 a 6 palavras (direto, claro e sem clickbait falso)
   - "subtitle": frase de apoio de 5 a 10 palavras explicando o valor principal
3. Escolha uma harmonia visual que combine com o quadro escolhido:
   - "accentColor": cor hexadecimal vibrante que harmonize com o quadro (para o kicker)
   - "textColor": cor hexadecimal de alto contraste para o título (geralmente #FFFFFF ou #F8FAFC)
   - "backdropColor": cor hexadecimal escura de base que combine com o clima do vídeo
   - "scrimOpacity": número entre 0.25 e 0.65 garantindo leitura confortável do texto sobre o quadro
4. Escreva "reason": uma frase curta em português explicando brevemente a escolha da cena e do texto.`,
    });

    const coverRes = await ai.interactions.create({
      model: "gemini-helium",
      input: inputBlocks,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            bestFrameIndex: { type: "integer" },
            kicker: { type: "string" },
            title: { type: "string" },
            subtitle: { type: "string" },
            accentColor: { type: "string" },
            textColor: { type: "string" },
            backdropColor: { type: "string" },
            scrimOpacity: { type: "number" },
            reason: { type: "string" },
          },
          required: [
            "bestFrameIndex",
            "kicker",
            "title",
            "subtitle",
            "accentColor",
            "textColor",
            "backdropColor",
            "scrimOpacity",
            "reason",
          ],
        },
      },
      generation_config: { thinking_level: "low" },
    });

    const raw = (coverRes.output_text || "{}").trim();
    const parsed = JSON.parse(raw) as {
      bestFrameIndex?: number;
      kicker?: string;
      title?: string;
      subtitle?: string;
      accentColor?: string;
      textColor?: string;
      backdropColor?: string;
      scrimOpacity?: number;
      reason?: string;
    };

    const hexRe = /^#[0-9a-fA-F]{6}$/;
    const maxIdx = Math.max(0, validFrames.length - 1);
    const bestFrameIndex = Math.max(0, Math.min(maxIdx, Number(parsed.bestFrameIndex) || 0));

    return res.json({
      bestFrameIndex,
      kicker: String(parsed.kicker || "DESTAQUE").trim().slice(0, 40),
      title: String(parsed.title || safeTitle || "Novo vídeo").trim().slice(0, 90),
      subtitle: String(parsed.subtitle || "").trim().slice(0, 140),
      accentColor: hexRe.test(parsed.accentColor || "") ? parsed.accentColor : "#F59E0B",
      textColor: hexRe.test(parsed.textColor || "") ? parsed.textColor : "#FFFFFF",
      backdropColor: hexRe.test(parsed.backdropColor || "") ? parsed.backdropColor : "#101218",
      scrimOpacity: Math.max(0.2, Math.min(0.7, Number(parsed.scrimOpacity) || 0.42)),
      reason: String(parsed.reason || "Capa ajustada conforme o contexto do vídeo.").trim(),
    });
  } catch (err) {
    const { status, message } = extractApiErrorMessage(err);
    return res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`LegendaStudio rodando em http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Falha ao iniciar servidor:", err);
  process.exit(1);
});
