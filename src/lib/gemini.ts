import { languageName } from "./languages";
import { readGeminiKey } from "./key";
import { normalizePhoto } from "./normalize";
import type { PhotoResult, TextBlock } from "./types";

const API = "https://generativelanguage.googleapis.com/v1beta";

/** Modelli con piano gratuito sulla pagina prezzi di Google, dal più adatto alla lettura di foto. */
export const VISION_MODELS = [
  "gemini-helium",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
] as const;

export const TEXT_MODELS = VISION_MODELS;

export const STT_MODELS = ["gemini-transcribe-1", "gemini-3.5-transcribe", "gemini-helium", "gemini-4-hydrogen", "gemini-3.8-flash"] as const;

export const TTS_MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"] as const;

export class GeminiError extends Error {
  status: number;
  detail: string;
  network: boolean;
  constructor(message: string, status = 0, detail = "", network = false) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.network = network;
  }
}

type Part = {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType: string; data: string };
  audioTranscription?: { text?: string };
  inline_data?: { mime_type?: string; data?: string };
};

type GenerateResponse = {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  error?: { message?: string; status?: string; code?: number };
  promptFeedback?: { blockReason?: string };
};

type BodyVariant = "full" | "plain" | "bare";

let cachedVisionModels: string[] | null = null;
let cachedVisionKey = "";

function requireKey(): string {
  const key = readGeminiKey();
  if (!key) throw new GeminiError("Inserisci la tua chiave Gemini gratuita nelle impostazioni.", 401);
  return key;
}

function safeDetail(text: string): string {
  return text.replace(/AIza[0-9A-Za-z_\-]{8,}/g, "[chiave]").replace(/\s+/g, " ").trim().slice(0, 280);
}

function rawReason(status: number, payload: GenerateResponse | null, extra = ""): string {
  const bits = [
    status ? `HTTP ${status}` : "",
    payload?.error?.status ?? "",
    payload?.error?.message ?? "",
    payload?.promptFeedback?.blockReason ? `blocco: ${payload.promptFeedback.blockReason}` : "",
    payload?.candidates?.[0]?.finishReason ? `fine: ${payload.candidates[0].finishReason}` : "",
    extra,
  ].filter(Boolean);
  return safeDetail(bits.join(" · "));
}

function isInvalidKey(status: number, payload: GenerateResponse | null): boolean {
  const raw = `${payload?.error?.message ?? ""} ${payload?.error?.status ?? ""}`;
  return status === 400 && /API key not valid|API_KEY_INVALID|invalid api key/i.test(raw);
}

function italianError(status: number, payload: GenerateResponse | null, exhausted: boolean, network = false, extra = ""): GeminiError {
  const detail = rawReason(status, payload, extra);
  if (network || status === 0) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return new GeminiError("Sei offline. Il frasario e la cronologia restano disponibili; per tradurre serve la connessione.", 0, detail || "offline", true);
    }
    return new GeminiError("Non riesco a raggiungere Google. Controlla la connessione e riprova.", 0, detail || "Failed to fetch", true);
  }
  if (isInvalidKey(status, payload)) {
    return new GeminiError("La chiave Gemini non è valida. Controllala in Impostazioni e incollala di nuovo.", 400, detail);
  }
  if (status === 401 || status === 403) {
    return new GeminiError("Google ha rifiutato la chiave. Aprilo di nuovo su aistudio.google.com/apikey e incollane una nuova.", status, detail);
  }
  if (status === 429 || exhausted) {
    return new GeminiError(
      "Hai finito la quota gratuita di oggi, oppure hai fatto troppe richieste in un minuto. Aspetta un minuto e riprova. La quota giornaliera si azzera a mezzanotte, ora del Pacifico: in Italia sono le 9 del mattino in inverno e le 8 in estate.",
      429,
      detail,
    );
  }
  if (status === 404) {
    return new GeminiError("Google non ha trovato il modello richiesto. Riprova tra poco.", 404, detail);
  }
  if (status === 413) {
    return new GeminiError("La foto è troppo grande per Google. Riprova con uno scatto più vicino.", 413, detail);
  }
  if (status === 400) {
    return new GeminiError("Google ha rifiutato la richiesta di traduzione.", 400, detail);
  }
  if (status === 503 || status === 500) {
    return new GeminiError("Il servizio gratuito di Google è momentaneamente occupato. Riprova tra poco.", status, detail);
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return new GeminiError("Sei offline. Il frasario e la cronologia restano disponibili; per tradurre serve la connessione.", 0, detail, true);
  }
  return new GeminiError("Google non ha completato la traduzione.", status, detail || `HTTP ${status}`);
}

function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

async function postJson(url: string, key: string, body: unknown): Promise<{ status: number; payload: GenerateResponse | null }> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify(body),
      signal: timeoutSignal(90000),
    });
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "TimeoutError" || error instanceof DOMException && error.name === "AbortError";
    if (aborted) {
      throw new GeminiError("Google ha impiegato troppo tempo a rispondere. Riprova con la foto più vicina al testo.", 0, "timeout 90s");
    }
    const message = error instanceof Error ? error.message : "Failed to fetch";
    throw italianError(0, null, false, true, message);
  }
  const payload = (await response.json().catch(() => null)) as GenerateResponse | null;
  return { status: response.status, payload };
}

function textFrom(payload: GenerateResponse | null): string {
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((part) => !part.thought)
    .map((part) => part.text || part.audioTranscription?.text || "")
    .join("")
    .trim();
}

function parseJsonValue(text: string): unknown {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const objectStart = cleaned.indexOf("{");
  const arrayStart = cleaned.indexOf("[");
  const start = objectStart >= 0 && (arrayStart < 0 || objectStart < arrayStart) ? objectStart : arrayStart;
  const end = start === arrayStart ? cleaned.lastIndexOf("]") : cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new GeminiError("La risposta di Google non era leggibile. Riprova.", 200, safeDetail(cleaned.slice(0, 180) || "risposta vuota"));
  }
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON non valido";
    throw new GeminiError("La risposta di Google non era leggibile. Riprova.", 200, safeDetail(message));
  }
}

function parseJsonObject(text: string): Record<string, unknown> {
  const value = parseJsonValue(text);
  if (Array.isArray(value)) return { blocks: value };
  if (value && typeof value === "object") return value as Record<string, unknown>;
  throw new GeminiError("La risposta di Google non era leggibile. Riprova.", 200, "JSON inatteso");
}

function splitDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) throw new GeminiError("Foto non valida.");
  if (match[2].length > 18_000_000) {
    throw new GeminiError("La foto è ancora troppo grande dopo il ridimensionamento. Riprova con uno scatto più vicino.", 413, `base64 ${match[2].length} caratteri`);
  }
  return { mimeType: match[1], data: match[2] };
}

async function listGenerateModels(key: string): Promise<Set<string>> {
  const names = new Set<string>();
  let pageToken = "";
  for (let page = 0; page < 5; page += 1) {
    const url = new URL(`${API}/models`);
    url.searchParams.set("pageSize", "100");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { "x-goog-api-key": key },
        signal: timeoutSignal(20000),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to fetch";
      throw italianError(0, null, false, true, message);
    }
    const payload = (await response.json().catch(() => null)) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
      nextPageToken?: string;
      error?: { message?: string; status?: string };
    } | null;
    if (!response.ok) {
      throw italianError(response.status, payload as GenerateResponse, response.status === 429);
    }
    for (const model of payload?.models ?? []) {
      const id = (model.name ?? "").replace(/^models\//, "");
      const methods = model.supportedGenerationMethods ?? [];
      if (id && (methods.length === 0 || methods.includes("generateContent"))) names.add(id);
    }
    pageToken = payload?.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return names;
}

async function visionModelsFor(key: string): Promise<string[]> {
  if (cachedVisionModels && cachedVisionKey === key) return cachedVisionModels;
  try {
    const listed = await listGenerateModels(key);
    const preferred = VISION_MODELS.filter((id) => listed.has(id));
    cachedVisionModels = preferred.length ? [...preferred] : [...VISION_MODELS];
  } catch (error) {
    if (error instanceof GeminiError && (error.status === 400 || error.status === 401 || error.status === 403 || error.network)) throw error;
    cachedVisionModels = [...VISION_MODELS];
  }
  cachedVisionKey = key;
  return cachedVisionModels;
}

function photoConfig(variant: BodyVariant): Record<string, unknown> | undefined {
  if (variant === "bare") return undefined;
  if (variant === "plain") return { responseMimeType: "application/json" };
  return {
    responseMimeType: "application/json",
    mediaResolution: "MEDIA_RESOLUTION_HIGH",
    thinkingConfig: { thinkingLevel: "HIGH" },
  };
}

function withConfig(body: Record<string, unknown>, variant: BodyVariant): Record<string, unknown> {
  const generationConfig = photoConfig(variant);
  return generationConfig ? { ...body, generationConfig } : body;
}

async function generateWithFallback(
  models: readonly string[],
  bodyFor: (model: string, variant: BodyVariant) => unknown,
): Promise<{ model: string; payload: GenerateResponse }> {
  const key = requireKey();
  let lastStatus = 0;
  let lastPayload: GenerateResponse | null = null;
  let sawQuota = false;
  const variants: BodyVariant[] = ["full", "plain", "bare"];

  for (const model of models) {
    for (const variant of variants) {
      const { status, payload } = await postJson(`${API}/models/${model}:generateContent`, key, bodyFor(model, variant));
      lastStatus = status;
      lastPayload = payload;
      if (status >= 200 && status < 300 && payload) {
        const text = textFrom(payload);
        if (text) return { model, payload };
        lastPayload = payload;
        continue;
      }
      if (status === 429) {
        sawQuota = true;
        break;
      }
      if (isInvalidKey(status, payload) || status === 401 || status === 403) throw italianError(status, payload, false);
      if (status === 400) continue;
      if (status === 404) break;
      if (status === 500 || status === 503) break;
      throw italianError(status, payload, sawQuota);
    }
  }

  if (!textFrom(lastPayload) && lastStatus >= 200 && lastStatus < 300) {
    throw new GeminiError("Google ha risposto senza testo leggibile. Riprova.", lastStatus, rawReason(lastStatus, lastPayload));
  }
  throw italianError(lastStatus, lastPayload, sawQuota || lastStatus === 429);
}

const HANDWRITING_RULES = `Leggi il giapponese come farebbe un cameriere esperto, anche se è scritto a mano, a pennello, col gesso o col pennarello.
Regole:
- Rispetta kanji, hiragana, katakana e testo verticale (tategaki): leggi le colonne da destra a sinistra e, dentro ogni colonna, dall'alto in basso.
- Non "correggere" i kanji scritti a mano in parole diverse se i tratti sono compatibili. Se un carattere è incerto, trascrivi la lettura più probabile e segnala il dubbio.
- Sciogli le abbreviazioni tipiche degli izakaya solo nella spiegazione, non nella trascrizione: 生ビール/生, ハイボール/ハイボ, チューハイ/酎ハイ, レモンサワー, 唐揚げ/からあげ, 刺身/さしみ, 焼鳥/焼き鳥, 〆/しめ, おすすめ/オススメ, 本日の, 時価, 税込/税抜, おかわり, セット, 定食, 丼.
- I prezzi possono essere in cifre arabe, in yen con 円 o ¥, oppure in numeri kanji (一 二 三 四 五 六 七 八 九 十 百 千 万, anche 〆 per しめ). Trascrivili come li vedi e, se utile, riportali anche in cifre.
- Non inventare piatti, prezzi o ingredienti che non si vedono.`;

const BOX_RULES = `Ogni riquadro di testo ha "box_2d": [ymin, xmin, ymax, xmax], numeri interi normalizzati da 0 a 1000 rispetto alla foto, con y prima di x.
Un riquadro per ogni scritta separata: titolo, nome piatto, descrizione, fumetto, nota. Il riquadro deve stare stretto sulla scritta: non includere la foto del cibo, il legno o il tavolo.
Il prezzo va in un riquadro suo, con "price": true, e la traduzione uguale al prezzo originale. Non mettere nello stesso riquadro il nome del piatto e il prezzo.
"vertical": true solo se il testo giapponese è scritto in verticale.
Se c'è un fumetto, il riquadro copre solo il testo dentro il fumetto e lascia il bordo del fumetto.`;

function mergeBlocks(primary: unknown, fallback: unknown): unknown {
  const first = Array.isArray(primary) ? primary : [];
  const second = Array.isArray(fallback) ? fallback : [];
  if (!first.length) return second;
  return first.map((item, index) => {
    const block = (item ?? {}) as Record<string, unknown>;
    const other = (second[index] ?? {}) as Record<string, unknown>;
    const hasBox = Array.isArray(block.box_2d) || typeof block.x === "number";
    if (hasBox) return block;
    return { ...other, ...block, box_2d: other.box_2d ?? block.box_2d, x: block.x ?? other.x, y: block.y ?? other.y, w: block.w ?? other.w, h: block.h ?? other.h };
  });
}

export async function analyzePhoto(dataUrl: string, target: string, allergens: string[]): Promise<PhotoResult> {
  const image = splitDataUrl(dataUrl);
  const targetName = languageName(target);
  const allergy = allergens.length ? allergens.join(", ") : "nessuna";
  const key = requireKey();
  const models = await visionModelsFor(key);

  const transcriptPrompt = `Sei un trascrittore di menu e insegne giapponesi. ${HANDWRITING_RULES}
${BOX_RULES}
Guarda la foto e restituisci SOLO JSON:
{
  "kind": "menu|product|pharmacy|receipt|omikuji|culture|sign|ticket|other",
  "handwritten": boolean,
  "vertical": boolean,
  "originalText": string,
  "lines": [{"ja": string, "price": string|null, "uncertain": boolean}],
  "blocks": [{"original": string, "box_2d": [ymin, xmin, ymax, xmax], "price": boolean, "vertical": boolean}]
}
originalText: trascrizione fedele, riga per riga o colonna per colonna, nello stesso ordine di lettura. Includi prezzi e intestazioni.
lines: ogni voce leggibile, con il prezzo se c'è.
blocks: ogni scritta visibile, con il riquadro preciso sul testo.`;

  const imagePart = { inlineData: { mimeType: image.mimeType, data: image.data } };

  const first = await generateWithFallback(models, (_model, variant) =>
    withConfig({ contents: [{ role: "user", parts: [{ text: transcriptPrompt }, imagePart] }] }, variant),
  );

  const transcript = parseJsonObject(textFrom(first.payload));
  const originalText = typeof transcript.originalText === "string" ? transcript.originalText : "";
  const lines = Array.isArray(transcript.lines) ? transcript.lines : [];
  const firstBlocks = Array.isArray(transcript.blocks) ? transcript.blocks : [];

  const explainPrompt = `Sei un traduttore e guida di viaggio. ${HANDWRITING_RULES}
${BOX_RULES}
Hai la foto e questa trascrizione giapponese già letta dalla foto. Usala come base e correggila solo se la foto mostra chiaramente un errore:
${originalText || "(trascrizione vuota)"}
Voci: ${JSON.stringify(lines).slice(0, 6000)}
Riquadri già trovati: ${JSON.stringify(firstBlocks).slice(0, 8000)}
Rispondi SOLO con un oggetto JSON. Tutto il testo per l'utente deve essere in ${targetName}.
Non inventare prezzi, dosi o ingredienti che non si vedono: usa null o un array vuoto. Gli allergeni sono una stima prudente, non una certezza.
Campi:
{
  "kind": "menu|product|pharmacy|receipt|omikuji|culture|sign|ticket|other",
  "title": string,
  "summary": string,
  "originalText": string,
  "translation": string,
  "romaji": string,
  "blocks": [{"original": string, "translation": string, "box_2d": [ymin, xmin, ymax, xmax], "price": boolean, "vertical": boolean}],
  "dishes": [{"id": string, "nameJa": string, "nameIt": string, "romaji": string, "explanation": string, "ingredients": string[], "allergens": string[], "price": string|null, "spice": 0-3, "calories": string|null, "vegetarian": boolean|null, "imageQuery": string}],
  "product": {"name": string, "whatItIs": string, "howToUse": string, "ingredients": string[], "allergens": string[], "warnings": string[], "dosage": string, "nutriScore": "A"|"B"|"C"|"D"|"E"|null, "nutriReason": string} | null,
  "receipt": {"merchant": string, "date": string, "currency": string, "items": [{"nameJa": string, "nameIt": string, "quantity": string, "price": string}], "subtotal": string|null, "tax": string|null, "total": string|null, "notes": string} | null,
  "culture": {"meaning": string, "background": string, "howToRead": string, "etiquette": string} | null,
  "contextCards": [{"term": string, "explanation": string}]
}
originalText deve restare la trascrizione giapponese fedele, così il viaggiatore può mostrarla al personale.
blocks: ripeti i riquadri della foto, con la traduzione in ${targetName} dentro "translation". I prezzi restano invariati.
Per un menu elenca ogni piatto leggibile, anche scritto a mano, con nome giapponese originale, spiegazione breve, ingredienti, allergeni probabili, piccantezza, calorie stimate e prezzo se visibile.
Per prodotti, snack, cosmetici e farmaci: cos'è, come si usa, ingredienti, allergeni, avvertenze, dose se indicata, Nutri-Score stimato per cibi e bevande.
Per scontrini: ogni voce, quantità, prezzo, tasse e totale.
Per omikuji, templi, opere e luoghi: significato e contesto culturale.
Allergie dichiarate dal viaggiatore: ${allergy}. Se un piatto o prodotto può contenerle, dillo nel summary e negli allergeni.
imageQuery: nome breve in inglese utile a trovare una foto di riferimento del piatto.`;

  const second = await generateWithFallback(models, (_model, variant) =>
    withConfig({ contents: [{ role: "user", parts: [{ text: explainPrompt }, imagePart] }] }, variant),
  );

  const explained = parseJsonObject(textFrom(second.payload));
  explained.blocks = mergeBlocks(explained.blocks, firstBlocks);
  if (originalText && (typeof explained.originalText !== "string" || explained.originalText.trim().length < originalText.trim().length * 0.5)) {
    explained.originalText = originalText;
  } else if (originalText && typeof explained.originalText !== "string") {
    explained.originalText = originalText;
  }
  if (typeof transcript.kind === "string" && typeof explained.kind !== "string") explained.kind = transcript.kind;
  const result = normalizePhoto(explained);
  if (!result.blocks.length && firstBlocks.length) {
    result.blocks = normalizePhoto({ blocks: firstBlocks }).blocks.map((block: TextBlock) => ({
      ...block,
      translation: block.translation || block.original,
    }));
  }
  return result;
}

export async function translateText(text: string, source: string, target: string): Promise<{ translation: string; romaji: string; notes: string }> {
  const prompt = `Traduci il testo seguente ${source === "auto" ? "dalla lingua in cui è scritto" : `da ${languageName(source)}`} a ${languageName(target)}.
Restituisci SOLO JSON: {"translation": string, "romaji": string, "notes": string}.
romaji: lettura in alfabeto latino se il testo di arrivo o di partenza è giapponese, altrimenti stringa vuota.
notes: una nota breve solo se c'è un doppio senso, un livello di cortesia o un contesto utile; altrimenti stringa vuota.
Testo:
${text}`;

  const key = requireKey();
  const models = await visionModelsFor(key);
  const { payload } = await generateWithFallback(models, (_model, variant) => ({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: variant === "full" ? { responseMimeType: "application/json" } : { responseMimeType: "application/json" },
  }));
  const raw = parseJsonObject(textFrom(payload));
  return {
    translation: typeof raw.translation === "string" ? raw.translation : "",
    romaji: typeof raw.romaji === "string" ? raw.romaji : "",
    notes: typeof raw.notes === "string" ? raw.notes : "",
  };
}

function audioMimeCandidates(mime: string): string[] {
  const clean = mime.split(";")[0].trim().toLowerCase();
  if (clean.includes("mp4") || clean.includes("m4a") || clean.includes("aac")) return ["audio/mp4", "audio/aac", "audio/m4a"];
  if (clean.includes("webm")) return ["audio/webm", "audio/ogg"];
  if (clean.includes("ogg")) return ["audio/ogg", "audio/webm"];
  if (clean.includes("wav")) return ["audio/wav"];
  return [clean || "audio/mp4", "audio/aac", "audio/webm"];
}

export async function transcribeAudio(blob: Blob, language: string): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const data = btoa(binary);
  const languageCode = language === "it" ? "it-IT" : language === "ja" ? "ja-JP" : language === "en" ? "en-US" : "";
  const key = requireKey();
  let lastStatus = 0;
  let lastPayload: GenerateResponse | null = null;
  let sawQuota = false;

  for (const mimeType of audioMimeCandidates(blob.type || "audio/mp4")) {
    for (const model of STT_MODELS) {
      const dedicated = model.includes("transcribe");
      const body = dedicated
        ? {
            contents: [{ role: "user", parts: [{ inlineData: { mimeType, data } }] }],
            generationConfig: {
              audioTranscriptionConfig: {
                languageCodes: languageCode ? [languageCode] : [],
                mode: "VERBATIM",
              },
            },
          }
        : {
            contents: [
              {
                role: "user",
                parts: [
                  { text: `Trascrivi fedelmente l'audio${languageCode ? ` in ${languageCode}` : ""}. Restituisci solo il testo parlato, senza commenti.` },
                  { inlineData: { mimeType, data } },
                ],
              },
            ],
          };
      const { status, payload } = await postJson(`${API}/models/${model}:generateContent`, key, body);
      lastStatus = status;
      lastPayload = payload;
      if (status >= 200 && status < 300) {
        const text = textFrom(payload);
        if (text) return text;
        continue;
      }
      if (status === 429) sawQuota = true;
      if (status === 400) continue;
      if (status === 401 || status === 403) throw italianError(status, payload, false);
      if (status !== 404 && status !== 500 && status !== 503) throw italianError(status, payload, sawQuota);
    }
  }

  if (lastStatus === 429 || sawQuota) throw italianError(429, lastPayload, true);
  throw new GeminiError("Non ho sentito parole chiare. Riprova più vicino al microfono.", lastStatus || 422, rawReason(lastStatus, lastPayload));
}

export async function speakWithGemini(text: string): Promise<Blob> {
  const key = requireKey();
  let lastStatus = 0;
  let lastPayload: GenerateResponse | null = null;
  let sawQuota = false;

  for (const model of TTS_MODELS) {
    const interaction = await fetch(`${API}/interactions`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        model,
        input: [{ type: "user_input", content: [{ type: "text", text }] }],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice: "Kore" }] },
      }),
      signal: timeoutSignal(45000),
    }).catch(() => null);

    if (interaction) {
      const payload = (await interaction.json().catch(() => null)) as {
        steps?: { content?: { data?: string; mime_type?: string; mimeType?: string }[] }[];
        output_audio?: { data?: string };
        error?: { message?: string };
      } | null;
      if (interaction.ok) {
        const data =
          payload?.output_audio?.data ||
          payload?.steps?.flatMap((step) => step.content ?? []).find((part) => part.data)?.data;
        if (data) return base64ToBlob(data, "audio/wav");
      }
      lastStatus = interaction.status;
      if (interaction.status === 429) sawQuota = true;
      if (interaction.status === 401 || interaction.status === 403) throw italianError(interaction.status, payload as GenerateResponse, false);
    }

    const generated = await postJson(`${API}/models/${model}:generateContent`, key, {
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
      },
    });
    lastStatus = generated.status;
    lastPayload = generated.payload;
    if (generated.status >= 200 && generated.status < 300) {
      const part = generated.payload?.candidates?.[0]?.content?.parts?.find((item) => item.inlineData?.data || item.inline_data?.data);
      const data = part?.inlineData?.data || part?.inline_data?.data;
      const mime = part?.inlineData?.mimeType || part?.inline_data?.mime_type || "audio/wav";
      if (data) return base64ToBlob(data, mime);
    }
    if (generated.status === 429) sawQuota = true;
    if (generated.status === 401 || generated.status === 403) throw italianError(generated.status, generated.payload, false);
  }

  throw italianError(lastStatus || 502, lastPayload, sawQuota);
}

function base64ToBlob(data: string, mime: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
