import { guardRequest, jsonError } from "@/lib/guard";
import { hasApiKey, transcribeAudio } from "@/lib/grok";
import { isLanguageCode, languageByCode } from "@/lib/languages";

export const maxDuration = 45;

const MAX_BYTES = 8 * 1024 * 1024;

export async function POST(request: Request) {
  const guarded = await guardRequest(request, 40, 15 * 60 * 1000);
  if (guarded instanceof Response) return guarded;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Audio non valido.", 400);
  }

  const file = form.get("file");
  const language = String(form.get("language") ?? "");
  if (!(file instanceof Blob) || file.size < 200 || file.size > MAX_BYTES) {
    return jsonError("Registrazione troppo breve o troppo lunga.", 400);
  }
  if (language && !isLanguageCode(language)) return jsonError("Lingua non supportata.", 400);

  if (!hasApiKey()) {
    const sample = language === "ja" ? "これをください。" : "Vorrei questo, per favore.";
    return Response.json(
      { text: sample, sample: true },
      { headers: { "cache-control": "private, no-store" } },
    );
  }

  const speech = language ? languageByCode(language)?.speech : undefined;
  const type = file.type || "audio/mp4";
  const filename = type.includes("webm") ? "clip.webm" : type.includes("ogg") ? "clip.ogg" : "clip.mp4";

  try {
    const text = await transcribeAudio(file, filename, speech);
    if (!text) return jsonError("Non ho sentito parole chiare. Riprova più vicino al microfono.", 422);
    return Response.json({ text }, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return jsonError("Trascrizione non riuscita. Riprova.", 502);
  }
}
