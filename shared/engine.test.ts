import { describe, expect, it } from "vitest";
import { practiceStory } from "./copy.ts";
import { predictFromPixels, type DigitModel } from "./digits.ts";
import { generateLevelTest, generateSheet, hasColumnBorrow, hasColumnCarry, makePlacementProblem } from "./generators.ts";
import { gradeProblems } from "./grading.ts";
import { IMPLEMENTED_LEVELS, planFor, sheetSize } from "./levels.ts";
import { makeRng } from "./rng.ts";
import { bandPassed, proposePlacement } from "./placement.ts";
import { afterLevelTest, evaluateLevelTest, evaluateSet, nextAfterSet, starsForSheet } from "./progression.ts";
import { resolveSct, sanitizeSettings } from "./settings.ts";
import { numberToSpanish } from "./spanish.ts";
import { readFileSync } from "node:fs";

describe("números en español", () => {
  it("nombra los números que usa la práctica", () => {
    const cases: [number, string][] = [
      [0, "cero"],
      [1, "uno"],
      [16, "dieciséis"],
      [21, "veintiuno"],
      [22, "veintidós"],
      [30, "treinta"],
      [31, "treinta y uno"],
      [100, "cien"],
      [101, "ciento uno"],
      [115, "ciento quince"],
      [200, "doscientos"],
      [500, "quinientos"],
      [1000, "mil"],
      [2024, "dos mil veinticuatro"],
    ];
    for (const [value, word] of cases) expect(numberToSpanish(value)).toBe(word);
  });
});

describe("generadores", () => {
  it("crea todas las hojas de 6A a C y otra semilla cambia el contenido", () => {
    for (const level of IMPLEMENTED_LEVELS) {
      for (let setIndex = 0; setIndex < 20; setIndex += 1) {
        for (const sheetIndex of [0, 4, 9]) {
          const sheet = generateSheet(level, setIndex, sheetIndex, "familia");
          expect(sheet.problems).toHaveLength(sheetSize(level, setIndex, sheetIndex));
          expect(sheet.perSide).toBe(planFor(level, setIndex, sheetIndex).perSide);
          expect(sheet.problems.map((problem) => problem.id)).toEqual(sheet.problems.map((_, index) => String(index + 1)));
          const again = generateSheet(level, setIndex, sheetIndex, "familia");
          expect(again).toEqual(sheet);
          if (level === "6A" || level === "5A") {
            expect(sheet.timed).toBe(false);
            expect(sheet.sct).toBeNull();
            expect(sheet.problems.every((problem) => problem.interaction === "choice")).toBe(true);
          } else {
            expect(sheet.timed).toBe(true);
            expect(sheet.sct).not.toBeNull();
            expect(sheet.problems.every((problem) => problem.interaction === "write")).toBe(true);
          }
        }
      }
    }
    const left = generateSheet("3A", 6, 1, "una");
    const right = generateSheet("3A", 6, 1, "otra");
    expect(left.problems.map((problem) => problem.answer).join(",")).not.toBe(
      right.problems.map((problem) => problem.answer).join(","),
    );
  });

  it("respeta sumas, restas, tablas y el tamaño de la casilla", () => {
    for (let sheet = 0; sheet < 10; sheet += 1) {
      for (const problem of generateSheet("2A", 12, sheet, "sumas").problems) {
        expect(problem.a! + problem.b!).toBeLessThanOrEqual(20);
        expect(problem.b).toBe(10);
      }
      for (const problem of generateSheet("B", 0, sheet, "columna").problems) {
        expect(problem.layout).toBe("vertical");
        expect(hasColumnCarry(problem.a!, problem.b!)).toBe(false);
      }
      for (const problem of generateSheet("B", 6, sheet, "columna").problems) {
        expect(problem.operator).toBe("-");
        expect(hasColumnBorrow(problem.a!, problem.b!)).toBe(true);
      }
      for (const problem of generateSheet("A", 4, sheet, "horizontal").problems) {
        expect(hasColumnCarry(problem.a!, problem.b!)).toBe(false);
      }
      for (const problem of generateSheet("C", 0, sheet, "tablas").problems) {
        expect(problem.a).toBe(2);
        expect(problem.operator).toBe("*");
      }
      for (const problem of generateSheet("C", 13, sheet, "div").problems) {
        if (problem.kind === "word") {
          expect(problem.unit).toBeTruthy();
          expect(problem.answer).toBeGreaterThan(0);
          continue;
        }
        expect(problem.operator).toBe("/");
        expect(problem.a! % problem.b!).toBe(0);
        expect(String(problem.a).length).toBe(2);
      }
    }
  });

  it("pone 14 ejercicios al principio, 24 en C y problemas redactados", () => {
    expect(sheetSize("3A", 6, 1)).toBe(14);
    expect(sheetSize("6A", 2, 0)).toBe(14);
    expect(sheetSize("4A", 0, 4)).toBe(14);
    expect(sheetSize("C", 7, 0)).toBe(24);
    expect(sheetSize("C", 8, 2)).toBe(24);
    const early = generateSheet("3A", 6, 2, "sumar");
    expect(early.format).toBe("large");
    expect(early.problems.every((problem) => problem.layout === "horizontal" && problem.b === 1)).toBe(true);
    expect(early.paperTitle).toMatch(/Sumar 1/);
    const mult = generateSheet("C", 7, 0, "laura");
    expect(mult.format).toBe("vertical");
    expect(mult.perSide).toBe(12);
    expect(mult.diamond).toBe("Multiplica.");
    expect(mult.problems.filter((problem) => problem.layout === "horizontal").map((problem) => problem.id)).toEqual(["6", "12", "18", "24"]);
    expect(mult.problems.filter((problem) => problem.layout === "vertical")).toHaveLength(20);
    const words = generateSheet("C", 7, 3, "laura");
    expect(words.format).toBe("word");
    expect(words.problems).toHaveLength(8);
    expect(words.diamond).toBe("Resuelve los siguientes problemas.");
    expect(words.problems.every((problem) => problem.kind === "word" && problem.unit && problem.prompt.includes("¿"))).toBe(true);
    const later = generateSheet("D", 2, 3, "problemas");
    expect(later.problems.every((problem) => problem.kind === "word")).toBe(true);
  });

  it("prepara la prueba de nivel y rechaza un nivel sin hojas", () => {
    const testSheet = generateLevelTest("C", "prueba");
    expect(testSheet.problems).toHaveLength(16);
    expect(testSheet.test?.maxErrors).toBe(4);
    expect(() => generateSheet("F", 0, 0, "futuro")).toThrow(/todavía no tiene hojas/);
    const multiply = generateSheet("D", 0, 0, "grande").problems[0];
    expect(multiply.layout).toBe("long-multiply");
    expect(multiply.parts?.find((part) => part.key === "t")?.answer).toBe(multiply.a! * multiply.b!);
    const division = generateSheet("D", 12, 0, "larga").problems[0];
    expect(division.layout).toBe("long-division");
    expect(division.a).toBe(division.b! * division.answer + (division.parts?.find((part) => part.key === "r")?.answer ?? 0));
    const fraction = generateSheet("E", 2, 0, "frac").problems[0];
    expect(fraction.kind).toBe("fraction");
    expect(fraction.fraction?.left.den).not.toBe(fraction.fraction?.right?.den);
  });

  it("usa las referencias de tiempo pedidas", () => {
    expect(resolveSct("4A", 0)?.minSec).toBe(30);
    expect(resolveSct("4A", 19)?.maxSec).toBe(120);
    expect(resolveSct("A", 0)?.maxSec).toBe(120);
    expect(resolveSct("A", 18)?.minSec).toBe(120);
    expect(resolveSct("A", 18)?.maxSec).toBe(180);
    expect(resolveSct("B", 0)?.maxSec).toBe(120);
    expect(resolveSct("B", 6)?.minSec).toBe(120);
    expect(resolveSct("B", 14)?.maxSec).toBe(300);
    expect(resolveSct("C", 2)?.maxSec).toBe(180);
    expect(resolveSct("C", 7)?.maxSec).toBe(240);
    expect(resolveSct("C", 10)?.maxSec).toBe(300);
    expect(resolveSct("C", 13)?.maxSec).toBe(180);
    expect(resolveSct("C", 16)?.maxSec).toBe(240);
    expect(resolveSct("6A", 4)).toBeNull();
  });
});

describe("corrección", () => {
  const problems = [
    { id: "1", answer: 4 },
    { id: "2", answer: 10 },
  ];

  it("cuenta la primera vez y, al corregir, solo lo que faltaba", () => {
    const first = gradeProblems(problems, [
      { id: "1", value: 4 },
      { id: "2", value: 11 },
    ]);
    expect(first).toMatchObject({ correct: 1, total: 2, wrongIds: ["2"] });
    const second = gradeProblems(problems, [{ id: "2", value: 10 }], ["2"]);
    expect(second.wrongIds).toEqual([]);
    const partial = gradeProblems(
      [{ id: "1", answer: 1081, parts: [{ key: "p0", answer: 141 }, { key: "t", answer: 1081 }] }],
      [
        { id: "1:p0", value: 141 },
        { id: "1:t", value: 1000 },
      ],
    );
    expect(partial.wrongIds).toEqual(["1"]);
    expect(partial.solvedFields).toEqual([{ id: "1:p0", value: 141 }]);
    const blank = gradeProblems(problems, [{ id: "1", value: null }]);
    expect(blank.wrongIds).toContain("1");
  });
});

describe("progresión", () => {
  const fast = () => Array.from({ length: 10 }, () => ({ firstAttemptErrors: 1, firstAttemptMs: 50_000 }));

  it("avanza si el tiempo y los fallos caben en la referencia", () => {
    const decision = evaluateSet(fast(), { minSec: 60, maxSec: 120 }, 2);
    expect(decision.advance).toBe(true);
    expect(decision.reason).toBe("advance");
    expect(nextAfterSet("4A", 3, true)).toEqual({ type: "next-set", setIndex: 4 });
  });

  it("no castiga ir más rápido que el mínimo y sí repetir si se pasa del máximo", () => {
    const quick = evaluateSet(
      Array.from({ length: 10 }, () => ({ firstAttemptErrors: 0, firstAttemptMs: 10_000 })),
      { minSec: 60, maxSec: 120 },
      2,
    );
    expect(quick.advance).toBe(true);
    const slow = evaluateSet(
      Array.from({ length: 10 }, () => ({ firstAttemptErrors: 0, firstAttemptMs: 180_000 })),
      { minSec: 60, maxSec: 120 },
      2,
    );
    expect(slow).toMatchObject({ advance: false, reason: "time" });
  });

  it("en 6A el tiempo no decide y los fallos sí", () => {
    const ok = evaluateSet(
      Array.from({ length: 10 }, () => ({ firstAttemptErrors: 2, firstAttemptMs: 400_000 })),
      null,
      2,
    );
    expect(ok.advance).toBe(true);
    const many = evaluateSet(
      Array.from({ length: 10 }, () => ({ firstAttemptErrors: 3, firstAttemptMs: 20_000 })),
      null,
      2,
    );
    expect(many.reason).toBe("errors");
    expect(evaluateSet(fast().slice(0, 9), null, 2).reason).toBe("incomplete");
  });

  it("al terminar un nivel pasa a la prueba, al siguiente nivel o al repaso", () => {
    expect(nextAfterSet("6A", 19, true)).toEqual({ type: "next-level", level: "5A" });
    expect(nextAfterSet("4A", 19, true)).toEqual({ type: "level-test" });
    expect(nextAfterSet("C", 4, false)).toEqual({ type: "repeat" });
    expect(afterLevelTest("4A", true)).toEqual({ type: "next-level", level: "3A" });
    expect(afterLevelTest("4A", false)).toEqual({ type: "review", level: "4A", setIndex: 16 });
    expect(afterLevelTest("C", true)).toEqual({ type: "next-level", level: "D" });
    expect(afterLevelTest("E", true)).toEqual({ type: "program-complete" });
    expect(evaluateLevelTest(4, 100, { maxSec: 120, maxErrors: 3 }).passed).toBe(false);
    expect(evaluateLevelTest(1, 100, { maxSec: 120, maxErrors: 3 }).passed).toBe(true);
  });

  it("da tres estrellas solo a la hoja perfecta", () => {
    expect(starsForSheet(0, 2)).toBe(3);
    expect(starsForSheet(2, 2)).toBe(2);
    expect(starsForSheet(3, 2)).toBe(1);
    const story = practiceStory({ firstPerfect: true, transition: { type: "next-set", setIndex: 2 } });
    expect(story.celebration).toBe("set");
    expect(story.title).not.toMatch(/kumon/i);
  });
});

describe("prueba de inicio", () => {
  it("propone un punto cómodo, un poco por debajo", () => {
    expect(proposePlacement([{ band: "6A", correct: 0, total: 3 }])).toMatchObject({ level: "6A", setIndex: 0 });
    expect(proposePlacement([{ band: "6A", correct: 3, total: 3 }])).toMatchObject({ level: "6A", setIndex: 4 });
    expect(proposePlacement([{ band: "6A", correct: 2, total: 3 }])).toMatchObject({ level: "6A", setIndex: 0 });
    expect(
      proposePlacement([
        { band: "6A", correct: 3, total: 3 },
        { band: "5A", correct: 2, total: 3 },
      ]),
    ).toMatchObject({ level: "6A", setIndex: 10 });
    expect(
      proposePlacement([
        { band: "6A", correct: 3, total: 3 },
        { band: "5A", correct: 3, total: 3 },
        { band: "4A", correct: 3, total: 3 },
        { band: "3A", correct: 0, total: 3 },
      ]),
    ).toMatchObject({ level: "4A", setIndex: 6 });
    const all = IMPLEMENTED_LEVELS.map((band) => ({ band, correct: 3, total: 3 }));
    expect(proposePlacement(all)).toMatchObject({ level: "E", setIndex: 12 });
    const throughD = IMPLEMENTED_LEVELS.map((band) => ({ band, correct: band === "E" ? 0 : 3, total: 3 }));
    expect(proposePlacement(throughD)).toMatchObject({ level: "D", setIndex: 6 });
    expect(bandPassed(3, 3)).toBe("perfect");
    expect(bandPassed(2, 3)).toBe("partial");
    expect(bandPassed(1, 3)).toBe("stop");
  });

  it("genera una pregunta válida por tramo", () => {
    for (const band of IMPLEMENTED_LEVELS) {
      for (let item = 0; item < 3; item += 1) {
        const problem = makePlacementProblem(band, item, makeRng(`${band}-${item}`));
        expect(problem.answer).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe("ajustes", () => {
  it("recorta valores imposibles y conserva una referencia válida", () => {
    const settings = sanitizeSettings({
      sheetsPerDay: 40,
      errorThreshold: -3,
      sct: { "4A": [{ id: "all", label: "x", fromSet: 0, toSet: 3, minSec: 90, maxSec: 40 }] },
    });
    expect(settings.sheetsPerDay).toBe(20);
    expect(settings.errorThreshold).toBe(0);
    expect(settings.sct?.["4A"]?.[0]).toMatchObject({ fromSet: 0, toSet: 19, minSec: 30, maxSec: 120 });
    const custom = sanitizeSettings({
      sheetsPerDay: 5,
      errorThreshold: 1.2,
      sct: { B: [{ id: "add2", label: "Suma", fromSet: 9, toSet: 9, minSec: 40, maxSec: 90 }] },
    });
    expect(resolveSct("B", 1, custom)).toEqual({ minSec: 40, maxSec: 90 });
    expect(resolveSct("B", 6, custom)?.maxSec).toBe(240);
  });
});

describe("reconocedor", () => {
  it("es determinista y devuelve una probabilidad", () => {
    const model = JSON.parse(readFileSync(new URL("../public/digit-model.json", import.meta.url), "utf8")) as DigitModel;
    const pixels = new Float32Array(784);
    for (let y = 6; y < 22; y += 1) pixels[y * 28 + 14] = 1;
    const first = predictFromPixels(model, pixels);
    const second = predictFromPixels(model, pixels);
    expect(first.digit).toBe(second.digit);
    expect(first.probs).toHaveLength(10);
    expect(first.probs.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 5);
    expect(first.confidence).toBeGreaterThan(0);
  });
});
