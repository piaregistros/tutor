export interface GradeAnswer {
  id: string;
  value: number | null;
}

export interface GradableProblem {
  id: string;
  answer: number;
  parts?: { key: string; answer: number }[];
}

export interface SolvedField {
  id: string;
  value: number;
}

export interface GradeResult {
  correct: number;
  total: number;
  wrongIds: string[];
  rightIds: string[];
  solvedFields: SolvedField[];
}

export function answerFields(problem: GradableProblem): { id: string; answer: number }[] {
  if (problem.parts && problem.parts.length > 0) {
    return problem.parts.map((part) => ({ id: `${problem.id}:${part.key}`, answer: part.answer }));
  }
  return [{ id: problem.id, answer: problem.answer }];
}

/** 100, then five points off for each mistake on the first try. */
export function pointsFor(errors: number): number {
  if (!Number.isFinite(errors) || errors <= 0) return 100;
  return Math.max(0, 100 - Math.trunc(errors) * 5);
}

/** A problem counts once. It is right only when every box matches. */
export function gradeProblems(
  problems: GradableProblem[],
  answers: GradeAnswer[],
  onlyIds?: string[],
): GradeResult {
  const given = new Map(answers.map((answer) => [answer.id, answer.value]));
  const scoped = onlyIds ? problems.filter((problem) => onlyIds.includes(problem.id)) : problems;
  const wrongIds: string[] = [];
  const rightIds: string[] = [];
  const solvedFields: SolvedField[] = [];
  for (const problem of scoped) {
    let ok = true;
    for (const field of answerFields(problem)) {
      const value = given.get(field.id);
      if (typeof value === "number" && Number.isInteger(value) && value === field.answer) {
        solvedFields.push({ id: field.id, value });
      } else ok = false;
    }
    if (ok) rightIds.push(problem.id);
    else wrongIds.push(problem.id);
  }
  return { correct: rightIds.length, total: scoped.length, wrongIds, rightIds, solvedFields };
}
