import { requireIdentity } from "../../cursor/identity.js";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export async function guardRequest(
  request: Request,
  limit: number,
  windowMs: number,
): Promise<{ sub: string } | Response> {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return Response.json({ error: "Richiesta non consentita." }, { status: 403 });
  }

  const identity = await requireIdentity(request);
  if (identity instanceof Response) {
    return Response.json({ error: "Accedi per usare il traduttore." }, { status: 401 });
  }

  const key = `${identity.sub}:${limit}:${windowMs}`;
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
  } else if (current.count >= limit) {
    return Response.json(
      { error: "Troppe richieste in poco tempo. Riprova tra qualche minuto." },
      { status: 429 },
    );
  } else {
    current.count += 1;
  }

  return { sub: identity.sub };
}

export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "cache-control": "private, no-store" } });
}
