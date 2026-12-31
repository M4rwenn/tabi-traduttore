import type { TextBlock } from "./types";

type Rect = { x: number; y: number; w: number; h: number };
type Rgb = { r: number; g: number; b: number };
type Label = {
  block: TextBlock;
  text: string;
  erase: Rect;
  draw: Rect;
  vertical: boolean;
  bubble: boolean;
  title: boolean;
  descriptive: boolean;
};

const FONT = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans", "Liberation Sans", system-ui, sans-serif';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Non riesco a disegnare la foto tradotta."));
    image.src = src;
  });
}

function rectFromBlock(block: TextBlock, width: number, height: number, padX: number, padY: number): Rect {
  const x = Math.max(0, Math.round((block.x / 100) * width) - padX);
  const y = Math.max(0, Math.round((block.y / 100) * height) - padY);
  const w = Math.min(width - x, Math.round((block.w / 100) * width) + padX * 2);
  const h = Math.min(height - y, Math.round((block.h / 100) * height) + padY * 2);
  return { x, y, w, h };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function luminanceOf(color: Rgb): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

function px(unit: number, value: number): number {
  return Math.max(1, Math.round(value * unit));
}

function boxMean(mask: Uint8Array, width: number, height: number, radius: number): Float32Array {
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 1; y <= height; y += 1) {
    let row = 0;
    for (let x = 1; x <= width; x += 1) {
      row += mask[(y - 1) * width + (x - 1)];
      integral[y * (width + 1) + x] = integral[(y - 1) * (width + 1) + x] + row;
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const sum =
        integral[(y1 + 1) * (width + 1) + (x1 + 1)] -
        integral[y0 * (width + 1) + (x1 + 1)] -
        integral[(y1 + 1) * (width + 1) + x0] +
        integral[y0 * (width + 1) + x0];
      out[y * width + x] = sum / ((y1 - y0 + 1) * (x1 - x0 + 1));
    }
  }
  return out;
}

type ComponentBox = { minX: number; minY: number; maxX: number; maxY: number; count: number; w: number; h: number };

function labelComponents(
  mask: Uint8Array,
  width: number,
  height: number,
): { labels: Int32Array; sizes: number[]; boxes: ComponentBox[] } {
  const labels = new Int32Array(width * height);
  const sizes = [0];
  const boxes: ComponentBox[] = [{ minX: 0, minY: 0, maxX: 0, maxY: 0, count: 0, w: 0, h: 0 }];
  const stack = new Int32Array(width * height);
  let next = 1;
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || labels[start]) continue;
    let top = 0;
    stack[top++] = start;
    labels[start] = next;
    let size = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    while (top) {
      const index = stack[--top];
      size += 1;
      const x = index % width;
      const y = (index / width) | 0;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbor = ny * width + nx;
          if (!mask[neighbor] || labels[neighbor]) continue;
          labels[neighbor] = next;
          stack[top++] = neighbor;
        }
      }
    }
    sizes[next] = size;
    boxes[next] = { minX, minY, maxX, maxY, count: size, w: maxX - minX + 1, h: maxY - minY + 1 };
    next += 1;
  }
  return { labels, sizes, boxes };
}

function dilate(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return mask.slice();
  const mean = boxMean(mask, width, height, radius);
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) out[i] = mean[i] > 0 ? 1 : 0;
  return out;
}

function fillHoles(mask: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(mask.length);
  const stack = new Int32Array(width * height);
  let top = 0;
  const push = (x: number, y: number) => {
    const index = y * width + x;
    if (mask[index] || outside[index]) return;
    outside[index] = 1;
    stack[top++] = index;
  };
  for (let x = 0; x < width; x += 1) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    push(0, y);
    push(width - 1, y);
  }
  while (top) {
    const index = stack[--top];
    const x = index % width;
    const y = (index / width) | 0;
    if (x > 0) push(x - 1, y);
    if (x + 1 < width) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y + 1 < height) push(x, y + 1);
  }
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) out[i] = mask[i] || !outside[i] ? 1 : 0;
  return out;
}

function longestRun(xs: number[], gap: number): { run: number; start: number; end: number } {
  if (!xs.length) return { run: 0, start: 0, end: 0 };
  let best = 0;
  let bestStart = 0;
  let bestEnd = 0;
  let start = 0;
  for (let i = 1; i <= xs.length; i += 1) {
    if (i < xs.length && xs[i] - xs[i - 1] <= gap) continue;
    const run = xs[i - 1] - xs[start] + 1;
    if (run > best) {
      best = run;
      bestStart = start;
      bestEnd = i - 1;
    }
    start = i;
  }
  return { run: best, start: xs[bestStart], end: xs[bestEnd] };
}

function boardIsDark(lum: Float32Array, sat: Uint8Array): boolean {
  const samples: number[] = [];
  for (let i = 0; i < lum.length; i += 7) {
    if (sat[i] < 42) samples.push(lum[i]);
  }
  return median(samples) < 128;
}

function buildFoodMask(
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  width: number,
  height: number,
  unit: number,
): Uint8Array {
  const wall = new Uint8Array(width * height);
  const wallX = Math.round(width * 0.9);
  for (let y = 0; y < height; y += 1) {
    for (let x = wallX; x < width; x += 1) {
      const i = y * width + x;
      const p = i * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      if (r > 132 && g > 72 && r > b + 36 && sat[i] > 36) wall[i] = 1;
    }
  }

  const boardish = (i: number) => sat[i] < 28 && lum[i] > 50 && lum[i] < 138 && data[i * 4 + 2] + 8 >= data[i * 4];
  const meatish = (i: number) => {
    if (wall[i] || boardish(i)) return false;
    const r = data[i * 4];
    const b = data[i * 4 + 2];
    if (sat[i] >= 32 && lum[i] > 50) return true;
    if (lum[i] >= 145 && r > b + 6) return true;
    if (lum[i] >= 165 && r >= b - 2 && sat[i] >= 6) return true;
    return false;
  };

  const seed = new Uint8Array(width * height);
  const priceYellow = (i: number) => {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    return g > 120 && r > 130 && Math.abs(r - g) < 42 && g > b + 48 && r > b + 55 && sat[i] > 42 && lum[i] > 120;
  };
  for (let i = 0; i < seed.length; i += 1) seed[i] = sat[i] > 46 && lum[i] > 56 && lum[i] < 246 && !wall[i] && !priceYellow(i) ? 1 : 0;
  const seeded = labelComponents(seed, width, height);
  const food = new Uint8Array(width * height);
  const minSeed = Math.round(380 * unit * unit);
  const growPad = px(unit, 28);
  for (let id = 1; id < seeded.sizes.length; id += 1) {
    const box = seeded.boxes[id];
    if (seeded.sizes[id] < minSeed) continue;
    if (box.w < px(unit, 18) || box.h < px(unit, 16) || box.w > width * 0.52 || box.h > height * 0.3) continue;
    let reds = 0;
    for (let y = box.minY; y <= box.maxY; y += 1) {
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (seeded.labels[i] !== id) continue;
        const p = i * 4;
        if (data[p] > data[p + 1] + 18 && data[p] > data[p + 2] + 8) reds += 1;
      }
    }
    if (box.h <= px(unit, 36) && box.w >= box.h * 2.2 && reds / Math.max(1, seeded.sizes[id]) > 0.45) continue;
    if (box.maxX >= width - 3 && box.minX > width * 0.72) continue;
    if (box.maxY >= height - 3 && box.minY > height * 0.9) continue;
    if (seeded.sizes[id] / (box.w * box.h) < 0.14) continue;
    const x0 = Math.max(0, box.minX - growPad);
    const y0 = Math.max(0, box.minY - growPad);
    const x1 = Math.min(width - 1, box.maxX + growPad);
    const y1 = Math.min(height - 1, box.maxY + growPad);
    const stack = new Int32Array((x1 - x0 + 1) * (y1 - y0 + 1) + 8);
    let top = 0;
    for (let y = box.minY; y <= box.maxY; y += 1) {
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (seeded.labels[i] !== id || food[i]) continue;
        food[i] = 1;
        stack[top++] = i;
      }
    }
    while (top) {
      const index = stack[--top];
      const x = index % width;
      const y = (index / width) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < x0 || ny < y0 || nx > x1 || ny > y1) continue;
        const next = ny * width + nx;
        if (food[next] || priceYellow(next) || !meatish(next)) continue;
        food[next] = 1;
        stack[top++] = next;
      }
    }
  }

  const grown = fillHoles(dilate(food, width, height, px(unit, 2)), width, height);
  food.set(grown);

  const bright = new Uint8Array(width * height);
  for (let i = 0; i < bright.length; i += 1) bright[i] = lum[i] > 148 && sat[i] < 72 && !wall[i] ? 1 : 0;
  const brightMean = boxMean(bright, width, height, px(unit, 10));
  const core = new Uint8Array(width * height);
  for (let i = 0; i < core.length; i += 1) core[i] = bright[i] && brightMean[i] > 0.4 ? 1 : 0;
  const bowlsLabeled = labelComponents(core, width, height);
  const bowls = new Uint8Array(width * height);
  for (let id = 1; id < bowlsLabeled.sizes.length; id += 1) {
    const box = bowlsLabeled.boxes[id];
    if (bowlsLabeled.sizes[id] < Math.round(1800 * unit * unit)) continue;
    if (box.w < px(unit, 60) || box.h < px(unit, 28) || box.w > width * 0.52 || box.h > height * 0.3) continue;
    if (box.minY < height * 0.42) continue;
    if (bowlsLabeled.sizes[id] / (box.w * box.h) < 0.24) continue;
    if (box.h > box.w * 1.15) continue;
    if (box.minX > width * 0.78) continue;
    for (let y = box.minY; y <= box.maxY; y += 1) {
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (bowlsLabeled.labels[i] === id) bowls[i] = 1;
      }
    }
  }
  const bowlFill = fillHoles(dilate(bowls, width, height, px(unit, 4)), width, height);
  for (let i = 0; i < food.length; i += 1) if (bowlFill[i]) food[i] = 1;

  const nori = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < nori.length; i += 1, p += 4) {
    const chroma = data[p + 2] - (data[p] + data[p + 1]) / 2;
    nori[i] = chroma < -8 && sat[i] < 72 && lum[i] > 28 && lum[i] < 165 ? 1 : 0;
  }
  const noriMean = boxMean(nori, width, height, px(unit, 3));
  const noriCore = new Uint8Array(width * height);
  for (let i = 0; i < nori.length; i += 1) noriCore[i] = nori[i] && noriMean[i] > 0.42 ? 1 : 0;
  const sheets = labelComponents(noriCore, width, height);
  let bestSheet = 0;
  for (let id = 1; id < sheets.sizes.length; id += 1) {
    const box = sheets.boxes[id];
    if (sheets.sizes[id] < Math.round(2500 * unit * unit)) continue;
    if (Math.min(box.w, box.h) < px(unit, 50) || box.w > width * 0.42 || box.h > height * 0.2) continue;
    if (box.minY < height * 0.62 || box.maxY > height * 0.97) continue;
    if (box.minX < width * 0.28 || box.maxX > width * 0.9) continue;
    if (!bestSheet || sheets.sizes[id] > sheets.sizes[bestSheet]) bestSheet = id;
  }
  if (bestSheet) {
    const sheet = new Uint8Array(width * height);
    const box = sheets.boxes[bestSheet];
    for (let i = 0; i < sheet.length; i += 1) if (sheets.labels[i] === bestSheet) sheet[i] = 1;
    const closed = fillHoles(dilate(sheet, width, height, px(unit, 2)), width, height);
    for (let i = 0; i < food.length; i += 1) if (closed[i]) food[i] = 1;
    const x0 = Math.max(0, box.minX - px(unit, 18));
    const x1 = Math.min(width - 1, box.maxX + px(unit, 18));
    const y0 = Math.min(height - 1, box.maxY - 2);
    const y1 = Math.min(height - 1, box.maxY + px(unit, 52));
    let rimBottom = y0;
    for (let y = y0; y <= y1; y += 1) {
      let hits = 0;
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (lum[i] > 140 && sat[i] < 55) hits += 1;
      }
      if (hits / Math.max(1, x1 - x0 + 1) > 0.12) rimBottom = y;
    }
    rimBottom = Math.min(height - 1, rimBottom + 3);
    const rim = new Uint8Array(width * height);
    for (let y = y0; y <= rimBottom; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (lum[i] > 140 && sat[i] < 55) {
          food[i] = 1;
          rim[i] = 1;
        }
      }
    }
    const rimClosed = fillHoles(dilate(rim, width, height, px(unit, 2)), width, height);
    for (let y = y0; y <= rimBottom; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (rimClosed[i] && lum[i] > 90 && sat[i] < 70 && !wall[i]) food[i] = 1;
      }
    }
  }

  for (let i = 0; i < food.length; i += 1) if (wall[i]) food[i] = 0;
  const topCut = Math.round(height * 0.04);
  const bottomCut = Math.round(height * 0.975);
  for (let y = 0; y < topCut; y += 1) food.fill(0, y * width, y * width + width);
  for (let y = bottomCut; y < height; y += 1) food.fill(0, y * width, y * width + width);

  const noriLike = new Uint8Array(width * height);
  const boardDrip = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < food.length; i += 1, p += 4) {
    const chroma = data[p + 2] - (data[p] + data[p + 1]) / 2;
    noriLike[i] = chroma < -6 && lum[i] < 145 && sat[i] < 80 ? 1 : 0;
    boardDrip[i] = food[i] && sat[i] < 32 && lum[i] > 40 && lum[i] < 145 && !noriLike[i] ? 1 : 0;
  }
  for (let i = 0; i < food.length; i += 1) if (boardDrip[i]) food[i] = 0;

  const kept = labelComponents(food, width, height);
  const accept = new Uint8Array(kept.sizes.length);
  const minKeep = Math.round(8000 * unit * unit);
  for (let id = 1; id < kept.sizes.length; id += 1) {
    const box = kept.boxes[id];
    if (kept.sizes[id] < minKeep) continue;
    if (box.h <= px(unit, 40) && box.w >= box.h * 1.8) continue;
    if (box.minY < height * 0.24 && kept.sizes[id] < Math.round(20000 * unit * unit)) continue;
    accept[id] = 1;
  }
  const filtered = new Uint8Array(width * height);
  for (let i = 0; i < food.length; i += 1) if (accept[kept.labels[i]]) filtered[i] = 1;
  const filled = fillHoles(filtered, width, height);

  if (bestSheet) {
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let any = false;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        const p = i * 4;
        const chroma = data[p + 2] - (data[p] + data[p + 1]) / 2;
        if (!filled[i] || chroma >= -4 || lum[i] >= 150) continue;
        any = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (any) {
      const x0 = Math.max(1, minX - px(unit, 8));
      const x1 = Math.min(width - 2, maxX + px(unit, 8));
      const y0 = Math.max(1, minY - px(unit, 8));
      const y1 = Math.min(height - 2, maxY + px(unit, 6));
      for (let pass = 0; pass < 3; pass += 1) {
        const patch = filled.slice();
        for (let y = y0; y <= y1; y += 1) {
          for (let x = x0; x <= x1; x += 1) {
            const i = y * width + x;
            if (filled[i]) continue;
            let near = 0;
            let total = 0;
            for (let yy = y - 3; yy <= y + 3; yy += 1) {
              for (let xx = x - 3; xx <= x + 3; xx += 1) {
                total += 1;
                if (patch[yy * width + xx]) near += 1;
              }
            }
            const p = i * 4;
            const chroma = data[p + 2] - (data[p] + data[p + 1]) / 2;
            const olive = chroma < -4 && lum[i] < 155 && sat[i] < 78;
            const ceramic = lum[i] > 128 && sat[i] < 62;
            if ((olive && near / total >= 0.22) || (ceramic && near / total >= 0.18) || near / total >= 0.55) filled[i] = 1;
          }
        }
      }
      // Keep the pale bowl under the nori. Bright chalk captions are not ceramic.
      const nearSheet = dilate(filled, width, height, px(unit, 10));
      const rimBottom = Math.min(height - 2, maxY + px(unit, 22));
      for (let y = Math.max(1, maxY - px(unit, 6)); y <= rimBottom; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          const i = y * width + x;
          if (nearSheet[i] && lum[i] > 132 && sat[i] < 58 && !wall[i]) filled[i] = 1;
        }
      }
    }
  }

  const closedFood = dilate(filled, width, height, 1);
  for (let i = 0; i < closedFood.length; i += 1) {
    if (boardDrip[i] || wall[i]) closedFood[i] = 0;
  }
  const rim = dilate(bowls, width, height, px(unit, 6));
  for (let i = 0; i < closedFood.length; i += 1) {
    if (rim[i] && lum[i] > 120 && sat[i] < 70 && !wall[i]) closedFood[i] = 1;
  }
  // Close small gaps inside a food photo without swallowing nearby captions.
  const sealed = fillHoles(closedFood, width, height);
  for (let i = 0; i < sealed.length; i += 1) {
    if (wall[i]) sealed[i] = 0;
  }
  // Caption chalk under a meat photo is not part of the meat. Leave bowls and fat alone.
  const meatParts = labelComponents(sealed, width, height);
  for (let id = 1; id < meatParts.sizes.length; id += 1) {
    const box = meatParts.boxes[id];
    if (box.minY > height * 0.5 || box.maxY < height * 0.28) continue;
    let meatBottom = box.minY;
    for (let y = box.minY; y <= box.maxY; y += 1) {
      let strong = 0;
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (meatParts.labels[i] === id && sat[i] > 70) strong += 1;
      }
      if (strong >= 8) meatBottom = y;
    }
    const cut = Math.min(box.maxY, meatBottom + px(unit, 3));
    for (let y = cut + 1; y <= box.maxY; y += 1) {
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (meatParts.labels[i] !== id) continue;
        if (sat[i] < 74) sealed[i] = 0;
      }
    }
  }
  return sealed;
}

function underlineMask(
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  yellow: Uint8Array,
  width: number,
  height: number,
  unit: number,
  blocks: TextBlock[],
  boardRight: Int16Array,
): Uint8Array {
  const pink = new Uint8Array(width * height);
  const red = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < pink.length; i += 1, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    if (yellow[i]) continue;
    // White chalk is brighter and less red than a hand-drawn rule.
    const chalkWhite = lum[i] > 146 && sat[i] < 34;
    pink[i] = !chalkWhite && r > g + 12 && r >= b && sat[i] >= 26 && lum[i] > 68 && lum[i] < 200 ? 1 : 0;
    red[i] = !chalkWhite && r > g + 16 && r > b + 4 && sat[i] >= 28 && sat[i] < 160 && lum[i] > 58 && lum[i] < 200 ? 1 : 0;
  }
  const ruleInk = new Uint8Array(width * height);
  for (let i = 0; i < ruleInk.length; i += 1) ruleInk[i] = red[i] || pink[i] ? 1 : 0;
  const redThick = new Int16Array(width * height);
  const pinkThick = new Int16Array(width * height);
  const measure = (mask: Uint8Array, thick: Int16Array) => {
    for (let x = 0; x < width; x += 1) {
      let y = 0;
      while (y < height) {
        if (!mask[y * width + x]) {
          y += 1;
          continue;
        }
        const top = y;
        while (y < height && mask[y * width + x]) y += 1;
        for (let yy = top; yy < y; yy += 1) thick[yy * width + x] = y - top;
      }
    }
  };
  measure(red, redThick);
  measure(pink, pinkThick);
  const keep = new Uint8Array(width * height);
  const gap = px(unit, 18);
  const closeRule = (xa: number, xb: number, ya: number, yb: number, source: Uint8Array, bridge = gap) => {
    for (let row = Math.max(0, ya); row <= Math.min(height - 1, yb); row += 1) {
      let xx = Math.max(0, xa);
      const right = Math.min(width - 1, xb);
      while (xx <= right) {
        if (!source[row * width + xx]) {
          xx += 1;
          continue;
        }
        let end = xx;
        while (end + 1 <= right && source[row * width + end + 1]) end += 1;
        let gapEnd = end + 1;
        while (gapEnd <= right && gapEnd - end <= bridge && !source[row * width + gapEnd]) gapEnd += 1;
        const bridged = gapEnd <= right && source[row * width + gapEnd] && gapEnd - end <= bridge;
        const stop = bridged ? gapEnd : end;
        for (let fill = xx; fill <= stop; fill += 1) {
          if (bridged || source[row * width + fill]) keep[row * width + fill] = 1;
        }
        xx = stop + 1;
      }
    }
  };
  for (const block of blocks) {
    if (block.price) continue;
    const text = (block.translation || "").trim();
    const title = text.length <= 14 && block.y < 18;
    const descriptive = block.h > 6.2;
    if (!title && !descriptive) continue;
    const x = Math.round((block.x / 100) * width);
    const y = Math.round((block.y / 100) * height);
    const rw = Math.round((block.w / 100) * width);
    const rh = Math.round((block.h / 100) * height);
    if (title) {
      const yFrom = Math.min(height - 2, y + Math.round(rh * 0.48));
      const yTo = Math.min(height - 2, y + rh + px(unit, 52));
      const xFrom = Math.max(0, x - px(unit, 12));
      const xTo = Math.min(width - 1, x + rw + px(unit, 48));
      const rows: number[] = [];
      for (let row = yFrom; row <= yTo; row += 1) {
        const xs: number[] = [];
        for (let xx = xFrom; xx <= xTo; xx += 1) if (red[row * width + xx] || pink[row * width + xx]) xs.push(xx);
        if (longestRun(xs, gap).run >= px(unit, 64)) rows.push(row);
      }
      if (!rows.length) continue;
      let start = rows[0];
      let end = rows[0];
      let bestA = rows[0];
      let bestB = rows[0];
      for (const row of rows.slice(1)) {
        if (row <= end + 3) end = row;
        else {
          if (end - start > bestB - bestA) {
            bestA = start;
            bestB = end;
          }
          start = end = row;
        }
      }
      if (end - start > bestB - bestA) {
        bestA = start;
        bestB = end;
      }
      const ya = Math.max(0, bestA - 2);
      const yb = Math.min(height - 1, bestB + 3);
      let xa = xTo;
      let xb = xFrom;
      for (let row = ya; row <= yb; row += 1) {
        const xs: number[] = [];
        for (let xx = xFrom; xx <= xTo; xx += 1) {
          const i = row * width + xx;
          if ((red[i] || pink[i]) && (redThick[i] <= px(unit, 28) || pinkThick[i] <= px(unit, 28))) xs.push(xx);
        }
        const run = longestRun(xs, gap);
        if (run.run < px(unit, 40)) continue;
        xa = Math.min(xa, run.start);
        xb = Math.max(xb, run.end);
        for (let xx = run.start; xx <= run.end; xx += 1) {
          const i = row * width + xx;
          if (red[i] || pink[i]) keep[i] = 1;
        }
      }
      if (xb > xa) closeRule(xa, xb, ya, yb, ruleInk);
      continue;
    }

    let boardLimit = width - 2;
    const y0 = Math.max(1, y + Math.round(rh * 0.55));
    const y1 = Math.min(height - 2, y + rh + px(unit, 48));
    for (let row = y0; row <= y1; row += 1) boardLimit = Math.min(boardLimit, boardRight[row] || width - 2);
    const x0 = Math.max(1, x - px(unit, 16));
    const x1 = Math.min(width - 2, Math.max(x0 + px(unit, 48), Math.min(x + rw + px(unit, 28), boardLimit)));
    const ruleGap = px(unit, 32);
    const need = Math.max(px(unit, 42), Math.round((x1 - x0) * 0.18));
    const candidates: { row: number; run: number; xa: number; xb: number }[] = [];
    for (let row = y0; row <= y1; row += 1) {
      const xs: number[] = [];
      for (let xx = x0; xx <= x1; xx += 1) {
        const i = row * width + xx;
        if (pink[i] && pinkThick[i] > 0 && pinkThick[i] <= px(unit, 12)) xs.push(xx);
      }
      const run = longestRun(xs, ruleGap);
      if (run.run >= need) candidates.push({ row, run: run.run, xa: run.start, xb: run.end });
    }
    if (!candidates.length) continue;
    const groups: (typeof candidates)[] = [];
    let current = [candidates[0]];
    for (const item of candidates.slice(1)) {
      if (item.row <= current[current.length - 1].row + 3) current.push(item);
      else {
        groups.push(current);
        current = [item];
      }
    }
    groups.push(current);
    let chosen: typeof candidates | null = null;
    for (const group of groups) {
      const heightBand = group[group.length - 1].row - group[0].row + 1;
      const widthBand = Math.max(...group.map((item) => item.run));
      const thicks: number[] = [];
      for (const item of group) {
        for (let xx = item.xa; xx <= item.xb; xx += 1) {
          const value = pinkThick[item.row * width + xx];
          if (value) thicks.push(value);
        }
      }
      if (heightBand >= 1 && heightBand <= px(unit, 24) && widthBand >= px(unit, 42) && median(thicks) <= px(unit, 12)) chosen = group;
    }
    if (!chosen) continue;
    let ya = chosen[0].row;
    let yb = chosen[chosen.length - 1].row;
    const xa = Math.min(...chosen.map((item) => item.xa));
    const xb = Math.max(...chosen.map((item) => item.xb));
    const rowScore = (row: number) => {
      let hits = 0;
      for (let xx = xa; xx <= xb; xx += 1) if (pink[row * width + xx]) hits += 1;
      return hits;
    };
    while (ya > y0 && rowScore(ya - 1) >= Math.max(8, Math.round((xb - xa) * 0.12))) ya -= 1;
    while (yb < y1 && rowScore(yb + 1) >= Math.max(8, Math.round((xb - xa) * 0.12))) yb += 1;
    ya = Math.max(0, ya - 1);
    yb = Math.min(height - 1, yb + 1);
    closeRule(Math.max(x0, xa - 6), Math.min(x1, xb + 6), ya, yb, pink, ruleGap);
    // Follow the chalk rule through the Japanese strokes that cross it.
    const follow = (start: number, dir: number) => {
      let cursor = start;
      let gap = 0;
      let lastInk = start;
      const limit = px(unit, 40);
      while (cursor + dir >= x0 && cursor + dir <= x1 && gap <= limit) {
        cursor += dir;
        let hit = -1;
        for (let row = ya; row <= yb; row += 1) {
          if (ruleInk[row * width + cursor] || pink[row * width + cursor]) {
            hit = row;
            break;
          }
        }
        if (hit < 0) {
          let chalk = false;
          for (let row = ya; row <= yb; row += 1) {
            const i = row * width + cursor;
            if (lum[i] > 128 && sat[i] < 64) chalk = true;
          }
          if (!chalk && gap > 3) break;
          gap += 1;
          continue;
        }
        gap = 0;
        lastInk = cursor;
        for (let row = Math.max(ya, hit - 2); row <= Math.min(yb, hit + 2); row += 1) {
          if (ruleInk[row * width + cursor] || pink[row * width + cursor]) keep[row * width + cursor] = 1;
        }
      }
      return lastInk;
    };
    follow(xa, -1);
    follow(xb, 1);
    // Drop isolated glyph stems, but keep the long chalk rule.
    for (let row = ya; row <= yb; row += 1) {
      let xx = Math.max(0, x0);
      const right = Math.min(width - 1, x1);
      while (xx <= right) {
        if (!keep[row * width + xx]) {
          xx += 1;
          continue;
        }
        const start = xx;
        while (xx <= right && keep[row * width + xx]) xx += 1;
        if (xx - start < px(unit, 10)) {
          for (let fill = start; fill < xx; fill += 1) keep[row * width + fill] = 0;
        }
      }
    }
  }
  return dilate(keep, width, height, 1);
}

function findBubble(
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  width: number,
  height: number,
  rect: Rect,
  unit: number,
): Rect | null {
  const pad = Math.max(px(unit, 48), Math.round(Math.min(rect.w, rect.h) * 0.95));
  const x0 = Math.max(0, rect.x - pad);
  const y0 = Math.max(0, rect.y - pad);
  const x1 = Math.min(width - 1, rect.x + rect.w + pad);
  const y1 = Math.min(height - 1, rect.y + rect.h + pad);
  const bright = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * width + x;
      bright[i] = lum[i] > 136 && sat[i] < 55 && !food[i] ? 1 : 0;
    }
  }
  const wall = dilate(bright, width, height, px(unit, 2));
  const outside = new Uint8Array(width * height);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    if (x < x0 || y < y0 || x > x1 || y > y1) return;
    const i = y * width + x;
    if (wall[i] || outside[i]) return;
    outside[i] = 1;
    stack.push(i);
  };
  for (let x = x0; x <= x1; x += 1) {
    push(x, y0);
    push(x, y1);
  }
  for (let y = y0; y <= y1; y += 1) {
    push(x0, y);
    push(x1, y);
  }
  while (stack.length) {
    const index = stack.pop() as number;
    const x = index % width;
    const y = (index / width) | 0;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
  const interior = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * width + x;
      if (!outside[i] && !wall[i]) interior[i] = 1;
    }
  }
  const labeled = labelComponents(interior, width, height);
  let best = 0;
  for (let id = 1; id < labeled.sizes.length; id += 1) {
    const box = labeled.boxes[id];
    if (labeled.sizes[id] < Math.round(1600 * unit * unit) || box.w < px(unit, 68) || box.h < px(unit, 46)) continue;
    if (box.minX <= x0 + 1 || box.minY <= y0 + 1 || box.maxX >= x1 - 1 || box.maxY >= y1 - 1) continue;
    let overlap = 0;
    for (let y = Math.max(box.minY, rect.y); y <= Math.min(box.maxY, rect.y + rect.h - 1); y += 1) {
      for (let x = Math.max(box.minX, rect.x); x <= Math.min(box.maxX, rect.x + rect.w - 1); x += 1) {
        if (labeled.labels[y * width + x] === id) overlap += 1;
      }
    }
    if (overlap < 80) continue;
    if (!best || labeled.sizes[id] > labeled.sizes[best]) best = id;
  }
  if (!best) return null;
  const box = labeled.boxes[best];
  const inset = px(unit, 10);
  const bx = Math.max(0, box.minX - inset);
  const by = Math.max(0, box.minY - inset);
  return {
    x: bx,
    y: by,
    w: Math.min(width - 1, box.maxX + inset) - bx + 1,
    h: Math.min(height - 1, box.maxY + inset) - by + 1,
  };
}

function chalkOutline(
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  width: number,
  height: number,
  bubbles: Rect[],
  unit: number,
): Uint8Array {
  const outline = new Uint8Array(width * height);
  const near = px(unit, 5);
  for (const bubble of bubbles) {
    const pad = px(unit, 28);
    const x0 = Math.max(0, bubble.x - pad);
    const y0 = Math.max(0, bubble.y - pad);
    const x1 = Math.min(width - 1, bubble.x + bubble.w + pad);
    const y1 = Math.min(height - 1, bubble.y + bubble.h + pad);
    const bright = new Uint8Array(width * height);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        bright[i] = !food[i] && lum[i] > 136 && sat[i] < 55 ? 1 : 0;
      }
    }
    const wall = dilate(bright, width, height, px(unit, 2));
    const outside = new Uint8Array(width * height);
    const stack: number[] = [];
    const pushOut = (x: number, y: number) => {
      if (x < x0 || y < y0 || x > x1 || y > y1) return;
      const i = y * width + x;
      if (wall[i] || outside[i]) return;
      outside[i] = 1;
      stack.push(i);
    };
    for (let x = x0; x <= x1; x += 1) {
      pushOut(x, y0);
      pushOut(x, y1);
    }
    for (let y = y0; y <= y1; y += 1) {
      pushOut(x0, y);
      pushOut(x1, y);
    }
    while (stack.length) {
      const index = stack.pop() as number;
      const x = index % width;
      const y = (index / width) | 0;
      pushOut(x + 1, y);
      pushOut(x - 1, y);
      pushOut(x, y + 1);
      pushOut(x, y - 1);
    }
    let seedX = Math.round(bubble.x + bubble.w / 2);
    let seedY = Math.round(bubble.y + bubble.h / 2);
    if (wall[seedY * width + seedX] || outside[seedY * width + seedX]) {
      let found = false;
      for (let radius = 1; radius < px(unit, 36) && !found; radius += 1) {
        for (let dy = -radius; dy <= radius && !found; dy += 1) {
          for (let dx = -radius; dx <= radius && !found; dx += 1) {
            const x = seedX + dx;
            const y = seedY + dy;
            if (x < x0 || y < y0 || x > x1 || y > y1) continue;
            const i = y * width + x;
            if (!wall[i] && !outside[i]) {
              seedX = x;
              seedY = y;
              found = true;
            }
          }
        }
      }
    }
    const inside = new Uint8Array(width * height);
    if (!wall[seedY * width + seedX] && !outside[seedY * width + seedX]) {
      const fill = [seedY * width + seedX];
      inside[fill[0]] = 1;
      while (fill.length) {
        const index = fill.pop() as number;
        const x = index % width;
        const y = (index / width) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < x0 || ny < y0 || nx > x1 || ny > y1) continue;
          const next = ny * width + nx;
          if (inside[next] || wall[next] || outside[next]) continue;
          inside[next] = 1;
          fill.push(next);
        }
      }
    }
    const insideNear = dilate(inside, width, height, near);
    const outsideNear = dilate(outside, width, height, near);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (bright[i] && insideNear[i] && outsideNear[i]) outline[i] = 1;
      }
    }
  }
  return dilate(outline, width, height, 1);
}

function boardColor(
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  width: number,
  height: number,
  rect: Rect,
): Rgb {
  const reds: number[] = [];
  const greens: number[] = [];
  const blues: number[] = [];
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(width, rect.x + rect.w);
  const y1 = Math.min(height, rect.y + rect.h);
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = y * width + x;
          if (food[i] || sat[i] > 40 || lum[i] < 40 || lum[i] > 128) continue;
      const p = i * 4;
      reds.push(data[p]);
      greens.push(data[p + 1]);
      blues.push(data[p + 2]);
    }
  }
  if (reds.length < 8) return { r: 92, g: 91, b: 106 };
  return { r: median(reds), g: median(greens), b: median(blues) };
}

function eraseDark(
  pixels: Uint8ClampedArray,
  original: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  protect: Uint8Array,
  width: number,
  height: number,
  rect: Rect,
  bg: Rgb,
): void {
  const bgLum = luminanceOf(bg);
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(width - 1, rect.x + rect.w - 1);
  const y1 = Math.min(height - 1, rect.y + rect.h - 1);
  const mark = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * width + x;
      if (food[i] || protect[i]) continue;
      if (lum[i] > bgLum + 9 && sat[i] < 78) mark[i] = 1;
    }
  }
  const grown = dilate(mark, width, height, 2);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * width + x;
      if (!grown[i] || food[i] || protect[i]) continue;
      const redsNear: number[] = [];
      const greensNear: number[] = [];
      const bluesNear: number[] = [];
      for (let dy = -8; dy <= 8; dy += 2) {
        for (let dx = -8; dx <= 8; dx += 2) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (grown[ni] || food[ni] || protect[ni]) continue;
          if (sat[ni] > 40 || lum[ni] < 40 || lum[ni] > bgLum + 10) continue;
          const np = ni * 4;
          redsNear.push(original[np]);
          greensNear.push(original[np + 1]);
          bluesNear.push(original[np + 2]);
        }
      }
      const p = i * 4;
      pixels[p] = redsNear.length >= 3 ? median(redsNear) : bg.r;
      pixels[p + 1] = greensNear.length >= 3 ? median(greensNear) : bg.g;
      pixels[p + 2] = bluesNear.length >= 3 ? median(bluesNear) : bg.b;
      pixels[p + 3] = 255;
    }
  }
}

function scrubChalk(
  pixels: Uint8ClampedArray,
  original: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  protect: Uint8Array,
  width: number,
  height: number,
  rect: Rect,
  bg: Rgb,
): void {
  const bgLum = luminanceOf(bg);
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(width - 1, rect.x + rect.w - 1);
  const y1 = Math.min(height - 1, rect.y + rect.h - 1);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * width + x;
      if (food[i] || protect[i]) continue;
      const p = i * 4;
      const chalk = lum[i] > bgLum + 18 && sat[i] < 84;
      if (!chalk) continue;
      const redsNear: number[] = [];
      const greensNear: number[] = [];
      const bluesNear: number[] = [];
      for (let dy = -6; dy <= 6; dy += 2) {
        for (let dx = -6; dx <= 6; dx += 2) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (food[ni] || protect[ni]) continue;
          if (sat[ni] > 38 || lum[ni] < 40 || lum[ni] > bgLum + 12) continue;
          const np = ni * 4;
          redsNear.push(original[np]);
          greensNear.push(original[np + 1]);
          bluesNear.push(original[np + 2]);
        }
      }
      pixels[p] = redsNear.length >= 3 ? median(redsNear) : bg.r;
      pixels[p + 1] = greensNear.length >= 3 ? median(greensNear) : bg.g;
      pixels[p + 2] = bluesNear.length >= 3 ? median(bluesNear) : bg.b;
      pixels[p + 3] = 255;
    }
  }
}

function scrubLeftoverChalk(
  pixels: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  protect: Uint8Array,
  yellow: Uint8Array,
  boardRight: Int16Array,
  width: number,
  height: number,
  rect: Rect,
  bg: Rgb,
): void {
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(width - 1, rect.x + rect.w - 1);
  const y1 = Math.min(height - 1, rect.y + rect.h - 1);
  for (let y = y0; y <= y1; y += 1) {
    const limit = Math.min(width - 1, boardRight[y] || width - 1);
    const reds: number[] = [];
    const greens: number[] = [];
    const blues: number[] = [];
    for (let x = Math.max(0, x0 - 20); x <= Math.min(limit, x1 + 20); x += 1) {
      const i = y * width + x;
      if (food[i] || protect[i] || yellow[i] || sat[i] > 36 || lum[i] < 42 || lum[i] > 132) continue;
      const p = i * 4;
      reds.push(pixels[p]);
      greens.push(pixels[p + 1]);
      blues.push(pixels[p + 2]);
    }
    const local = reds.length >= 6 ? { r: median(reds), g: median(greens), b: median(blues) } : bg;
    for (let x = x0; x <= Math.min(x1, limit); x += 1) {
      const i = y * width + x;
      if (food[i] || protect[i] || yellow[i]) continue;
      if (lum[i] < 112 || sat[i] > 68) continue;
      const p = i * 4;
      pixels[p] = local.r;
      pixels[p + 1] = local.g;
      pixels[p + 2] = local.b;
      pixels[p + 3] = 255;
    }
  }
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
  title: boolean,
  bubble: boolean,
  unit: number,
): { size: number; lines: string[] } {
  const widthLimit = Math.max(12, maxWidth - px(unit, 8));
  const heightLimit = Math.max(12, vertical ? maxWidth - px(unit, 6) : maxHeight);
  const floor = Math.max(14, Math.round(14 * unit));
  let size = title
    ? Math.min(Math.round(62 * unit), Math.max(Math.round(26 * unit), Math.round(maxHeight * 0.58)))
    : bubble
      ? Math.min(Math.round(28 * unit), Math.max(Math.round(14 * unit), Math.round(maxHeight * 0.24)))
      : vertical
        ? Math.min(Math.round(22 * unit), Math.max(Math.round(12 * unit), Math.round(maxWidth * 0.18)))
        : text.length <= 42
          ? Math.min(Math.round(34 * unit), Math.max(Math.round(20 * unit), Math.round(maxHeight * 0.46)))
          : Math.min(Math.round(28 * unit), Math.max(Math.round(16 * unit), Math.round(maxHeight * 0.36)));
  let fallback = { size: floor, lines: wrapLines(context, text, vertical ? heightLimit : widthLimit) };
  while (size >= floor) {
    context.font = `700 ${Math.round(size)}px ${FONT}`;
    const lines = wrapLines(context, text, vertical ? Math.max(12, maxHeight - 8) : widthLimit);
    const lineHeight = size * (title || bubble || vertical ? 1.14 : 1.02);
    const longest = Math.max(...lines.map((line) => context.measureText(line).width), 0);
    const block = lines.length * lineHeight;
    const fits = vertical
      ? longest <= Math.max(12, maxHeight - 8) && block <= Math.max(12, maxWidth - 6)
      : longest <= widthLimit && block <= heightLimit;
    fallback = { size, lines };
    if (fits) return { size, lines };
    size -= 1;
  }
  context.font = `700 ${Math.round(fallback.size)}px ${FONT}`;
  return fallback;
}

function drawLabel(context: CanvasRenderingContext2D, label: Label, dark: boolean, unit: number): void {
  const fitted = fitText(context, label.text, label.draw.w, label.draw.h, label.vertical, label.title, label.bubble, unit);
  context.save();
  context.font = `700 ${Math.round(fitted.size)}px ${FONT}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.miterLimit = 2;
  const lineHeight = fitted.size * (label.title || label.bubble || label.vertical ? 1.16 : 1.03);
  context.lineWidth = Math.max(2, Math.round(fitted.size * 0.12));
  const paint = (line: string, x: number, y: number) => {
    context.strokeStyle = dark ? "rgba(14, 16, 22, 0.94)" : "rgba(255, 252, 246, 0.92)";
    context.strokeText(line, x, y);
    context.fillStyle = dark ? "#f7f3ea" : "#1c1916";
    context.fillText(line, x, y);
  };
  if (label.vertical) {
    context.translate(label.draw.x + label.draw.w / 2, label.draw.y + label.draw.h / 2);
    context.rotate(-Math.PI / 2);
    const total = fitted.lines.length * lineHeight;
    fitted.lines.forEach((line, index) => {
      paint(line, 0, -total / 2 + lineHeight * index + lineHeight / 2);
    });
  } else {
    const total = fitted.lines.length * lineHeight;
    const start = label.draw.y + label.draw.h / 2 - total / 2 + lineHeight / 2;
    fitted.lines.forEach((line, index) => {
      paint(line, label.draw.x + label.draw.w / 2, start + index * lineHeight);
    });
  }
  context.restore();
}

function avoidPrices(rect: Rect, prices: Rect[], minWidth = 28): Rect {
  let { x, w } = rect;
  const { y, h } = rect;
  for (const price of prices) {
    if (!overlaps({ x, y, w, h }, price)) continue;
    if (price.x + price.w / 2 >= x + w / 2) {
      const room = price.x - x - 6;
      if (room >= minWidth) w = room;
      else {
        const right = price.x - 6;
        w = Math.max(minWidth, w);
        x = Math.max(4, right - w);
        w = Math.max(24, right - x);
      }
    } else {
      const next = price.x + price.w + 6;
      w = Math.max(24, x + w - next);
      x = next;
    }
  }
  return { x, y, w, h };
}

function liftFood(rect: Rect, food: Uint8Array, width: number, height: number): Rect {
  let top = rect.y;
  let bottom = rect.y + rect.h - 1;
  const busy = (y: number) => {
    if (y < 0 || y >= height) return true;
    let count = 0;
    let total = 0;
    for (let x = Math.max(0, rect.x); x < Math.min(width, rect.x + rect.w); x += 1) {
      total += 1;
      if (food[y * width + x]) count += 1;
    }
    return total > 0 && count / total > 0.18;
  };
  while (top < bottom && busy(top)) top += 1;
  while (bottom > top && busy(bottom)) bottom -= 1;
  if (bottom - top < 16) return rect;
  return { x: rect.x, y: top, w: rect.w, h: bottom - top + 1 };
}

function clearUnderline(rect: Rect, underline: Uint8Array, width: number, height: number): Rect {
  let top = rect.y;
  let bottom = Math.min(height - 1, rect.y + rect.h - 1);
  const hitsOn = (y: number) => {
    let hits = 0;
    let total = 0;
    for (let x = Math.max(0, rect.x); x < Math.min(width, rect.x + rect.w); x += 1) {
      total += 1;
      if (underline[y * width + x]) hits += 1;
    }
    return total > 0 && hits / total > 0.02;
  };
  for (let y = bottom; y > top + 8; y -= 1) {
    if (hitsOn(y)) bottom = y - 2;
  }
  if (bottom >= top + 16) return { x: rect.x, y: top, w: rect.w, h: bottom - top + 1 };
  // The rule crosses the caption: keep the Italian line above it.
  bottom = Math.max(top, bottom);
  top = Math.max(1, bottom - 34);
  if (bottom - top < 16) return rect;
  return { x: rect.x, y: top, w: rect.w, h: bottom - top + 1 };
}

function widenName(rect: Rect, prices: Rect[], minWidth: number, boardRight: Int16Array, width: number): Rect {
  if (rect.w >= minWidth) return rect;
  const w = minWidth;
  let x = rect.x;
  for (const price of prices) {
    if (rect.y >= price.y + price.h || rect.y + rect.h <= price.y) continue;
    if (price.x >= rect.x && x + w > price.x - 6) x = Math.max(4, price.x - 6 - w);
  }
  const rights: number[] = [];
  for (let yy = Math.max(0, rect.y); yy < Math.min(boardRight.length, rect.y + rect.h); yy += 1) rights.push(boardRight[yy]);
  const limit = rights.length ? median(rights) : width - 8;
  if (x + w > limit) x = Math.max(4, limit - w);
  return { x, y: rect.y, w: Math.min(w, limit - x), h: rect.h };
}

function chalkboardRight(data: Uint8ClampedArray, lum: Float32Array, sat: Uint8Array, width: number, height: number): Int16Array {
  const right = new Int16Array(height);
  for (let y = 0; y < height; y += 1) {
    let x = width - 1;
    let run = 0;
    while (x > width * 0.62) {
      const p = (y * width + x) * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const wall = (r > 132 && g > 72 && r > b + 36 && sat[y * width + x] > 36) || (lum[y * width + x] > 150 && sat[y * width + x] > 28 && r > b + 20);
      if (wall) {
        run += 1;
        x -= 1;
        continue;
      }
      if (run >= 6) break;
      run = 0;
      x -= 1;
    }
    right[y] = Math.max(Math.round(width * 0.7), x - 6);
  }
  return right;
}

function clampToBoard(rect: Rect, boardRight: Int16Array, width: number): Rect {
  let { x, w } = rect;
  const { y, h } = rect;
  const rights: number[] = [];
  for (let yy = Math.max(0, y); yy < Math.min(boardRight.length, y + h); yy += 1) rights.push(boardRight[yy]);
  const limit = rights.length ? median(rights) : width - 8;
  if (x + w > limit) w = Math.max(28, limit - x);
  if (x < 4) {
    w -= 4 - x;
    x = 4;
  }
  if (x + w > width - 2) w = Math.max(24, width - 2 - x);
  return { x, y, w: Math.max(24, w), h };
}

function separateLabels(labels: Label[]): void {
  for (let pass = 0; pass < 4; pass += 1) {
    for (let i = 0; i < labels.length; i += 1) {
      for (let j = i + 1; j < labels.length; j += 1) {
        const a = labels[i];
        const b = labels[j];
        if (a.bubble || b.bubble || a.vertical || b.vertical) continue;
        if (!overlaps(a.draw, b.draw)) continue;
        const acx = a.draw.x + a.draw.w / 2;
        const bcx = b.draw.x + b.draw.w / 2;
        const acy = a.draw.y + a.draw.h / 2;
        const bcy = b.draw.y + b.draw.h / 2;
        if (Math.abs(acx - bcx) >= Math.abs(acy - bcy) * 0.7) {
          const left = acx <= bcx ? a : b;
          const right = left === a ? b : a;
          const mid = (left.draw.x + left.draw.w + right.draw.x) / 2;
          left.draw.w = Math.max(36, Math.round(mid - left.draw.x - 4));
          const next = Math.round(mid + 4);
          right.draw.w = Math.max(36, right.draw.x + right.draw.w - next);
          right.draw.x = next;
        } else {
          const upper = acy <= bcy ? a : b;
          const lower = upper === a ? b : a;
          const mid = (upper.draw.y + upper.draw.h + lower.draw.y) / 2;
          upper.draw.h = Math.max(18, Math.round(mid - upper.draw.y - 3));
          const next = Math.round(mid + 3);
          lower.draw.h = Math.max(18, lower.draw.y + lower.draw.h - next);
          lower.draw.y = next;
        }
      }
    }
  }
}

function thinUnderline(
  underline: Uint8Array,
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i += 1) ink[i] = underline[i] && isRuleInk(data, lum, sat, i) ? 1 : 0;
  const near = dilate(ink, width, height, 2);
  const thin = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      if (!underline[i]) continue;
      if (near[i]) {
        thin[i] = 1;
        continue;
      }
      let left = false;
      let right = false;
      for (let dist = 1; dist <= 28; dist += 1) {
        if (x - dist >= 0 && ink[y * width + (x - dist)]) left = true;
        if (x + dist < width && ink[y * width + (x + dist)]) right = true;
        if (left && right) break;
      }
      if (left && right && (ink[i] || near[i] || ink[(y - 1) * width + x] || ink[(y + 1) * width + x] || ink[y * width + x - 1] || ink[y * width + x + 1])) thin[i] = 1;
    }
  }
  return thin;
}

function sampleRuleColor(
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const reds: number[] = [];
  const greens: number[] = [];
  const blues: number[] = [];
  for (let dist = 1; dist <= 28; dist += 1) {
    for (const dir of [-1, 1]) {
      const nx = x + dir * dist;
      if (nx < 0 || nx >= width) continue;
      for (let dy = -7; dy <= 7; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        const ni = yy * width + nx;
        if (!isRuleInk(data, lum, sat, ni)) continue;
        const p = ni * 4;
        reds.push(data[p]);
        greens.push(data[p + 1]);
        blues.push(data[p + 2]);
      }
    }
    if (reds.length >= 4) break;
  }
  if (reds.length < 3) return 0;
  return (median(reds) << 16) | (median(greens) << 8) | median(blues);
}

function isRuleInk(data: Uint8ClampedArray, lum: Float32Array, sat: Uint8Array, index: number): boolean {
  const p = index * 4;
  const r = data[p];
  const g = data[p + 1];
  const b = data[p + 2];
  const chalkWhite = lum[index] > 146 && sat[index] < 34;
  const pink = !chalkWhite && r > g + 12 && r >= b && sat[index] >= 26 && lum[index] > 68 && lum[index] < 200;
  const red = !chalkWhite && r > g + 16 && r > b + 4 && sat[index] >= 28 && sat[index] < 160 && lum[index] > 58 && lum[index] < 200;
  return pink || red;
}

function isRuleTrace(data: Uint8ClampedArray, lum: Float32Array, sat: Uint8Array, index: number): boolean {
  if (isRuleInk(data, lum, sat, index)) return true;
  const p = index * 4;
  const r = data[p];
  const g = data[p + 1];
  const b = data[p + 2];
  const chalkWhite = lum[index] > 152 && sat[index] < 28;
  return !chalkWhite && r > g + 8 && r >= b - 2 && sat[index] >= 18 && lum[index] > 62 && lum[index] < 206;
}

type RuleStroke = { color: number; radius: number; points: { x: number; y: number }[] };

function traceRules(
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  yellow: Uint8Array,
  width: number,
  height: number,
  unit: number,
  blocks: TextBlock[],
  boardRight: Int16Array,
): { mask: Uint8Array; strokes: RuleStroke[] } {
  const strokes: RuleStroke[] = [];
  const mask = new Uint8Array(width * height);

  const peaksAt = (x: number, y0: number, y1: number): number[] => {
    const peaks: number[] = [];
    let y = y0;
    while (y <= y1) {
      const i = y * width + x;
      if (food[i] || yellow[i] || !isRuleInk(data, lum, sat, i)) {
        y += 1;
        continue;
      }
      const start = y;
      while (y <= y1) {
        const ni = y * width + x;
        if (food[ni] || yellow[ni] || !isRuleInk(data, lum, sat, ni)) break;
        y += 1;
      }
      const run = y - start;
      if (run >= 1 && run <= 8) {
        peaks.push(Math.round(start + (run - 1) / 2));
        continue;
      }
      // A tall run is usually the two chalk strokes touching, or a character crossing them.
      let found = 0;
      for (let yy = start + 1; yy < y - 1; yy += 1) {
        const score = data[(yy * width + x) * 4] - data[(yy * width + x) * 4 + 1];
        const prev = data[((yy - 1) * width + x) * 4] - data[((yy - 1) * width + x) * 4 + 1];
        const next = data[((yy + 1) * width + x) * 4] - data[((yy + 1) * width + x) * 4 + 1];
        if (score >= prev && score >= next && score >= 10) {
          if (!peaks.length || yy - peaks[peaks.length - 1] >= 4) {
            peaks.push(yy);
            found += 1;
          }
        }
      }
      if (!found) {
        peaks.push(start + 1);
        if (run >= 12) peaks.push(y - 2);
      }
    }
    return peaks;
  };

    const follow = (xa: number, xb: number, y0: number, y1: number, minSpan: number, maxTracks: number, maxRise: number) => {
    type Track = { ys: Int16Array; hits: number; lastX: number; lastY: number; slope: number };
    const scan = (from: number, to: number, step: number): Track[] => {
      const tracks: Track[] = [];
      let active: Track[] = [];
      for (let x = from; step > 0 ? x <= to : x >= to; x += step) {
        const peaks = peaksAt(x, y0, y1);
        const used = new Set<number>();
        const next: Track[] = [];
        for (const y of peaks) {
          let best = -1;
          let bestDist = 99;
          for (let ti = 0; ti < active.length; ti += 1) {
            if (used.has(ti)) continue;
            const dx = Math.abs(x - active[ti].lastX);
            const predicted = active[ti].lastY + active[ti].slope * (x - active[ti].lastX);
            const dist = Math.abs(predicted - y);
            const limit = dx <= 1 ? 3.4 : Math.min(7.5, 2.6 + dx * 0.85 + Math.abs(active[ti].slope) * dx);
            if (dx <= 48 && dist <= limit && dist < bestDist) {
              bestDist = dist;
              best = ti;
            }
          }
          let track: Track;
          if (best < 0) {
            track = { ys: new Int16Array(width).fill(-1), hits: 0, lastX: x, lastY: y, slope: 0 };
            tracks.push(track);
          } else {
            used.add(best);
            track = active[best];
            const dx = x - track.lastX;
            if (dx) track.slope = track.slope * 0.55 + ((y - track.lastY) / dx) * 0.45;
          }
          track.ys[x] = y;
          track.hits += 1;
          track.lastX = x;
          track.lastY = y;
          next.push(track);
        }
        for (let ti = 0; ti < active.length; ti += 1) {
          if (!used.has(ti) && Math.abs(x - active[ti].lastX) <= 48) next.push(active[ti]);
        }
        active = next;
      }
      return tracks;
    };

    const spanOf = (track: Track) => {
      let minX = width;
      let maxX = 0;
      for (let x = xa; x <= xb; x += 1) {
        if (track.ys[x] < 0) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
      return { minX, maxX, span: maxX - minX };
    };
    const usable = (track: Track) => track.hits >= Math.max(16, Math.round(minSpan * 0.32)) && spanOf(track).span >= minSpan;
    const merged: Track[] = [];
    for (const track of [...scan(xa, xb, 1), ...scan(xb, xa, -1)].filter(usable)) {
      const host = merged.find((prev) => {
        let close = 0;
        let compared = 0;
        for (let x = xa; x <= xb; x += 1) {
          if (prev.ys[x] < 0 || track.ys[x] < 0) continue;
          compared += 1;
          if (Math.abs(prev.ys[x] - track.ys[x]) <= 3) close += 1;
        }
        return compared >= 8 && close / compared > 0.6;
      });
      if (!host) {
        merged.push(track);
        continue;
      }
      for (let x = xa; x <= xb; x += 1) {
        if (track.ys[x] < 0) continue;
        if (host.ys[x] < 0) {
          host.ys[x] = track.ys[x];
          host.hits += 1;
        }
      }
    }
    const supported = (track: Track) => {
      let support = 0;
      let seen = 0;
      const span = spanOf(track);
      for (let x = span.minX; x <= span.maxX; x += 2) {
        const y = track.ys[x];
        if (y < 0) continue;
        seen += 1;
        for (let dy = -3; dy <= 3; dy += 1) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          if (isRuleInk(data, lum, sat, yy * width + x)) {
            support += 1;
            break;
          }
        }
      }
      return seen > 0 && support / seen >= 0.42;
    };
    const kept = merged.filter((track) => usable(track) && supported(track));
    kept.sort((a, b) => spanOf(b).span - spanOf(a).span || b.hits - a.hits);
    for (const track of kept.slice(0, maxTracks)) {
      let minX = width;
      let maxX = 0;
      for (let x = xa; x <= xb; x += 1) {
        if (track.ys[x] < 0) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
      let last = -1;
      for (let x = minX; x <= maxX; x += 1) {
        if (track.ys[x] < 0) continue;
        if (last >= 0 && x - last > 1 && x - last <= 48) {
          for (let xx = last + 1; xx < x; xx += 1) {
            const t = (xx - last) / (x - last);
            track.ys[xx] = Math.round(track.ys[last] * (1 - t) + track.ys[x] * t);
          }
        }
        last = x;
      }
      const smooth = new Int16Array(width).fill(-1);
      for (let x = minX; x <= maxX; x += 1) {
        if (track.ys[x] < 0) continue;
        const window: number[] = [];
        for (let xx = Math.max(minX, x - 3); xx <= Math.min(maxX, x + 3); xx += 1) {
          if (track.ys[xx] >= 0) window.push(track.ys[xx]);
        }
        smooth[x] = median(window);
      }
      const reds: number[] = [];
      const greens: number[] = [];
      const blues: number[] = [];
      const thicks: number[] = [];
      const points: { x: number; y: number }[] = [];
      for (let x = minX; x <= maxX; x += 1) {
        const y = smooth[x];
        if (y < 0) continue;
        points.push({ x, y });
        let thick = 0;
        for (let dy = -3; dy <= 3; dy += 1) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          const i = yy * width + x;
          if (!isRuleInk(data, lum, sat, i) && !isRuleTrace(data, lum, sat, i)) continue;
          thick += 1;
          if (!isRuleInk(data, lum, sat, i) && !isRuleTrace(data, lum, sat, i)) continue;
          const p = i * 4;
          reds.push(data[p]);
          greens.push(data[p + 1]);
          blues.push(data[p + 2]);
        }
        if (thick) thicks.push(thick);
      }
      if (points.length < minSpan || reds.length < 6) continue;
      let minY = height;
      let maxY = 0;
      for (const point of points) {
        if (point.y < minY) minY = point.y;
        if (point.y > maxY) maxY = point.y;
      }
      if (maxY - minY > maxRise) continue;
      const color = (median(reds) << 16) | (median(greens) << 8) | median(blues);
      const radius = Math.max(1, Math.min(2, Math.round((median(thicks) || 3) / 2)));
      strokes.push({ color, radius, points });
      for (const point of points) {
        for (let dy = -radius - 1; dy <= radius + 1; dy += 1) {
          const y = point.y + dy;
          if (y < 0 || y >= height) continue;
          const i = y * width + point.x;
          if (!food[i] && !yellow[i]) mask[i] = 1;
        }
      }
    }
  };

  for (const block of blocks) {
    if (block.price) continue;
    const text = (block.translation || "").trim();
    if (!text) continue;
    const title = text.length <= 14 && block.y < 18;
    const descriptive = block.h > 6.2;
    if (!title && !descriptive) continue;
    const x = Math.round((block.x / 100) * width);
    const y = Math.round((block.y / 100) * height);
    const rw = Math.round((block.w / 100) * width);
    const rh = Math.round((block.h / 100) * height);
    if (title) {
      follow(0, Math.min(width - 2, Math.round(width * 0.58)), Math.max(1, y + Math.round(rh * 0.22)), Math.min(height - 2, y + rh + px(unit, 64)), px(unit, 70), 4, px(unit, 78));
      continue;
    }
    let boardLimit = width - 2;
    const y0 = Math.max(1, y + Math.round(rh * 0.28));
    const y1 = Math.min(height - 2, y + rh + px(unit, 52));
    for (let row = y0; row <= y1; row += 1) boardLimit = Math.min(boardLimit, boardRight[row] || width - 2);
    const xa = Math.max(1, x - px(unit, 18));
    const xb = Math.min(boardLimit, Math.max(xa + px(unit, 48), x + rw + px(unit, 36)));
    follow(xa, xb, y0, y1, px(unit, 36), 3, px(unit, 22));
  }
  return { mask, strokes };
}

function paintRuleGaps(
  pixels: Uint8ClampedArray,
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  yellow: Uint8Array,
  width: number,
  height: number,
  strokes: RuleStroke[],
): void {
  for (const stroke of strokes) {
    const r = stroke.color >> 16;
    const g = (stroke.color >> 8) & 255;
    const b = stroke.color & 255;
    for (const point of stroke.points) {
      for (let dy = -stroke.radius; dy <= stroke.radius; dy += 1) {
        const y = point.y + dy;
        if (point.x < 0 || y < 0 || point.x >= width || y >= height) continue;
        const i = y * width + point.x;
        if (food[i] || yellow[i]) continue;
        const edge = Math.abs(dy) === stroke.radius && stroke.radius > 1;
        const p = i * 4;
        if (edge) {
          pixels[p] = Math.round(pixels[p] * 0.35 + r * 0.65);
          pixels[p + 1] = Math.round(pixels[p + 1] * 0.35 + g * 0.65);
          pixels[p + 2] = Math.round(pixels[p + 2] * 0.35 + b * 0.65);
        } else {
          pixels[p] = r;
          pixels[p + 1] = g;
          pixels[p + 2] = b;
        }
        pixels[p + 3] = 255;
      }
      for (let dy = -stroke.radius - 1; dy <= stroke.radius + 1; dy += 1) {
        const y = point.y + dy;
        if (point.x < 0 || y < 0 || point.x >= width || y >= height) continue;
        const i = y * width + point.x;
        if (food[i] || yellow[i] || !isRuleInk(data, lum, sat, i)) continue;
        const p = i * 4;
        pixels[p] = data[p];
        pixels[p + 1] = data[p + 1];
        pixels[p + 2] = data[p + 2];
        pixels[p + 3] = 255;
      }
    }
  }
}

function rebuildRules(
  underline: Uint8Array,
  data: Uint8ClampedArray,
  lum: Float32Array,
  sat: Uint8Array,
  food: Uint8Array,
  width: number,
  height: number,
  unit: number,
): { paint: Uint32Array; strokes: { color: number; points: { x: number; y: number }[] }[] } {
  const region = dilate(underline, width, height, px(unit, 8));
  const score = new Float32Array(width * height);
  for (let i = 0; i < score.length; i += 1) {
    if (!region[i] || food[i] || !isRuleInk(data, lum, sat, i)) continue;
    const p = i * 4;
    score[i] = Math.max(0, data[p] - data[p + 1]) + Math.max(0, lum[i] - 60);
  }
  const smooth = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let xx = Math.max(0, x - 5); xx <= Math.min(width - 1, x + 5); xx += 1) {
        sum += score[y * width + xx];
        count += 1;
      }
      smooth[y * width + x] = sum / count;
    }
  }
  type Track = { pts: Int16Array; lastX: number; lastY: number; hits: number; score: number; overlap: number };
  const tracks: Track[] = [];
  let active: Track[] = [];
  for (let x = 0; x < width; x += 1) {
    const peaks: number[] = [];
    for (let y = 2; y < height - 2; y += 1) {
      const value = smooth[y * width + x];
      if (value < 20) continue;
      if (value < smooth[(y - 1) * width + x] || value < smooth[(y + 1) * width + x]) continue;
      if (value <= smooth[(y - 2) * width + x] || value <= smooth[(y + 2) * width + x]) continue;
      if (peaks.length && y - peaks[peaks.length - 1] < 5) {
        if (value > smooth[peaks[peaks.length - 1] * width + x]) peaks[peaks.length - 1] = y;
        continue;
      }
      peaks.push(y);
    }
    const used = new Set<number>();
    const nextActive: Track[] = [];
    for (const y of peaks) {
      let best = -1;
      let bestDist = 4;
      for (let ti = 0; ti < active.length; ti += 1) {
        if (used.has(ti)) continue;
        const dist = Math.abs(active[ti].lastY - y);
        if (dist < bestDist && x - active[ti].lastX <= 3) {
          bestDist = dist;
          best = ti;
        }
      }
      let track: Track;
      if (best < 0) {
        track = { pts: new Int16Array(width).fill(-1), lastX: x, lastY: y, hits: 0, score: 0, overlap: 0 };
        tracks.push(track);
      } else {
        used.add(best);
        track = active[best];
      }
      track.pts[x] = y;
      track.lastX = x;
      track.lastY = y;
      track.hits += 1;
      track.score += smooth[y * width + x];
      if (underline[y * width + x] || region[y * width + x]) track.overlap += 1;
      nextActive.push(track);
    }
    for (let ti = 0; ti < active.length; ti += 1) {
      if (!used.has(ti) && x - active[ti].lastX <= 8) nextActive.push(active[ti]);
    }
    active = nextActive;
  }

  const paint = new Uint32Array(width * height);
  const keep = new Uint8Array(width * height);
  const strokes: { color: number; points: { x: number; y: number }[] }[] = [];
  const stroke = px(unit, 2);
  for (const track of tracks) {
    if (track.hits < px(unit, 34) || track.overlap < track.hits * 0.45) continue;
    if (track.score / track.hits < 26) continue;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    for (let x = 0; x < width; x += 1) {
      if (track.pts[x] < 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (track.pts[x] < minY) minY = track.pts[x];
      if (track.pts[x] > maxY) maxY = track.pts[x];
    }
    const span = maxX - minX;
    if (span < px(unit, 36)) continue;
    if (maxY - minY > span * 0.55 && span < 90) continue;
    const reds: number[] = [];
    const greens: number[] = [];
    const blues: number[] = [];
    for (let x = minX; x <= maxX; x += 1) {
      const y = track.pts[x];
      if (y < 0) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        const i = yy * width + x;
        if (!isRuleInk(data, lum, sat, i)) continue;
        const p = i * 4;
        reds.push(data[p]);
        greens.push(data[p + 1]);
        blues.push(data[p + 2]);
      }
    }
    if (reds.length < 8) continue;
    const color = (median(reds) << 16) | (median(greens) << 8) | median(blues);
    let last = -1;
    for (let x = minX; x <= maxX; x += 1) {
      if (track.pts[x] < 0) continue;
      if (last >= 0 && x - last > 1 && x - last <= 22) {
        for (let xx = last + 1; xx < x; xx += 1) {
          const t = (xx - last) / (x - last);
          track.pts[xx] = Math.round(track.pts[last] * (1 - t) + track.pts[x] * t);
        }
      }
      last = x;
    }
    const smoothed = new Int16Array(width).fill(-1);
    for (let x = minX; x <= maxX; x += 1) {
      if (track.pts[x] < 0) continue;
      const window: number[] = [];
      for (let xx = Math.max(minX, x - 4); xx <= Math.min(maxX, x + 4); xx += 1) {
        if (track.pts[xx] >= 0) window.push(track.pts[xx]);
      }
      smoothed[x] = median(window);
    }
    track.pts = smoothed;
    for (let x = minX; x <= maxX; x += 1) {
      const y = track.pts[x];
      if (y < 0) continue;
      for (let dy = -stroke; dy <= stroke; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        const i = yy * width + x;
        if (food[i]) continue;
        keep[i] = 1;
        const chalk = lum[i] > 148 && sat[i] < 36;
        if (chalk || !isRuleInk(data, lum, sat, i)) paint[i] = color;
      }
    }
    const points: { x: number; y: number }[] = [];
    for (let x = minX; x <= maxX; x += 1) {
      if (track.pts[x] >= 0) points.push({ x, y: track.pts[x] });
    }
    if (points.length >= 2) strokes.push({ color, points });
  }
  strokes.sort((a, b) => a.points[0].x - b.points[0].x);
  const medianY = (points: { x: number; y: number }[]) => median(points.map((point) => point.y));
  const merged: typeof strokes = [];
  for (const strokeLine of strokes) {
    const start = strokeLine.points[0];
    let joined = false;
    for (const prev of merged) {
      const end = prev.points[prev.points.length - 1];
      const sameBand = Math.abs(medianY(prev.points) - medianY(strokeLine.points)) <= 8;
      if (sameBand && start.x - end.x <= 28 && start.x >= end.x - 4 && Math.abs(start.y - end.y) <= 5) {
        const gap = start.x - end.x;
        for (let step = 1; step < gap; step += 1) {
          const t = step / gap;
          prev.points.push({ x: end.x + step, y: Math.round(end.y * (1 - t) + start.y * t) });
        }
        prev.points.push(...strokeLine.points);
        joined = true;
        break;
      }
    }
    if (!joined) merged.push({ color: strokeLine.color, points: [...strokeLine.points] });
  }
  for (const strokeLine of merged) {
    let first = strokeLine.points[0];
    for (let step = 0; step < 90; step += 1) {
      const x = first.x - 1;
      if (x < 0) break;
      let bestY = -1;
      let bestScore = 16;
      for (let dy = -6; dy <= 6; dy += 1) {
        const y = first.y + dy;
        if (y < 1 || y >= height - 1) continue;
        const i = y * width + x;
        if (food[i] || !isRuleInk(data, lum, sat, i)) continue;
        const local = Math.max(0, data[i * 4] - data[i * 4 + 1]) + Math.max(0, lum[i] - 60) - Math.abs(dy);
        if (local > bestScore) {
          bestScore = local;
          bestY = y;
        }
      }
      if (bestY < 0) {
        const chalkGap = lum[first.y * width + x] > 126 && sat[first.y * width + x] < 64;
        if (!chalkGap || step > 42) break;
        let resume = -1;
        for (let ahead = 1; ahead <= 42 && x - ahead >= 0; ahead += 1) {
          for (let dy = -5; dy <= 5; dy += 1) {
            const y = first.y + dy;
            if (y < 1 || y >= height - 1) continue;
            if (isRuleInk(data, lum, sat, y * width + (x - ahead))) resume = y;
          }
          if (resume >= 0) break;
        }
        if (resume < 0) break;
        bestY = Math.round(first.y * 0.7 + resume * 0.3);
      }
      strokeLine.points.unshift({ x, y: bestY });
      first = { x, y: bestY };
    }
    let last = strokeLine.points[strokeLine.points.length - 1];
    for (let step = 0; step < 90; step += 1) {
      const x = last.x + 1;
      if (x >= width) break;
      let bestY = -1;
      let bestScore = 16;
      for (let dy = -6; dy <= 6; dy += 1) {
        const y = last.y + dy;
        if (y < 1 || y >= height - 1) continue;
        const i = y * width + x;
        if (food[i] || !isRuleInk(data, lum, sat, i)) continue;
        const local = Math.max(0, data[i * 4] - data[i * 4 + 1]) + Math.max(0, lum[i] - 60) - Math.abs(dy);
        if (local > bestScore) {
          bestScore = local;
          bestY = y;
        }
      }
      if (bestY < 0) {
        const chalkGap = lum[last.y * width + x] > 126 && sat[last.y * width + x] < 64;
        if (!chalkGap || step > 42) break;
        let resume = -1;
        for (let ahead = 1; ahead <= 42 && x + ahead < width; ahead += 1) {
          for (let dy = -5; dy <= 5; dy += 1) {
            const y = last.y + dy;
            if (y < 1 || y >= height - 1) continue;
            if (isRuleInk(data, lum, sat, y * width + (x + ahead))) resume = y;
          }
          if (resume >= 0) break;
        }
        if (resume < 0) break;
        bestY = Math.round(last.y * 0.7 + resume * 0.3);
      }
      strokeLine.points.push({ x, y: bestY });
      last = { x, y: bestY };
    }
  }
  return { paint, strokes: merged };
}

function renderLight(
  context: CanvasRenderingContext2D,
  original: ImageData,
  blocks: TextBlock[],
): void {
  const width = original.width;
  const height = original.height;
  const prices = blocks.filter((block) => block.price).map((block) => rectFromBlock(block, width, height, 4, 3));
  for (const block of blocks) {
    if (block.price || !(block.translation || "").trim()) continue;
    const rect = rectFromBlock(block, width, height, 4, 3);
    const samples: number[] = [];
    for (let y = rect.y; y < rect.y + rect.h; y += 2) {
      for (let x = rect.x; x < rect.x + rect.w; x += 2) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const p = (y * width + x) * 4;
        samples.push(0.2126 * original.data[p] + 0.7152 * original.data[p + 1] + 0.0722 * original.data[p + 2]);
      }
    }
    const bgLum = median(samples) || 220;
    const image = context.getImageData(rect.x, rect.y, Math.max(1, rect.w), Math.max(1, rect.h));
    for (let y = 0; y < image.height; y += 1) {
      for (let x = 0; x < image.width; x += 1) {
        const absX = rect.x + x;
        const absY = rect.y + y;
        if (prices.some((price) => absX >= price.x && absX < price.x + price.w && absY >= price.y && absY < price.y + price.h)) continue;
        const p = (y * image.width + x) * 4;
        const lum = 0.2126 * image.data[p] + 0.7152 * image.data[p + 1] + 0.0722 * image.data[p + 2];
        const sat = Math.max(image.data[p], image.data[p + 1], image.data[p + 2]) - Math.min(image.data[p], image.data[p + 1], image.data[p + 2]);
        if (sat > 48 || Math.abs(lum - bgLum) < 22) continue;
        image.data[p] = 236;
        image.data[p + 1] = 232;
        image.data[p + 2] = 224;
      }
    }
    context.putImageData(image, rect.x, rect.y);
    const label: Label = {
      block,
      text: block.translation.trim(),
      erase: rect,
      draw: avoidPrices(rect, prices),
      vertical: Boolean(block.vertical),
      bubble: false,
      title: false,
      descriptive: block.h > 6.2,
    };
    drawLabel(context, label, false, 1);
  }
  for (const price of prices) {
    if (price.w < 2 || price.h < 2) continue;
    context.putImageData(original, 0, 0, price.x, price.y, price.w, price.h);
  }
}

export async function renderTranslatedPhoto(imageUrl: string, blocks: TextBlock[]): Promise<string> {
  const image = await loadImage(imageUrl);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Non riesco a disegnare la foto tradotta.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const width = canvas.width;
  const height = canvas.height;
  const original = context.getImageData(0, 0, width, height);
  const data = original.data;
  const lum = new Float32Array(width * height);
  const sat = new Uint8Array(width * height);
  const yellow = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < lum.length; i += 1, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sat[i] = Math.max(r, g, b) - Math.min(r, g, b);
    yellow[i] = g > 120 && r > 130 && Math.abs(r - g) < 42 && g > b + 48 && r > b + 55 && sat[i] > 42 && lum[i] > 120 ? 1 : 0;
  }

  if (!boardIsDark(lum, sat)) {
    renderLight(context, original, blocks);
    return canvas.toDataURL("image/jpeg", 0.92);
  }

  const unit = Math.max(0.7, Math.max(width, height) / 1280);
  const food = buildFoodMask(data, lum, sat, width, height, unit);
  const boardRight = chalkboardRight(data, lum, sat, width, height);
  const traced = traceRules(data, lum, sat, food, yellow, width, height, unit, blocks, boardRight);
  const underline = traced.mask;
  for (let i = 0; i < food.length; i += 1) if (underline[i]) food[i] = 0;
  // Keep the bowl and nori sheet, but drop the thin drip that falls into the caption.
  const bowls = labelComponents(food, width, height);
  for (let id = 1; id < bowls.sizes.length; id += 1) {
    const box = bowls.boxes[id];
    if (box.minY < height * 0.55 || box.w < px(unit, 70)) continue;
    let widest = 0;
    const rowWidth = new Int16Array(height);
    for (let y = box.minY; y <= box.maxY; y += 1) {
      let count = 0;
      for (let x = box.minX; x <= box.maxX; x += 1) if (bowls.labels[y * width + x] === id) count += 1;
      rowWidth[y] = count;
      if (count > widest) widest = count;
    }
    let rim = box.minY;
    for (let y = box.minY; y <= box.maxY; y += 1) {
      let ceramic = 0;
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (bowls.labels[i] === id && lum[i] > 128 && sat[i] < 62) ceramic += 1;
      }
      if (ceramic >= px(unit, 18) && rowWidth[y] >= px(unit, 36)) rim = y;
    }
    for (let y = Math.min(box.maxY, rim + 3); y <= box.maxY; y += 1) {
      if (rowWidth[y] >= px(unit, 28)) continue;
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (bowls.labels[i] === id) food[i] = 0;
      }
    }
  }
  const specks = labelComponents(food, width, height);
  for (let id = 1; id < specks.sizes.length; id += 1) {
    if (specks.sizes[id] >= 70) continue;
    const box = specks.boxes[id];
    for (let y = box.minY; y <= box.maxY; y += 1) {
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const i = y * width + x;
        if (specks.labels[i] === id) food[i] = 0;
      }
    }
  }
  const rebuilt = { strokes: traced.strokes };
  if (typeof window !== "undefined") {
    (window as unknown as { __strokes?: unknown }).__strokes = traced.strokes.map((stroke) => ({
      n: stroke.points.length,
      x0: stroke.points[0]?.x,
      x1: stroke.points[stroke.points.length - 1]?.x,
      y0: stroke.points[0]?.y,
      y1: stroke.points[stroke.points.length - 1]?.y,
    }));
  }
  if (typeof window !== "undefined") {
    const mask = document.createElement("canvas");
    mask.width = width;
    mask.height = height;
    const mc = mask.getContext("2d");
    if (mc) {
      const img = mc.createImageData(width, height);
      for (let i = 0; i < underline.length; i += 1) {
        const p = i * 4;
        img.data[p] = underline[i] ? 255 : 0;
        img.data[p + 1] = food[i] ? 180 : 0;
        img.data[p + 2] = food[i] ? 40 : 0;
        img.data[p + 3] = 255;
      }
      mc.putImageData(img, 0, 0);
      (window as unknown as { __underline?: string }).__underline = mask.toDataURL("image/png");
    }
  }
  const yellowKeep = dilate(yellow, width, height, 1);
  const protect = new Uint8Array(width * height);
  for (let i = 0; i < protect.length; i += 1) {
    protect[i] = yellowKeep[i] || (underline[i] && isRuleInk(data, lum, sat, i)) ? 1 : 0;
  }

  const prices = blocks
    .filter((block) => block.price)
    .map((block) => rectFromBlock(block, width, height, px(unit, 8), px(unit, 6)));

  const labels: Label[] = [];
  const bubbles: Rect[] = [];
  for (const block of blocks) {
    const text = (block.translation || "").trim();
    if (block.price || !text) continue;
    const rect = rectFromBlock(block, width, height, 0, 0);
    if (rect.w < 4 || rect.h < 4) continue;
    const bubble = findBubble(lum, sat, food, width, height, rect, unit);
    const title = text.length <= 14 && block.y < 18;
    const descriptive = block.h > 6.2;
    if (bubble) bubbles.push(bubble);
    const vertical = !bubble && (Boolean(block.vertical) || (rect.h > rect.w * 1.7 && text.length < 42));
    const padX = title ? px(unit, 22) : px(unit, 18);
    const padY = title ? px(unit, 18) : descriptive ? px(unit, 26) : px(unit, 20);
    let erase = bubble
      ? { x: bubble.x + 4, y: bubble.y + 4, w: Math.max(8, bubble.w - 8), h: Math.max(8, bubble.h - 8) }
      : {
          x: title ? 0 : Math.max(0, rect.x - padX),
          y: Math.max(0, rect.y - padY),
          w: 0,
          h: 0,
        };
    if (!bubble) {
      const right = Math.min(width, (title ? rect.x + rect.w + px(unit, 36) : rect.x + rect.w + padX));
      const bottom = Math.min(height, rect.y + rect.h + padY + (title ? px(unit, 48) : descriptive ? px(unit, 18) : px(unit, 16)));
      erase = { x: erase.x, y: erase.y, w: right - erase.x, h: bottom - erase.y };
    }
    labels.push({
      block,
      text,
      erase,
      draw: bubble ? { ...erase } : { ...rect },
      vertical,
      bubble: Boolean(bubble),
      title,
      descriptive,
    });
  }

  const outline = dilate(chalkOutline(lum, sat, food, width, height, bubbles, unit), width, height, 1);
  for (let i = 0; i < outline.length; i += 1) if (outline[i]) protect[i] = 1;

  const working = context.getImageData(0, 0, width, height);
  for (const label of labels) {
    const bg = boardColor(data, lum, sat, food, width, height, label.erase);
    eraseDark(working.data, data, lum, sat, food, protect, width, height, label.erase, bg);
    scrubChalk(working.data, data, lum, sat, food, protect, width, height, label.erase, bg);
    const halo = {
      x: Math.max(0, label.erase.x - px(unit, 16)),
      y: Math.max(0, label.erase.y - px(unit, 10)),
      w: 0,
      h: 0,
    };
    halo.w = Math.min(width, label.erase.x + label.erase.w + px(unit, 16)) - halo.x;
    halo.h = Math.min(height, label.erase.y + label.erase.h + px(unit, 10)) - halo.y;
    scrubLeftoverChalk(working.data, lum, sat, food, protect, yellow, boardRight, width, height, halo, bg);
    if (label.title) {
      const y0 = Math.max(0, label.erase.y + Math.round(label.erase.h * 0.42));
      const y1 = Math.min(height - 1, label.erase.y + label.erase.h + px(unit, 8));
      const x1 = Math.min(width - 1, label.erase.x + label.erase.w);
      for (let y = y0; y <= y1; y += 1) {
        for (let x = label.erase.x; x <= x1; x += 1) {
          const i = y * width + x;
          if (food[i] || protect[i] || yellow[i] || isRuleInk(data, lum, sat, i)) continue;
          if (lum[i] > 108 && sat[i] < 70) {
            const p = i * 4;
            working.data[p] = bg.r;
            working.data[p + 1] = bg.g;
            working.data[p + 2] = bg.b;
          }
        }
      }
    }
  }
  for (const price of prices) {
    const halo = {
      x: Math.max(0, price.x - px(unit, 8)),
      y: Math.max(0, price.y - px(unit, 6)),
      w: 0,
      h: 0,
    };
    halo.w = Math.min(width, price.x + price.w + px(unit, 10)) - halo.x;
    halo.h = Math.min(height, price.y + price.h + px(unit, 14)) - halo.y;
    const bg = boardColor(data, lum, sat, food, width, height, halo);
    scrubLeftoverChalk(working.data, lum, sat, food, protect, yellow, boardRight, width, height, halo, bg);
  }
  // Wipe leftover chalk that crossed the hand-drawn rules, then restore the rule ink later.
  for (const label of labels) {
    if (label.bubble) continue;
    const bg = boardColor(data, lum, sat, food, width, height, label.erase);
    const bgLum = luminanceOf(bg);
    const x0 = Math.max(0, label.erase.x);
    const y0 = Math.max(0, label.title ? label.erase.y + Math.round(label.erase.h * 0.35) : label.erase.y + Math.round(label.erase.h * 0.45));
    const x1 = Math.min(width - 1, label.erase.x + label.erase.w - 1);
    const y1 = Math.min(height - 1, label.erase.y + label.erase.h + (label.title ? px(unit, 36) : px(unit, 16)));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (food[i] || yellow[i] || isRuleInk(data, lum, sat, i)) continue;
        if (lum[i] < bgLum + 12 || sat[i] > 74) continue;
        const p = i * 4;
        working.data[p] = bg.r;
        working.data[p + 1] = bg.g;
        working.data[p + 2] = bg.b;
        working.data[p + 3] = 255;
      }
    }
  }
  for (const label of labels) {
    const bg = boardColor(data, lum, sat, food, width, height, label.erase);
    const bgLum = luminanceOf(bg);
    const x0 = Math.max(0, label.erase.x);
    const y0 = Math.max(0, label.erase.y);
    const x1 = Math.min(width - 1, label.erase.x + label.erase.w - 1);
    const y1 = Math.min(height - 1, label.erase.y + label.erase.h + (label.title ? px(unit, 28) : px(unit, 8)));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (food[i] || yellow[i] || protect[i] || isRuleInk(data, lum, sat, i)) continue;
        if (lum[i] < bgLum + 14 || sat[i] > 80) continue;
        const p = i * 4;
        working.data[p] = bg.r;
        working.data[p + 1] = bg.g;
        working.data[p + 2] = bg.b;
        working.data[p + 3] = 255;
      }
    }
  }
  context.putImageData(working, 0, 0);

  for (const label of labels) {
    if (label.bubble) {
      const inset = Math.max(px(unit, 12), Math.round(Math.min(label.draw.w, label.draw.h) * 0.12));
      label.draw = {
        x: label.draw.x + inset,
        y: label.draw.y + inset,
        w: Math.max(12, label.draw.w - inset * 2),
        h: Math.max(12, label.draw.h - inset * 2),
      };
      label.vertical = label.vertical || label.draw.h > label.draw.w * 1.15;
      continue;
    }
    let box = { ...label.draw };
    if (label.title) box = { x: 8, y: box.y, w: Math.min(Math.round(width * 0.58), box.w + px(unit, 40)), h: box.h + px(unit, 8) };
    box = avoidPrices(box, prices);
    box = liftFood(box, food, width, height);
    if (label.descriptive) {
      let foodBottom = -1;
      for (let y = Math.max(0, box.y - 4); y < Math.min(height, box.y + Math.max(18, Math.round(box.h / 2))); y += 1) {
        let hits = 0;
        let total = 0;
        for (let x = Math.max(0, box.x); x < Math.min(width, box.x + box.w); x += 1) {
          total += 1;
          if (food[y * width + x]) hits += 1;
        }
        if (total && hits / total > 0.05) foodBottom = y;
      }
      if (foodBottom >= box.y) box = { x: box.x, y: foodBottom + 5, w: box.w, h: Math.max(px(unit, 52), Math.min(box.h, px(unit, 78))) };
    }
    box = avoidPrices(box, prices);
    box = clearUnderline(box, underline, width, height);
    box = clampToBoard(box, boardRight, width);
    label.draw = box;
  }

  separateLabels(labels);
  for (const label of labels) {
    if (label.bubble || label.vertical) continue;
    let box = avoidPrices(label.draw, prices);
    if (label.descriptive && box.h < px(unit, 46) && label.text.length > 18) {
      box = { x: box.x, y: box.y, w: box.w, h: px(unit, 58) };
    }
    if (!label.descriptive && !label.title && label.text.length <= 42) {
      box = { x: box.x, y: box.y, w: Math.max(box.w, px(unit, 148)), h: Math.max(box.h, px(unit, 62)) };
    }
    box = avoidPrices(box, prices);
    box = liftFood(box, food, width, height);
    box = clearUnderline(box, underline, width, height);
    box = clampToBoard(box, boardRight, width);
    if (label.descriptive && box.h < px(unit, 48)) {
      const grown = { ...box, h: Math.min(px(unit, 56), height - box.y - 2) };
      box = clearUnderline(grown, underline, width, height);
    }
    // Keep the Italian line above a restored chalk rule, even if a later repair grew through it.
    box = clearUnderline(box, underline, width, height);
    if (box.h < px(unit, 36) && !label.descriptive) {
      const lift = px(unit, 36) - box.h;
      box = { x: box.x, y: Math.max(1, box.y - lift), w: box.w, h: box.h + lift };
      box = clearUnderline(box, underline, width, height);
      box = liftFood(box, food, width, height);
    }
    label.draw = clampToBoard(box, boardRight, width);
  }
  separateLabels(labels);
  for (const label of labels) {
    if (label.bubble || label.vertical) continue;
    label.draw = avoidPrices(label.draw, prices, label.descriptive || label.title ? 28 : px(unit, 96));
    label.draw = clearUnderline(label.draw, underline, width, height);
    if (label.descriptive && label.draw.h < px(unit, 52)) {
      let top = label.draw.y;
      const floor = Math.max(2, label.erase.y + 2);
      while (top > floor && label.draw.y + label.draw.h - top < px(unit, 56)) {
        let busy = 0;
        for (let x = label.draw.x; x < label.draw.x + label.draw.w; x += 2) {
          if (x >= 0 && x < width && food[(top - 1) * width + x]) busy += 1;
        }
        if (busy > 2) break;
        top -= 1;
      }
      label.draw = { x: label.draw.x, y: top, w: label.draw.w, h: label.draw.y + label.draw.h - top };
      label.draw = clearUnderline(label.draw, underline, width, height);
    }
    label.draw = clampToBoard(label.draw, boardRight, width);
    label.draw = avoidPrices(label.draw, prices, label.descriptive || label.title ? 28 : px(unit, 96));
    if (!label.descriptive && !label.title) label.draw = widenName(label.draw, prices, px(unit, 132), boardRight, width);
    label.draw = clearUnderline(label.draw, underline, width, height);
  }
  separateLabels(labels);
  for (const label of labels) {
    if (label.bubble || label.vertical) continue;
    label.draw = clearUnderline(label.draw, underline, width, height);
    label.draw = clampToBoard(label.draw, boardRight, width);
    if (!label.descriptive && !label.title) label.draw = widenName(label.draw, prices, px(unit, 132), boardRight, width);
  }
  for (const label of labels) {
    if (!label.descriptive || label.bubble || label.vertical) continue;
    const block = rectFromBlock(label.block, width, height, 0, 0);
    const x0 = Math.max(0, Math.min(label.draw.x, block.x));
    const x1 = Math.min(width - 1, Math.max(label.draw.x + label.draw.w, block.x + block.w) - 1);
    let foodBottom = -1;
    const scanTop = Math.max(1, block.y - px(unit, 42));
    const scanBottom = Math.min(height - 2, block.y + block.h + px(unit, 8));
    let seenFood = false;
    let gap = 0;
    for (let y = scanTop; y <= scanBottom; y += 1) {
      let hits = 0;
      let total = 0;
      for (let x = x0; x <= x1; x += 2) {
        total += 1;
        if (food[y * width + x]) hits += 1;
      }
      if (total && hits / total > 0.06) {
        seenFood = true;
        gap = 0;
        foodBottom = y;
      } else if (seenFood) {
        gap += 1;
        if (gap > px(unit, 8)) break;
      }
    }
    let ruleTop = -1;
    const ruleEnd = Math.min(height - 2, block.y + block.h + px(unit, 30));
    for (let y = Math.max(scanTop, foodBottom + 1); y <= ruleEnd; y += 1) {
      let hits = 0;
      let total = 0;
      for (let x = x0; x <= x1; x += 2) {
        total += 1;
        if (underline[y * width + x]) hits += 1;
      }
      if (total && hits / total > 0.02) {
        ruleTop = y;
        break;
      }
    }
    const top = foodBottom >= 0 ? foodBottom + 8 : label.draw.y;
    const bottom = ruleTop > 0 ? ruleTop - 3 : Math.min(height - 2, Math.max(label.draw.y + label.draw.h - 1, top + px(unit, 52)));
    const room = bottom - top + 1;
    if (room >= px(unit, 28)) {
      label.draw = { x: label.draw.x, y: top, w: Math.max(label.draw.w, block.w), h: room };
    } else if (foodBottom >= 0) {
      label.draw = { x: label.draw.x, y: foodBottom + 3, w: Math.max(label.draw.w, block.w), h: Math.max(px(unit, 34), Math.min(block.h, px(unit, 56))) };
    }
    label.draw = clampToBoard(label.draw, boardRight, width);
    label.draw.y = Math.max(2, Math.min(label.draw.y, height - label.draw.h - 2));
  }
  for (const label of labels) {
    if (label.descriptive || label.bubble || label.vertical || label.title) continue;
    const block = rectFromBlock(label.block, width, height, 0, 0);
    const wanted = block.y + block.h / 2;
    const current = label.draw.y + label.draw.h / 2;
    if (Math.abs(current - wanted) < 10) continue;
    let y = Math.round(wanted - label.draw.h / 2);
    y = Math.max(2, Math.min(height - label.draw.h - 2, y));
    let box = { x: label.draw.x, y, w: label.draw.w, h: label.draw.h };
    box = avoidPrices(box, prices, px(unit, 96));
    box = liftFood(box, food, width, height);
    box = clampToBoard(box, boardRight, width);
    let foodHits = 0;
    for (let y = box.y; y < box.y + box.h; y += 2) {
      for (let x = box.x; x < box.x + box.w; x += 2) {
        if (x >= 0 && y >= 0 && x < width && y < height && food[y * width + x]) foodHits += 1;
      }
    }
    const blocked = foodHits > 2 || labels.some((other) => other !== label && !other.bubble && overlaps(box, other.draw));
    if (!blocked) label.draw = box;
  }
  for (const label of labels) {
    if (label.bubble || label.vertical || label.title) continue;
    const block = rectFromBlock(label.block, width, height, 0, 0);
    let foodBottom = -1;
    const x0 = Math.max(0, label.draw.x);
    const x1 = Math.min(width - 1, label.draw.x + label.draw.w - 1);
    const yLimit = Math.min(height - 1, label.draw.y + label.draw.h - 1, block.y + Math.round(block.h * 0.72));
    for (let y = Math.max(0, label.draw.y); y <= yLimit; y += 1) {
      let hits = 0;
      let total = 0;
      for (let x = x0; x <= x1; x += 2) {
        total += 1;
        if (food[y * width + x]) hits += 1;
      }
      if (total && hits / total > 0.04) foodBottom = y;
    }
    if (foodBottom >= label.draw.y && foodBottom <= label.draw.y + label.draw.h * 0.55) {
      const next = Math.min(height - Math.max(28, label.draw.h) - 2, foodBottom + 6);
      label.draw = { ...label.draw, y: Math.max(label.draw.y, next), h: Math.max(28, Math.min(label.draw.h, height - next - 2)) };
    } else if (foodBottom > label.draw.y + label.draw.h * 0.55) {
      label.draw = { ...label.draw, h: Math.max(28, foodBottom - label.draw.y - 4) };
    }
    if (label.descriptive && label.draw.h < 48) {
      const grown = Math.min(56, height - label.draw.y - 4);
      let hits = 0;
      for (let y = label.draw.y; y < label.draw.y + grown; y += 2) {
        for (let x = label.draw.x; x < label.draw.x + label.draw.w; x += 3) {
          if (x >= 0 && y >= 0 && x < width && y < height && food[y * width + x]) hits += 1;
        }
      }
      if (hits < 3) label.draw = { ...label.draw, h: grown };
    }
  }
  for (const label of labels) {
    if (!label.descriptive || label.bubble || label.vertical || label.title) continue;
    const x0 = Math.max(0, label.draw.x);
    const x1 = Math.min(width - 1, label.draw.x + label.draw.w - 1);
    const bands: number[] = [];
    const scanFrom = Math.max(1, label.draw.y - 4);
    const scanTo = Math.min(height - 2, label.draw.y + label.draw.h + px(unit, 18));
    let bandStart = -1;
    for (let y = scanFrom; y <= scanTo + 1; y += 1) {
      let hits = 0;
      let run = 0;
      let best = 0;
      let total = 0;
      if (y <= scanTo) {
        for (let x = x0; x <= x1; x += 1) {
          total += 1;
          if (food[y * width + x] || !isRuleInk(data, lum, sat, y * width + x)) {
            run = 0;
            continue;
          }
          hits += 1;
          run += 1;
          if (run > best) best = run;
        }
      }
      const strong = y <= scanTo && total > 0 && hits / total > 0.12 && best >= 16;
      if (strong && bandStart < 0) bandStart = y;
      if (!strong && bandStart >= 0) {
        bands.push(bandStart);
        bandStart = -1;
      }
    }
    const captionBottom = label.draw.y + label.draw.h;
    const overlapped = bands.filter((top) => top >= label.draw.y + 16 && top <= captionBottom + 4);
    if (!overlapped.length) continue;
    const ruleTop = overlapped[overlapped.length - 1];
    const bottom = ruleTop - 3;
    const minH = Math.max(36, Math.round(38 * unit));
    if (bottom - label.draw.y + 1 >= minH) {
      label.draw = { ...label.draw, h: bottom - label.draw.y + 1 };
      continue;
    }
    let y = Math.max(2, bottom - minH + 1);
    let foodHits = 0;
    for (let yy = y; yy < label.draw.y; yy += 2) {
      for (let x = x0; x <= x1; x += 3) {
        if (yy >= 0 && yy < height && food[yy * width + x]) foodHits += 1;
      }
    }
    if (foodHits > 3) y = label.draw.y;
    const h = Math.max(32, bottom - y + 1);
    label.draw = { ...label.draw, y, h };
  }
  for (const caption of labels) {
    if (!caption.descriptive || caption.bubble || caption.vertical || caption.title) continue;
    for (const name of labels) {
      if (name.descriptive || name.bubble || name.vertical || name.title) continue;
      if (!overlaps(caption.draw, name.draw)) continue;
      if (caption.draw.x + caption.draw.w / 2 <= name.draw.x + name.draw.w / 2) {
        caption.draw.w = Math.max(px(unit, 120), name.draw.x - caption.draw.x - 8);
      } else {
        const right = caption.draw.x + caption.draw.w;
        caption.draw.x = name.draw.x + name.draw.w + 8;
        caption.draw.w = Math.max(px(unit, 120), right - caption.draw.x);
      }
      caption.draw = clampToBoard(caption.draw, boardRight, width);
    }
  }
  for (const label of labels) {
    if (label.descriptive || label.bubble || label.vertical || label.title) continue;
    const block = rectFromBlock(label.block, width, height, 0, 0);
    const wanted = block.y + block.h / 2;
    let y = Math.round(wanted - label.draw.h / 2);
    y = Math.max(2, Math.min(height - label.draw.h - 2, y));
    let box = { x: Math.min(label.draw.x, block.x), y, w: Math.max(label.draw.w, block.w), h: Math.max(label.draw.h, px(unit, 48)) };
    box = avoidPrices(box, prices, px(unit, 96));
    box = liftFood(box, food, width, height);
    box = clampToBoard(box, boardRight, width);
    let foodHits = 0;
    for (let yy = box.y; yy < box.y + box.h; yy += 2) {
      for (let xx = box.x; xx < box.x + box.w; xx += 2) {
        if (xx >= 0 && yy >= 0 && xx < width && yy < height && food[yy * width + xx]) foodHits += 1;
      }
    }
    const blocked = foodHits > 2 || labels.some((other) => other !== label && !other.bubble && overlaps(box, other.draw));
    if (!blocked) label.draw = box;
  }
  for (const label of labels) {
    if (label.descriptive || label.bubble || label.vertical || label.title) continue;
    let foodTop = -1;
    for (let y = label.draw.y; y < Math.min(height, label.draw.y + label.draw.h); y += 1) {
      let hits = 0;
      for (let x = label.draw.x; x < label.draw.x + label.draw.w; x += 2) {
        if (x >= 0 && x < width && food[y * width + x]) hits += 1;
      }
      if (hits > 2) {
        foodTop = y;
        break;
      }
    }
    if (foodTop < 0) continue;
    const lifted = { ...label.draw, y: Math.max(2, foodTop - label.draw.h - 4) };
    const blocked = labels.some((other) => other !== label && !other.bubble && overlaps(lifted, other.draw));
    if (!blocked) label.draw = lifted;
  }

  for (const label of labels) drawLabel(context, label, true, unit);
  if (typeof window !== "undefined") {
    (window as unknown as { __labels?: unknown }).__labels = labels.map((label) => {
      const fitted = fitText(context, label.text, label.draw.w, label.draw.h, label.vertical, label.title, label.bubble, unit);
      return { text: label.text, draw: label.draw, size: fitted.size, lines: fitted.lines, descriptive: label.descriptive, title: label.title };
    });
  }

  const finished = context.getImageData(0, 0, width, height);
  for (let i = 0, p = 0; i < food.length; i += 1, p += 4) {
    if (!food[i] && !protect[i]) continue;
    finished.data[p] = data[p];
    finished.data[p + 1] = data[p + 1];
    finished.data[p + 2] = data[p + 2];
    finished.data[p + 3] = 255;
  }
  for (const block of blocks) {
    const text = (block.translation || "").trim();
    if (block.price || !text) continue;
    const title = text.length <= 14 && block.y < 18;
    const descriptive = block.h > 6.2;
    if (!title && !descriptive) continue;
    const rect = rectFromBlock(block, width, height, 0, 0);
    const y0 = Math.max(1, title ? rect.y + Math.round(rect.h * 0.2) : rect.y + Math.round(rect.h * 0.35));
    const y1 = Math.min(height - 2, rect.y + rect.h + px(unit, title ? 64 : 36));
    const x0 = title ? 0 : Math.max(0, rect.x - px(unit, 12));
    const x1 = Math.min(width - 2, title ? Math.round(width * 0.58) : rect.x + rect.w + px(unit, 24));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (food[i] || yellow[i] || !isRuleInk(data, lum, sat, i)) continue;
        let thick = 0;
        for (let dy = -10; dy <= 10; dy += 1) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          if (isRuleInk(data, lum, sat, yy * width + x)) thick += 1;
        }
        let run = 0;
        for (let dx = -10; dx <= 10; dx += 1) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          for (let dy = -3; dy <= 3; dy += 1) {
            const yy = y + dy;
            if (yy < 0 || yy >= height) continue;
            if (isRuleInk(data, lum, sat, yy * width + xx)) {
              run += 1;
              break;
            }
          }
        }
        if (thick > 16 && run < 12) continue;
        if (run < 7) continue;
        const p = i * 4;
        finished.data[p] = data[p];
        finished.data[p + 1] = data[p + 1];
        finished.data[p + 2] = data[p + 2];
        finished.data[p + 3] = 255;
      }
    }
  }
  paintRuleGaps(finished.data, data, lum, sat, food, yellow, width, height, rebuilt.strokes);
  for (const label of labels) {
    const bg = boardColor(data, lum, sat, food, width, height, label.erase);
    const bgLum = luminanceOf(bg);
    const x0 = Math.max(0, label.erase.x);
    const y0 = Math.max(0, label.erase.y);
    const x1 = Math.min(width - 1, label.erase.x + label.erase.w - 1);
    const y1 = Math.min(height - 1, label.erase.y + label.erase.h + (label.title ? px(unit, 36) : px(unit, 10)));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (food[i] || yellow[i] || protect[i] || underline[i] || isRuleInk(data, lum, sat, i)) continue;
        if (labels.some((other) => x >= other.draw.x && x < other.draw.x + other.draw.w && y >= other.draw.y && y < other.draw.y + other.draw.h)) continue;
        if (lum[i] < bgLum + 16 || sat[i] > 76) continue;
        const p = i * 4;
        finished.data[p] = bg.r;
        finished.data[p + 1] = bg.g;
        finished.data[p + 2] = bg.b;
        finished.data[p + 3] = 255;
      }
    }
  }
  paintRuleGaps(finished.data, data, lum, sat, food, yellow, width, height, rebuilt.strokes);
  for (const label of labels) {
    if (label.bubble) continue;
    const bg = boardColor(data, lum, sat, food, width, height, label.erase);
    const bgLum = luminanceOf(bg);
    const x0 = Math.max(0, label.erase.x);
    const y0 = Math.max(0, label.erase.y);
    const x1 = Math.min(width - 1, label.erase.x + label.erase.w - 1);
    const y1 = Math.min(height - 1, label.erase.y + label.erase.h + (label.title ? px(unit, 40) : px(unit, 18)));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (food[i] || yellow[i] || isRuleInk(data, lum, sat, i)) continue;
        if (labels.some((other) => x >= other.draw.x && x < other.draw.x + other.draw.w && y >= other.draw.y && y < other.draw.y + other.draw.h)) continue;
        const p = i * 4;
        const shown = luminanceOf({ r: finished.data[p], g: finished.data[p + 1], b: finished.data[p + 2] });
        if (shown < bgLum + 16) continue;
        if (finished.data[p] > finished.data[p + 1] + 14 && finished.data[p] >= finished.data[p + 2]) continue;
        finished.data[p] = bg.r;
        finished.data[p + 1] = bg.g;
        finished.data[p + 2] = bg.b;
        finished.data[p + 3] = 255;
      }
    }
  }
  paintRuleGaps(finished.data, data, lum, sat, food, yellow, width, height, rebuilt.strokes);
  for (const block of blocks) {
    const text = (block.translation || "").trim();
    if (block.price || !text) continue;
    const title = text.length <= 14 && block.y < 18;
    const descriptive = block.h > 6.2;
    if (!title && !descriptive) continue;
    const rect = rectFromBlock(block, width, height, 0, 0);
    if (findBubble(lum, sat, food, width, height, rect, unit)) continue;
    const y0 = Math.max(1, title ? rect.y + Math.round(rect.h * 0.45) : rect.y + Math.round(rect.h * 0.55));
    const y1 = Math.min(height - 2, rect.y + rect.h + px(unit, title ? 70 : 40));
    const x0 = title ? 0 : Math.max(0, rect.x - px(unit, 16));
    const x1 = Math.min(width - 2, title ? Math.round(width * 0.58) : rect.x + rect.w + px(unit, 28));
    const bg = boardColor(data, lum, sat, food, width, height, rect);
    const bgLum = luminanceOf(bg);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = y * width + x;
        if (food[i] || yellow[i]) continue;
        if (isRuleInk(data, lum, sat, i)) {
          let run = 0;
          for (let dx = -8; dx <= 8; dx += 1) {
            const xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            if (isRuleInk(data, lum, sat, y * width + xx) || (y > 0 && isRuleInk(data, lum, sat, (y - 1) * width + xx)) || (y + 1 < height && isRuleInk(data, lum, sat, (y + 1) * width + xx))) run += 1;
          }
          if (run < 4) continue;
          const p = i * 4;
          finished.data[p] = data[p];
          finished.data[p + 1] = data[p + 1];
          finished.data[p + 2] = data[p + 2];
          finished.data[p + 3] = 255;
          continue;
        }
        if (isRuleInk(data, lum, sat, i)) continue;
        if (lum[i] < bgLum + 14 || sat[i] > 70) continue;
        const p = i * 4;
        finished.data[p] = bg.r;
        finished.data[p + 1] = bg.g;
        finished.data[p + 2] = bg.b;
        finished.data[p + 3] = 255;
      }
    }
  }
  paintRuleGaps(finished.data, data, lum, sat, food, yellow, width, height, rebuilt.strokes);

  context.putImageData(finished, 0, 0);
  for (const label of labels) drawLabel(context, label, true, unit);
  return canvas.toDataURL("image/jpeg", 0.92);
}
