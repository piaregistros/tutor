export type LevelCode =
  | "6A"
  | "5A"
  | "4A"
  | "3A"
  | "2A"
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H"
  | "I"
  | "J"
  | "K"
  | "L"
  | "M"
  | "N"
  | "O";

export type DotShape = "circle" | "star" | "heart" | "flower" | "diamond";
export type Operator = "+" | "-" | "*" | "/";
export type Interaction = "choice" | "write";
export type ProblemKind =
  | "count"
  | "groups"
  | "tap-numeral"
  | "compare"
  | "missing"
  | "grid"
  | "write-number"
  | "operation"
  | "fraction"
  | "word";

export interface AnswerPart {
  key: string;
  answer: number;
  boxDigits: number;
  label?: string;
}

export interface WorkRow {
  kind: "text" | "line" | "slot";
  text?: string;
  op?: string;
  slot?: string;
  indent?: number;
}

export interface FractionTerm {
  num: number;
  den: number;
}

export interface FractionView {
  left: FractionTerm;
  right?: FractionTerm;
  operator?: Operator;
}

export interface DivisionStep {
  productSlot: string;
  shown: number | null;
}

export interface LongDivisionView {
  divisor: number;
  dividend: number;
  quotientSlot: string;
  remainderSlot: string;
  steps: DivisionStep[];
}

export interface DotSpot {
  x: number;
  y: number;
  color: number;
}

export interface DotGroup {
  count: number;
  shape: DotShape;
  spots: DotSpot[];
}

export interface Problem {
  id: string;
  kind: ProblemKind;
  interaction: Interaction;
  prompt: string;
  speech: string;
  answer: number;
  boxDigits?: number;
  choices?: number[];
  dots?: DotGroup;
  groups?: DotGroup[];
  sequence?: (number | null)[];
  grid?: (number | null)[][];
  layout?: "horizontal" | "vertical" | "long-multiply" | "long-division";
  operator?: Operator;
  a?: number;
  b?: number;
  showWord?: string;
  unit?: string;
  parts?: AnswerPart[];
  rows?: WorkRow[];
  fraction?: FractionView;
  longDivision?: LongDivisionView;
}

export type PublicProblem = Omit<Problem, "answer" | "parts"> & {
  parts?: { key: string; boxDigits: number; label?: string }[];
};

export interface SctBand {
  id: string;
  label: string;
  fromSet: number;
  toSet: number;
  minSec: number;
  maxSec: number;
}

export interface LevelTestRule {
  maxSec: number;
  maxErrors: number;
  count: number;
}

export interface ChildSettings {
  sheetsPerDay: number;
  errorThreshold: number;
  sct?: Partial<Record<LevelCode, SctBand[]>>;
  levelTest?: Partial<Record<LevelCode, { maxSec: number; maxErrors: number }>>;
}

export interface GeneratedSheet {
  level: LevelCode;
  setIndex: number;
  sheetIndex: number;
  seed: string;
  title: string;
  instruction: string;
  speech: string;
  timed: boolean;
  problems: Problem[];
  sct: { minSec: number; maxSec: number } | null;
  test?: { maxSec: number; maxErrors: number };
  perSide?: number;
  format?: string;
  diamond?: string;
  paperTitle?: string;
}

export type Phase = "practice" | "level_test" | "complete";

export interface Position {
  level: LevelCode;
  setIndex: number;
  nextSheet: number;
  phase: Phase;
  setAttempt: number;
  placementDone: boolean;
}

export interface SolvedAnswer {
  id: string;
  value: number;
}

export interface PublicSheet {
  id: number;
  kind: "practice" | "test";
  level: LevelCode;
  setIndex: number;
  sheetIndex: number;
  setNumber: number;
  sheetNumber: number;
  title: string;
  instruction: string;
  speech: string;
  timed: boolean;
  sct: { minSec: number; maxSec: number } | null;
  test: { maxSec: number; maxErrors: number } | null;
  status: "active" | "correcting" | "done";
  problems: PublicProblem[];
  perSide: number;
  format: string;
  diamond: string;
  paperTitle: string;
  absoluteNumber: number;
  solved: SolvedAnswer[];
  wrongIds: string[];
  first: { correct: number; total: number; ms: number } | null;
  attempt: number;
  passed: boolean | null;
}

export type Celebration = "perfect" | "set" | "level" | "program" | "review" | "done" | null;

export interface Story {
  title: string;
  body: string;
  celebration: Celebration;
}

export interface SubmitResponse {
  sheet: PublicSheet;
  completed: boolean;
  already: boolean;
  stars: number | null;
  firstErrors: number | null;
  firstPerfect: boolean;
  story: Story | null;
  daily: { done: number; target: number; seconds: number };
  position: Position;
}

export const AVATARS = [
  { id: "sol", label: "Sol" },
  { id: "luna", label: "Luna" },
  { id: "zorro", label: "Zorro" },
  { id: "buho", label: "Búho" },
  { id: "rana", label: "Rana" },
  { id: "oso", label: "Oso" },
  { id: "pez", label: "Pez" },
  { id: "cohete", label: "Cohete" },
] as const;

export type AvatarId = (typeof AVATARS)[number]["id"];

export function isAvatarId(value: string): value is AvatarId {
  return AVATARS.some((avatar) => avatar.id === value);
}

export function toPublicProblem(problem: Problem): PublicProblem {
  const { answer: _answer, parts, ...rest } = problem;
  return {
    ...rest,
    parts: parts?.map(({ key, boxDigits, label }) => ({ key, boxDigits, label })),
  };
}

export function fieldId(problemId: string, key?: string): string {
  return key ? `${problemId}:${key}` : problemId;
}
