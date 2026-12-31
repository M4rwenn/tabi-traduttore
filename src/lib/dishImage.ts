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

async function wikipediaThumb(query: string, language: "en" | "ja" | "it"): Promise<string | null> {
  const endpoint = new URL(`https://${language}.wikipedia.org/w/api.php`);
  endpoint.searchParams.set("action", "query");
  endpoint.searchParams.set("generator", "search");
  endpoint.searchParams.set("gsrsearch", query);
  endpoint.searchParams.set("gsrlimit", "1");
  endpoint.searchParams.set("prop", "pageimages");
  endpoint.searchParams.set("piprop", "thumbnail");
  endpoint.searchParams.set("pithumbsize", "480");
  endpoint.searchParams.set("format", "json");
  endpoint.searchParams.set("origin", "*");
  const response = await fetch(endpoint);
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    query?: { pages?: Record<string, { thumbnail?: { source?: string } }> };
  };
  const page = Object.values(payload.query?.pages ?? {})[0];
  return safeImageUrl(page?.thumbnail?.source);
}

export async function findDishImage(query: string): Promise<string | null> {
  const clean = query.trim().slice(0, 80);
  if (!clean) return null;
  for (const language of ["en", "ja", "it"] as const) {
    try {
      const url = await wikipediaThumb(clean, language);
      if (url) return url;
    } catch {
      // Wikipedia può non rispondere: si prova la lingua successiva.
    }
  }
  return null;
}
