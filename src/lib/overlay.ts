import type { TextBlock } from "./types";

type Rgb = { r: number; g: number; b: number };
type Rect = { x: number; y: number; w: number; h: number };

const FONT = '"Noto Sans", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", system-ui, sans-serif';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Non riesco a disegnare la foto tradotta."));
    image.src = src;
  });
}

function luminance(color: Rgb): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

function dist(a: Rgb, b: Rgb): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function readPixel(data: Uint8ClampedArray, width: number, x: number, y: number): Rgb {
  const i = (y * width + x) * 4;
  return { r: data[i], g: data[i + 1], b: data[i + 2] };
}

function medianColor(samples: Rgb[]): Rgb {
  if (!samples.length) return { r: 28, g: 32, b: 40 };
  const channel = (key: keyof Rgb) => {
    const values = samples.map((sample) => sample[key]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  return { r: channel("r"), g: channel("g"), b: channel("b") };
}

function rectFromBlock(block: TextBlock, width: number, height: number, padX: number, padY: number): Rect {
  const x = Math.max(0, Math.round((block.x / 100) * width) - padX);
  const y = Math.max(0, Math.round((block.y / 100) * height) - padY);
  const w = Math.min(width - x, Math.round((block.w / 100) * width) + padX * 2);
  const h = Math.min(height - y, Math.round((block.h / 100) * height) + padY * 2);
  return { x, y, w, h };
}

function inside(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h;
}

function overlapsPrice(prices: Rect[], x: number, y: number): boolean {
  return prices.some((price) => inside(price, x, y));
}

function sampleRing(data: Uint8ClampedArray, width: number, height: number, rect: Rect): Rgb[] {
  const samples: Rgb[] = [];
  const pad = Math.max(4, Math.round(Math.min(rect.w, rect.h) * 0.28));
  const left = Math.max(0, rect.x - pad);
  const top = Math.max(0, rect.y - pad);
  const right = Math.min(width - 1, rect.x + rect.w + pad);
  const bottom = Math.min(height - 1, rect.y + rect.h + pad);
  const step = Math.max(1, Math.round(Math.min(rect.w, rect.h) / 18));
  for (let px = left; px <= right; px += step) {
    samples.push(readPixel(data, width, px, top));
    samples.push(readPixel(data, width, px, bottom));
  }
  for (let py = top; py <= bottom; py += step) {
    samples.push(readPixel(data, width, left, py));
    samples.push(readPixel(data, width, right, py));
  }
  return samples;
}

function sampleInterior(data: Uint8ClampedArray, width: number, height: number, rect: Rect): Rgb[] {
  const samples: Rgb[] = [];
  const step = Math.max(1, Math.round(Math.min(rect.w, rect.h) / 16));
  for (let y = Math.max(0, rect.y); y < Math.min(height, rect.y + rect.h); y += step) {
    for (let x = Math.max(0, rect.x); x < Math.min(width, rect.x + rect.w); x += step) {
      samples.push(readPixel(data, width, x, y));
    }
  }
  return samples;
}

function backgroundColor(data: Uint8ClampedArray, width: number, height: number, rect: Rect): Rgb {
  const samples = [...sampleRing(data, width, height, rect), ...sampleInterior(data, width, height, rect)];
  const dark = samples.filter((sample) => luminance(sample) < 100);
  const light = samples.filter((sample) => luminance(sample) > 168);
  if (dark.length >= samples.length * 0.42) return medianColor(dark);
  if (light.length >= samples.length * 0.42) return medianColor(light);
  return medianColor(samples);
}

function isInk(color: Rgb, background: Rgb): boolean {
  const delta = luminance(color) - luminance(background);
  if (luminance(background) < 120) return delta > 26 || dist(color, background) > 46;
  return delta < -26 || dist(color, background) > 44;
}

function isPriceYellow(color: Rgb): boolean {
  return color.r > 148 && color.g > 112 && color.b < 120 && color.r > color.b + 36 && color.g > color.b + 16;
}

function avoidPrices(rect: Rect, prices: Rect[]): Rect {
  let { x, w } = rect;
  const { y, h } = rect;
  for (const price of prices) {
    const separated = price.x >= x + w || price.x + price.w <= x || price.y >= y + h || price.y + price.h <= y;
    if (separated) continue;
    if (price.x >= x + w * 0.28) w = Math.max(16, price.x - x - 3);
    else if (price.x + price.w <= x + w * 0.72) {
      const next = price.x + price.w + 3;
      w = Math.max(16, x + w - next);
      x = next;
    }
  }
  return { x, y, w, h };
}

function inkColor(background: Rgb): Rgb {
  return luminance(background) < 140 ? { r: 248, g: 244, b: 234 } : { r: 28, g: 24, b: 22 };
}

function wrapLines(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = words[0];
  for (const word of words.slice(1)) {
    const next = `${current} ${word}`;
    if (context.measureText(next).width <= maxWidth) current = next;
    else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

function fitText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxHeight: number,
  vertical: boolean,
): { size: number; lines: string[] } {
  const widthLimit = Math.max(16, maxWidth - 6);
  const heightLimit = Math.max(14, maxHeight - 4);
  const start = vertical
    ? Math.min(maxWidth * 0.62, maxHeight * 0.28, 92)
    : Math.min(maxHeight * (text.length > 28 ? 0.42 : 0.7), maxWidth * 0.34, 108);
  let size = Math.max(13, start);
  for (let attempt = 0; attempt < 22; attempt += 1) {
    context.font = `700 ${Math.round(size)}px ${FONT}`;
    const lines = wrapLines(context, text, vertical ? heightLimit : widthLimit);
    const lineHeight = size * 1.12;
    const longest = Math.max(...lines.map((line) => context.measureText(line).width), 0);
    const blockHeight = lines.length * lineHeight;
    const fits = vertical
      ? longest <= heightLimit && blockHeight <= widthLimit
      : longest <= widthLimit && blockHeight <= heightLimit;
    if (fits) return { size, lines };
    size *= 0.92;
    if (size < 11) break;
  }
  context.font = `700 11px ${FONT}`;
  return { size: 11, lines: wrapLines(context, text, vertical ? heightLimit : widthLimit) };
}

function eraseInk(
  context: CanvasRenderingContext2D,
  original: ImageData,
  rect: Rect,
  background: Rgb,
  prices: Rect[],
): void {
  const width = original.width;
  const height = original.height;
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(width, rect.x + rect.w);
  const y1 = Math.min(height, rect.y + rect.h);
  const boxW = Math.max(1, x1 - x0);
  const boxH = Math.max(1, y1 - y0);
  const ink = new Uint8Array(boxW * boxH);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const color = readPixel(original.data, width, x, y);
      if (overlapsPrice(prices, x, y) || isPriceYellow(color)) continue;
      if (isInk(color, background)) ink[(y - y0) * boxW + (x - x0)] = 1;
    }
  }
  const seen = new Uint8Array(ink.length);
  const food = new Uint8Array(ink.length);
  const limit = Math.max(90, Math.round(boxW * boxH * 0.16));
  const stack: number[] = [];
  for (let start = 0; start < ink.length; start += 1) {
    if (!ink[start] || seen[start]) continue;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    const component: number[] = [];
    while (stack.length) {
      const index = stack.pop() as number;
      component.push(index);
      const x = index % boxW;
      const y = Math.floor(index / boxW);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= boxW || ny >= boxH) continue;
          const next = ny * boxW + nx;
          if (!ink[next] || seen[next]) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (component.length >= limit) {
      for (const index of component) food[index] = 1;
    }
  }
  const radius = Math.max(2, Math.round(Math.min(rect.w, rect.h) * 0.07));
  const image = context.getImageData(x0, y0, boxW, boxH);
  const pixels = image.data;
  const fill = new Uint8Array(ink.length);
  for (let y = 0; y < boxH; y += 1) {
    for (let x = 0; x < boxW; x += 1) {
      const index = y * boxW + x;
      if (!ink[index] || food[index]) continue;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= boxW || ny >= boxH) continue;
          if (food[ny * boxW + nx]) continue;
          fill[ny * boxW + nx] = 1;
        }
      }
    }
  }
  for (let y = 0; y < boxH; y += 1) {
    for (let x = 0; x < boxW; x += 1) {
      if (!fill[y * boxW + x]) continue;
      const absX = x0 + x;
      const absY = y0 + y;
      const color = readPixel(original.data, width, absX, absY);
      if (overlapsPrice(prices, absX, absY) || isPriceYellow(color)) continue;
      const local = localBackground(original, absX, absY, ink, food, x0, y0, boxW, boxH, background);
      const i = (y * boxW + x) * 4;
      pixels[i] = local.r;
      pixels[i + 1] = local.g;
      pixels[i + 2] = local.b;
      pixels[i + 3] = 255;
    }
  }
  context.putImageData(image, x0, y0);
}

function localBackground(
  original: ImageData,
  absX: number,
  absY: number,
  ink: Uint8Array,
  food: Uint8Array,
  x0: number,
  y0: number,
  boxW: number,
  boxH: number,
  fallback: Rgb,
): Rgb {
  const samples: Rgb[] = [];
  for (let radius = 3; radius <= 10 && samples.length < 8; radius += 2) {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        const nx = absX - x0 + dx;
        const ny = absY - y0 + dy;
        const sx = absX + dx;
        const sy = absY + dy;
        if (sx < 0 || sy < 0 || sx >= original.width || sy >= original.height) continue;
        if (nx >= 0 && ny >= 0 && nx < boxW && ny < boxH) {
          const index = ny * boxW + nx;
          if (ink[index] || food[index]) continue;
        }
        const color = readPixel(original.data, original.width, sx, sy);
        if (isPriceYellow(color)) continue;
        samples.push(color);
      }
    }
  }
  if (!samples.length) return fallback;
  const median = medianColor(samples);
  const close = samples.filter((sample) => dist(sample, median) < 46);
  return close.length ? medianColor(close) : median;
}

function drawLabel(
  context: CanvasRenderingContext2D,
  rect: Rect,
  text: string,
  ink: Rgb,
  background: Rgb,
  vertical: boolean,
): void {
  const fitted = fitText(context, text, rect.w, rect.h, vertical);
  context.save();
  context.font = `700 ${Math.round(fitted.size)}px ${FONT}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.miterLimit = 2;
  context.lineWidth = Math.max(2.5, fitted.size * 0.16);
  context.strokeStyle = luminance(background) < 140 ? "rgba(10, 12, 16, 0.78)" : "rgba(255, 252, 246, 0.88)";
  context.fillStyle = `rgb(${ink.r}, ${ink.g}, ${ink.b})`;
  const lineHeight = fitted.size * 1.12;
  const paint = (line: string, x: number, y: number) => {
    context.strokeText(line, x, y);
    context.fillText(line, x, y);
  };
  if (vertical) {
    context.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
    context.rotate(-Math.PI / 2);
    const total = fitted.lines.length * lineHeight;
    fitted.lines.forEach((line, index) => {
      paint(line, 0, -total / 2 + lineHeight * index + lineHeight / 2);
    });
  } else {
    const total = fitted.lines.length * lineHeight;
    const start = rect.y + rect.h / 2 - total / 2 + lineHeight / 2;
    fitted.lines.forEach((line, index) => {
      paint(line, rect.x + rect.w / 2, start + index * lineHeight);
    });
  }
  context.restore();
}

export async function renderTranslatedPhoto(imageUrl: string, blocks: TextBlock[]): Promise<string> {
  const image = await loadImage(imageUrl);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Non riesco a disegnare la foto tradotta.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const original = context.getImageData(0, 0, canvas.width, canvas.height);

  const pricePadX = Math.max(2, Math.round(canvas.width * 0.006));
  const pricePadY = Math.max(2, Math.round(canvas.height * 0.004));
  const prices = blocks
    .filter((block) => block.price)
    .map((block) => rectFromBlock(block, canvas.width, canvas.height, pricePadX, pricePadY));

  const textPadX = Math.max(2, Math.round(canvas.width * 0.004));
  const textPadY = Math.max(2, Math.round(canvas.height * 0.003));
  const drawable = blocks
    .filter((block) => !block.price && (block.translation || "").trim())
    .map((block) => ({ block, rect: rectFromBlock(block, canvas.width, canvas.height, textPadX, textPadY) }))
    .sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h);

  for (const item of drawable) {
    if (item.rect.w < 4 || item.rect.h < 4) continue;
    const background = backgroundColor(original.data, canvas.width, canvas.height, item.rect);
    eraseInk(context, original, item.rect, background, prices);
  }

  for (const item of drawable) {
    if (item.rect.w < 4 || item.rect.h < 4) continue;
    const background = backgroundColor(original.data, canvas.width, canvas.height, item.rect);
    const ink = inkColor(background);
    const vertical = Boolean(item.block.vertical) || (item.rect.h > item.rect.w * 1.65 && /[\u3040-\u30ff\u4e00-\u9faf]/.test(item.block.original));
    drawLabel(context, avoidPrices(item.rect, prices), item.block.translation.trim(), ink, background, vertical);
  }

  for (const price of prices) {
    if (price.w < 2 || price.h < 2) continue;
    context.putImageData(original, 0, 0, price.x, price.y, price.w, price.h);
  }

  return canvas.toDataURL("image/jpeg", 0.92);
}
