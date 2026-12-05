import { describeSet, IMPLEMENTED_LEVELS, isImplemented, levelTitle, prevImplementedLevel } from "../shared/levels.ts";
import { generateLevelTest, generateSheet } from "../shared/generators.ts";
import { makePlacementProblem } from "../shared/generators.ts";
import { gradeProblems, pointsFor } from "../shared/grading.ts";
import { bandPassed, proposePlacement, type BandScore, type PlacementProposal } from "../shared/placement.ts";
import {
  afterLevelTest,
  evaluateLevelTest,
  evaluateSet,
  nextAfterSet,
  starsForSheet,
  type SetTransition,
} from "../shared/progression.ts";
import { makeRng } from "../shared/rng.ts";
import { practiceStory, testStory } from "../shared/copy.ts";
import {
  DEFAULT_SETTINGS,
  resolveLevelTest,
  resolveSct,
  sanitizeSettings,
  sctBandsFor,
} from "../shared/settings.ts";
import type {
  ChildSettings,
  GeneratedSheet,
  LevelCode,
  Position,
  Problem,
  PublicSheet,
  SolvedAnswer,
  Story,
  SubmitResponse,
} from "../shared/types.ts";
import { isAvatarId, toPublicProblem } from "../shared/types.ts";
import { assertPin, cleanName, hashPin, verifyPin } from "./auth.ts";
import { dayKey, now, nowIso } from "./clock.ts";
import type { DB } from "./db.ts";
import { HttpError } from "./errors.ts";

let timeZone = "Europe/Madrid";

export function setTimeZone(next: string): void {
  timeZone = next || "Europe/Madrid";
}

interface ChildRow {
  id: number;
  name: string;
  avatar: string;
  pin_hash: string | null;
  pin_salt: string | null;
  settings_json: string;
  level: string;
  set_index: number;
  next_sheet: number;
  set_cycle: number;
  set_attempt: number;
  phase: string;
  placement_done: number;
  created_at: string;
}

interface SheetRow {
  id: number;
  child_id: number;
  session_day: string;
  level: string;
  set_index: number;
  sheet_index: number;
  set_attempt: number;
  set_cycle: number;
  seed: string;
  kind: string;
  payload_json: string;
  status: string;
  solved_json: string;
  wrong_json: string;
  started_at: string;
  first_submitted_at: string | null;
  completed_at: string | null;
  last_mark_at: string;
  first_correct: number | null;
  first_total: number | null;
  first_ms: number | null;
  first_score: number | null;
  correction_ms: number;
  correction_rounds: number;
  stars: number | null;
  passed: number | null;
}

interface PlacementRow {
  child_id: number;
  seed: string;
  band_index: number;
  item_index: number;
  correct_in_band: number;
  asked_in_band: number;
  asked_total: number;
  scores_json: string;
  current_json: string | null;
  proposal_json: string | null;
  confirmed: number;
}

export interface AnswerInput {
  id: string;
  value: number | null;
}

export function needsSetup(db: DB): boolean {
  return !db.get("SELECT id FROM parent WHERE id = 1");
}

export function listPicker(db: DB): { id: number; name: string; avatar: string; hasPin: boolean }[] {
  return db
    .all<ChildRow>("SELECT * FROM children ORDER BY id")
    .map((child) => ({ id: child.id, name: child.name, avatar: child.avatar, hasPin: Boolean(child.pin_hash) }));
}

export function setupFamily(db: DB, pin: string, childName: string, avatar: string): number {
  if (!needsSetup(db)) throw new HttpError(409, "La familia ya está creada.");
  const secret = assertPin(pin);
  const name = cleanName(childName);
  if (!isAvatarId(avatar)) throw new HttpError(400, "Elige un dibujo.");
  const hashed = hashPin(secret);
  const stamp = nowIso();
  return withTx(db, () => {
    db.run("INSERT INTO parent (id, pin_hash, pin_salt, created_at) VALUES (1, ?, ?, ?)", hashed.hash, hashed.salt, stamp);
    const inserted = db.run(
      `INSERT INTO children (
        name, avatar, settings_json, level, set_index, next_sheet, set_cycle, set_attempt, phase, placement_done, created_at
      ) VALUES (?, ?, ?, '6A', 0, 0, 1, 1, 'practice', 0, ?)`,
      name,
      avatar,
      JSON.stringify(DEFAULT_SETTINGS),
      stamp,
    );
    return inserted.lastInsertRowid;
  });
}

export function parentRecord(db: DB): { pin_hash: string; pin_salt: string } {
  const row = db.get<{ pin_hash: string; pin_salt: string }>("SELECT pin_hash, pin_salt FROM parent WHERE id = 1");
  if (!row) throw new HttpError(409, "Primero hay que crear la familia.", "setup");
  return row;
}

export function checkParentPin(db: DB, pin: string): void {
  const row = parentRecord(db);
  if (!verifyPin(assertPin(pin), row.pin_hash, row.pin_salt)) throw new HttpError(401, "Ese PIN no es.");
}

export function checkChildPin(db: DB, childId: number, pin: unknown): void {
  const child = loadChild(db, childId);
  if (!child.pin_hash || !child.pin_salt) return;
  if (typeof pin !== "string" || !verifyPin(pin, child.pin_hash, child.pin_salt)) {
    throw new HttpError(401, "Ese PIN no es.");
  }
}

export function childHome(db: DB, childId: number) {
  const child = loadChild(db, childId);
  const settings = settingsOf(child);
  const daily = dailyOf(db, child.id, settings.sheetsPerDay);
  const resume = Boolean(
    db.get(
      "SELECT id FROM sheets WHERE child_id = ? AND kind = 'practice' AND status IN ('active', 'correcting')",
      child.id,
    ),
  );
  const position = positionOf(child);
  const done = position.phase === "practice" ? position.setIndex * 10 + position.nextSheet : 200;
  const sheetNumber = position.phase === "practice" ? done + 1 : 200;
  const packetFrom = Math.floor((Math.min(200, Math.max(1, sheetNumber)) - 1) / 5) * 5 + 1;
  const pendingCorrection = Boolean(
    db.get("SELECT id FROM sheets WHERE child_id = ? AND kind = 'practice' AND status = 'correcting'", child.id),
  );
  return {
    id: child.id,
    name: child.name,
    avatar: child.avatar,
    position,
    levelTitle: levelTitle(position.level),
    setLabel: position.phase === "practice" ? describeSet(position.level, position.setIndex) : levelTitle(position.level),
    stars: totalStars(db, child.id),
    daily,
    levelProgress: { done: Math.min(200, done), total: 200 },
    resume,
    sheetNumber,
    packetFrom,
    packetTo: Math.min(200, packetFrom + 4),
    pendingCorrection,
    errorThreshold: settings.errorThreshold,
    family: listPicker(db).map((item) => ({ id: item.id, name: item.name, hasPin: item.hasPin })),
  };
}

export function childRecords(db: DB, childId: number) {
  const child = loadChild(db, childId);
  const settings = settingsOf(child);
  const sheets = db.all<SheetRow>(
    `SELECT * FROM sheets
     WHERE child_id = ? AND status = 'done' AND kind = 'practice'
     ORDER BY session_day ASC, completed_at ASC, id ASC`,
    child.id,
  );
  const sessions = db.all<{ day: string; duration_ms: number; sheets_done: number }>(
    "SELECT day, duration_ms, sheets_done FROM practice_sessions WHERE child_id = ? ORDER BY day ASC",
    child.id,
  );
  return {
    name: child.name,
    level: child.level,
    threshold: settings.errorThreshold,
    totalSheets: sheets.length,
    sessions: sessions.map((session) => ({
      day: session.day,
      minutes: Math.max(session.sheets_done > 0 ? 1 : 0, Math.round(session.duration_ms / 60000)),
      seconds: Math.round(session.duration_ms / 1000),
      sheetsDone: session.sheets_done,
    })),
    sheets: sheets.map((sheet) => {
      const errors = Math.max(0, (sheet.first_total ?? 0) - (sheet.first_correct ?? 0));
      return {
        day: sheet.session_day,
        level: sheet.level,
        number: sheet.set_index * 10 + sheet.sheet_index + 1,
        score: sheet.first_score ?? pointsFor(errors),
        errors,
        seconds: Math.round((sheet.first_ms ?? 0) / 1000),
      };
    }),
  };
}

export function openPractice(db: DB, childId: number): PublicSheet {
  const child = loadChild(db, childId);
  if (!child.placement_done) throw new HttpError(409, "Primero vamos a ver por dónde empezamos.", "placement");
  if (child.phase === "level_test") throw new HttpError(409, "Ahora toca la prueba de nivel.", "level_test");
  if (child.phase === "complete") throw new HttpError(409, "Los niveles de ahora ya están hechos.", "complete");
  return withTx(db, () => {
    const current = loadChild(db, childId);
    const existing = db.get<SheetRow>(
      `SELECT * FROM sheets
       WHERE child_id = ? AND kind = 'practice' AND status IN ('active', 'correcting')
       ORDER BY id DESC LIMIT 1`,
      current.id,
    );
    if (
      existing &&
      existing.level === current.level &&
      existing.set_index === current.set_index &&
      existing.sheet_index === current.next_sheet &&
      existing.set_cycle === current.set_cycle
    ) {
      return presentSheet(existing);
    }
    abandonOpen(db, current.id);
    const seed = `${current.id}:${current.level}:${current.set_index}:${current.next_sheet}:${current.set_cycle}`;
    const sheet = generateSheet(
      current.level as LevelCode,
      current.set_index,
      current.next_sheet,
      seed,
      settingsOf(current),
    );
    const id = insertSheet(db, current, sheet, "practice", current.set_attempt);
    return presentSheet(loadSheet(db, id));
  });
}

export function submitPractice(db: DB, childId: number, sheetId: number, answers: AnswerInput[], elapsedMs: number): SubmitResponse {
  return withTx(db, () => {
    const child = loadChild(db, childId);
    const sheet = loadOwnedSheet(db, childId, sheetId);
    if (sheet.kind !== "practice") throw new HttpError(400, "Esta hoja no se corrige así.");
    if (sheet.status === "done" || sheet.status === "abandoned") {
      return responseFrom(db, child, sheet, true, null);
    }
    const parsed = readAnswers(answers);
    const payload = payloadOf(sheet);
    const slice = timeSlice(sheet, elapsedMs);
    let firstCorrect = sheet.first_correct;
    let firstTotal = sheet.first_total;
    let firstMs = sheet.first_ms;
    let solved = parseSolved(sheet.solved_json);
    let wrongIds = parseIds(sheet.wrong_json);
    let rounds = sheet.correction_rounds;
    let correctionMs = sheet.correction_ms;
    const stamp = nowIso();

    if (sheet.status === "active") {
      const grade = gradeProblems(payload.problems, parsed);
      firstCorrect = grade.correct;
      firstTotal = grade.total;
      firstMs = slice;
      solved = grade.solvedFields;
      wrongIds = grade.wrongIds;
      const firstScore = pointsFor((firstTotal ?? 0) - (firstCorrect ?? 0));
      db.run(
        `UPDATE sheets
         SET first_correct = ?, first_total = ?, first_ms = ?, first_score = ?, first_submitted_at = ?, last_mark_at = ?,
             solved_json = ?, wrong_json = ?, status = ?
         WHERE id = ?`,
        firstCorrect,
        firstTotal,
        firstMs,
        firstScore,
        stamp,
        stamp,
        JSON.stringify(solved),
        JSON.stringify(wrongIds),
        wrongIds.length === 0 ? "done" : "correcting",
        sheet.id,
      );
    } else {
      const grade = gradeProblems(payload.problems, parsed, wrongIds);
      const still = new Set(grade.wrongIds);
      solved = [
        ...solved.filter((item) => !wrongIds.some((id) => item.id === id || item.id.startsWith(`${id}:`))),
        ...grade.solvedFields,
      ];
      wrongIds = payload.problems.map((problem) => problem.id).filter((id) => still.has(id));
      rounds += 1;
      correctionMs += slice;
      db.run(
        `UPDATE sheets
         SET solved_json = ?, wrong_json = ?, correction_rounds = ?, correction_ms = ?, last_mark_at = ?, status = ?
         WHERE id = ?`,
        JSON.stringify(solved),
        JSON.stringify(wrongIds),
        rounds,
        correctionMs,
        stamp,
        wrongIds.length === 0 ? "done" : "correcting",
        sheet.id,
      );
    }

    addSessionTime(db, child.id, slice);
    if (wrongIds.length > 0) {
      return responseFrom(db, loadChild(db, child.id), loadSheet(db, sheet.id), false, null);
    }

    const settings = settingsOf(child);
    const firstErrors = (firstTotal ?? 0) - (firstCorrect ?? 0);
    const stars = starsForSheet(firstErrors, settings.errorThreshold);
    db.run(
      "UPDATE sheets SET status = 'done', completed_at = ?, stars = ? WHERE id = ?",
      stamp,
      stars,
      sheet.id,
    );
    addSessionSheet(db, child.id);

    let story: Story | null = practiceStory({ firstPerfect: firstErrors === 0, transition: null });
    const matches =
      child.phase === "practice" &&
      child.level === sheet.level &&
      child.set_index === sheet.set_index &&
      child.next_sheet === sheet.sheet_index &&
      child.set_cycle === sheet.set_cycle;
    if (matches) {
      const nextSheet = child.next_sheet + 1;
      db.run("UPDATE children SET next_sheet = ? WHERE id = ?", nextSheet, child.id);
      if (nextSheet >= 10) {
        const finished = finishedSheets(db, child.id, sheet.level, sheet.set_index, sheet.set_attempt);
        const stats = finished.map((row) => ({
          firstAttemptErrors: (row.first_total ?? 0) - (row.first_correct ?? 0),
          firstAttemptMs: row.first_ms ?? 0,
        }));
        const decision = evaluateSet(stats, resolveSct(sheet.level as LevelCode, sheet.set_index, settings), settings.errorThreshold);
        if (decision.ready) {
          const transition = nextAfterSet(sheet.level as LevelCode, sheet.set_index, decision.advance);
          db.run(
            `INSERT INTO set_results (child_id, level, set_index, attempt, avg_errors, avg_time_sec, advanced, reason, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            child.id,
            sheet.level,
            sheet.set_index,
            sheet.set_attempt,
            decision.avgErrors,
            decision.avgTimeSec,
            decision.advance ? 1 : 0,
            decision.reason,
            stamp,
          );
          applySetTransition(db, child.id, transition);
          story = practiceStory({
            firstPerfect: firstErrors === 0,
            transition,
            reason: decision.reason,
          });
        } else {
          const have = new Set(finished.map((row) => row.sheet_index));
          let missing = 0;
          while (missing < 10 && have.has(missing)) missing += 1;
          db.run("UPDATE children SET next_sheet = ? WHERE id = ?", missing, child.id);
        }
      }
    }
    return responseFrom(db, loadChild(db, child.id), loadSheet(db, sheet.id), false, story);
  });
}

export function openLevelTest(db: DB, childId: number): PublicSheet {
  const child = loadChild(db, childId);
  if (child.phase !== "level_test") throw new HttpError(409, "Ahora no toca la prueba.", "practice");
  return withTx(db, () => {
    const existing = db.get<SheetRow>(
      `SELECT * FROM sheets WHERE child_id = ? AND kind = 'test' AND status = 'active' ORDER BY id DESC LIMIT 1`,
      child.id,
    );
    if (existing) return presentSheet(existing);
    const seed = `${child.id}:${child.level}:test:${child.set_cycle}:${now()}`;
    const sheet = generateLevelTest(child.level as LevelCode, seed, settingsOf(child));
    const id = insertSheet(db, child, sheet, "test", child.set_attempt);
    return presentSheet(loadSheet(db, id));
  });
}

export function submitLevelTest(db: DB, childId: number, sheetId: number, answers: AnswerInput[], elapsedMs: number): SubmitResponse {
  return withTx(db, () => {
    const child = loadChild(db, childId);
    const sheet = loadOwnedSheet(db, childId, sheetId);
    if (sheet.kind !== "test") throw new HttpError(400, "Esta hoja no es la prueba.");
    if (sheet.status === "done") return responseFrom(db, child, sheet, true, null);
    const payload = payloadOf(sheet);
    const parsed = readAnswers(answers);
    const grade = gradeProblems(payload.problems, parsed);
    const slice = timeSlice(sheet, elapsedMs);
    const rule = payload.test ?? resolveLevelTest(sheet.level as LevelCode, settingsOf(child));
    if (!rule) throw new HttpError(400, "Este nivel no tiene prueba.");
    const verdict = evaluateLevelTest(grade.total - grade.correct, slice / 1000, rule);
    const transition = afterLevelTest(sheet.level as LevelCode, verdict.passed);
    const stars = verdict.passed ? (grade.wrongIds.length === 0 ? 3 : 2) : 0;
    const stamp = nowIso();
    const solved = grade.solvedFields;
    db.run(
      `UPDATE sheets
       SET status = 'done', solved_json = ?, wrong_json = ?, first_correct = ?, first_total = ?, first_ms = ?,
           first_submitted_at = ?, completed_at = ?, last_mark_at = ?, stars = ?, passed = ?
       WHERE id = ?`,
      JSON.stringify(solved),
      JSON.stringify(grade.wrongIds),
      grade.correct,
      grade.total,
      slice,
      stamp,
      stamp,
      stamp,
      stars,
      verdict.passed ? 1 : 0,
      sheet.id,
    );
    addSessionTime(db, child.id, slice);
    addSessionSheet(db, child.id);
    if (child.phase === "level_test" && child.level === sheet.level) applyTestTransition(db, child.id, transition);
    const story = testStory(transition);
    return responseFrom(db, loadChild(db, child.id), loadSheet(db, sheet.id), false, story);
  });
}

export function startPlacement(db: DB, childId: number) {
  const child = loadChild(db, childId);
  if (child.placement_done) return { done: true as const, confirmed: true as const };
  return withTx(db, () => ensurePlacement(db, loadChild(db, childId)));
}

export function answerPlacement(
  db: DB,
  childId: number,
  value: number | null,
  fields?: { key: string; value: number | null }[],
) {
  return withTx(db, () => {
    const child = loadChild(db, childId);
    if (child.placement_done) return { done: true as const, confirmed: true as const };
    const state = placementRow(db, child.id) ?? createPlacement(db, child);
    if (state.proposal_json && !state.confirmed) {
      return { needAdult: true as const, proposal: JSON.parse(state.proposal_json) as PlacementProposal };
    }
    if (!state.current_json) throw new HttpError(400, "No hay una pregunta abierta.");
    const problem = JSON.parse(state.current_json) as Problem;
    const correct = placementCorrect(problem, value, fields) ? 1 : 0;
    const asked = state.asked_in_band + 1;
    const right = state.correct_in_band + correct;
    const total = state.asked_total + 1;
    if (asked < 3) {
      const band = IMPLEMENTED_LEVELS[state.band_index];
      const nextItem = state.item_index + 1;
      const nextProblem = makePlacementProblem(band, nextItem, makeRng(`${state.seed}|${band}|${nextItem}`));
      db.run(
        `UPDATE placement_state
         SET item_index = ?, correct_in_band = ?, asked_in_band = ?, asked_total = ?, current_json = ?
         WHERE child_id = ?`,
        nextItem,
        right,
        asked,
        total,
        JSON.stringify(nextProblem),
        child.id,
      );
      return questionView(nextProblem, total + 1);
    }
    const scores = JSON.parse(state.scores_json) as BandScore[];
    const band = IMPLEMENTED_LEVELS[state.band_index];
    scores.push({ band, correct: right, total: asked });
    const outcome = bandPassed(right, asked);
    if (outcome === "perfect" && state.band_index < IMPLEMENTED_LEVELS.length - 1) {
      const nextBandIndex = state.band_index + 1;
      const nextBand = IMPLEMENTED_LEVELS[nextBandIndex];
      const nextProblem = makePlacementProblem(nextBand, 0, makeRng(`${state.seed}|${nextBand}|0`));
      db.run(
        `UPDATE placement_state
         SET band_index = ?, item_index = 0, correct_in_band = 0, asked_in_band = 0, asked_total = ?,
             scores_json = ?, current_json = ?
         WHERE child_id = ?`,
        nextBandIndex,
        total,
        JSON.stringify(scores),
        JSON.stringify(nextProblem),
        child.id,
      );
      return questionView(nextProblem, total + 1);
    }
    const proposal = proposePlacement(scores);
    db.run(
      `UPDATE placement_state
       SET asked_total = ?, scores_json = ?, current_json = NULL, proposal_json = ?, correct_in_band = ?, asked_in_band = ?
       WHERE child_id = ?`,
      total,
      JSON.stringify(scores),
      JSON.stringify(proposal),
      right,
      asked,
      child.id,
    );
    return { needAdult: true as const, proposal, scores };
  });
}

export function confirmPlacement(db: DB, childId: number, level: string, setIndex: number): Position {
  if (!isImplemented(level)) throw new HttpError(400, "Ese nivel todavía no está.");
  if (!Number.isInteger(setIndex) || setIndex < 0 || setIndex > 19) throw new HttpError(400, "Ese grupo no existe.");
  return withTx(db, () => {
    const child = loadChild(db, childId);
    abandonOpen(db, child.id);
    db.run(
      `UPDATE children
       SET level = ?, set_index = ?, next_sheet = 0, set_attempt = 1, set_cycle = set_cycle + 1,
           phase = 'practice', placement_done = 1
       WHERE id = ?`,
      level,
      setIndex,
      child.id,
    );
    db.run("UPDATE placement_state SET confirmed = 1 WHERE child_id = ?", child.id);
    return positionOf(loadChild(db, child.id));
  });
}

export type MoveInput =
  | { action: "repeat" | "skip" | "back" | "review" }
  | { action: "jump"; level: string; setIndex: number };

export function moveChild(db: DB, childId: number, move: MoveInput): Position {
  return withTx(db, () => {
    const child = loadChild(db, childId);
    abandonOpen(db, child.id);
    if (move.action === "jump") {
      if (!isImplemented(move.level)) throw new HttpError(400, "Ese nivel todavía no está.");
      if (!Number.isInteger(move.setIndex) || move.setIndex < 0 || move.setIndex > 19) {
        throw new HttpError(400, "Ese grupo no existe.");
      }
      db.run(
        `UPDATE children
         SET level = ?, set_index = ?, next_sheet = 0, set_attempt = 1, set_cycle = set_cycle + 1,
             phase = 'practice', placement_done = 1
         WHERE id = ?`,
        move.level,
        move.setIndex,
        child.id,
      );
    } else if (move.action === "repeat") {
      db.run(
        `UPDATE children
         SET phase = 'practice', next_sheet = 0, set_attempt = set_attempt + 1, set_cycle = set_cycle + 1, placement_done = 1
         WHERE id = ?`,
        child.id,
      );
    } else if (move.action === "review") {
      if (child.phase !== "complete") throw new HttpError(409, "Todavía queda nivel por delante.");
      db.run(
        `UPDATE children
         SET phase = 'practice', set_index = 19, next_sheet = 0, set_attempt = set_attempt + 1, set_cycle = set_cycle + 1
         WHERE id = ?`,
        child.id,
      );
    } else if (move.action === "skip") {
      applySkip(db, child);
    } else {
      applyBack(db, child);
    }
    return positionOf(loadChild(db, child.id));
  });
}

export function addChild(db: DB, name: string, avatar: string, pin?: string | null): number {
  const clean = cleanName(name);
  if (!isAvatarId(avatar)) throw new HttpError(400, "Elige un dibujo.");
  const secret = pin ? hashPin(assertPin(pin)) : null;
  const inserted = db.run(
    `INSERT INTO children (
      name, avatar, pin_hash, pin_salt, settings_json, level, set_index, next_sheet, set_cycle, set_attempt, phase, placement_done, created_at
    ) VALUES (?, ?, ?, ?, ?, '6A', 0, 0, 1, 1, 'practice', 0, ?)`,
    clean,
    avatar,
    secret?.hash ?? null,
    secret?.salt ?? null,
    JSON.stringify(DEFAULT_SETTINGS),
    nowIso(),
  );
  return inserted.lastInsertRowid;
}

export function updateChild(
  db: DB,
  childId: number,
  input: { name?: string; avatar?: string; pin?: string | null; clearPin?: boolean; settings?: unknown },
): void {
  const child = loadChild(db, childId);
  const name = input.name == null ? child.name : cleanName(input.name);
  const avatar = input.avatar == null ? child.avatar : input.avatar;
  if (!isAvatarId(avatar)) throw new HttpError(400, "Elige un dibujo.");
  let pinHash = child.pin_hash;
  let pinSalt = child.pin_salt;
  if (input.clearPin) {
    pinHash = null;
    pinSalt = null;
  } else if (typeof input.pin === "string" && input.pin.length > 0) {
    const secret = hashPin(assertPin(input.pin));
    pinHash = secret.hash;
    pinSalt = secret.salt;
  }
  const settings = input.settings == null ? settingsOf(child) : sanitizeSettings(input.settings, settingsOf(child));
  db.run(
    "UPDATE children SET name = ?, avatar = ?, pin_hash = ?, pin_salt = ?, settings_json = ? WHERE id = ?",
    name,
    avatar,
    pinHash,
    pinSalt,
    JSON.stringify(settings),
    child.id,
  );
}

export function deleteChild(db: DB, childId: number, name: string): void {
  const child = loadChild(db, childId);
  if (child.name !== name.trim()) throw new HttpError(400, "Escribe el nombre tal cual para borrar el perfil.");
  db.run("DELETE FROM auth_sessions WHERE child_id = ?", child.id);
  db.run("DELETE FROM children WHERE id = ?", child.id);
}

export function changeParentPin(db: DB, current: string, next: string): void {
  checkParentPin(db, current);
  const secret = hashPin(assertPin(next));
  db.run("UPDATE parent SET pin_hash = ?, pin_salt = ? WHERE id = 1", secret.hash, secret.salt);
}

export function parentOverview(db: DB) {
  return listPicker(db).map((item) => {
    const home = childHome(db, item.id);
    const last = db.get<{ day: string }>(
      "SELECT day FROM practice_sessions WHERE child_id = ? ORDER BY day DESC LIMIT 1",
      item.id,
    );
    return {
      id: home.id,
      name: home.name,
      avatar: home.avatar,
      hasPin: item.hasPin,
      position: home.position,
      levelTitle: home.levelTitle,
      setLabel: home.setLabel,
      stars: home.stars,
      todaySheets: home.daily.done,
      todaySeconds: home.daily.seconds,
      lastDay: last?.day ?? null,
    };
  });
}

export function parentChild(db: DB, childId: number) {
  const child = loadChild(db, childId);
  const settings = presentSettings(settingsOf(child));
  const sheets = db.all<SheetRow>(
    `SELECT * FROM sheets WHERE child_id = ? AND status = 'done' ORDER BY completed_at DESC, id DESC LIMIT 400`,
    child.id,
  );
  const sessions = db.all<{ day: string; duration_ms: number; sheets_done: number }>(
    "SELECT day, duration_ms, sheets_done FROM practice_sessions WHERE child_id = ? ORDER BY day DESC LIMIT 180",
    child.id,
  );
  const setResults = db.all(
    "SELECT level, set_index, attempt, avg_errors, avg_time_sec, advanced, reason, created_at FROM set_results WHERE child_id = ? ORDER BY id DESC LIMIT 80",
    child.id,
  );
  return {
    id: child.id,
    name: child.name,
    avatar: child.avatar,
    hasPin: Boolean(child.pin_hash),
    createdAt: child.created_at,
    position: positionOf(child),
    settings,
    stars: totalStars(db, child.id),
    sheets: sheets.map(historyRow),
    sessions: sessions.map((session) => ({
      day: session.day,
      durationMs: session.duration_ms,
      sheetsDone: session.sheets_done,
    })),
    setResults,
  };
}

export function exportChild(db: DB, childId: number, format: "json" | "csv"): { body: string; type: string; filename: string } {
  const detail = parentChild(db, childId);
  const safe = detail.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-");
  if (format === "csv") {
    const header = [
      "fecha",
      "nivel",
      "grupo",
      "hoja",
      "tipo",
      "intento_grupo",
      "aciertos_primera",
      "total",
      "errores_primera",
      "segundos_primera",
      "segundos_correccion",
      "estrellas",
      "superada",
    ];
    const lines = detail.sheets.map((sheet) =>
      [
        sheet.day,
        sheet.level,
        sheet.setIndex < 0 ? "prueba" : String(sheet.setIndex + 1),
        sheet.setIndex < 0 ? "prueba" : String(sheet.sheetIndex + 1),
        sheet.kind === "test" ? "prueba" : "hoja",
        sheet.attempt,
        sheet.firstCorrect,
        sheet.firstTotal,
        sheet.firstTotal - sheet.firstCorrect,
        Math.round((sheet.firstMs ?? 0) / 1000),
        Math.round(sheet.correctionMs / 1000),
        sheet.stars ?? 0,
        sheet.passed == null ? "" : sheet.passed ? "si" : "no",
      ]
        .map(csvCell)
        .join(","),
    );
    return {
      body: `\uFEFF${header.join(",")}\n${lines.join("\n")}\n`,
      type: "text/csv; charset=utf-8",
      filename: `tutor-${safe}.csv`,
    };
  }
  return {
    body: JSON.stringify(
      {
        name: detail.name,
        avatar: detail.avatar,
        position: detail.position,
        settings: detail.settings,
        stars: detail.stars,
        sessions: detail.sessions,
        setResults: detail.setResults,
        sheets: detail.sheets,
      },
      null,
      2,
    ),
    type: "application/json; charset=utf-8",
    filename: `tutor-${safe}.json`,
  };
}

function presentSettings(settings: ChildSettings) {
  const sct: NonNullable<ChildSettings["sct"]> = {};
  const levelTest: NonNullable<ChildSettings["levelTest"]> = {};
  for (const level of IMPLEMENTED_LEVELS) {
    const bands = sctBandsFor(level, settings);
    if (bands.length > 0) sct[level] = bands;
    const test = resolveLevelTest(level, settings);
    if (test) levelTest[level] = { maxSec: test.maxSec, maxErrors: test.maxErrors };
  }
  return {
    sheetsPerDay: settings.sheetsPerDay,
    errorThreshold: settings.errorThreshold,
    sct,
    levelTest,
  };
}

function applySkip(db: DB, child: ChildRow): void {
  if (child.phase === "level_test") {
    applyTestTransition(db, child.id, afterLevelTest(child.level as LevelCode, true));
    return;
  }
  const transition = nextAfterSet(child.level as LevelCode, child.set_index, true);
  applySetTransition(db, child.id, transition);
  db.run("UPDATE children SET placement_done = 1 WHERE id = ?", child.id);
}

function applyBack(db: DB, child: ChildRow): void {
  let level = child.level as LevelCode;
  let setIndex = child.set_index - 1;
  if (child.phase === "level_test") setIndex = 19;
  if (setIndex < 0) {
    const previous = prevImplementedLevel(level);
    if (!previous) {
      db.run("UPDATE children SET phase = 'practice', set_index = 0, next_sheet = 0, placement_done = 1 WHERE id = ?", child.id);
      return;
    }
    level = previous;
    setIndex = 19;
  }
  db.run(
    `UPDATE children
     SET level = ?, set_index = ?, next_sheet = 0, set_attempt = 1, set_cycle = set_cycle + 1, phase = 'practice', placement_done = 1
     WHERE id = ?`,
    level,
    setIndex,
    child.id,
  );
}

function applySetTransition(db: DB, childId: number, transition: SetTransition): void {
  if (transition.type === "repeat") {
    db.run(
      "UPDATE children SET next_sheet = 0, set_attempt = set_attempt + 1, set_cycle = set_cycle + 1, phase = 'practice' WHERE id = ?",
      childId,
    );
  } else if (transition.type === "next-set") {
    db.run(
      "UPDATE children SET set_index = ?, next_sheet = 0, set_attempt = 1, set_cycle = set_cycle + 1, phase = 'practice' WHERE id = ?",
      transition.setIndex,
      childId,
    );
  } else if (transition.type === "level-test") {
    db.run("UPDATE children SET next_sheet = 0, phase = 'level_test' WHERE id = ?", childId);
  } else if (transition.type === "next-level") {
    db.run(
      "UPDATE children SET level = ?, set_index = 0, next_sheet = 0, set_attempt = 1, set_cycle = set_cycle + 1, phase = 'practice' WHERE id = ?",
      transition.level,
      childId,
    );
  } else {
    db.run("UPDATE children SET phase = 'complete', next_sheet = 0 WHERE id = ?", childId);
  }
}

function applyTestTransition(db: DB, childId: number, transition: ReturnType<typeof afterLevelTest>): void {
  if (transition.type === "review") {
    db.run(
      `UPDATE children
       SET phase = 'practice', set_index = ?, next_sheet = 0, set_attempt = 1, set_cycle = set_cycle + 1
       WHERE id = ?`,
      transition.setIndex,
      childId,
    );
    return;
  }
  if (transition.type === "next-level") {
    db.run(
      `UPDATE children
       SET level = ?, set_index = 0, next_sheet = 0, set_attempt = 1, set_cycle = set_cycle + 1, phase = 'practice'
       WHERE id = ?`,
      transition.level,
      childId,
    );
    return;
  }
  db.run("UPDATE children SET phase = 'complete', next_sheet = 0 WHERE id = ?", childId);
}

function ensurePlacement(db: DB, child: ChildRow) {
  let state = placementRow(db, child.id);
  if (!state) state = createPlacement(db, child);
  if (state.confirmed || child.placement_done) return { done: true as const, confirmed: true as const };
  if (state.proposal_json) {
    return {
      needAdult: true as const,
      proposal: JSON.parse(state.proposal_json) as PlacementProposal,
      scores: JSON.parse(state.scores_json) as BandScore[],
    };
  }
  if (!state.current_json) throw new HttpError(500, "No se ha podido preparar la pregunta.");
  return questionView(JSON.parse(state.current_json) as Problem, state.asked_total + 1);
}

function createPlacement(db: DB, child: ChildRow): PlacementRow {
  const seed = `placement:${child.id}:${now()}`;
  const band = IMPLEMENTED_LEVELS[0];
  const problem = makePlacementProblem(band, 0, makeRng(`${seed}|${band}|0`));
  db.run(
    `INSERT INTO placement_state (
      child_id, seed, band_index, item_index, correct_in_band, asked_in_band, asked_total, scores_json, current_json, confirmed
    ) VALUES (?, ?, 0, 0, 0, 0, 0, '[]', ?, 0)`,
    child.id,
    seed,
    JSON.stringify(problem),
  );
  return placementRow(db, child.id)!;
}

function questionView(problem: Problem, step: number) {
  return { question: toPublicProblem(problem), step };
}

function placementRow(db: DB, childId: number): PlacementRow | undefined {
  return db.get<PlacementRow>("SELECT * FROM placement_state WHERE child_id = ?", childId);
}

function responseFrom(db: DB, child: ChildRow, sheet: SheetRow, already: boolean, story: Story | null): SubmitResponse {
  const settings = settingsOf(child);
  const firstErrors = sheet.first_total == null || sheet.first_correct == null ? null : sheet.first_total - sheet.first_correct;
  return {
    sheet: presentSheet(sheet),
    completed: sheet.status === "done",
    already,
    stars: sheet.stars,
    firstErrors,
    firstPerfect: firstErrors === 0,
    story: sheet.status === "done" ? story : null,
    daily: dailyOf(db, child.id, settings.sheetsPerDay),
    position: positionOf(child),
  };
}

function historyRow(sheet: SheetRow) {
  return {
    id: sheet.id,
    day: sheet.session_day,
    level: sheet.level,
    setIndex: sheet.set_index,
    sheetIndex: sheet.sheet_index,
    kind: sheet.kind,
    attempt: sheet.set_attempt,
    firstCorrect: sheet.first_correct ?? 0,
    firstTotal: sheet.first_total ?? 0,
    firstMs: sheet.first_ms,
    correctionMs: sheet.correction_ms,
    correctionRounds: sheet.correction_rounds,
    stars: sheet.stars,
    passed: sheet.passed == null ? null : sheet.passed === 1,
    completedAt: sheet.completed_at,
  };
}

function finishedSheets(db: DB, childId: number, level: string, setIndex: number, attempt: number): SheetRow[] {
  const rows = db.all<SheetRow>(
    `SELECT * FROM sheets
     WHERE child_id = ? AND kind = 'practice' AND status = 'done' AND level = ? AND set_index = ? AND set_attempt = ?
     ORDER BY sheet_index ASC, id ASC`,
    childId,
    level,
    setIndex,
    attempt,
  );
  const byIndex = new Map<number, SheetRow>();
  for (const row of rows) byIndex.set(row.sheet_index, row);
  return [...byIndex.values()].sort((a, b) => a.sheet_index - b.sheet_index);
}

function presentSheet(row: SheetRow): PublicSheet {
  const payload = payloadOf(row);
  const number = row.sheet_index + 1;
  const perSide = payload.perSide && payload.perSide > 0 ? payload.perSide : Math.max(1, Math.ceil(payload.problems.length / 2));
  return {
    id: row.id,
    kind: row.kind === "test" ? "test" : "practice",
    level: row.level as LevelCode,
    setIndex: row.set_index,
    sheetIndex: row.sheet_index,
    setNumber: row.set_index + 1,
    sheetNumber: number,
    title: payload.title,
    instruction: payload.instruction,
    speech: payload.speech,
    timed: payload.timed,
    sct: payload.sct,
    test: payload.test ?? null,
    status: row.status === "correcting" ? "correcting" : row.status === "done" ? "done" : "active",
    problems: payload.problems.map(toPublicProblem),
    perSide,
    format: payload.format ?? "horizontal",
    diamond: payload.diamond ?? payload.instruction,
    paperTitle: payload.paperTitle ?? payload.title,
    absoluteNumber: row.set_index < 0 ? 0 : row.set_index * 10 + row.sheet_index + 1,
    solved: parseSolved(row.solved_json),
    wrongIds: parseIds(row.wrong_json),
    first:
      row.first_correct == null || row.first_total == null || row.first_ms == null
        ? null
        : { correct: row.first_correct, total: row.first_total, ms: row.first_ms },
    attempt: row.set_attempt,
    passed: row.passed == null ? null : row.passed === 1,
  };
}

function insertSheet(db: DB, child: ChildRow, sheet: GeneratedSheet, kind: "practice" | "test", attempt: number): number {
  const stamp = nowIso();
  const inserted = db.run(
    `INSERT INTO sheets (
      child_id, session_day, level, set_index, sheet_index, set_attempt, set_cycle, seed, kind, payload_json,
      status, started_at, last_mark_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    child.id,
    dayKey(timeZone),
    sheet.level,
    sheet.setIndex,
    sheet.sheetIndex,
    attempt,
    child.set_cycle,
    sheet.seed,
    kind,
    JSON.stringify(sheet),
    stamp,
    stamp,
    stamp,
  );
  return inserted.lastInsertRowid;
}

function dailyOf(db: DB, childId: number, target: number) {
  const row = db.get<{ sheets_done: number; duration_ms: number }>(
    "SELECT sheets_done, duration_ms FROM practice_sessions WHERE child_id = ? AND day = ?",
    childId,
    dayKey(timeZone),
  );
  return { done: row?.sheets_done ?? 0, target, seconds: Math.round((row?.duration_ms ?? 0) / 1000) };
}

function addSessionTime(db: DB, childId: number, ms: number): void {
  const day = dayKey(timeZone);
  const stamp = nowIso();
  db.run(
    `INSERT INTO practice_sessions (child_id, day, started_at, duration_ms, sheets_done)
     VALUES (?, ?, ?, ?, 0)
     ON CONFLICT (child_id, day) DO UPDATE SET duration_ms = duration_ms + excluded.duration_ms`,
    childId,
    day,
    stamp,
    ms,
  );
}

function addSessionSheet(db: DB, childId: number): void {
  const day = dayKey(timeZone);
  const stamp = nowIso();
  db.run(
    `INSERT INTO practice_sessions (child_id, day, started_at, duration_ms, sheets_done)
     VALUES (?, ?, ?, 0, 1)
     ON CONFLICT (child_id, day) DO UPDATE SET sheets_done = sheets_done + 1`,
    childId,
    day,
    stamp,
  );
}

function totalStars(db: DB, childId: number): number {
  const row = db.get<{ stars: number }>(
    "SELECT COALESCE(SUM(stars), 0) AS stars FROM sheets WHERE child_id = ? AND status = 'done'",
    childId,
  );
  return row?.stars ?? 0;
}

function timeSlice(sheet: SheetRow, elapsedMs: number): number {
  const serverMs = Math.max(0, now() - Date.parse(sheet.last_mark_at));
  return clampDuration(elapsedMs, serverMs);
}

function clampDuration(clientMs: number, serverMs: number): number {
  if (!Number.isFinite(clientMs) || clientMs < 0) return serverMs;
  const cap = Math.max(serverMs + 3000, serverMs * 1.25);
  return Math.round(Math.min(clientMs, cap));
}

function abandonOpen(db: DB, childId: number): void {
  db.run("UPDATE sheets SET status = 'abandoned' WHERE child_id = ? AND status IN ('active', 'correcting')", childId);
}

function loadChild(db: DB, id: number): ChildRow {
  const row = db.get<ChildRow>("SELECT * FROM children WHERE id = ?", id);
  if (!row) throw new HttpError(404, "No encuentro a ese niño.");
  return row;
}

function loadSheet(db: DB, id: number): SheetRow {
  const row = db.get<SheetRow>("SELECT * FROM sheets WHERE id = ?", id);
  if (!row) throw new HttpError(404, "No encuentro esa hoja.");
  return row;
}

function loadOwnedSheet(db: DB, childId: number, sheetId: number): SheetRow {
  const row = loadSheet(db, sheetId);
  if (row.child_id !== childId) throw new HttpError(404, "No encuentro esa hoja.");
  return row;
}

function payloadOf(row: SheetRow): GeneratedSheet {
  return JSON.parse(row.payload_json) as GeneratedSheet;
}

function settingsOf(child: ChildRow): ChildSettings {
  try {
    return sanitizeSettings(JSON.parse(child.settings_json), DEFAULT_SETTINGS);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function positionOf(child: ChildRow): Position {
  return {
    level: child.level as LevelCode,
    setIndex: child.set_index,
    nextSheet: child.next_sheet,
    phase: child.phase === "level_test" || child.phase === "complete" ? child.phase : "practice",
    setAttempt: child.set_attempt,
    placementDone: child.placement_done === 1,
  };
}

function parseSolved(json: string): SolvedAnswer[] {
  const value = JSON.parse(json) as SolvedAnswer[];
  return Array.isArray(value) ? value : [];
}

function parseIds(json: string): string[] {
  const value = JSON.parse(json) as string[];
  return Array.isArray(value) ? value : [];
}

function readAnswers(answers: AnswerInput[]): AnswerInput[] {
  if (!Array.isArray(answers)) throw new HttpError(400, "Faltan las respuestas.");
  return answers.map((answer) => {
    if (!answer || typeof answer.id !== "string") throw new HttpError(400, "Hay una respuesta rara.");
    if (answer.value == null) return { id: answer.id, value: null };
    if (typeof answer.value !== "number" || !Number.isInteger(answer.value) || answer.value < 0 || answer.value > 1_000_000) {
      throw new HttpError(400, "Solo valen números enteros.");
    }
    return { id: answer.id, value: answer.value };
  });
}

function placementCorrect(
  problem: Problem,
  value: number | null,
  fields?: { key: string; value: number | null }[],
): boolean {
  if (problem.parts?.length) {
    return problem.parts.every((part) => fields?.find((field) => field.key === part.key)?.value === part.answer);
  }
  return typeof value === "number" && Number.isInteger(value) && value === problem.answer;
}

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function withTx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* the transaction may already be closed */
    }
    throw error;
  }
}
