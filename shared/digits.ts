/** Small CNN: two 3×3 convolutions, two pools, then ten scores. Weights come from public/digit-model.json. */
export interface DigitModel {
  kind: "cnn";
  c1w: number[];
  c1b: number[];
  c2w: number[];
  c2b: number[];
  fw: number[];
  fb: number[];
}

function softmax(logits: number[]): number[] {
  const max = Math.max(...logits);
  const exps = logits.map((value) => Math.exp(value - max));
  const sum = exps.reduce((total, value) => total + value, 0);
  return exps.map((value) => value / sum);
}

function conv(input: Float32Array, width: number, channels: number, weights: number[], bias: number[], outChannels: number): Float32Array {
  const out = new Float32Array(outChannels * width * width);
  const kernel = 3;
  for (let oc = 0; oc < outChannels; oc += 1) {
    for (let y = 0; y < width; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = bias[oc];
        for (let ic = 0; ic < channels; ic += 1) {
          for (let ky = 0; ky < kernel; ky += 1) {
            for (let kx = 0; kx < kernel; kx += 1) {
              const sy = y + ky - 1;
              const sx = x + kx - 1;
              if (sy < 0 || sx < 0 || sy >= width || sx >= width) continue;
              const weight = weights[oc * channels * kernel * kernel + (ky * kernel + kx) * channels + ic];
              sum += input[(ic * width + sy) * width + sx] * weight;
            }
          }
        }
        out[(oc * width + y) * width + x] = sum > 0 ? sum : 0;
      }
    }
  }
  return out;
}

function pool(input: Float32Array, width: number, channels: number): Float32Array {
  const next = width / 2;
  const out = new Float32Array(channels * next * next);
  for (let c = 0; c < channels; c += 1) {
    for (let y = 0; y < next; y += 1) {
      for (let x = 0; x < next; x += 1) {
        let best = 0;
        for (let dy = 0; dy < 2; dy += 1) {
          for (let dx = 0; dx < 2; dx += 1) {
            const value = input[(c * width + y * 2 + dy) * width + x * 2 + dx];
            if (value > best) best = value;
          }
        }
        out[(c * next + y) * next + x] = best;
      }
    }
  }
  return out;
}

function forward(model: DigitModel, pixels: ArrayLike<number>): number[] {
  const input = pixels instanceof Float32Array ? pixels : Float32Array.from(pixels);
  const h1 = pool(conv(input, 28, 1, model.c1w, model.c1b, 8), 28, 8);
  const h2 = pool(conv(h1, 14, 8, model.c2w, model.c2b, 16), 14, 16);
  const logits = new Array<number>(10).fill(0);
  for (let k = 0; k < 10; k += 1) {
    let sum = model.fb[k];
    for (let i = 0; i < h2.length; i += 1) sum += h2[i] * model.fw[i * 10 + k];
    logits[k] = sum;
  }
  return softmax(logits);
}

function shiftPixels(pixels: ArrayLike<number>, dx: number, dy: number): Float32Array {
  const out = new Float32Array(784);
  for (let y = 0; y < 28; y += 1) {
    const sy = y - dy;
    if (sy < 0 || sy >= 28) continue;
    for (let x = 0; x < 28; x += 1) {
      const sx = x - dx;
      if (sx < 0 || sx >= 28) continue;
      out[y * 28 + x] = pixels[sy * 28 + sx];
    }
  }
  return out;
}

export function predictFromPixels(
  model: DigitModel,
  pixels: ArrayLike<number>,
): { digit: number; confidence: number; probs: number[] } {
  const shifts: [number, number][] = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const acc = new Array<number>(10).fill(0);
  for (const [dx, dy] of shifts) {
    const probs = forward(model, dx === 0 && dy === 0 ? pixels : shiftPixels(pixels, dx, dy));
    for (let i = 0; i < 10; i += 1) acc[i] += probs[i];
  }
  const probs = acc.map((value) => value / shifts.length);
  let digit = 0;
  for (let i = 1; i < 10; i += 1) if (probs[i] > probs[digit]) digit = i;
  return { digit, confidence: probs[digit], probs };
}

export function combineDigits(
  parts: { digit: number; confidence: number }[],
  threshold = 0.55,
): { value: number | null; guess: number | null; confidence: number } {
  if (parts.length === 0) return { value: null, guess: null, confidence: 0 };
  const guess = Number(parts.map((part) => String(part.digit)).join(""));
  const confidence = parts.reduce((sum, part) => sum + part.confidence, 0) / parts.length;
  const confident = parts.every((part) => part.confidence >= threshold);
  return { value: confident && Number.isInteger(guess) ? guess : null, guess, confidence };
}
