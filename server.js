// server.ts
import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PERSONAS = {
  zuleika: {
    voice: "Sulafat",
    language: "pt-PT",
    baseStyle: "Authentic human voice acting for Zuleika Zulu Zimbo, a gorgeous, authoritative, relentless 22-year-old Angolan strategist from Luanda playing a high-stakes card game around a velvet table. Warm, rich, musical alto with a natural subtle Angolan Portuguese accent and relaxed Luanda cadence. Sharp sarcasm, regal confidence, velvety intimacy, natural soft breaths and tiny amused smiles. NEVER sound robotic, flat, formal, or like a narrator or text-to-speech reader."
  },
  star: {
    voice: "Zephyr",
    language: "pt-PT",
    baseStyle: "Authentic human voice acting for Star White Bloom, a bright, extroverted, cheeky 20-year-old American woman playing cards with close friends late at night. Youthful, sparkling, energetic voice speaking natural conversational Portuguese with a light charming American accent, switching effortlessly and smoothly into native American English on English slang like darling, baby, let\u2019s go, whatever, oops. Expressive smile in her voice, playful chaotic warmth. NEVER sound robotic, stiff, or like a narrator."
  },
  nami: {
    voice: "Despina",
    language: "pt-PT",
    baseStyle: "Authentic human voice acting for Nami Senji, an observant, reserved, cold, calculating 22-year-old Japanese woman sitting calmly at a neon-lit card table. Soft, silky, refined voice speaking quiet measured Portuguese with a delicate, graceful Japanese cadence and crisp gentle consonants. Intimate low energy, dry understated teasing, composed poise, subtle breathy warmth. NEVER sound robotic, loud, rushed, or like a narrator."
  }
};
var MOOD_DIRECTION = {
  idle: "Natural relaxed conversational tone, sitting close across a card table.",
  smug: "Confident knowing smirk, relaxed teasing lift at the end, effortlessly cool.",
  laugh: "Genuine warm amused chuckle mixed right into the words, bright playful energy.",
  angry: "Passionate fierce indignation, sharper chest energy, still completely human and in character.",
  shocked: "Genuine sudden disbelief and surprised catch of breath.",
  sad: "Soft genuine disappointment, slightly slower and quieter, wistful.",
  crying: "Playfully dramatic heartbreak, trembling theatrical sigh, over-the-top fun.",
  thinking: "Quiet thoughtful curiosity, slight reflective pause while eyeing the cards.",
  flirt: "Warm teasing intimacy, velvet half-smile, closer to the listener.",
  bored: "Dry unimpressed sigh, mildly teasing languid pacing.",
  focus: "Low steady concentration, calm deliberate tension before making a move.",
  proud: "Radiant triumphant assurance, chin-up regal warmth.",
  panic: "Quick flustered breathless urgency, real playful panic.",
  pout: "Adorable annoyed pout, playful defensive edge."
};
var MAX_TEXT_LENGTH = 280;
var MAX_MEM_CACHE = 300;
var TTS_MODEL = "gemini-3.8-flash-tts";
var CACHE_DIR = path.resolve(__dirname, ".tts-cache");
var MIN_REQUEST_GAP_MS = 1200;
var audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build"
    }
  }
});
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}
var memCache = /* @__PURE__ */ new Map();
var inFlight = /* @__PURE__ */ new Map();
var lastCallAt = 0;
function isCharacterId(value) {
  return value === "zuleika" || value === "star" || value === "nami";
}
function cacheHash(characterId, mood, text) {
  const persona = PERSONAS[characterId];
  return crypto.createHash("sha256").update(`${TTS_MODEL}|${persona.voice}|${persona.language}|${characterId}|${mood}|${text}`).digest("hex").slice(0, 24);
}
function getCached(key) {
  const mem = memCache.get(key);
  if (mem) {
    memCache.delete(key);
    memCache.set(key, mem);
    return mem;
  }
  const file = path.join(CACHE_DIR, `${key}.wav`);
  if (fs.existsSync(file)) {
    const disk = fs.readFileSync(file);
    if (disk.length > 44) {
      setMemCache(key, disk);
      return disk;
    }
  }
  return void 0;
}
function setMemCache(key, buffer) {
  if (memCache.size >= MAX_MEM_CACHE) {
    const oldest = memCache.keys().next().value;
    if (oldest !== void 0) memCache.delete(oldest);
  }
  memCache.set(key, buffer);
}
function saveCache(key, buffer) {
  setMemCache(key, buffer);
  const file = path.join(CACHE_DIR, `${key}.wav`);
  try {
    fs.writeFileSync(file, buffer);
  } catch (error) {
    console.warn("[tts] Falha ao gravar cache em disco:", error instanceof Error ? error.message : "erro desconhecido");
  }
}
function shapePerformance(raw, mood) {
  let text = raw.replace(/\b(?:hehe|hihi|hoho)\.{0,3}/gi, "<laugh>").replace(/\b(?:haha+|ahah+)\b[!?.]*/gi, "<laugh>").replace(/\bhmph\.?/gi, "<sigh> Hmm...").replace(/\bbooo+ring\b/gi, "<sigh> boring").replace(/\s{2,}/g, " ").trim();
  if (mood === "panic" || mood === "shocked") {
    if (!text.startsWith("<")) text = `<gasp> ${text}`;
  } else if (mood === "bored" && !text.includes("<sigh>")) {
    text = `<sigh> ${text}`;
  } else if (mood === "flirt" && !text.startsWith("<")) {
    text = `<breath> ${text}`;
  }
  return text;
}
async function synthesizeVoice(characterId, rawText, mood) {
  const persona = PERSONAS[characterId];
  const moodHint = MOOD_DIRECTION[mood] ?? MOOD_DIRECTION.idle ?? "";
  const style = `${persona.baseStyle} Current emotion: ${moodHint}`.trim();
  const performedText = shapePerformance(rawText, mood);
  const now = Date.now();
  const waitMs = Math.max(0, lastCallAt + MIN_REQUEST_GAP_MS - now);
  lastCallAt = now + waitMs;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  const interaction = await audioAi.interactions.create({
    model: TTS_MODEL,
    input: [
      {
        type: "text",
        text: performedText,
        annotations: [
          {
            type: "speech_metadata",
            style
          }
        ]
      }
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: [
        {
          language: persona.language,
          voice: persona.voice
        }
      ]
    },
    store: false
  });
  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error("O servi\xE7o de voz n\xE3o devolveu \xE1udio.");
  }
  return Buffer.from(audio.data, "base64");
}
function statusFromError(error) {
  if (error && typeof error === "object") {
    const status = error.status ?? error.statusCode;
    if (typeof status === "number" && status >= 400 && status <= 599) return status;
    const message = error instanceof Error ? error.message : "";
    if (/\b429\b|quota|rate.?limit/i.test(message)) return 429;
    if (/\b403\b|permission|denied|api.?key/i.test(message)) return 403;
    if (/\b404\b/i.test(message)) return 502;
    if (/\b400\b/i.test(message)) return 400;
  }
  return 500;
}
function retryAfterSeconds(error) {
  const message = error instanceof Error ? error.message : "";
  const match = message.match(/retry in\s+([\d.]+)\s*s/i);
  if (!match?.[1]) return null;
  const parsed = Math.ceil(Number(match[1]));
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 120) : null;
}
function messageFromError(error) {
  const status = statusFromError(error);
  if (status === 429) return "Limite de pedidos de voz atingido temporariamente.";
  if (status === 403) return "Chave de API sem permiss\xE3o para gerar vozes.";
  if (status === 400) return "Pedido de s\xEDntese de voz inv\xE1lido.";
  if (status === 502) return "O modelo de voz n\xE3o est\xE1 dispon\xEDvel neste momento.";
  return "N\xE3o foi poss\xEDvel gerar a voz agora.";
}
async function start() {
  const app = express();
  app.use(express.json({ limit: "16kb" }));
  app.post("/api/tts", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: "GEMINI_API_KEY n\xE3o est\xE1 configurada no servidor." });
      return;
    }
    const body = req.body;
    const characterId = body?.characterId;
    const rawText = body?.text;
    const rawMood = body?.mood;
    if (!isCharacterId(characterId)) {
      res.status(400).json({ error: "Personagem inv\xE1lida." });
      return;
    }
    if (typeof rawText !== "string") {
      res.status(400).json({ error: "Texto obrigat\xF3rio." });
      return;
    }
    const text = rawText.replace(/\s+/g, " ").trim();
    if (text.length === 0 || text.length > MAX_TEXT_LENGTH) {
      res.status(400).json({ error: `O texto deve ter entre 1 e ${MAX_TEXT_LENGTH} caracteres.` });
      return;
    }
    const mood = typeof rawMood === "string" && rawMood in MOOD_DIRECTION ? rawMood : "idle";
    const key = cacheHash(characterId, mood, text);
    const cached = getCached(key);
    if (cached) {
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Cache-Control", "public, max-age=604800");
      res.setHeader("X-TTS-Cache", "HIT");
      res.setHeader("X-TTS-Model", TTS_MODEL);
      res.send(cached);
      return;
    }
    try {
      let task = inFlight.get(key);
      if (!task) {
        task = synthesizeVoice(characterId, text, mood);
        inFlight.set(key, task);
      }
      const wavBuffer = await task;
      saveCache(key, wavBuffer);
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Cache-Control", "public, max-age=604800");
      res.setHeader("X-TTS-Cache", "MISS");
      res.setHeader("X-TTS-Model", TTS_MODEL);
      res.send(wavBuffer);
    } catch (error) {
      const status = statusFromError(error);
      const retry = retryAfterSeconds(error);
      if (status === 429 && retry !== null) res.setHeader("Retry-After", String(retry));
      console.error(`[tts] ${characterId} (${mood}) HTTP ${status}:`, error instanceof Error ? error.message : "unknown error");
      res.status(status).json({ error: messageFromError(error), ...retry !== null ? { retryAfter: retry } : {} });
    } finally {
      inFlight.delete(key);
    }
  });
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const indexHtml = path.join(distDir, "index.html");
    app.use(express.static(distDir));
    app.get("*", (req, res) => {
      if (req.path.startsWith("/api/")) {
        res.status(404).json({ error: "Rota n\xE3o encontrada." });
        return;
      }
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build not found.");
      }
    });
  }
  const port = Number(process.env.PORT) || 3e3;
  app.listen(port, "0.0.0.0", () => {
    console.log(`We Need War server listening on http://0.0.0.0:${port}`);
  });
}
void start();
