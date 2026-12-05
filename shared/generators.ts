import { isImplemented, levelInfo, planFor, sheetSize } from "./levels.ts";
import type { Rng } from "./rng.ts";
import { makeRng } from "./rng.ts";
import { resolveLevelTest, resolveSct } from "./settings.ts";
import { numberToSpanish } from "./spanish.ts";
import type {
  AnswerPart,
  ChildSettings,
  DivisionStep,
  DotGroup,
  DotShape,
  FractionTerm,
  GeneratedSheet,
  Interaction,
  LevelCode,
  Operator,
  Problem,
  WorkRow,
} from "./types.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";

const SHAPES: DotShape[] = ["circle", "star", "heart", "flower", "diamond"];

function ramp(sheetIndex: number, lo: number, hi: number): number {
  const t = Math.min(9, Math.max(0, sheetIndex)) / 9;
  return Math.round(lo + (hi - lo) * t);
}

function choicesAround(rng: Rng, answer: number, min: number, max: number, count: number): number[] {
  const lo = Math.min(min, max, answer);
  const hi = Math.max(min, max, answer);
  const span: number[] = [];
  for (let value = lo; value <= hi; value += 1) span.push(value);
  if (!span.includes(answer)) span.push(answer);
  if (span.length <= count) return rng.shuffle(span);
  const set = new Set<number>([answer]);
  const nearby = span
    .filter((value) => value !== answer)
    .sort((a, b) => Math.abs(a - answer) - Math.abs(b - answer) || a - b);
  const pool = rng.shuffle(nearby.slice(0, Math.max(count + 2, Math.ceil(nearby.length * 0.7))));
  for (const value of pool) {
    if (set.size >= count) break;
    set.add(value);
  }
  for (const value of rng.shuffle(nearby)) {
    if (set.size >= count) break;
    set.add(value);
  }
  return rng.shuffle([...set]);
}

function makeDots(rng: Rng, count: number, shape?: DotShape): DotGroup {
  const spots: DotGroup["spots"] = [];
  const minDist = count > 8 ? 12 : 16;
  let guard = 0;
  while (spots.length < count && guard < 400) {
    guard += 1;
    const x = rng.int(10, 90);
    const y = rng.int(12, 86);
    if (spots.every((spot) => (spot.x - x) ** 2 + (spot.y - y) ** 2 >= minDist * minDist)) {
      spots.push({ x, y, color: rng.int(0, 5) });
    }
  }
  while (spots.length < count) {
    spots.push({ x: rng.int(10, 90), y: rng.int(12, 86), color: rng.int(0, 5) });
  }
  return { count, shape: shape ?? rng.pick(SHAPES), spots };
}

function makeCountProblem(rng: Rng, count: number, maxN: number): Problem {
  return {
    id: "",
    kind: "count",
    interaction: "choice",
    prompt: "¿Cuántos hay?",
    speech: "¿Cuántos hay?",
    answer: count,
    dots: makeDots(rng, count),
    choices: choicesAround(rng, count, 1, maxN, 4),
  };
}

function makeGroupsProblem(rng: Rng, answer: number, maxN: number): Problem {
  const counts = new Set<number>([answer]);
  let guard = 0;
  while (counts.size < 3 && guard < 40) {
    guard += 1;
    const value = rng.int(1, maxN);
    if (value !== answer) counts.add(value);
  }
  if (counts.size < 3) throw new Error("No hay suficientes cantidades");
  const shapes = rng.shuffle(SHAPES).slice(0, 3);
  const groups = [...counts].map((count, index) => makeDots(rng, count, shapes[index]));
  const word = numberToSpanish(answer);
  return {
    id: "",
    kind: "groups",
    interaction: "choice",
    prompt: `¿Dónde hay ${word}?`,
    speech: `¿Dónde hay ${word}?`,
    answer,
    groups: rng.shuffle(groups),
  };
}

function makeTapProblem(rng: Rng, value: number, min: number, max: number): Problem {
  const word = numberToSpanish(value);
  return {
    id: "",
    kind: "tap-numeral",
    interaction: "choice",
    prompt: `Toca el ${word}`,
    speech: `Toca el ${word}`,
    answer: value,
    choices: choicesAround(rng, value, min, max, 4),
  };
}

function makeCompare(rng: Rng, min: number, max: number): Problem {
  const left = rng.int(min, max);
  let right = rng.int(min, max);
  let guard = 0;
  while (right === left && guard < 10) {
    right = rng.int(min, max);
    guard += 1;
  }
  if (right === left) right = left > min ? left - 1 : left + 1;
  const answer = Math.max(left, right);
  return {
    id: "",
    kind: "compare",
    interaction: "choice",
    prompt: "Toca el mayor",
    speech: "Toca el número mayor",
    answer,
    choices: rng.shuffle([left, right]),
  };
}

function makeMissing(
  rng: Rng,
  start: number,
  step: number,
  length: number,
  interaction: Interaction,
  minChoice: number,
  maxChoice: number,
  boxDigits: number,
): Problem {
  const sequence: (number | null)[] = [];
  for (let i = 0; i < length; i += 1) sequence.push(start + i * step);
  const index = rng.int(0, length - 1);
  const answer = sequence[index] as number;
  sequence[index] = null;
  const problem: Problem = {
    id: "",
    kind: "missing",
    interaction,
    prompt: "¿Qué número falta?",
    speech: "¿Qué número falta?",
    answer,
    sequence,
    boxDigits,
  };
  if (interaction === "choice") {
    problem.choices = choicesAround(rng, answer, Math.min(minChoice, answer), Math.max(maxChoice, answer), 4);
  }
  return problem;
}

function makeGrid(
  rng: Rng,
  origin: number,
  cols: number,
  rows: number,
  step: number,
  interaction: Interaction,
  boxDigits: number,
): Problem {
  const grid: (number | null)[][] = [];
  let value = origin;
  for (let row = 0; row < rows; row += 1) {
    const line: (number | null)[] = [];
    for (let col = 0; col < cols; col += 1) {
      line.push(value);
      value += step;
    }
    grid.push(line);
  }
  const row = rng.int(0, rows - 1);
  const col = rng.int(0, cols - 1);
  const answer = grid[row][col] as number;
  grid[row][col] = null;
  const flat = grid.flat().filter((item): item is number => item != null);
  const problem: Problem = {
    id: "",
    kind: "grid",
    interaction,
    prompt: "¿Qué número falta?",
    speech: "¿Qué número falta en la tabla?",
    answer,
    grid,
    boxDigits,
  };
  if (interaction === "choice") {
    const min = Math.min(answer, ...flat);
    const max = Math.max(answer, ...flat);
    problem.choices = choicesAround(rng, answer, min, max, 4);
  }
  return problem;
}

function makeWriteNumber(n: number, boxDigits: number): Problem {
  const word = numberToSpanish(n);
  return {
    id: "",
    kind: "write-number",
    interaction: "write",
    prompt: "Escribe",
    speech: `Escribe ${word}`,
    showWord: word,
    answer: n,
    boxDigits,
  };
}

export function hasColumnCarry(a: number, b: number): boolean {
  let carry = 0;
  let left = Math.abs(a);
  let right = Math.abs(b);
  while (left > 0 || right > 0 || carry > 0) {
    const sum = (left % 10) + (right % 10) + carry;
    if (sum >= 10) return true;
    carry = 0;
    left = Math.floor(left / 10);
    right = Math.floor(right / 10);
  }
  return false;
}

export function hasColumnBorrow(a: number, b: number): boolean {
  let borrow = 0;
  let left = Math.abs(a);
  let right = Math.abs(b);
  while (left > 0 || right > 0) {
    const digit = (left % 10) - borrow;
    if (digit < right % 10) return true;
    borrow = 0;
    left = Math.floor(left / 10);
    right = Math.floor(right / 10);
  }
  return false;
}

function addNoCarry(rng: Rng, digits: number): { a: number; b: number } {
  let a = 0;
  let b = 0;
  let place = 1;
  for (let i = 0; i < digits; i += 1) {
    const leading = i === digits - 1;
    const da = rng.int(leading ? 1 : 0, 8);
    const dbLo = leading ? 1 : 0;
    const db = rng.int(dbLo, Math.max(dbLo, 9 - da));
    a += da * place;
    b += db * place;
    place *= 10;
  }
  return { a, b };
}

function addWithCarry(rng: Rng, digits: number): { a: number; b: number } {
  const carryCol = rng.int(0, digits - 1);
  let a = 0;
  let b = 0;
  let place = 1;
  for (let i = 0; i < digits; i += 1) {
    const leading = i === digits - 1;
    let da: number;
    let db: number;
    if (i === carryCol) {
      da = rng.int(leading ? 5 : 1, 9);
      const dbLo = Math.max(leading ? 1 : 0, 10 - da);
      db = rng.int(dbLo, 9);
    } else {
      da = rng.int(leading ? 1 : 0, 8);
      const dbLo = leading ? 1 : 0;
      db = rng.int(dbLo, Math.max(dbLo, 9 - da));
    }
    a += da * place;
    b += db * place;
    place *= 10;
  }
  return { a, b };
}

function addDigits(rng: Rng, digits: number, mode: "no" | "yes"): { a: number; b: number } {
  return mode === "no" ? addNoCarry(rng, digits) : addWithCarry(rng, digits);
}

function subNoBorrow(rng: Rng, digits: number): { a: number; b: number } {
  let a = 0;
  let b = 0;
  let place = 1;
  for (let i = 0; i < digits; i += 1) {
    const leading = i === digits - 1;
    const da = rng.int(leading ? 1 : 0, 9);
    const db = rng.int(leading ? 1 : 0, da);
    a += da * place;
    b += db * place;
    place *= 10;
  }
  return { a, b };
}

function subWithBorrow(rng: Rng, digits: number): { a: number; b: number } {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits - 1;
  for (let k = 0; k < 50; k += 1) {
    const a = rng.int(min + 5, max);
    const b = rng.int(min, a - 1);
    if (hasColumnBorrow(a, b)) return { a, b };
  }
  return { a: min * 5, b: min + 1 };
}

function addOneDigit(rng: Rng, carry: boolean): { a: number; b: number } {
  const tens = rng.int(1, 9);
  if (!carry) {
    const ones = rng.int(0, 8);
    return { a: tens * 10 + ones, b: rng.int(1, 9 - ones) };
  }
  const ones = rng.int(2, 9);
  return { a: tens * 10 + ones, b: rng.int(10 - ones, 9) };
}

function subOneDigit(rng: Rng, borrow: boolean): { a: number; b: number } {
  const tens = rng.int(1, 9);
  if (!borrow) {
    const ones = rng.int(1, 9);
    return { a: tens * 10 + ones, b: rng.int(1, ones) };
  }
  const ones = rng.int(0, 8);
  return { a: tens * 10 + ones, b: rng.int(ones + 1, 9) };
}

function makeOp(
  a: number,
  b: number,
  operator: Operator,
  layout: "horizontal" | "vertical",
  boxDigits: number,
): Problem {
  const answer =
    operator === "+" ? a + b : operator === "-" ? a - b : operator === "*" ? a * b : Math.round(a / b);
  const word = operator === "+" ? "más" : operator === "-" ? "menos" : operator === "*" ? "por" : "dividido entre";
  return {
    id: "",
    kind: "operation",
    interaction: "write",
    prompt: "Resuelve",
    speech: `${numberToSpanish(a)} ${word} ${numberToSpanish(b)}`,
    answer,
    boxDigits,
    layout,
    operator,
    a,
    b,
  };
}

function applyOperator(operator: Operator, a: number, b: number): number {
  if (operator === "+") return a + b;
  if (operator === "-") return a - b;
  if (operator === "*") return a * b;
  return a / b;
}

function assertValid(problem: Problem): void {
  if (!Number.isInteger(problem.answer)) throw new Error("La respuesta no es un entero");
  if (problem.answer < 0) throw new Error("Respuesta negativa");
  if (!problem.prompt || !problem.speech) throw new Error("Falta el enunciado");
  if (/kumon/i.test(`${problem.prompt} ${problem.speech} ${problem.showWord ?? ""} ${problem.unit ?? ""}`)) {
    throw new Error("Texto no permitido");
  }
  if (problem.kind === "word" && (!problem.unit || problem.answer <= 0)) throw new Error("El problema no cuadra");
  if (problem.interaction === "write" && !problem.parts?.length) {
    const width = problem.boxDigits ?? 1;
    if (String(problem.answer).length > width) throw new Error("La respuesta no cabe en la casilla");
  }
  if (problem.parts) {
    const keys = new Set<string>();
    for (const part of problem.parts) {
      if (keys.has(part.key)) throw new Error("Casilla repetida");
      keys.add(part.key);
      if (!Number.isInteger(part.answer) || part.answer < 0) throw new Error("Casilla inválida");
      if (String(part.answer).length > part.boxDigits) throw new Error("La respuesta no cabe en la casilla");
    }
  }
  if (problem.kind === "count") {
    if (!problem.dots || problem.dots.count !== problem.answer || problem.dots.spots.length !== problem.answer) {
      throw new Error("Los dibujos no coinciden");
    }
  }
  if (problem.kind === "groups") {
    const counts = problem.groups?.map((group) => group.count) ?? [];
    if (new Set(counts).size !== counts.length || !counts.includes(problem.answer)) {
      throw new Error("Los grupos no son válidos");
    }
    for (const group of problem.groups ?? []) {
      if (group.spots.length !== group.count) throw new Error("Grupo incompleto");
    }
  }
  if (problem.interaction === "choice" && problem.kind !== "groups") {
    if (!problem.choices || new Set(problem.choices).size !== problem.choices.length || !problem.choices.includes(problem.answer)) {
      throw new Error("Las opciones no incluyen la respuesta");
    }
  }
  if (problem.kind === "operation") {
    if (problem.a == null || problem.b == null || !problem.operator) throw new Error("Operación incompleta");
    if (problem.operator === "/") {
      const remainder = problem.parts?.find((part) => part.key === "r")?.answer ?? 0;
      if (problem.b === 0 || problem.a !== problem.b * problem.answer + remainder) throw new Error("La división no cuadra");
    } else if (applyOperator(problem.operator, problem.a, problem.b) !== problem.answer) {
      throw new Error("La operación no cuadra");
    }
    if (problem.layout === "long-multiply" && problem.parts) {
      const digits = String(problem.b).split("").map(Number).reverse();
      digits.forEach((digit, index) => {
        const part = problem.parts?.find((item) => item.key === `p${index}`);
        if (!part || part.answer !== problem.a! * digit) throw new Error("El producto parcial no cuadra");
      });
      const total = problem.parts.find((part) => part.key === "t");
      if (!total || total.answer !== problem.a * problem.b) throw new Error("El producto no cuadra");
    }
  }
  if (problem.kind === "fraction" && problem.fraction) {
    const num = problem.parts?.find((part) => part.key === "num")?.answer;
    const den = problem.parts?.find((part) => part.key === "den")?.answer;
    const expected = expectedFraction(problem.fraction.left, problem.fraction.right, problem.fraction.operator);
    if (num == null || den == null || den <= 0 || gcd(num, den) !== 1) throw new Error("La fracción no está simplificada");
    if (expected.num !== num || expected.den !== den) throw new Error("La fracción no cuadra");
  }
  if (problem.longDivision && problem.parts) {
    const again = divideSteps(problem.longDivision.dividend, problem.longDivision.divisor);
    if (again.quotient !== problem.answer) throw new Error("El cociente no cuadra");
    const remainder = problem.parts.find((part) => part.key === "r")?.answer;
    if (remainder !== again.remainder) throw new Error("El resto no cuadra");
    again.steps.forEach((step, index) => {
      const part = problem.parts?.find((item) => item.key === `m${index}`);
      if (!part || part.answer !== step.product) throw new Error("El producto de la división no cuadra");
    });
  }
  if (problem.kind === "missing" && problem.sequence) {
    const index = problem.sequence.findIndex((value) => value == null);
    const filled = problem.sequence.map((value, item) => (item === index ? problem.answer : value)) as number[];
    const step = filled[1] - filled[0];
    for (let i = 1; i < filled.length; i += 1) {
      if (filled[i] - filled[i - 1] !== step) throw new Error("La serie no cuadra");
    }
  }
  if (problem.kind === "grid" && problem.grid) {
    const flat = problem.grid.flat().map((value) => (value == null ? problem.answer : value));
    const step = flat[1] - flat[0];
    for (let i = 1; i < flat.length; i += 1) {
      if (flat[i] - flat[i - 1] !== step) throw new Error("La tabla no cuadra");
    }
  }
  if (problem.kind === "write-number" && problem.showWord !== numberToSpanish(problem.answer)) {
    throw new Error("El número escrito no coincide");
  }
  if (problem.kind === "compare" && problem.choices) {
    if (problem.answer !== Math.max(...problem.choices)) throw new Error("La comparación no cuadra");
  }
}

function gen6A(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  for (let i = 0; i < sheetSize("6A", setIndex, sheetIndex); i += 1) {
    if (setIndex <= 3) problems.push(makeCountProblem(rng, rng.int(1, ramp(sheetIndex, 3, 5)), 5));
    else if (setIndex <= 7) problems.push(makeCountProblem(rng, rng.int(1, ramp(sheetIndex, 6, 10)), 10));
    else if (setIndex <= 11) problems.push(makeGroupsProblem(rng, rng.int(1, 10), 10));
    else if (setIndex <= 15) problems.push(makeTapProblem(rng, rng.int(0, 10), 0, 10));
    else if (i % 2 === 0) problems.push(makeCountProblem(rng, rng.int(1, 10), 10));
    else problems.push(makeTapProblem(rng, rng.int(0, 10), 0, 10));
  }
  return problems;
}

function gen5A(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  for (let i = 0; i < sheetSize("5A", setIndex, sheetIndex); i += 1) {
    if (setIndex <= 2) problems.push(makeTapProblem(rng, rng.int(0, ramp(sheetIndex, 12, 20)), 0, 25));
    else if (setIndex <= 4) problems.push(makeTapProblem(rng, rng.int(10, ramp(sheetIndex, 30, 50)), 0, 60));
    else if (setIndex <= 9) {
      if (i % 2 === 0) problems.push(makeMissing(rng, rng.int(1, 40), 1, 5, "choice", 0, 55, 2));
      else problems.push(makeGrid(rng, rng.int(1, 30), 5, 2, 1, "choice", 2));
    } else if (setIndex <= 14) {
      if (i % 2 === 0) problems.push(makeTapProblem(rng, rng.int(10, 50), 0, 70));
      else problems.push(makeMissing(rng, rng.int(1, 80), rng.chance(0.75) ? 1 : 2, 5, "choice", 0, 100, 3));
    } else if (i % 3 === 0) problems.push(makeTapProblem(rng, rng.int(20, 100), 0, 100));
    else if (i % 3 === 1) problems.push(makeCompare(rng, 0, 100));
    else problems.push(makeMissing(rng, rng.int(1, 90), rng.chance(0.5) ? 1 : 10, 5, "choice", 0, 140, 3));
  }
  return problems;
}

function gen4A(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  for (let i = 0; i < sheetSize("4A", setIndex, sheetIndex); i += 1) {
    if (setIndex <= 4) problems.push(makeWriteNumber(rng.int(0, ramp(sheetIndex, 10, 20)), 2));
    else if (setIndex <= 9) problems.push(makeWriteNumber(rng.int(10, ramp(sheetIndex, 30, 50)), 2));
    else if (setIndex <= 14) {
      if (i % 2 === 0) {
        const step = sheetIndex > 5 && rng.chance(0.35) ? 2 : 1;
        problems.push(makeMissing(rng, rng.int(0, 40), step, 5, "write", 0, 80, 2));
      } else problems.push(makeGrid(rng, rng.int(1, 24), 4, 2, 1, "write", 2));
    } else if (i % 2 === 0) problems.push(makeWriteNumber(rng.int(20, 100), 3));
    else problems.push(makeMissing(rng, rng.int(40, 96), rng.chance(0.25) ? 2 : 1, 4, "write", 0, 120, 3));
  }
  return problems;
}

function gen3A(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  if (setIndex <= 3) {
    for (let i = 0; i < sheetSize("3A", setIndex, sheetIndex); i += 1) {
      const step = setIndex === 3 && i % 3 === 0 ? (rng.chance(0.5) ? 2 : 5) : 1;
      const startMax = Math.max(0, 120 - step * 4);
      problems.push(makeMissing(rng, rng.int(0, startMax), step, 5, "write", 0, 140, 3));
    }
    return problems;
  }
  const fixed = setIndex <= 7 ? 1 : setIndex <= 11 ? 2 : setIndex <= 15 ? 3 : 0;
  for (let i = 0; i < sheetSize("3A", setIndex, sheetIndex); i += 1) {
    const addend = fixed === 0 ? rng.int(1, 3) : fixed;
    const maxA = ramp(sheetIndex, 8, addend === 1 ? 36 : addend === 2 ? 48 : 60);
    problems.push(makeOp(rng.int(0, maxA), addend, "+", "horizontal", 2));
  }
  return problems;
}

const ADDENDS_2A = [4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 10, 10];

function gen2A(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  for (let i = 0; i < sheetSize("2A", setIndex, sheetIndex); i += 1) {
    const addend = setIndex >= 16 ? rng.int(4, 10) : ADDENDS_2A[setIndex];
    const maxA = Math.min(20 - addend, ramp(sheetIndex, Math.min(8, 20 - addend), 20 - addend));
    problems.push(makeOp(rng.int(0, Math.max(0, maxA)), addend, "+", "horizontal", 2));
  }
  return problems;
}

function genA(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  for (let i = 0; i < sheetSize("A", setIndex, sheetIndex); i += 1) {
    if (setIndex <= 2) {
      const carry = rng.chance(sheetIndex >= 5 ? 0.75 : 0.35);
      const { a, b } = addOneDigit(rng, carry);
      problems.push(makeOp(a, b, "+", "horizontal", 3));
    } else if (setIndex <= 9) {
      const { a, b } = addDigits(rng, 2, setIndex <= 5 ? "no" : "yes");
      problems.push(makeOp(a, b, "+", "horizontal", 3));
    } else if (setIndex <= 12) {
      const borrow = setIndex === 12 || sheetIndex >= 5;
      const { a, b } = subOneDigit(rng, borrow);
      problems.push(makeOp(a, b, "-", "horizontal", 2));
    } else if (setIndex <= 16) {
      const { a, b } = setIndex >= 15 ? subWithBorrow(rng, 2) : subNoBorrow(rng, 2);
      problems.push(makeOp(a, b, "-", "horizontal", 2));
    } else if (i % 2 === 0) {
      const { a, b } = addDigits(rng, 2, "yes");
      problems.push(makeOp(a, b, "+", "horizontal", 3));
    } else {
      const { a, b } = subWithBorrow(rng, 2);
      problems.push(makeOp(a, b, "-", "horizontal", 3));
    }
  }
  return problems;
}

function genB(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  for (let i = 0; i < sheetSize("B", setIndex, sheetIndex); i += 1) {
    if (setIndex <= 3) {
      const { a, b } = addDigits(rng, 2, setIndex <= 1 ? "no" : "yes");
      problems.push(makeOp(a, b, "+", "vertical", 3));
    } else if (setIndex <= 7) {
      const { a, b } = setIndex <= 5 ? subNoBorrow(rng, 2) : subWithBorrow(rng, 2);
      problems.push(makeOp(a, b, "-", "vertical", 2));
    } else if (setIndex <= 11) {
      const { a, b } = addDigits(rng, 3, setIndex <= 9 ? "no" : "yes");
      problems.push(makeOp(a, b, "+", "vertical", 4));
    } else if (setIndex <= 15) {
      const { a, b } = setIndex <= 13 ? subNoBorrow(rng, 3) : subWithBorrow(rng, 3);
      problems.push(makeOp(a, b, "-", "vertical", 3));
    } else if (i % 4 === 0) {
      const { a, b } = addDigits(rng, 2, "yes");
      problems.push(makeOp(a, b, "+", "vertical", 3));
    } else if (i % 4 === 1) {
      const { a, b } = subWithBorrow(rng, 2);
      problems.push(makeOp(a, b, "-", "vertical", 2));
    } else if (i % 4 === 2) {
      const { a, b } = addDigits(rng, 3, "yes");
      problems.push(makeOp(a, b, "+", "vertical", 4));
    } else {
      const { a, b } = subWithBorrow(rng, 3);
      problems.push(makeOp(a, b, "-", "vertical", 3));
    }
  }
  return problems;
}

function exactQuotient(rng: Rng, dividendDigits: number): { a: number; b: number } {
  const divisor = rng.int(2, 9);
  const low = dividendDigits === 2 ? 10 : 100;
  const high = dividendDigits === 2 ? 99 : 999;
  let quotient = rng.int(Math.ceil(low / divisor), Math.floor(high / divisor));
  let dividend = quotient * divisor;
  let guard = 0;
  while (String(dividend).length !== dividendDigits && guard < 12) {
    quotient = rng.int(Math.ceil(low / divisor), Math.floor(high / divisor));
    dividend = quotient * divisor;
    guard += 1;
  }
  return { a: dividend, b: divisor };
}

function genC(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  const count = sheetSize("C", setIndex, sheetIndex);
  if (setIndex <= 5) {
    const tables = [[2], [3], [4], [5], [6, 7], [2, 3, 4, 5, 6, 7, 8, 9]][setIndex];
    const used = new Set<string>();
    for (let i = 0; i < count; i += 1) {
      let left = rng.pick(tables);
      let right = rng.int(0, 10);
      let guard = 0;
      while (used.has(`${left}x${right}`) && guard < 20) {
        left = rng.pick(tables);
        right = rng.int(0, 10);
        guard += 1;
      }
      used.add(`${left}x${right}`);
      problems.push(makeOp(left, right, "*", "horizontal", 3));
    }
    return problems;
  }
  if (setIndex <= 11) {
    const digits = setIndex <= 7 ? 2 : setIndex <= 9 ? 3 : 4;
    const perSide = count / 2;
    const column = Math.max(1, perSide / 2);
    for (let i = 0; i < count; i += 1) {
      const pos = i % perSide;
      const tail = pos % column === column - 1;
      const a = rng.int(10 ** (digits - 1), 10 ** digits - 1);
      const b = rng.int(2, 9);
      problems.push(makeOp(a, b, "*", tail ? "horizontal" : "vertical", String(a * b).length));
    }
    return problems;
  }
  if (setIndex <= 17) {
    const digits = setIndex <= 14 ? 2 : 3;
    for (let i = 0; i < count; i += 1) {
      const { a, b } = exactQuotient(rng, digits);
      problems.push(makeOp(a, b, "/", "horizontal", String(Math.round(a / b)).length));
    }
    return problems;
  }
  for (let i = 0; i < count; i += 1) {
    if (i % 2 === 0) {
      const a = rng.int(12, 99);
      const b = rng.int(2, 9);
      problems.push(makeOp(a, b, "*", "vertical", String(a * b).length));
    } else {
      const { a, b } = exactQuotient(rng, 2);
      problems.push(makeOp(a, b, "/", "horizontal", String(Math.round(a / b)).length));
    }
  }
  return problems;
}

function wordProduct(rng: Rng): Problem {
  const each = rng.int(12, 90);
  const times = rng.int(2, 9);
  const answer = each * times;
  const scene = rng.pick([
    {
      prompt: `Hay ${times} cajas. En cada caja hay ${each} lápices. ¿Cuántos lápices hay en total?`,
      unit: "lápices",
      speech: `Hay ${times} cajas de ${each} lápices. ¿Cuántos lápices hay?`,
    },
    {
      prompt: `Un autobús recorre ${each} km cada hora. ¿Cuántos kilómetros recorre en ${times} horas?`,
      unit: "km",
      speech: `${each} kilómetros cada hora, durante ${times} horas. ¿Cuántos kilómetros son?`,
    },
    {
      prompt: `Cada estante tiene ${each} libros. Si hay ${times} estantes, ¿cuántos libros hay?`,
      unit: "libros",
      speech: `${times} estantes de ${each} libros. ¿Cuántos libros hay?`,
    },
    {
      prompt: `Una cuerda mide ${each} cm. Si ponemos ${times} cuerdas seguidas, ¿cuánto miden?`,
      unit: "cm",
      speech: `${times} cuerdas de ${each} centímetros. ¿Cuánto miden juntas?`,
    },
    {
      prompt: `En cada bolsa hay ${each} canicas. ¿Cuántas canicas hay en ${times} bolsas?`,
      unit: "canicas",
      speech: `${times} bolsas de ${each} canicas. ¿Cuántas canicas hay?`,
    },
    {
      prompt: `Cada bandeja trae ${each} galletas. Si hay ${times} bandejas, ¿cuántas galletas hay?`,
      unit: "galletas",
      speech: `${times} bandejas de ${each} galletas. ¿Cuántas galletas hay?`,
    },
  ]);
  return {
    id: "",
    kind: "word",
    interaction: "write",
    prompt: scene.prompt,
    speech: scene.speech,
    answer,
    boxDigits: String(answer).length,
    unit: scene.unit,
  };
}

function wordDivision(rng: Rng): Problem {
  const groups = rng.int(2, 9);
  const each = rng.int(4, 12);
  const total = groups * each;
  const scene = rng.pick([
    {
      prompt: `Hay ${total} caramelos para ${groups} niños. Si todos reciben los mismos, ¿cuántos le tocan a cada uno?`,
      unit: "caramelos",
      speech: `${total} caramelos entre ${groups}. ¿Cuántos tocan a cada uno?`,
    },
    {
      prompt: `Un cuaderno de ${total} pegatinas se reparte entre ${groups} amigos. ¿Cuántas pegatinas recibe cada amigo?`,
      unit: "pegatinas",
      speech: `${total} pegatinas entre ${groups}. ¿Cuántas recibe cada uno?`,
    },
    {
      prompt: `${total} páginas se encuadernan en ${groups} cuadernos iguales. ¿Cuántas páginas tiene cada cuaderno?`,
      unit: "páginas",
      speech: `${total} páginas en ${groups} cuadernos. ¿Cuántas páginas tiene cada uno?`,
    },
    {
      prompt: `Hay ${total} sillas en ${groups} filas iguales. ¿Cuántas sillas hay en cada fila?`,
      unit: "sillas",
      speech: `${total} sillas en ${groups} filas. ¿Cuántas hay en cada fila?`,
    },
  ]);
  return {
    id: "",
    kind: "word",
    interaction: "write",
    prompt: scene.prompt,
    speech: scene.speech,
    answer: each,
    boxDigits: String(each).length,
    unit: scene.unit,
  };
}

function genWords(rng: Rng, count: number, level: LevelCode, setIndex: number): Problem[] {
  const division = (level === "C" && setIndex >= 12 && setIndex <= 17) || (level === "D" && setIndex >= 11 && setIndex <= 15);
  const problems: Problem[] = [];
  const used = new Set<string>();
  let guard = 0;
  while (problems.length < count && guard < 100) {
    guard += 1;
    const problem = division ? wordDivision(rng) : wordProduct(rng);
    if (used.has(problem.prompt)) continue;
    used.add(problem.prompt);
    problems.push(problem);
  }
  if (problems.length < count) throw new Error("No hay suficientes problemas");
  return problems;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x || 1;
}

function reduceFraction(num: number, den: number): FractionTerm {
  const divisor = gcd(num, den);
  return { num: num / divisor, den: den / divisor };
}

function expectedFraction(left: FractionTerm, right?: FractionTerm, operator?: Operator): FractionTerm {
  if (!right || !operator) return reduceFraction(left.num, left.den);
  if (operator === "+") return reduceFraction(left.num * right.den + right.num * left.den, left.den * right.den);
  if (operator === "-") return reduceFraction(left.num * right.den - right.num * left.den, left.den * right.den);
  if (operator === "*") return reduceFraction(left.num * right.num, left.den * right.den);
  return reduceFraction(left.num * right.den, left.den * right.num);
}

function fractionSpeech(left: FractionTerm, right?: FractionTerm, operator?: Operator): string {
  const one = `${numberToSpanish(left.num)} partido por ${numberToSpanish(left.den)}`;
  if (!right || !operator) return `Simplifica ${one}`;
  const word = operator === "+" ? "más" : operator === "-" ? "menos" : operator === "*" ? "por" : "dividido entre";
  return `${one} ${word} ${numberToSpanish(right.num)} partido por ${numberToSpanish(right.den)}`;
}

function makeFraction(left: FractionTerm, right: FractionTerm | undefined, operator: Operator | undefined, box: number): Problem {
  const result = expectedFraction(left, right, operator);
  const width = Math.max(box, String(result.num).length, String(result.den).length);
  return {
    id: "",
    kind: "fraction",
    interaction: "write",
    prompt: operator ? "Calcula" : "Simplifica",
    speech: fractionSpeech(left, right, operator),
    answer: result.num,
    fraction: { left, right, operator },
    parts: [
      { key: "num", answer: result.num, boxDigits: width, label: "numerador" },
      { key: "den", answer: result.den, boxDigits: width, label: "denominador" },
    ],
  };
}

function reducible(rng: Rng, maxDen: number, improper: boolean): FractionTerm {
  for (let guard = 0; guard < 40; guard += 1) {
    const baseNum = rng.int(1, improper ? 12 : 8);
    const baseDen = improper && rng.chance(0.4) ? rng.int(2, baseNum) : rng.int(baseNum + 1, 12);
    const factor = rng.int(2, 4);
    const num = baseNum * factor;
    const den = Math.max(baseDen, 2) * factor;
    if (den <= maxDen && den > 1 && gcd(num, den) > 1) return { num, den };
  }
  return { num: 6, den: 8 };
}

function friendlyPair(rng: Rng): [FractionTerm, FractionTerm] {
  const den = rng.pick([2, 3, 4, 5, 6]);
  const multiple = rng.pick([2, 3]);
  const left = { num: rng.int(1, den - 1), den };
  const rightDen = den * multiple;
  const right = { num: rng.int(1, rightDen - 1), den: rightDen };
  return [left, right];
}

function generalPair(rng: Rng, subtract: boolean): [FractionTerm, FractionTerm] {
  for (let guard = 0; guard < 40; guard += 1) {
    const left = { num: rng.int(1, 8), den: rng.int(2, 9) };
    let rightDen = rng.int(2, 9);
    if (rightDen === left.den) rightDen = rightDen === 9 ? 8 : rightDen + 1;
    const right = { num: rng.int(1, 8), den: rightDen };
    const result = expectedFraction(left, right, subtract ? "-" : "+");
    if (result.num > 0 && result.den > 0 && result.den <= 81) return [left, right];
  }
  return [
    { num: 1, den: 2 },
    { num: 1, den: 3 },
  ];
}

function multiplyPair(rng: Rng): [FractionTerm, FractionTerm] {
  return [
    { num: rng.int(1, 8), den: rng.int(2, 9) },
    { num: rng.int(1, 8), den: rng.int(2, 9) },
  ];
}

function makeLongMultiply(a: number, b: number): Problem {
  const digits = String(b).split("").map(Number).reverse();
  const partialWidth = String(a).length + 1;
  const totalWidth = String(a).length + String(b).length;
  const parts: AnswerPart[] = [];
  const rows: WorkRow[] = [
    { kind: "text", text: String(a) },
    { kind: "text", text: String(b), op: "×" },
    { kind: "line" },
  ];
  digits.forEach((digit, index) => {
    const key = `p${index}`;
    parts.push({ key, answer: a * digit, boxDigits: partialWidth });
    rows.push({ kind: "slot", slot: key, indent: index });
  });
  rows.push({ kind: "line" });
  parts.push({ key: "t", answer: a * b, boxDigits: totalWidth });
  rows.push({ kind: "slot", slot: "t" });
  return {
    id: "",
    kind: "operation",
    interaction: "write",
    prompt: "Multiplica",
    speech: `${numberToSpanish(a)} por ${numberToSpanish(b)}`,
    answer: a * b,
    boxDigits: totalWidth,
    layout: "long-multiply",
    operator: "*",
    a,
    b,
    parts,
    rows,
  };
}

function divideSteps(dividend: number, divisor: number): {
  quotient: number;
  remainder: number;
  steps: { product: number; shown: number | null }[];
} {
  const digits = String(dividend).split("").map(Number);
  let current = 0;
  let started = false;
  const quotientDigits: number[] = [];
  const steps: { product: number; shown: number | null }[] = [];
  for (let index = 0; index < digits.length; index += 1) {
    current = current * 10 + digits[index];
    if (!started && current < divisor) {
      if (quotientDigits.length > 0) quotientDigits.push(0);
      continue;
    }
    started = true;
    const digit = Math.floor(current / divisor);
    const product = digit * divisor;
    const remainder = current - product;
    quotientDigits.push(digit);
    const hasMore = index < digits.length - 1;
    steps.push({ product, shown: hasMore ? remainder * 10 + digits[index + 1] : null });
    current = remainder;
  }
  return {
    quotient: Number(quotientDigits.join("") || "0"),
    remainder: dividend % divisor,
    steps,
  };
}

function makeLongDivision(dividend: number, divisor: number): Problem {
  const worked = divideSteps(dividend, divisor);
  const parts: AnswerPart[] = [{ key: "q", answer: worked.quotient, boxDigits: Math.max(2, String(worked.quotient).length) }];
  const steps: DivisionStep[] = worked.steps.map((step, index) => {
    parts.push({ key: `m${index}`, answer: step.product, boxDigits: Math.max(2, String(divisor).length + 1) });
    return { productSlot: `m${index}`, shown: step.shown };
  });
  parts.push({ key: "r", answer: worked.remainder, boxDigits: Math.max(2, String(divisor).length) });
  return {
    id: "",
    kind: "operation",
    interaction: "write",
    prompt: "Divide",
    speech: `${numberToSpanish(dividend)} dividido entre ${numberToSpanish(divisor)}`,
    answer: worked.quotient,
    boxDigits: Math.max(2, String(worked.quotient).length),
    layout: "long-division",
    operator: "/",
    a: dividend,
    b: divisor,
    parts,
    longDivision: {
      divisor,
      dividend,
      quotientSlot: "q",
      remainderSlot: "r",
      steps,
    },
  };
}

function twoByTwo(rng: Rng): [number, number] {
  return [rng.int(12, 89), rng.int(12, 89)];
}

function genD(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  const count = sheetSize("D", setIndex, sheetIndex);
  for (let i = 0; i < count; i += 1) {
    if (setIndex <= 3) {
      const [a, b] = twoByTwo(rng);
      problems.push(makeLongMultiply(a, b));
    } else if (setIndex <= 7) {
      problems.push(makeLongMultiply(rng.int(100, 899), rng.int(12, 89)));
    } else if (setIndex <= 10) {
      problems.push(makeLongMultiply(rng.int(100, 499), rng.int(100, 399)));
    } else if (setIndex <= 12) {
      const divisor = rng.int(12, 25);
      const quotient = rng.int(3, 9);
      problems.push(makeLongDivision(divisor * quotient, divisor));
    } else if (setIndex <= 14) {
      const divisor = rng.int(12, 36);
      const quotient = rng.int(12, 28);
      problems.push(makeLongDivision(divisor * quotient, divisor));
    } else if (setIndex === 15) {
      const divisor = rng.int(12, 30);
      const quotient = rng.int(8, 24);
      const remainder = rng.int(1, Math.min(9, divisor - 1));
      problems.push(makeLongDivision(divisor * quotient + remainder, divisor));
    } else {
      const term = reducible(rng, setIndex <= 17 ? 16 : 28, setIndex >= 18);
      problems.push(makeFraction(term, undefined, undefined, 2));
    }
  }
  return problems;
}

function genE(setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const problems: Problem[] = [];
  for (let i = 0; i < sheetSize("E", setIndex, sheetIndex); i += 1) {
    if (setIndex <= 5) {
      const [left, right] = setIndex <= 2 ? friendlyPair(rng) : generalPair(rng, false);
      problems.push(makeFraction(left, right, "+", 2));
    } else if (setIndex <= 8) {
      const [left, right] = generalPair(rng, true);
      problems.push(makeFraction(left, right, "-", 2));
    } else if (setIndex <= 10) {
      const subtract = i % 2 === 1;
      const [left, right] = generalPair(rng, subtract);
      problems.push(makeFraction(left, right, subtract ? "-" : "+", 2));
    } else if (setIndex <= 14) {
      const [left, right] = multiplyPair(rng);
      problems.push(makeFraction(left, right, "*", 2));
    } else if (setIndex <= 17) {
      const [left, right] = multiplyPair(rng);
      problems.push(makeFraction(left, right, "/", 2));
    } else {
      const roll = i % 4;
      const operator: Operator = roll === 0 ? "+" : roll === 1 ? "-" : roll === 2 ? "*" : "/";
      const [left, right] = operator === "+" || operator === "-" ? generalPair(rng, operator === "-") : multiplyPair(rng);
      problems.push(makeFraction(left, right, operator, 2));
    }
  }
  return problems;
}

const GENERATORS: Partial<Record<LevelCode, (setIndex: number, sheetIndex: number, rng: Rng) => Problem[]>> = {
  "6A": gen6A,
  "5A": gen5A,
  "4A": gen4A,
  "3A": gen3A,
  "2A": gen2A,
  A: genA,
  B: genB,
  C: genC,
  D: genD,
  E: genE,
};

function runGenerator(level: LevelCode, setIndex: number, sheetIndex: number, rng: Rng): Problem[] {
  const plan = planFor(level, setIndex, sheetIndex);
  const generate = GENERATORS[level];
  if (!generate) throw new Error(`El nivel ${level} todavía no tiene hojas.`);
  const problems = plan.format === "word" ? genWords(rng, plan.perSide * 2, level, setIndex) : generate(setIndex, sheetIndex, rng);
  if (problems.length !== plan.perSide * 2) {
    throw new Error(`El nivel ${level} grupo ${setIndex + 1} no tiene el número de ejercicios previsto`);
  }
  problems.forEach(assertValid);
  return problems;
}

export function generateSheet(
  level: LevelCode,
  setIndex: number,
  sheetIndex: number,
  seed: string,
  settings: ChildSettings = DEFAULT_SETTINGS,
): GeneratedSheet {
  if (!isImplemented(level)) throw new Error(`El nivel ${level} todavía no tiene hojas.`);
  if (!Number.isInteger(setIndex) || setIndex < 0 || setIndex > 19) throw new Error("Grupo fuera de rango");
  if (!Number.isInteger(sheetIndex) || sheetIndex < 0 || sheetIndex > 9) throw new Error("Hoja fuera de rango");
  const rng = makeRng(`${seed}|${level}|${setIndex}|${sheetIndex}`);
  const plan = planFor(level, setIndex, sheetIndex);
  const problems = runGenerator(level, setIndex, sheetIndex, rng).map((problem, index) => ({
    ...problem,
    id: String(index + 1),
  }));
  const info = levelInfo(level);
  return {
    level,
    setIndex,
    sheetIndex,
    seed,
    title: plan.title,
    instruction: plan.diamond,
    speech: `${plan.diamond} ${plan.title}`,
    timed: info.hasSct,
    problems,
    sct: resolveSct(level, setIndex, settings),
    perSide: plan.perSide,
    format: plan.format,
    diamond: plan.diamond,
    paperTitle: plan.title,
  };
}

const TEST_SETS: Partial<Record<LevelCode, number[]>> = {
  "4A": [1, 7, 12, 17],
  "3A": [2, 6, 10, 14, 18],
  "2A": [1, 5, 11, 15, 18],
  A: [1, 6, 12, 18],
  B: [1, 6, 10, 14, 18],
  C: [1, 5, 7, 10, 13, 16, 18],
  D: [1, 5, 9, 12, 14, 16, 18],
  E: [1, 4, 7, 12, 16, 18],
};

export function generateLevelTest(level: LevelCode, seed: string, settings: ChildSettings = DEFAULT_SETTINGS): GeneratedSheet {
  const rule = resolveLevelTest(level, settings);
  if (!rule || !isImplemented(level)) throw new Error(`El nivel ${level} no tiene prueba.`);
  const rng = makeRng(`${seed}|test|${level}`);
  const sets = TEST_SETS[level] ?? [0, 5, 10, 15, 19];
  const pool: Problem[] = [];
  let guard = 0;
  while (pool.length < rule.count && guard < 12) {
    const setIndex = sets[guard % sets.length];
    pool.push(...runGenerator(level, setIndex, rng.int(0, 9), rng));
    guard += 1;
  }
  const problems = rng.shuffle(pool).slice(0, rule.count).map((problem, index) => ({ ...problem, id: String(index + 1) }));
  return {
    level,
    setIndex: -1,
    sheetIndex: 0,
    seed,
    title: `Prueba de ${levelTitleSafe(level)}`,
    instruction: "Hazlas con calma. Esta hoja se mira una sola vez.",
    speech: "Prueba de nivel. Hazlas con calma.",
    timed: true,
    problems,
    sct: null,
    test: { maxSec: rule.maxSec, maxErrors: rule.maxErrors },
    perSide: Math.ceil(problems.length / 2) || 1,
    format: "work",
    diamond: "Resuelve.",
    paperTitle: `Prueba de ${levelTitleSafe(level)}`,
  };
}

function levelTitleSafe(level: LevelCode): string {
  return levelInfo(level).title;
}

export function makePlacementProblem(band: LevelCode, itemIndex: number, rng: Rng): Problem {
  let problem: Problem;
  switch (band) {
    case "6A":
      problem =
        itemIndex === 0
          ? makeCountProblem(rng, rng.int(2, 5), 5)
          : itemIndex === 1
            ? makeCountProblem(rng, rng.int(6, 10), 10)
            : makeTapProblem(rng, rng.int(0, 10), 0, 10);
      break;
    case "5A":
      problem =
        itemIndex === 0
          ? makeTapProblem(rng, rng.int(11, 30), 0, 40)
          : itemIndex === 1
            ? makeTapProblem(rng, rng.int(31, 70), 10, 90)
            : makeMissing(rng, rng.int(8, 40), 1, 5, "choice", 0, 60, 2);
      break;
    case "4A":
      problem =
        itemIndex === 0
          ? makeTapWord(rng, rng.int(11, 40))
          : itemIndex === 1
            ? makeWriteNumber(rng.int(12, 50), 2)
            : makeMissing(rng, rng.int(20, 70), 1, 5, "choice", 0, 100, 2);
      break;
    case "3A":
      problem =
        itemIndex === 0
          ? makeMissing(rng, rng.int(50, 110), 1, 5, "choice", 40, 140, 3)
          : itemIndex === 1
            ? makeOp(rng.int(4, 18), 1, "+", "horizontal", 2)
            : makeOp(rng.int(4, 16), 3, "+", "horizontal", 2);
      break;
    case "2A":
      problem =
        itemIndex === 0
          ? makeOp(rng.int(2, 12), 4, "+", "horizontal", 2)
          : itemIndex === 1
            ? makeOp(rng.int(2, 10), 7, "+", "horizontal", 2)
            : makeOp(rng.int(0, 10), 10, "+", "horizontal", 2);
      break;
    case "A":
      if (itemIndex === 0) problem = makeOp(rng.int(14, 40), rng.int(3, 8), "+", "horizontal", 3);
      else if (itemIndex === 1) problem = makeOp(rng.int(12, 40), rng.int(11, 30), "+", "horizontal", 3);
      else {
        const a = rng.int(30, 60);
        problem = makeOp(a, rng.int(10, a - 4), "-", "horizontal", 2);
      }
      break;
    case "B":
      if (itemIndex === 0) {
        const pair = addWithCarry(rng, 2);
        problem = makeOp(pair.a, pair.b, "+", "vertical", 3);
      } else if (itemIndex === 1) {
        const pair = subWithBorrow(rng, 2);
        problem = makeOp(pair.a, pair.b, "-", "vertical", 2);
      } else {
        const pair = addWithCarry(rng, 3);
        problem = makeOp(pair.a, pair.b, "+", "vertical", 4);
      }
      break;
    case "C":
      if (itemIndex === 0) problem = makeOp(rng.int(2, 9), rng.int(2, 9), "*", "horizontal", 3);
      else if (itemIndex === 1) problem = makeOp(rng.int(12, 40), rng.int(2, 9), "*", "vertical", 3);
      else {
        const divisor = rng.int(2, 9);
        const quotient = rng.int(4, 12);
        problem = makeOp(divisor * quotient, divisor, "/", "horizontal", 2);
      }
      break;
    case "D":
      if (itemIndex === 0) problem = makeLongMultiply(rng.int(12, 30), rng.int(12, 20));
      else if (itemIndex === 1) problem = makeLongMultiply(rng.int(120, 240), rng.int(12, 19));
      else {
        const divisor = rng.int(12, 18);
        problem = makeLongDivision(divisor * rng.int(4, 8), divisor);
      }
      break;
    case "E":
      if (itemIndex === 0) problem = makeFraction({ num: 1, den: 2 }, { num: 1, den: 4 }, "+", 2);
      else if (itemIndex === 1) problem = makeFraction({ num: 2, den: 3 }, { num: 3, den: 4 }, "*", 2);
      else problem = makeFraction({ num: 3, den: 4 }, { num: 1, den: 2 }, "/", 2);
      break;
    default:
      throw new Error(`El nivel ${band} no entra en la prueba de inicio.`);
  }
  assertValid(problem);
  return { ...problem, id: "1" };
}

function makeTapWord(rng: Rng, value: number): Problem {
  const word = numberToSpanish(value);
  return {
    id: "",
    kind: "tap-numeral",
    interaction: "choice",
    prompt: "¿Qué número es?",
    speech: `${word}. ¿Qué número es?`,
    showWord: word,
    answer: value,
    choices: choicesAround(rng, value, 0, 60, 4),
  };
}
