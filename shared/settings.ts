import { LEVELS } from "./levels.ts";
import type { ChildSettings, LevelCode, LevelTestRule, SctBand } from "./types.ts";

export const DEFAULT_SETTINGS: ChildSettings = {
  sheetsPerDay: 10,
  errorThreshold: 2,
};

export const DEFAULT_SCT: Partial<Record<LevelCode, SctBand[]>> = {
  "4A": [{ id: "all", label: "Todas las hojas", fromSet: 0, toSet: 19, minSec: 30, maxSec: 120 }],
  "3A": [{ id: "all", label: "Todas las hojas", fromSet: 0, toSet: 19, minSec: 60, maxSec: 120 }],
  "2A": [{ id: "all", label: "Todas las hojas", fromSet: 0, toSet: 19, minSec: 60, maxSec: 120 }],
  A: [
    { id: "main", label: "Sumas y restas", fromSet: 0, toSet: 16, minSec: 60, maxSec: 120 },
    { id: "summary", label: "Hojas de repaso", fromSet: 17, toSet: 19, minSec: 120, maxSec: 180 },
  ],
  B: [
    { id: "add2", label: "Suma de 2 cifras", fromSet: 0, toSet: 3, minSec: 60, maxSec: 120 },
    { id: "sub2", label: "Resta de 2 cifras", fromSet: 4, toSet: 7, minSec: 120, maxSec: 240 },
    { id: "add3", label: "Suma de 3 cifras", fromSet: 8, toSet: 11, minSec: 120, maxSec: 240 },
    { id: "sub3", label: "Resta de 3 cifras", fromSet: 12, toSet: 15, minSec: 180, maxSec: 300 },
    { id: "mix", label: "Mezcla de 2 y 3 cifras", fromSet: 16, toSet: 19, minSec: 180, maxSec: 300 },
  ],
  C: [
    { id: "tables", label: "Tablas", fromSet: 0, toSet: 5, minSec: 120, maxSec: 180 },
    { id: "mul2", label: "Multiplicación de 2 cifras", fromSet: 6, toSet: 7, minSec: 120, maxSec: 240 },
    { id: "mul34", label: "Multiplicación de 3 y 4 cifras", fromSet: 8, toSet: 11, minSec: 180, maxSec: 300 },
    { id: "div2", label: "División corta", fromSet: 12, toSet: 14, minSec: 120, maxSec: 180 },
    { id: "div3", label: "División más larga", fromSet: 15, toSet: 17, minSec: 180, maxSec: 240 },
    { id: "mix", label: "Mezcla", fromSet: 18, toSet: 19, minSec: 180, maxSec: 300 },
  ],
  D: [
    { id: "mul22", label: "Multiplicación de 2 por 2 cifras", fromSet: 0, toSet: 3, minSec: 180, maxSec: 300 },
    { id: "mulup", label: "Multiplicación de más cifras", fromSet: 4, toSet: 10, minSec: 240, maxSec: 360 },
    { id: "div", label: "División entre 2 cifras", fromSet: 11, toSet: 15, minSec: 240, maxSec: 420 },
    { id: "frac", label: "Simplificar fracciones", fromSet: 16, toSet: 19, minSec: 120, maxSec: 240 },
  ],
  E: [
    { id: "addsub", label: "Sumar y restar fracciones", fromSet: 0, toSet: 10, minSec: 180, maxSec: 300 },
    { id: "mul", label: "Multiplicar fracciones", fromSet: 11, toSet: 14, minSec: 120, maxSec: 240 },
    { id: "div", label: "Dividir fracciones", fromSet: 15, toSet: 17, minSec: 180, maxSec: 300 },
    { id: "mix", label: "Mezcla de fracciones", fromSet: 18, toSet: 19, minSec: 180, maxSec: 360 },
  ],
};

export const DEFAULT_LEVEL_TEST: Partial<Record<LevelCode, LevelTestRule>> = {
  "4A": { maxSec: 8 * 60, maxErrors: 3, count: 16 },
  "3A": { maxSec: 10 * 60, maxErrors: 3, count: 20 },
  "2A": { maxSec: 10 * 60, maxErrors: 3, count: 20 },
  A: { maxSec: 12 * 60, maxErrors: 4, count: 16 },
  B: { maxSec: 15 * 60, maxErrors: 4, count: 12 },
  C: { maxSec: 15 * 60, maxErrors: 4, count: 16 },
  D: { maxSec: 18 * 60, maxErrors: 4, count: 8 },
  E: { maxSec: 15 * 60, maxErrors: 4, count: 10 },
};

function cloneBands(bands: SctBand[]): SctBand[] {
  return bands.map((band) => ({ ...band }));
}

export function sctBandsFor(level: LevelCode, settings: ChildSettings = DEFAULT_SETTINGS): SctBand[] {
  const custom = settings.sct?.[level];
  const base = DEFAULT_SCT[level];
  if (!base) return [];
  if (!custom || custom.length === 0) return cloneBands(base);
  return base.map((band) => {
    const edited = custom.find((item) => item.id === band.id);
    if (!edited) return { ...band };
    return {
      ...band,
      minSec: edited.minSec,
      maxSec: edited.maxSec,
    };
  });
}

export function resolveSct(
  level: LevelCode,
  setIndex: number,
  settings: ChildSettings = DEFAULT_SETTINGS,
): { minSec: number; maxSec: number } | null {
  const bands = sctBandsFor(level, settings);
  if (bands.length === 0) return null;
  const band = bands.find((item) => setIndex >= item.fromSet && setIndex <= item.toSet) ?? bands[bands.length - 1];
  return { minSec: band.minSec, maxSec: band.maxSec };
}

export function resolveLevelTest(
  level: LevelCode,
  settings: ChildSettings = DEFAULT_SETTINGS,
): LevelTestRule | null {
  const base = DEFAULT_LEVEL_TEST[level];
  const info = LEVELS.find((item) => item.code === level);
  if (!base || !info?.hasLevelTest) return null;
  const custom = settings.levelTest?.[level];
  return {
    count: base.count,
    maxSec: custom?.maxSec ?? base.maxSec,
    maxErrors: custom?.maxErrors ?? base.maxErrors,
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  const clamped = Math.min(max, Math.max(min, number));
  return Math.round(clamped * 10) / 10;
}

export function sanitizeSettings(raw: unknown, previous: ChildSettings = DEFAULT_SETTINGS): ChildSettings {
  const src = raw && typeof raw === "object" ? (raw as Partial<ChildSettings>) : {};
  const next: ChildSettings = {
    sheetsPerDay: clampInt(src.sheetsPerDay, 1, 20, previous.sheetsPerDay),
    errorThreshold: clampNum(src.errorThreshold, 0, 10, previous.errorThreshold),
  };
  const sct: NonNullable<ChildSettings["sct"]> = {};
  if (src.sct && typeof src.sct === "object") {
    for (const level of Object.keys(DEFAULT_SCT) as LevelCode[]) {
      const incoming = src.sct[level];
      if (!incoming) continue;
      const bands = sctBandsFor(level, previous);
      sct[level] = bands.map((band) => {
        const edited = incoming.find((item) => item.id === band.id);
        if (!edited) return band;
        let minSec = clampInt(edited.minSec, 15, 15 * 60, band.minSec);
        let maxSec = clampInt(edited.maxSec, 20, 20 * 60, band.maxSec);
        if (minSec >= maxSec) {
          minSec = band.minSec;
          maxSec = band.maxSec;
        }
        return { ...band, minSec, maxSec };
      });
    }
  }
  if (Object.keys(sct).length > 0) next.sct = sct;

  const levelTest: NonNullable<ChildSettings["levelTest"]> = {};
  if (src.levelTest && typeof src.levelTest === "object") {
    for (const level of Object.keys(DEFAULT_LEVEL_TEST) as LevelCode[]) {
      const incoming = src.levelTest[level];
      const base = resolveLevelTest(level, previous);
      if (!incoming || !base) continue;
      levelTest[level] = {
        maxSec: clampInt(incoming.maxSec, 60, 60 * 60, base.maxSec),
        maxErrors: clampInt(incoming.maxErrors, 0, 30, base.maxErrors),
      };
    }
  }
  if (Object.keys(levelTest).length > 0) next.levelTest = levelTest;
  return next;
}
