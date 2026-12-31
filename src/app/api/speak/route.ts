import { guardRequest, jsonError } from "@/lib/guard";
import { hasApiKey, speakText } from "@/lib/grok";
import { isLanguageCode, languageByCode } from "@/lib/languages";

export const maxDuration = 30;

export async function POST(request: Request) {
  const guarded = await guardRequest(request, 60, 15 * 60 * 1000);
  if (guarded instanceof Response) return guarded;

  let body: { text?: string; language?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Testo non valido.", 400);
  }

  const text = (body.text ?? "").trim();
  const language = body.language ?? "ja";
  if (!text || text.length > 500) return jsonError("Testo da leggere troppo lungo.", 400);
  if (!isLanguageCode(language)) return jsonError("Lingua non supportata.", 400);
  if (!hasApiKey()) return jsonError("Audio del server non disponibile senza la chiave di traduzione. Uso la voce del telefono.", 503);

  const tts = languageByCode(language)?.tts ?? "auto";
  try {
    const audio = await speakText(text, tts);
    return new Response(audio, {
      headers: {
        "content-type": "audio/mpeg",
        "cache-control": "private, no-store",
      },
    });
  } catch {
    return jsonError("Non riesco a leggere il testo ad alta voce.", 502);
  }
}
