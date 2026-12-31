import { guardRequest, jsonError } from "@/lib/guard";
import { completeJson, hasApiKey } from "@/lib/grok";
import { languageName, isLanguageCode } from "@/lib/languages";
import { normalizePhoto } from "@/lib/normalize";
import { SAMPLE_MENU } from "@/lib/sample";

export const maxDuration = 60;

const MAX_IMAGE_CHARS = 6_000_000;

export async function POST(request: Request) {
  const guarded = await guardRequest(request, 40, 15 * 60 * 1000);
  if (guarded instanceof Response) return guarded;

  let body: { image?: string; target?: string; allergens?: string[] };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Foto non valida.", 400);
  }

  const image = body.image ?? "";
  const target = body.target ?? "it";
  if (!isLanguageCode(target)) return jsonError("Lingua non supportata.", 400);
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_IMAGE_CHARS) {
    return jsonError("Usa una foto JPEG, PNG o WebP non troppo grande.", 400);
  }

  if (!hasApiKey()) {
    return Response.json(
      { ...SAMPLE_MENU, target },
      { headers: { "cache-control": "private, no-store" } },
    );
  }

  const allergens = Array.isArray(body.allergens)
    ? body.allergens.filter((item) => typeof item === "string").slice(0, 12)
    : [];

  const prompt = `Sei un traduttore e guida di viaggio. Leggi la foto: menu stampato o scritto a mano, insegna, etichetta, scontrino, farmaco, biglietto, omikuji, opera, monumento, museo o altro testo.
Rispondi SOLO con un oggetto JSON. Tutto il testo per l'utente deve essere in ${languageName(target)}.
Non inventare prezzi, dosi o ingredienti che non si vedono: usa null o un array vuoto. Gli allergeni sono una stima prudente, non una certezza.
Campi:
{
  "kind": "menu|product|pharmacy|receipt|omikuji|culture|sign|ticket|other",
  "title": string,
  "summary": string,
  "originalText": string,
  "translation": string,
  "romaji": string,
  "blocks": [{"original": string, "translation": string, "x": number, "y": number, "w": number, "h": number}],
  "dishes": [{"id": string, "nameJa": string, "nameIt": string, "romaji": string, "explanation": string, "ingredients": string[], "allergens": string[], "price": string|null, "spice": 0-3, "calories": string|null, "vegetarian": boolean|null, "imageQuery": string}],
  "product": {"name": string, "whatItIs": string, "howToUse": string, "ingredients": string[], "allergens": string[], "warnings": string[], "dosage": string, "nutriScore": "A"|"B"|"C"|"D"|"E"|null, "nutriReason": string} | null,
  "receipt": {"merchant": string, "date": string, "currency": string, "items": [{"nameJa": string, "nameIt": string, "quantity": string, "price": string}], "subtotal": string|null, "tax": string|null, "total": string|null, "notes": string} | null,
  "culture": {"meaning": string, "background": string, "howToRead": string, "etiquette": string} | null,
  "contextCards": [{"term": string, "explanation": string}]
}
blocks: riquadri in percentuale 0-100 sulla foto, per sovrapporre la traduzione.
Per un menu elenca ogni piatto leggibile, anche scritto a mano, con spiegazione breve, ingredienti, allergeni probabili, piccantezza, calorie stimate e prezzo se visibile.
Per prodotti, snack, cosmetici e farmaci: cos'è, come si usa, ingredienti, allergeni, avvertenze, dose se indicata, Nutri-Score stimato per cibi e bevande.
Per scontrini: ogni voce, quantità, prezzo, tasse e totale.
Per omikuji, templi, opere e luoghi: significato e contesto culturale, senza appiattire il senso.
Allergie dichiarate dal viaggiatore: ${allergens.length ? allergens.join(", ") : "nessuna"}. Se un piatto o prodotto può contenerle, dillo nel summary e negli allergeni.
imageQuery: nome breve in inglese utile a trovare una foto di riferimento del piatto.`;

  try {
    const raw = await completeJson(prompt, image);
    const result = normalizePhoto(raw);
    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return jsonError("Non sono riuscito a leggere la foto. Riprova con più luce e il testo ben inquadrato.", 502);
  }
}
