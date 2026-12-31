const STORAGE_KEY = "tabi-gemini-key";

export function readGeminiKey(): string {
  if (typeof window === "undefined") return "";
  return (localStorage.getItem(STORAGE_KEY) ?? "").trim();
}

export function saveGeminiKey(value: string): void {
  localStorage.setItem(STORAGE_KEY, value.trim());
}

export function clearGeminiKey(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function looksLikeGeminiKey(value: string): boolean {
  const key = value.trim();
  return key.length >= 20 && !/\s/.test(key);
}
