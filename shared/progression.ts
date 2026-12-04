import { levelInfo, nextImplementedLevel } from "./levels.ts";
import type { LevelCode } from "./types.ts";

export interface SheetStat {
  firstAttemptErrors: number;
  firstAttemptMs: number;
}

export type SetReason = "incomplete" | "advance" | "errors" | "time" | "errors-and-time";

export interface SetDecision {
  ready: boolean;
  advance: boolean;
  avgErrors: number;
  avgTimeSec: number;
  withinTime: boolean;
  errorsOk: boolean;
  reason: SetReason;
}

export type SetTransition =
  | { type: "repeat" }
  | { type: "next-set"; setIndex: number }
  | { type: "level-test" }
  | { type: "next-level"; level: LevelCode }
  | { type: "program-complete" };

export type TestTransition =
  | { type: "next-level"; level: LevelCode }
  | { type: "program-complete" }
  | { type: "review"; level: LevelCode; setIndex: number };

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Time counts when it is at or under the maximum of the reference.
 * Finishing faster than the minimum still advances: the minimum is the
 * fluent mark shown to families, not a penalty.
 * Levels without a reference (6A and 5A) ignore time.
 */
export function evaluateSet(
  sheets: SheetStat[],
  sct: { minSec: number; maxSec: number } | null,
  maxAvgErrors: number,
): SetDecision {
  const avgErrors = mean(sheets.map((sheet) => sheet.firstAttemptErrors));
  const avgTimeSec = mean(sheets.map((sheet) => sheet.firstAttemptMs / 1000));
  if (sheets.length < 10) {
    return {
      ready: false,
      advance: false,
      avgErrors,
      avgTimeSec,
      withinTime: false,
      errorsOk: false,
      reason: "incomplete",
    };
  }
  const sample = sheets.slice(-10);
  const sampleErrors = mean(sample.map((sheet) => sheet.firstAttemptErrors));
  const sampleTime = mean(sample.map((sheet) => sheet.firstAttemptMs / 1000));
  const errorsOk = sampleErrors <= maxAvgErrors + 1e-9;
  const withinTime = sct == null ? true : sampleTime <= sct.maxSec + 1e-6;
  let reason: SetReason = "advance";
  if (!errorsOk && !withinTime) reason = "errors-and-time";
  else if (!errorsOk) reason = "errors";
  else if (!withinTime) reason = "time";
  return {
    ready: true,
    advance: errorsOk && withinTime,
    avgErrors: sampleErrors,
    avgTimeSec: sampleTime,
    withinTime,
    errorsOk,
    reason,
  };
}

export function nextAfterSet(level: LevelCode, setIndex: number, advance: boolean): SetTransition {
  if (!advance) return { type: "repeat" };
  if (setIndex < 19) return { type: "next-set", setIndex: setIndex + 1 };
  if (levelInfo(level).hasLevelTest) return { type: "level-test" };
  const next = nextImplementedLevel(level);
  if (!next) return { type: "program-complete" };
  return { type: "next-level", level: next };
}

export function evaluateLevelTest(
  errors: number,
  timeSec: number,
  rule: { maxSec: number; maxErrors: number },
): { passed: boolean; errorsOk: boolean; timeOk: boolean; reason: "pass" | "errors" | "time" | "errors-and-time" } {
  const errorsOk = errors <= rule.maxErrors;
  const timeOk = timeSec <= rule.maxSec;
  let reason: "pass" | "errors" | "time" | "errors-and-time" = "pass";
  if (!errorsOk && !timeOk) reason = "errors-and-time";
  else if (!errorsOk) reason = "errors";
  else if (!timeOk) reason = "time";
  return { passed: errorsOk && timeOk, errorsOk, timeOk, reason };
}

export function afterLevelTest(level: LevelCode, passed: boolean): TestTransition {
  if (!passed) return { type: "review", level, setIndex: 16 };
  const next = nextImplementedLevel(level);
  if (!next) return { type: "program-complete" };
  return { type: "next-level", level: next };
}

export function starsForSheet(firstErrors: number, threshold: number): 1 | 2 | 3 {
  if (firstErrors <= 0) return 3;
  if (firstErrors <= threshold) return 2;
  return 1;
}
