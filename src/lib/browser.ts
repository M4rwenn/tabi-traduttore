const DB_NAME = "tabi-history";
const STORE = "items";

export function openHistory(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readHistory<T>(): Promise<T[]> {
  const db = await openHistory();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result as T[]).sort((a, b) => {
      const left = a as { createdAt?: number };
      const right = b as { createdAt?: number };
      return (right.createdAt ?? 0) - (left.createdAt ?? 0);
    }));
    request.onerror = () => reject(request.error);
  });
}

export async function saveHistoryItem(item: unknown): Promise<void> {
  const db = await openHistory();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteHistoryItem(id: string): Promise<void> {
  const db = await openHistory();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function fileToJpegDataUrl(file: Blob, maxSide = 2000): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  const image = bitmap ?? (await loadImage(file));
  const width = "width" in image ? image.width : 0;
  const height = "height" in image ? image.height : 0;
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(8, Math.round(width * scale));
  canvas.height = Math.max(8, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Impossibile preparare la foto.");
  context.drawImage(image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
  liftFlatContrast(context, canvas.width, canvas.height);
  if (bitmap) bitmap.close();
  let quality = 0.88;
  let url = canvas.toDataURL("image/jpeg", quality);
  while (url.length > 3_600_000 && quality > 0.64) {
    quality -= 0.08;
    url = canvas.toDataURL("image/jpeg", quality);
  }
  return url;
}

function liftFlatContrast(context: CanvasRenderingContext2D, width: number, height: number): void {
  const frame = context.getImageData(0, 0, width, height);
  const pixels = frame.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < pixels.length; i += 16) {
    const y = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const span = Math.max(24, max - min);
  if (span >= 150) return;
  for (let i = 0; i < pixels.length; i += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      const stretched = ((pixels[i + channel] - min) / span) * 255;
      pixels[i + channel] = Math.max(0, Math.min(255, pixels[i + channel] * 0.55 + stretched * 0.45));
    }
  }
  context.putImageData(frame, 0, 0);
}

export async function shareOrSaveImage(dataUrl: string, filename = "tabi-traduzione.jpg"): Promise<void> {
  const blob = await fetch(dataUrl).then((response) => response.blob());
  const file = new File([blob], filename, { type: "image/jpeg" });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: "Tabi" });
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Formato foto non supportato. Prova a scattarla di nuovo."));
    };
    image.src = url;
  });
}

export function pickRecorderMime(): string {
  const types = ["audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm"];
  if (typeof MediaRecorder === "undefined") return "";
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export function isStandalone(): boolean {
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null;

export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!("speechSynthesis" in window)) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const existing = window.speechSynthesis.getVoices();
    if (existing.length) {
      resolve(existing);
      return;
    }
    const timer = window.setTimeout(() => resolve(window.speechSynthesis.getVoices()), 1200);
    window.speechSynthesis.onvoiceschanged = () => {
      window.clearTimeout(timer);
      resolve(window.speechSynthesis.getVoices());
    };
  });
  return voicesReady;
}

export async function speakLocal(text: string, lang: string): Promise<boolean> {
  if (!("speechSynthesis" in window) || !text) return false;
  const voices = await loadVoices();
  const prefix = lang.slice(0, 2).toLowerCase();
  const voice =
    voices.find((item) => item.lang.toLowerCase() === lang.toLowerCase()) ??
    voices.find((item) => item.lang.toLowerCase().startsWith(prefix));
  if (!voice && voices.length > 0) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice?.lang || lang;
  if (voice) utterance.voice = voice;
  utterance.rate = prefix === "ja" ? 0.92 : 1;
  window.speechSynthesis.speak(utterance);
  return true;
}

export async function speakWithFallback(text: string, language: string, speechLang: string): Promise<void> {
  const spoken = await speakLocal(text, speechLang);
  if (spoken) return;
  try {
    const { speakWithGemini } = await import("./gemini");
    const blob = await speakWithGemini(text);
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    await audio.play();
  } catch {
    const fallback = await speakLocal(text, speechLang || language);
    if (!fallback) throw new Error("Non riesco a leggere il testo. Su iPhone controlla che sia installata una voce giapponese.");
  }
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}
