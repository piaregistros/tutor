import { predictFromPixels, type DigitModel } from "./digits.ts";

export interface GlyphBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Recognition {
  value: number | null;
  guess: number | null;
  confidence: number;
}

interface ScoredCut {
  digits: number;
  confidences: number[];
  score: number;
}

/** Geometric mean, so a 2-digit read can be compared with a 1-digit read. */
export function combinedConfidence(confidences: number[]): number {
  if (confidences.length === 0) return 0;
  let sum = 0;
  for (const value of confidences) sum += Math.log(Math.max(1e-6, Math.min(1, value)));
  return Math.exp(sum / confidences.length);
}

/**
 * Pick the cut whose digits are most confident.
 * Expected length is a light prior: it wins ties, and a clearly better off-by-one still wins.
 */
export function chooseCut(options: ScoredCut[], expected: number): ScoredCut | null {
  let best: ScoredCut | null = null;
  let bestRank = -1;
  for (const option of options) {
    if (option.confidences.length === 0) continue;
    const prior = option.digits === expected ? 1 : 0.97;
    const rank = option.score * prior;
    const nearer = best != null && Math.abs(option.digits - expected) < Math.abs(best.digits - expected);
    if (rank > bestRank + 1e-6 || (Math.abs(rank - bestRank) <= 1e-6 && nearer)) {
      best = option;
      bestRank = rank;
    }
  }
  return best;
}

export function recognizeInk(
  model: DigitModel,
  source: Uint8Array,
  width: number,
  height: number,
  expectedDigits: number,
): Recognition {
  const ink = deskew(source, width, height);
  const expected = Math.max(1, Math.min(8, Math.round(expectedDigits) || 1));
  const options: ScoredCut[] = [];
  for (const digits of [expected - 1, expected, expected + 1]) {
    if (digits < 1 || digits > 8) continue;
    const boxes = segmentInto(ink, width, height, digits);
    if (boxes.length !== digits) continue;
    const confidences = boxes.map((box) => predictFromPixels(model, normalizeGlyph(ink, width, height, box)).confidence);
    options.push({ digits, confidences, score: combinedConfidence(confidences) });
  }
  const chosen = chooseCut(options, expected);
  if (!chosen) return { value: null, guess: null, confidence: 0 };
  const boxes = segmentInto(ink, width, height, chosen.digits);
  const parts = boxes.map((box) => predictFromPixels(model, normalizeGlyph(ink, width, height, box)));
  const guess = Number(parts.map((part) => String(part.digit)).join(""));
  const confidence = combinedConfidence(parts.map((part) => part.confidence));
  const sure = parts.every((part) => part.confidence >= 0.55) && Number.isInteger(guess);
  return { value: sure ? guess : null, guess: Number.isInteger(guess) ? guess : null, confidence };
}

/** Group ink into exactly `count` glyphs when the strokes allow it. */
export function segmentInto(ink: Uint8Array, width: number, height: number, count: number): GlyphBox[] {
  const target = Math.max(1, Math.min(8, count));
  let glyphs = mergeHorizontalOverlaps(componentsOf(ink, width, height));
  if (glyphs.length === 0) return [];
  let guard = 0;
  while (glyphs.length < target && guard < 8) {
    guard += 1;
    const split = splitWidest(ink, width, glyphs);
    if (!split) break;
    glyphs = split;
  }
  guard = 0;
  while (glyphs.length > target && guard < 8) {
    guard += 1;
    const merged = mergeClosest(glyphs);
    if (!merged) break;
    glyphs = merged;
  }
  return glyphs;
}

export function componentsOf(ink: Uint8Array, width: number, height: number): GlyphBox[] {
  const seen = new Uint8Array(width * height);
  const boxes: GlyphBox[] = [];
  const stack: number[] = [];
  for (let index = 0; index < ink.length; index += 1) {
    if (!ink[index] || seen[index]) continue;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    let count = 0;
    stack.push(index);
    seen[index] = 1;
    while (stack.length > 0) {
      const here = stack.pop() as number;
      const x = here % width;
      const y = (here - x) / width;
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (seen[next] || !ink[next]) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (count >= 6 && maxX >= minX && maxY >= minY) boxes.push({ minX, maxX, minY, maxY });
  }
  boxes.sort((a, b) => a.minX - b.minX || a.minY - b.minY);
  return boxes;
}

/** Parts of a 4, 5 or 7 overlap in x even when the pen lifts. Side-by-side digits do not. */
export function mergeHorizontalOverlaps(boxes: GlyphBox[]): GlyphBox[] {
  if (boxes.length < 2) return boxes.slice();
  const parent = boxes.map((_, index) => index);
  const find = (index: number): number => {
    let cursor = index;
    while (parent[cursor] !== cursor) {
      parent[cursor] = parent[parent[cursor]];
      cursor = parent[cursor];
    }
    return cursor;
  };
  const union = (left: number, right: number) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) parent[a] = b;
  };
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const overlap = Math.min(boxes[i].maxX, boxes[j].maxX) - Math.max(boxes[i].minX, boxes[j].minX);
      if (overlap >= 0) union(i, j);
    }
  }
  const groups = new Map<number, GlyphBox>();
  for (let index = 0; index < boxes.length; index += 1) {
    const root = find(index);
    const box = boxes[index];
    const current = groups.get(root);
    if (!current) groups.set(root, { ...box });
    else {
      current.minX = Math.min(current.minX, box.minX);
      current.maxX = Math.max(current.maxX, box.maxX);
      current.minY = Math.min(current.minY, box.minY);
      current.maxY = Math.max(current.maxY, box.maxY);
    }
  }
  return [...groups.values()].sort((a, b) => a.minX - b.minX);
}

function splitWidest(ink: Uint8Array, width: number, glyphs: GlyphBox[]): GlyphBox[] | null {
  let best = -1;
  let bestRatio = Number.POSITIVE_INFINITY;
  let bestAt = 0;
  for (let index = 0; index < glyphs.length; index += 1) {
    const box = glyphs[index];
    const boxWidth = box.maxX - box.minX + 1;
    const boxHeight = box.maxY - box.minY + 1;
    if (boxWidth < boxHeight * 1.15) continue;
    const valley = lightestColumn(ink, width, box);
    if (!valley || valley.ratio >= bestRatio) continue;
    bestRatio = valley.ratio;
    best = index;
    bestAt = valley.at;
  }
  if (best < 0 || bestRatio > 0.62) return null;
  const box = glyphs[best];
  const left = tighten(ink, width, box.minX, bestAt - 1, box.minY, box.maxY);
  const right = tighten(ink, width, bestAt + 1, box.maxX, box.minY, box.maxY);
  if (!left || !right) return null;
  const next = glyphs.slice();
  next.splice(best, 1, left, right);
  next.sort((a, b) => a.minX - b.minX);
  return next;
}

function lightestColumn(
  ink: Uint8Array,
  width: number,
  box: GlyphBox,
): { at: number; ratio: number } | null {
  const span = box.maxX - box.minX + 1;
  if (span < 8) return null;
  const cols = new Float32Array(span);
  let peak = 0;
  for (let x = box.minX; x <= box.maxX; x += 1) {
    let sum = 0;
    for (let y = box.minY; y <= box.maxY; y += 1) if (ink[y * width + x]) sum += 1;
    cols[x - box.minX] = sum;
    if (sum > peak) peak = sum;
  }
  if (peak <= 0) return null;
  const left = box.minX + Math.floor(span * 0.28);
  const right = box.minX + Math.ceil(span * 0.72);
  let at = left;
  let best = peak;
  for (let x = left; x <= right; x += 1) {
    const value = cols[x - box.minX];
    if (value < best) {
      best = value;
      at = x;
    }
  }
  return { at, ratio: best / peak };
}

function mergeClosest(glyphs: GlyphBox[]): GlyphBox[] | null {
  if (glyphs.length < 2) return null;
  let best = 0;
  let gap = Number.POSITIVE_INFINITY;
  for (let index = 0; index < glyphs.length - 1; index += 1) {
    const hole = glyphs[index + 1].minX - glyphs[index].maxX;
    if (hole < gap) {
      gap = hole;
      best = index;
    }
  }
  const left = glyphs[best];
  const right = glyphs[best + 1];
  const merged: GlyphBox = {
    minX: Math.min(left.minX, right.minX),
    maxX: Math.max(left.maxX, right.maxX),
    minY: Math.min(left.minY, right.minY),
    maxY: Math.max(left.maxY, right.maxY),
  };
  const next = glyphs.slice();
  next.splice(best, 2, merged);
  return next;
}

function tighten(ink: Uint8Array, width: number, x0: number, x1: number, y0: number, y1: number): GlyphBox | null {
  let minX = x1;
  let maxX = x0;
  let minY = y1;
  let maxY = y0;
  let count = 0;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (!ink[y * width + x]) continue;
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (count < 6 || maxX < minX) return null;
  return { minX, maxX, minY, maxY };
}

/** Aspect-preserving, centered, with MNIST-like padding and a stroke closer to the training digits. */
export function normalizeGlyph(ink: Uint8Array, width: number, height: number, box: GlyphBox): Float32Array {
  const out = new Float32Array(784);
  const boxWidth = box.maxX - box.minX + 1;
  const boxHeight = box.maxY - box.minY + 1;
  if (boxWidth < 1 || boxHeight < 1) return out;
  const scale = 20 / Math.max(boxWidth, boxHeight);
  const ox = (28 - boxWidth * scale) / 2;
  const oy = (28 - boxHeight * scale) / 2;
  for (let y = 0; y < 28; y += 1) {
    for (let x = 0; x < 28; x += 1) {
      const sx = box.minX + (x + 0.5 - ox) / scale - 0.5;
      const sy = box.minY + (y + 0.5 - oy) / scale - 0.5;
      out[y * 28 + x] = sample(ink, width, height, sx, sy);
    }
  }
  return thicken(out);
}

function thicken(img: Float32Array): Float32Array {
  let count = 0;
  for (let i = 0; i < img.length; i += 1) if (img[i] > 0.25) count += 1;
  if (count > 110 || count < 4) return img;
  let current = img;
  const passes = count < 55 ? 2 : 1;
  for (let pass = 0; pass < passes; pass += 1) {
    const out = new Float32Array(784);
    for (let y = 0; y < 28; y += 1) {
      for (let x = 0; x < 28; x += 1) {
        let best = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy < 0 || xx < 0 || yy >= 28 || xx >= 28) continue;
            const value = current[yy * 28 + xx];
            if (value > best) best = value;
          }
        }
        out[y * 28 + x] = best;
      }
    }
    current = out;
  }
  return current;
}

function sample(ink: Uint8Array, width: number, height: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const at = (px: number, py: number) => (px < 0 || py < 0 || px >= width || py >= height || !ink[py * width + px] ? 0 : 1);
  return at(x0, y0) * (1 - tx) * (1 - ty) + at(x0 + 1, y0) * tx * (1 - ty) + at(x0, y0 + 1) * (1 - tx) * ty + at(x0 + 1, y0 + 1) * tx * ty;
}

function deskew(ink: Uint8Array, width: number, height: number): Uint8Array {
  let sum = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!ink[y * width + x]) continue;
      sum += 1;
      sx += x;
      sy += y;
    }
  }
  if (sum < 8) return ink;
  const cx = sx / sum;
  const cy = sy / sum;
  let mu11 = 0;
  let mu02 = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!ink[y * width + x]) continue;
      mu11 += (x - cx) * (y - cy);
      mu02 += (y - cy) * (y - cy);
    }
  }
  const skew = mu02 > 1 ? Math.max(-0.85, Math.min(0.85, mu11 / mu02)) : 0;
  if (Math.abs(skew) < 0.08) return ink;
  const out = new Uint8Array(ink.length);
  for (let y = 0; y < height; y += 1) {
    const shift = Math.round(skew * (y - cy));
    for (let x = 0; x < width; x += 1) {
      const src = x + shift;
      if (src >= 0 && src < width && ink[y * width + src]) out[y * width + x] = 1;
    }
  }
  return out;
}
