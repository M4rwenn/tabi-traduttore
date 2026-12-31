import { guardRequest } from "@/lib/guard";
import { hasApiKey } from "@/lib/grok";

export async function GET(request: Request) {
  const guarded = await guardRequest(request, 30, 15 * 60 * 1000);
  if (guarded instanceof Response) return guarded;
  return Response.json(
    { ready: hasApiKey() },
    { headers: { "cache-control": "private, no-store" } },
  );
}
