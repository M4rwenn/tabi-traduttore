import { guardRequest, jsonError } from "@/lib/guard";
import { generateDishImage, hasApiKey } from "@/lib/grok";

export const maxDuration = 30;

const cache = new Map<string, { url: string | null; expires: number }>();
const UA = "TabiTravelTranslator/1.0 (personal Japan travel helper)";

function safeImageUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname === "thumb.wikimedia.org" || parsed.hostname === "upload.wikimedia.org") return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

async function wikipediaThumb(query: string): Promise<string | null> {
  const endpoint = new URL("https://en.wikipedia.org/w/api.php");
  endpoint.searchParams.set("action", "query");
  endpoint.searchParams.set("generator", "search");
  endpoint.searchParams.set("gsrsearch", query);
  endpoint.searchParams.set("gsrlimit", "1");
  endpoint.searchParams.set("prop", "pageimages");
  endpoint.searchParams.set("piprop", "thumbnail");
  endpoint.searchParams.set("pithumbsize", "480");
  endpoint.searchParams.set("format", "json");
  const response = await fetch(endpoint, { headers: { "User-Agent": UA } });
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    query?: { pages?: Record<string, { thumbnail?: { source?: string } }> };
  };
  const page = Object.values(payload.query?.pages ?? {})[0];
  return safeImageUrl(page?.thumbnail?.source);
}

export async function GET(request: Request) {
  const guarded = await guardRequest(request, 80, 15 * 60 * 1000);
  if (guarded instanceof Response) return guarded;

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (!query || query.length > 80 || !/^[\p{L}\p{N} .,'’-]+$/u.test(query)) {
    return jsonError("Ricerca non valida.", 400);
  }

  const cached = cache.get(query);
  if (cached && cached.expires > Date.now()) {
    return Response.json({ url: cached.url }, { headers: { "cache-control": "private, no-store" } });
  }

  let url: string | null = null;
  try {
    url = await wikipediaThumb(query);
  } catch {
    url = null;
  }

  if (!url && hasApiKey()) {
    try {
      const generated = await generateDishImage(query);
      url = generated;
    } catch {
      url = null;
    }
  }

  cache.set(query, { url, expires: Date.now() + 6 * 60 * 60 * 1000 });
  return Response.json({ url }, { headers: { "cache-control": "private, no-store" } });
}
