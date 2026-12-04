import { combineDigits, predictFromPixels, type DigitModel } from "../shared/digits.ts";

let pending: Promise<DigitModel> | null = null;

export function loadDigitModel(): Promise<DigitModel> {
  if (!pending) {
    pending = fetch("/digit-model.json").then(async (response) => {
      if (!response.ok) throw new Error("modelo");
      return (await response.json()) as DigitModel;
    });
  }
  return pending;
}

export async function recognizeCanvas(
  canvas: HTMLCanvasElement,
  maxDigits: number,
): Promise<{ value: number | null; guess: number | null; confidence: number }> {
  const model = await loadDigitModel();
  const glyphs = segment(canvas, maxDigits);
  if (glyphs.length === 0) return { value: null, guess: null, confidence: 0 };
  const parts = glyphs.map((pixels) => {
    const prediction = predictFromPixels(model, pixels);
    return { digit: prediction.digit, confidence: prediction.confidence };
  });
  return combineDigits(parts);
}

function segment(canvas: HTMLCanvasElement, maxDigits: number): Float32Array[] {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || canvas.width < 2 || canvas.height < 2) return [];
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = image;
  const ink = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 24) {
        ink[y * width + x] = alpha;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return [];
  const straight = deskew(ink, width, height);
  minX = width;
  minY = height;
  maxX = -1;
  maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (straight[y * width + x] === 0) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return [];
  const inkWidth = maxX - minX + 1;
  const inkHeight = maxY - minY + 1;
  const cols = new Float32Array(inkWidth);
  for (let x = minX; x <= maxX; x += 1) {
    let sum = 0;
    for (let y = minY; y <= maxY; y += 1) sum += straight[y * width + x];
    cols[x - minX] = sum;
  }
  // A square mark is one digit. A wide mark is split on real gaps and, if the
  // digits touch, on the lightest columns between them.
  const gap = Math.max(6, Math.round(inkHeight * 0.12));
  let refined: [number, number][] =
    maxDigits <= 1 || inkWidth < inkHeight * 1.2 ? [[0, cols.length - 1]] : mergeCloseSpans(cutColumns(cols, gap), 0.18);
  refined = refined.flatMap((span) => splitWide(cols, span[0], span[1], inkHeight, maxDigits));
  let chosen = refined
    .map(([start, end]) => {
      let inkSum = 0;
      for (let x = start; x <= end; x += 1) inkSum += cols[x] ?? 0;
      return { start, end, inkSum, width: end - start + 1 };
    })
    .filter((span) => span.width >= 2 && span.inkSum > 40);
  if (chosen.length > maxDigits) {
    chosen = [...chosen].sort((a, b) => b.inkSum - a.inkSum).slice(0, maxDigits).sort((a, b) => a.start - b.start);
  }
  return chosen.map((span) => raster(straight, width, height, span.start + minX, span.end + minX, minY, maxY));
}

function deskew(ink: Uint8Array, width: number, height: number): Uint8Array {
  let sum = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = ink[y * width + x];
      if (!value) continue;
      sum += value;
      sx += x * value;
      sy += y * value;
    }
  }
  if (sum < 1) return ink;
  const cx = sx / sum;
  const cy = sy / sum;
  let mu11 = 0;
  let mu02 = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = ink[y * width + x];
      if (!value) continue;
      mu11 += (x - cx) * (y - cy) * value;
      mu02 += (y - cy) * (y - cy) * value;
    }
  }
  const skew = mu02 > 1 ? Math.max(-0.85, Math.min(0.85, mu11 / mu02)) : 0;
  if (Math.abs(skew) < 0.08) return ink;
  const out = new Uint8Array(ink.length);
  for (let y = 0; y < height; y += 1) {
    const shift = Math.round(skew * (y - cy));
    for (let x = 0; x < width; x += 1) {
      const src = x + shift;
      if (src >= 0 && src < width) out[y * width + x] = ink[y * width + src];
    }
  }
  return out;
}

function splitWide(cols: Float32Array, start: number, end: number, inkHeight: number, maxDigits: number): [number, number][] {
  const width = end - start + 1;
  if (maxDigits <= 1 || width < inkHeight * 1.25 || start > end) return [[start, end]];
  const left = start + Math.floor(width * 0.28);
  const right = end - Math.floor(width * 0.28);
  let valley = left;
  let best = Number.POSITIVE_INFINITY;
  let peak = 0;
  for (let x = start; x <= end; x += 1) if (cols[x] > peak) peak = cols[x];
  for (let x = left; x <= right; x += 1) {
    if (cols[x] < best) {
      best = cols[x];
      valley = x;
    }
  }
  if (peak <= 0 || best > peak * 0.45) return [[start, end]];
  const pieces = Math.min(maxDigits, Math.max(2, Math.round(width / Math.max(inkHeight * 0.65, 1))));
  const leftParts = splitWide(cols, start, Math.max(start, valley - 1), inkHeight, pieces - 1);
  const rightParts = splitWide(cols, Math.min(end, valley + 1), end, inkHeight, pieces - leftParts.length);
  return [...leftParts, ...rightParts].filter((span) => span[1] >= span[0]);
}

function mergeCloseSpans(spans: [number, number][], ratio: number): [number, number][] {
  if (spans.length < 2) return spans;
  const merged: [number, number][] = [spans[0]];
  for (let index = 1; index < spans.length; index += 1) {
    const previous = merged[merged.length - 1];
    const next = spans[index];
    const hole = next[0] - previous[1] - 1;
    const width = Math.max(previous[1] - previous[0], next[1] - next[0], 1);
    if (hole < width * ratio) merged[merged.length - 1] = [previous[0], next[1]];
    else merged.push(next);
  }
  return merged;
}

function cutColumns(cols: Float32Array, gap: number): [number, number][] {
  const spans: [number, number][] = [];
  let start = -1;
  let lastInk = -1;
  let empty = 0;
  for (let x = 0; x < cols.length; x += 1) {
    if (cols[x] > 0) {
      if (start < 0) start = x;
      lastInk = x;
      empty = 0;
    } else if (start >= 0) {
      empty += 1;
      if (empty >= gap) {
        spans.push([start, lastInk]);
        start = -1;
      }
    }
  }
  if (start >= 0 && lastInk >= start) spans.push([start, lastInk]);
  return spans;
}

function raster(
  ink: Uint8Array,
  width: number,
  height: number,
  x0: number,
  x1: number,
  yTop: number,
  yBottom: number,
): Float32Array {
  let minX = x1;
  let maxX = x0;
  let minY = yBottom;
  let maxY = yTop;
  for (let y = yTop; y <= yBottom; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (ink[y * width + x] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const out = new Float32Array(784);
  if (maxX < minX || maxY < minY) return out;
  const boxWidth = maxX - minX + 1;
  const boxHeight = maxY - minY + 1;
  const scale = 20 / Math.max(boxWidth, boxHeight);
  const ox = (28 - boxWidth * scale) / 2;
  const oy = (28 - boxHeight * scale) / 2;
  for (let y = 0; y < 28; y += 1) {
    for (let x = 0; x < 28; x += 1) {
      const sx = minX + (x + 0.5 - ox) / scale - 0.5;
      const sy = minY + (y + 0.5 - oy) / scale - 0.5;
      out[y * 28 + x] = sample(ink, width, height, sx, sy) / 255;
    }
  }
  return thicken(out);
}

function thicken(img: Float32Array): Float32Array {
  let count = 0;
  for (let i = 0; i < img.length; i += 1) if (img[i] > 0.25) count += 1;
  if (count > 90 || count < 4) return img;
  const out = new Float32Array(img.length);
  for (let y = 0; y < 28; y += 1) {
    for (let x = 0; x < 28; x += 1) {
      let best = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy < 0 || xx < 0 || yy >= 28 || xx >= 28) continue;
          const value = img[yy * 28 + xx];
          if (value > best) best = value;
        }
      }
      out[y * 28 + x] = best;
    }
  }
  return out;
}

function sample(ink: Uint8Array, width: number, height: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const at = (px: number, py: number) => (px < 0 || py < 0 || px >= width || py >= height ? 0 : ink[py * width + px]);
  return at(x0, y0) * (1 - tx) * (1 - ty) + at(x0 + 1, y0) * tx * (1 - ty) + at(x0, y0 + 1) * (1 - tx) * ty + at(x0 + 1, y0 + 1) * tx * ty;
}
