import { recognizeInk } from "../shared/segment.ts";
import type { DigitModel } from "../shared/digits.ts";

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
  expectedDigits: number,
): Promise<{ value: number | null; guess: number | null; confidence: number }> {
  const model = await loadDigitModel();
  const packed = readCanvas(canvas);
  if (!packed) return { value: null, guess: null, confidence: 0 };
  return recognizeInk(model, packed.ink, packed.width, packed.height, expectedDigits);
}

function readCanvas(canvas: HTMLCanvasElement): { ink: Uint8Array; width: number; height: number } | null {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || canvas.width < 2 || canvas.height < 2) return null;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = image;
  const ink = new Uint8Array(width * height);
  let marks = 0;
  for (let index = 0; index < width * height; index += 1) {
    if (data[index * 4 + 3] > 24) {
      ink[index] = 1;
      marks += 1;
    }
  }
  if (marks < 6) return null;
  return { ink, width, height };
}
