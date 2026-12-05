import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.ts";
import { setClock } from "./clock.ts";
import { openDatabase } from "./db.ts";
import {
  childHome,
  childRecords,
  moveChild,
  openPractice,
  setupFamily,
  submitPractice,
} from "./domain.ts";
import type { Problem } from "../shared/types.ts";

const dirs: string[] = [];

afterEach(() => {
  setClock(() => Date.now());
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "tutor-"));
  dirs.push(dir);
  return openDatabase(path.join(dir, "tutor.db"));
}

function answersOf(db: ReturnType<typeof tempDb>, sheetId: number, wrongCount = 0) {
  const row = db.get<{ payload_json: string }>("SELECT payload_json FROM sheets WHERE id = ?", sheetId);
  const problems = (JSON.parse(row!.payload_json) as { problems: Problem[] }).problems;
  return problems.map((problem, index) => ({
    id: problem.id,
    value: index < wrongCount ? problem.answer + 1 : problem.answer,
  }));
}

describe("sesión y progresión guardadas", () => {
  it("avanza, repite por fallos y cambia de nivel", () => {
    const db = tempDb();
    let clock = Date.parse("2026-04-02T09:00:00.000Z");
    setClock(() => clock);
    const childId = setupFamily(db, "1234", "Álvaro", "sol");
    moveChild(db, childId, { action: "jump", level: "6A", setIndex: 0 });

    for (let sheet = 0; sheet < 10; sheet += 1) {
      const opened = openPractice(db, childId);
      clock += 20_000;
      const result = submitPractice(db, childId, opened.id, answersOf(db, opened.id), 20_000);
      expect(result.completed).toBe(true);
      expect(result.firstPerfect).toBe(true);
    }
    expect(childHome(db, childId).position).toMatchObject({ level: "6A", setIndex: 1, nextSheet: 0 });

    moveChild(db, childId, { action: "jump", level: "6A", setIndex: 3 });
    for (let sheet = 0; sheet < 10; sheet += 1) {
      const opened = openPractice(db, childId);
      clock += 15_000;
      const first = submitPractice(db, childId, opened.id, answersOf(db, opened.id, 4), 15_000);
      expect(first.completed).toBe(false);
      expect(first.sheet.wrongIds).toHaveLength(4);
      clock += 8_000;
      const fixed = answersOf(db, opened.id).filter((answer) => first.sheet.wrongIds.includes(answer.id));
      const second = submitPractice(db, childId, opened.id, fixed, 8_000);
      expect(second.completed).toBe(true);
      expect(second.firstErrors).toBe(4);
    }
    expect(childHome(db, childId).position).toMatchObject({ level: "6A", setIndex: 3, setAttempt: 2, nextSheet: 0 });

    moveChild(db, childId, { action: "jump", level: "6A", setIndex: 19 });
    for (let sheet = 0; sheet < 10; sheet += 1) {
      const opened = openPractice(db, childId);
      clock += 12_000;
      submitPractice(db, childId, opened.id, answersOf(db, opened.id), 12_000);
    }
    expect(childHome(db, childId).position).toMatchObject({ level: "5A", setIndex: 0, phase: "practice" });

    moveChild(db, childId, { action: "jump", level: "4A", setIndex: 19 });
    for (let sheet = 0; sheet < 10; sheet += 1) {
      const opened = openPractice(db, childId);
      clock += 40_000;
      submitPractice(db, childId, opened.id, answersOf(db, opened.id), 40_000);
    }
    expect(childHome(db, childId).position.phase).toBe("level_test");
    db.close();
  });

  it("repite el grupo si las hojas correctas se pasan de tiempo", () => {
    const db = tempDb();
    let clock = Date.parse("2026-04-03T09:00:00.000Z");
    setClock(() => clock);
    const childId = setupFamily(db, "1234", "Laura", "luna");
    moveChild(db, childId, { action: "jump", level: "4A", setIndex: 0 });
    let lastStory = "";
    for (let sheet = 0; sheet < 10; sheet += 1) {
      const opened = openPractice(db, childId);
      clock += 200_000;
      const result = submitPractice(db, childId, opened.id, answersOf(db, opened.id), 200_000);
      lastStory = result.story?.body ?? "";
    }
    expect(childHome(db, childId).position).toMatchObject({ level: "4A", setIndex: 0, setAttempt: 2 });
    expect(lastStory).toMatch(/soltura/);
    db.close();
  });
});

describe("notas y registro", () => {
  it("guarda la nota de la primera vez y no pierde la hoja al migrar", () => {
    const db = tempDb();
    const columns = db.all<{ name: string }>("PRAGMA table_info(sheets)");
    expect(columns.some((column) => column.name === "first_score")).toBe(true);
    expect(db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'")?.value).toBe("2");
    const childId = setupFamily(db, "1234", "Laura", "luna");
    moveChild(db, childId, { action: "jump", level: "C", setIndex: 9 });
    const opened = openPractice(db, childId);
    submitPractice(db, childId, opened.id, answersOf(db, opened.id, 2), 30_000);
    const fixed = submitPractice(db, childId, opened.id, answersOf(db, opened.id), 5_000);
    expect(fixed.completed).toBe(true);
    expect(fixed.firstErrors).toBe(2);
    const home = childHome(db, childId);
    expect(home.sheetNumber).toBe(92);
    expect(home.packetFrom).toBe(91);
    expect(home.packetTo).toBe(95);
    const records = childRecords(db, childId);
    expect(records.sheets[0]).toMatchObject({ level: "C", number: 91, score: 90, errors: 2 });
    expect(records.threshold).toBe(2);
    db.close();
  });
});

describe("acceso", () => {
  it("separa a la familia del niño y exporta sin el PIN", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tutor-http-"));
    dirs.push(dir);
    const app = await buildApp(path.join(dir, "tutor.db"), { logger: false });
    const setup = await app.inject({
      method: "POST",
      url: "/api/setup",
      payload: { pin: "2468", name: "Álvaro", avatar: "zorro" },
    });
    expect(setup.statusCode).toBe(200);
    const childCookie = cookieOf(setup.headers["set-cookie"]);
    const blocked = await app.inject({ method: "GET", url: "/api/parent/overview", headers: { cookie: childCookie } });
    expect(blocked.statusCode).toBe(401);
    const parent = await app.inject({ method: "POST", url: "/api/login/parent", payload: { pin: "2468" } });
    expect(parent.statusCode).toBe(200);
    const parentCookie = cookieOf(parent.headers["set-cookie"]);
    const overview = await app.inject({ method: "GET", url: "/api/parent/overview", headers: { cookie: parentCookie } });
    expect(overview.json().children[0].name).toBe("Álvaro");
    const exported = await app.inject({
      method: "GET",
      url: "/api/parent/export?childId=1&format=json",
      headers: { cookie: parentCookie },
    });
    expect(exported.body).toContain("Álvaro");
    expect(exported.body).not.toContain("pin_hash");
    const wrong = await app.inject({ method: "POST", url: "/api/login/parent", payload: { pin: "0000" } });
    expect(wrong.statusCode).toBe(401);
    const salud = await app.inject({ method: "GET", url: "/api/salud" });
    expect(salud.statusCode).toBe(200);
    expect(salud.json()).toMatchObject({ ok: true, service: "tutor" });
    await app.close();
  });
});

function cookieOf(header: string | string[] | undefined): string {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  return list.map((value) => value.split(";")[0]).join("; ");
}
