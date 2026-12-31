const BASES = ["https://api.grok.com/v1", "https://api.x.ai/v1"];

export function apiKey(): string {
  return process.env.XAI_API_KEY?.trim() ?? "";
}

export function hasApiKey(): boolean {
  return apiKey() !== "";
}

async function grokFetch(path: string, init: RequestInit): Promise<Response> {
  const key = apiKey();
  let lastError: unknown;
  for (const base of BASES) {
    try {
      const response = await fetch(`${base}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(init.headers ?? {}),
        },
      });
      if (response.status !== 404 || base === BASES[BASES.length - 1]) return response;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Servizio di traduzione non raggiungibile.");
}

function extractText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const data = payload as {
    output_text?: string;
    output?: { content?: { type?: string; text?: string }[] }[];
  };
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text;
  const chunks: string[] = [];
  for (const item of data.output ?? []) {
    for (const part of item.content ?? []) {
      if (part.type === "output_text" && part.text) chunks.push(part.text);
    }
  }
  return chunks.join("\n").trim();
}

export function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Risposta non leggibile.");
  return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
}

export async function completeJson(prompt: string, imageDataUrl?: string): Promise<Record<string, unknown>> {
  const content: unknown[] = [];
  if (imageDataUrl) {
    content.push({ type: "input_image", image_url: imageDataUrl, detail: "high" });
  }
  content.push({ type: "input_text", text: prompt });

  const response = await grokFetch("/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "grok-4.7",
      input: [{ role: "user", content }],
      text: { format: { type: "json_object" } },
    }),
  });

  if (!response.ok) {
    throw new Error(`Traduzione non riuscita (${response.status}).`);
  }
  const payload = await response.json();
  return parseJsonObject(extractText(payload));
}

export async function transcribeAudio(file: Blob, filename: string, language?: string): Promise<string> {
  const form = new FormData();
  form.append("model", "grok-voice-transcribe-2.0");
  form.append("format", "true");
  if (language) form.append("language", language);
  form.append("file", file, filename);

  const response = await grokFetch("/stt", { method: "POST", body: form });
  if (!response.ok) throw new Error(`Trascrizione non riuscita (${response.status}).`);
  const payload = (await response.json()) as { text?: string };
  return (payload.text ?? "").trim();
}

export async function generateDishImage(query: string): Promise<string | null> {
  const response = await grokFetch("/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "grok-imagine-image",
      prompt: `Realistic reference photo of the Japanese dish or food called ${query}, plated, no text, no watermark.`,
    }),
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as { data?: { url?: string }[] };
  const url = payload.data?.[0]?.url ?? "";
  return url.startsWith("https://") ? url : null;
}

export async function speakText(text: string, language: string): Promise<ArrayBuffer> {
  const response = await grokFetch("/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      voice_id: "eve",
      language,
    }),
  });
  if (!response.ok) throw new Error(`Audio non riuscito (${response.status}).`);
  return response.arrayBuffer();
}
