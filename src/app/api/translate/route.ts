import { guardRequest, jsonError } from "@/lib/guard";
import { completeJson, hasApiKey } from "@/lib/grok";
import { isLanguageCode, languageName } from "@/lib/languages";
import { sampleTranslation } from "@/lib/sample";

export const maxDuration = 45;

export async function POST(request: Request) {
  const guarded = await guardRequest(request, 80, 15 * 60 * 1000);
  if (guarded instanceof Response) return guarded;

  let body: { text?: string; source?: string; target?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Testo non valido.", 400);
  }

  const text = (body.text ?? "").trim();
  const source = body.source ?? "auto";
  const target = body.target ?? "it";
  if (!text || text.length > 4000) return jsonError("Scrivi un testo fino a 4000 caratteri.", 400);
  if (source !== "auto" && !isLanguageCode(source)) return jsonError("Lingua di partenza non supportata.", 400);
  if (!isLanguageCode(target)) return jsonError("Lingua di arrivo non supportata.", 400);

  if (!hasApiKey()) {
    return Response.json(sampleTranslation(text, languageName(target)), {
      headers: { "cache-control": "private, no-store" },
    });
  }

  const prompt = `Traduci il testo seguente ${source === "auto" ? "dalla lingua in cui è scritto" : `da ${languageName(source)}`} a ${languageName(target)}.
Restituisci SOLO JSON: {"translation": string, "romaji": string, "notes": string}.
romaji: lettura in alfabeto latino se il testo di arrivo o di partenza è giapponese, altrimenti stringa vuota.
notes: una nota breve solo se c'è un doppio senso, un livello di cortesia o un contesto utile; altrimenti stringa vuota.
Testo:
${text}`;

  try {
    const raw = await completeJson(prompt);
    return Response.json(
      {
        translation: typeof raw.translation === "string" ? raw.translation : "",
        romaji: typeof raw.romaji === "string" ? raw.romaji : "",
        notes: typeof raw.notes === "string" ? raw.notes : "",
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch {
    return jsonError("Traduzione non riuscita. Controlla la connessione e riprova.", 502);
  }
}
