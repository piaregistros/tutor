import { describe, expect, it } from "vitest";
import { chooseCut, combinedConfidence, componentsOf, mergeHorizontalOverlaps, segmentInto } from "./segment.ts";

function blank(width: number, height: number): Uint8Array {
  return new Uint8Array(width * height);
}

function paint(ink: Uint8Array, width: number, x0: number, y0: number, x1: number, y1: number) {
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) ink[y * width + x] = 1;
  }
}

describe("segmentación de cifras", () => {
  it("parte dos cifras que se tocan por un puente de tinta", () => {
    const width = 120;
    const height = 48;
    const ink = blank(width, height);
    paint(ink, width, 8, 6, 34, 40);
    paint(ink, width, 35, 20, 40, 26);
    paint(ink, width, 41, 6, 68, 40);
    const one = componentsOf(ink, width, height);
    expect(one).toHaveLength(1);
    const split = segmentInto(ink, width, height, 2);
    expect(split).toHaveLength(2);
    expect(split[0].maxX).toBeLessThan(split[1].minX);
    expect(split[0].maxX - split[0].minX).toBeGreaterThan(10);
    expect(split[1].maxX - split[1].minX).toBeGreaterThan(10);
  });

  it("junta las partes de un 4 que se solapan en horizontal", () => {
    const width = 60;
    const height = 48;
    const ink = blank(width, height);
    paint(ink, width, 4, 8, 30, 14);
    paint(ink, width, 20, 20, 28, 44);
    const pieces = componentsOf(ink, width, height);
    expect(pieces.length).toBeGreaterThan(1);
    const merged = mergeHorizontalOverlaps(pieces);
    expect(merged).toHaveLength(1);
    expect(segmentInto(ink, width, height, 1)).toHaveLength(1);
  });

  it("elige el corte k cuando su confianza conjunta es la más alta", () => {
    const picked = chooseCut(
      [
        { digits: 1, confidences: [0.42], score: combinedConfidence([0.42]) },
        { digits: 2, confidences: [0.91, 0.88], score: combinedConfidence([0.91, 0.88]) },
        { digits: 3, confidences: [0.9, 0.2, 0.93], score: combinedConfidence([0.9, 0.2, 0.93]) },
      ],
      2,
    );
    expect(picked?.digits).toBe(2);
  });
});
