import type { LevelCode } from "./types.ts";

export const ALL_LEVELS: LevelCode[] = [
  "6A",
  "5A",
  "4A",
  "3A",
  "2A",
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
];

export const IMPLEMENTED_LEVELS: LevelCode[] = ["6A", "5A", "4A", "3A", "2A", "A", "B", "C", "D", "E"];

export interface LevelInfo {
  code: LevelCode;
  title: string;
  blurb: string;
  implemented: boolean;
  hasSct: boolean;
  hasLevelTest: boolean;
  sets: number;
  sheetsPerSet: number;
  worksheets: number;
}

const FUTURE = new Set<LevelCode>(["F", "G", "H", "I", "J", "K", "L", "M", "N", "O"]);

const COPY: Record<LevelCode, { title: string; blurb: string }> = {
  "6A": { title: "Contar hasta 10", blurb: "Contar y leer números hasta 10 con dibujos." },
  "5A": { title: "Números hasta 100", blurb: "Leer números y tablas hasta 50, y reconocer hasta 100." },
  "4A": { title: "Escribir números", blurb: "Escribir hasta 50, series y lectura hasta 100." },
  "3A": { title: "Series y sumar poco", blurb: "Series hasta 120 y sumas de +1, +2 y +3." },
  "2A": { title: "Sumas hasta 20", blurb: "Sumas de +4 hasta +10, con resultados hasta 20." },
  A: { title: "Sumar y restar", blurb: "Sumas y restas horizontales con números más grandes." },
  B: { title: "En columna", blurb: "Sumas y restas verticales de 2 y 3 cifras." },
  C: { title: "Multiplicar y dividir", blurb: "Tablas, multiplicación por una cifra y divisiones exactas." },
  D: {
    title: "Multiplicar en grande",
    blurb: "Multiplicación de varias cifras, división entre dos cifras y simplificar fracciones.",
  },
  E: {
    title: "Operar fracciones",
    blurb: "Sumar y restar fracciones con distinto denominador, y multiplicarlas y dividirlas.",
  },
  F: { title: "Nivel F", blurb: "Próximamente." },
  G: { title: "Nivel G", blurb: "Próximamente." },
  H: { title: "Nivel H", blurb: "Próximamente." },
  I: { title: "Nivel I", blurb: "Próximamente." },
  J: { title: "Nivel J", blurb: "Próximamente." },
  K: { title: "Nivel K", blurb: "Próximamente." },
  L: { title: "Nivel L", blurb: "Próximamente." },
  M: { title: "Nivel M", blurb: "Próximamente." },
  N: { title: "Nivel N", blurb: "Próximamente." },
  O: { title: "Nivel O", blurb: "Próximamente." },
};

export const LEVELS: LevelInfo[] = ALL_LEVELS.map((code) => {
  const from4A = ALL_LEVELS.indexOf(code) >= ALL_LEVELS.indexOf("4A");
  return {
    code,
    title: COPY[code].title,
    blurb: COPY[code].blurb,
    implemented: !FUTURE.has(code),
    hasSct: from4A,
    hasLevelTest: from4A,
    sets: 20,
    sheetsPerSet: 10,
    worksheets: 200,
  };
});

export function isLevelCode(value: string): value is LevelCode {
  return (ALL_LEVELS as string[]).includes(value);
}

export function isImplemented(value: string): value is LevelCode {
  return (IMPLEMENTED_LEVELS as string[]).includes(value);
}

export function levelInfo(code: LevelCode): LevelInfo {
  const found = LEVELS.find((level) => level.code === code);
  if (!found) throw new Error(`Nivel desconocido: ${code}`);
  return found;
}

export function levelTitle(code: LevelCode): string {
  return levelInfo(code).title;
}

export function nextImplementedLevel(code: LevelCode): LevelCode | null {
  const index = IMPLEMENTED_LEVELS.indexOf(code);
  if (index < 0 || index === IMPLEMENTED_LEVELS.length - 1) return null;
  return IMPLEMENTED_LEVELS[index + 1];
}

export function prevImplementedLevel(code: LevelCode): LevelCode | null {
  const index = IMPLEMENTED_LEVELS.indexOf(code);
  if (index <= 0) return null;
  return IMPLEMENTED_LEVELS[index - 1];
}

export type PaperFormat = "large" | "horizontal" | "vertical" | "column" | "word" | "work";

export interface SheetPlan {
  perSide: number;
  format: PaperFormat;
  diamond: string;
  title: string;
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function roman(sheetIndex: number): string {
  return ROMAN[sheetIndex] ?? String(sheetIndex + 1);
}

/** Word-problem sheets sit inside C, D and E. Tables stay as pure multiplication. */
export function isWordSheet(level: LevelCode, setIndex: number, sheetIndex: number): boolean {
  if (level !== "C" && level !== "D" && level !== "E") return false;
  if (level === "C" && setIndex < 6) return false;
  return sheetIndex % 5 === 3;
}

export function planFor(level: LevelCode, setIndex: number, sheetIndex: number): SheetPlan {
  const part = roman(sheetIndex);
  if (isWordSheet(level, setIndex, sheetIndex)) {
    return {
      perSide: 4,
      format: "word",
      diamond: "Resuelve los siguientes problemas.",
      title: `Problemas ${part}`,
    };
  }
  switch (level) {
    case "6A":
      return { perSide: 7, format: "large", diamond: "Cuenta.", title: `Contar ${part}` };
    case "5A":
      return { perSide: 7, format: "large", diamond: "Lee.", title: `Números ${part}` };
    case "4A":
      return { perSide: 7, format: "large", diamond: "Escribe.", title: `Escribir números ${part}` };
    case "3A":
      if (setIndex <= 3) return { perSide: 7, format: "large", diamond: "Completa.", title: `Series hasta 120 ${part}` };
      if (setIndex <= 7) {
        return { perSide: 7, format: "large", diamond: "Suma.", title: `Sumar 1 (hasta ${20 + sheetIndex * 4} + 1) ${part}` };
      }
      if (setIndex <= 11) {
        return { perSide: 7, format: "large", diamond: "Suma.", title: `Sumar 2 (hasta ${24 + sheetIndex * 4} + 2) ${part}` };
      }
      if (setIndex <= 15) {
        return { perSide: 7, format: "large", diamond: "Suma.", title: `Sumar 3 (hasta ${20 + sheetIndex * 4} + 3) ${part}` };
      }
      return { perSide: 7, format: "large", diamond: "Suma.", title: `Sumar 1, 2 y 3 ${part}` };
    case "2A":
      return { perSide: 10, format: "horizontal", diamond: "Suma.", title: `Sumar hasta 20 ${part}` };
    case "A":
      if (setIndex <= 9) return { perSide: 10, format: "horizontal", diamond: "Suma.", title: `Sumar ${part}` };
      if (setIndex <= 16) return { perSide: 10, format: "horizontal", diamond: "Resta.", title: `Restar ${part}` };
      return { perSide: 10, format: "horizontal", diamond: "Resuelve.", title: `Repaso de sumas y restas ${part}` };
    case "B":
      if (setIndex >= 16) return { perSide: 8, format: "column", diamond: "Resuelve.", title: `Sumas y restas en columna ${part}` };
      if ((setIndex >= 4 && setIndex <= 7) || (setIndex >= 12 && setIndex <= 15)) {
        return { perSide: 8, format: "column", diamond: "Resta.", title: `Restar en columna ${part}` };
      }
      return { perSide: 8, format: "column", diamond: "Suma.", title: `Sumar en columna ${part}` };
    case "C":
      if (setIndex <= 5) {
        const names = ["del 2", "del 3", "del 4", "del 5", "del 6 y del 7", "mezcladas"];
        return { perSide: 12, format: "horizontal", diamond: "Multiplica.", title: `Tabla ${names[setIndex]} ${part}` };
      }
      if (setIndex <= 7) return { perSide: 12, format: "vertical", diamond: "Multiplica.", title: `Multiplicar por una cifra ${part}` };
      if (setIndex <= 9) return { perSide: 12, format: "vertical", diamond: "Multiplica.", title: `Multiplicar tres cifras ${part}` };
      if (setIndex <= 11) return { perSide: 8, format: "vertical", diamond: "Multiplica.", title: `Multiplicar cuatro cifras ${part}` };
      if (setIndex <= 17) return { perSide: 10, format: "horizontal", diamond: "Divide.", title: `Dividir ${part}` };
      return { perSide: 8, format: "horizontal", diamond: "Resuelve.", title: `Multiplicar y dividir ${part}` };
    case "D":
      if (setIndex <= 7) return { perSide: 4, format: "work", diamond: "Multiplica.", title: `Multiplicar ${part}` };
      if (setIndex <= 10) return { perSide: 3, format: "work", diamond: "Multiplica.", title: `Multiplicar ${part}` };
      if (setIndex <= 15) return { perSide: 3, format: "work", diamond: "Divide.", title: `Dividir ${part}` };
      return { perSide: 4, format: "work", diamond: "Simplifica.", title: `Simplificar fracciones ${part}` };
    case "E":
      return { perSide: 4, format: "work", diamond: "Calcula.", title: `Fracciones ${part}` };
    default:
      return { perSide: 8, format: "horizontal", diamond: "Resuelve.", title: part };
  }
}

export function sheetSize(level: LevelCode, setIndex: number, sheetIndex = 0): number {
  return planFor(level, setIndex, sheetIndex).perSide * 2;
}

export function describeSet(level: LevelCode, setIndex: number): string {
  switch (level) {
    case "6A":
      if (setIndex <= 3) return "Contar del 1 al 5";
      if (setIndex <= 7) return "Contar del 1 al 10";
      if (setIndex <= 11) return "Emparejar cantidad y número";
      if (setIndex <= 15) return "Leer números hasta 10";
      return "Contar y leer, mezclado";
    case "5A":
      if (setIndex <= 2) return "Leer números hasta 20";
      if (setIndex <= 4) return "Leer números hasta 50";
      if (setIndex <= 9) return "Tablas y huecos hasta 50";
      if (setIndex <= 14) return "Series y lectura hasta 50";
      return "Números hasta 100";
    case "4A":
      if (setIndex <= 4) return "Escribir números hasta 20";
      if (setIndex <= 9) return "Escribir números hasta 50";
      if (setIndex <= 14) return "Series y tablas";
      return "Escribir y completar hasta 100";
    case "3A":
      if (setIndex <= 3) return "Series hasta 120";
      if (setIndex <= 7) return "Sumar +1";
      if (setIndex <= 11) return "Sumar +2";
      if (setIndex <= 15) return "Sumar +3";
      return "Sumas de +1, +2 y +3";
    case "2A":
      if (setIndex <= 1) return "Sumar +4";
      if (setIndex <= 3) return "Sumar +5";
      if (setIndex <= 5) return "Sumar +6";
      if (setIndex <= 7) return "Sumar +7";
      if (setIndex <= 9) return "Sumar +8";
      if (setIndex <= 11) return "Sumar +9";
      if (setIndex <= 15) return "Sumar +10";
      return "Sumas de +4 hasta +10";
    case "A":
      if (setIndex <= 2) return "Sumar un número de 2 cifras y otro de 1";
      if (setIndex <= 9) return "Sumar números de 2 cifras";
      if (setIndex <= 12) return "Restar un número de 1 cifra";
      if (setIndex <= 16) return "Restar números de 2 cifras";
      return "Repaso de sumas y restas";
    case "B":
      if (setIndex <= 3) return "Suma en columna de 2 cifras";
      if (setIndex <= 7) return "Resta en columna de 2 cifras";
      if (setIndex <= 11) return "Suma en columna de 3 cifras";
      if (setIndex <= 15) return "Resta en columna de 3 cifras";
      return "Mezcla de 2 y 3 cifras";
    case "C":
      if (setIndex === 0) return "Tabla del 2";
      if (setIndex === 1) return "Tabla del 3";
      if (setIndex === 2) return "Tabla del 4";
      if (setIndex === 3) return "Tabla del 5";
      if (setIndex === 4) return "Tablas del 6 y del 7";
      if (setIndex === 5) return "Tablas mezcladas";
      if (setIndex <= 7) return "Multiplicar 2 cifras por 1";
      if (setIndex <= 9) return "Multiplicar 3 cifras por 1";
      if (setIndex <= 11) return "Multiplicar 4 cifras por 1";
      if (setIndex <= 14) return "Dividir entre 1 cifra";
      if (setIndex <= 17) return "Divisiones más largas";
      return "Multiplicación y división";
    case "D":
      if (setIndex <= 3) return "Multiplicar 2 cifras por 2 cifras";
      if (setIndex <= 7) return "Multiplicar 3 cifras por 2 cifras";
      if (setIndex <= 10) return "Multiplicar 3 cifras por 3 cifras";
      if (setIndex <= 12) return "Dividir entre 2 cifras, cociente corto";
      if (setIndex <= 14) return "División larga entre 2 cifras";
      if (setIndex === 15) return "División larga con resto";
      if (setIndex <= 17) return "Simplificar fracciones";
      return "Simplificar fracciones más grandes";
    case "E":
      if (setIndex <= 2) return "Sumar fracciones, un denominador múltiplo";
      if (setIndex <= 5) return "Sumar fracciones con distinto denominador";
      if (setIndex <= 8) return "Restar fracciones con distinto denominador";
      if (setIndex <= 10) return "Sumas y restas de fracciones";
      if (setIndex <= 14) return "Multiplicar fracciones";
      if (setIndex <= 17) return "Dividir fracciones";
      return "Mezcla de fracciones";
    default:
      return "Próximamente";
  }
}
