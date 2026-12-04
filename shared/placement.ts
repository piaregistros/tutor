import { IMPLEMENTED_LEVELS, levelTitle } from "./levels.ts";
import type { LevelCode } from "./types.ts";

export interface BandScore {
  band: LevelCode;
  correct: number;
  total: number;
}

export interface PlacementProposal {
  level: LevelCode;
  setIndex: number;
  headline: string;
  detail: string;
}

export function proposePlacement(scores: BandScore[]): PlacementProposal {
  const order = IMPLEMENTED_LEVELS;
  let lastPerfect = -1;
  let lastPartial = -1;
  for (let i = 0; i < scores.length && i < order.length; i += 1) {
    const total = scores[i]?.total ?? 0;
    const correct = scores[i]?.correct ?? 0;
    const ratio = total === 0 ? 0 : correct / total;
    if (ratio >= 0.999) lastPerfect = i;
    else if (ratio + 1e-9 >= 2 / 3) {
      lastPartial = i;
      break;
    } else break;
  }

  if (lastPartial > lastPerfect && lastPartial >= 0) {
    if (lastPartial === 0) {
      return {
        level: "6A",
        setIndex: 0,
        headline: "Empezamos contando",
        detail: "Mejor afianzar el principio, con calma.",
      };
    }
    const level = order[lastPartial - 1];
    return {
      level,
      setIndex: 10,
      headline: `Empezar en el nivel ${level}`,
      detail: `${levelTitle(level)}. Un paso por detrás de lo que ya casi sale, para ir cómodo.`,
    };
  }

  if (lastPerfect < 0) {
    return {
      level: "6A",
      setIndex: 0,
      headline: "Empezamos por el principio",
      detail: "Contar con dibujos, desde la primera hoja.",
    };
  }

  const level = order[lastPerfect];
  let setIndex = 6;
  if (level === "6A") setIndex = 4;
  if (lastPerfect === order.length - 1) setIndex = 12;
  return {
    level,
    setIndex,
    headline: `Empezar en el nivel ${level}`,
    detail: `${levelTitle(level)}. Un poco antes de lo más difícil que ya sale bien. Se puede cambiar.`,
  };
}

export function bandPassed(correct: number, total: number): "perfect" | "partial" | "stop" {
  if (total <= 0) return "stop";
  if (correct === total) return "perfect";
  if (correct / total + 1e-9 >= 2 / 3) return "partial";
  return "stop";
}
