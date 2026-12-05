import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { hashToken, newToken } from "./auth.ts";
import { now } from "./clock.ts";
import {
  addChild,
  answerPlacement,
  changeParentPin,
  checkChildPin,
  checkParentPin,
  childHome,
  childRecords,
  confirmPlacement,
  deleteChild,
  exportChild,
  listPicker,
  moveChild,
  needsSetup,
  openLevelTest,
  openPractice,
  parentChild,
  parentOverview,
  setTimeZone,
  setupFamily,
  startPlacement,
  submitLevelTest,
  submitPractice,
  updateChild,
  type AnswerInput,
  type MoveInput,
} from "./domain.ts";
import { openDatabase } from "./db.ts";
import { HttpError } from "./errors.ts";

const fails = new Map<string, { count: number; until: number }>();

function guard(key: string): void {
  const row = fails.get(key);
  if (row && row.count >= 8 && row.until > now()) {
    throw new HttpError(429, "Espera un momento y vuelve a intentarlo.");
  }
}

function noteFailure(key: string): void {
  const row = fails.get(key) ?? { count: 0, until: 0 };
  row.count += 1;
  if (row.count >= 8) row.until = now() + 60_000;
  fails.set(key, row);
}

function noteSuccess(key: string): void {
  fails.delete(key);
}

export async function buildApp(dataPath: string, options?: { logger?: boolean }) {
  setTimeZone(process.env.TUTOR_TZ || "Europe/Madrid");
  const db = openDatabase(dataPath);
  const app = Fastify({ logger: options?.logger ?? false, trustProxy: true });
  await app.register(cookie);
  app.addHook("onClose", async () => {
    db.close();
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.status).send({ error: error.message, code: error.code });
    }
    request.log.error(error);
    return reply.code(500).send({ error: "Ha fallado algo. Inténtalo otra vez." });
  });

  const secure = process.env.TUTOR_COOKIE_SECURE === "1";
  const cookieBase = { httpOnly: true, sameSite: "lax" as const, path: "/", secure, maxAge: 60 * 60 * 24 * 60 };

  function issue(role: "parent" | "child", childId: number | null): string {
    const token = newToken();
    db.run(
      "INSERT INTO auth_sessions (token_hash, role, child_id, expires_at) VALUES (?, ?, ?, ?)",
      hashToken(token),
      role,
      childId,
      now() + cookieBase.maxAge * 1000,
    );
    return token;
  }

  function session(token: string | undefined, role: "parent" | "child"): { childId: number | null } | null {
    if (!token) return null;
    const row = db.get<{ role: string; child_id: number | null; expires_at: number }>(
      "SELECT role, child_id, expires_at FROM auth_sessions WHERE token_hash = ?",
      hashToken(token),
    );
    if (!row || row.role !== role) return null;
    if (row.expires_at < now()) {
      db.run("DELETE FROM auth_sessions WHERE token_hash = ?", hashToken(token));
      return null;
    }
    return { childId: row.child_id };
  }

  function requireChild(request: FastifyRequest): number {
    const found = session(request.cookies.tutor_child, "child");
    if (!found?.childId) throw new HttpError(401, "Elige quién practica.", "auth");
    return found.childId;
  }

  function requireParent(request: FastifyRequest): void {
    if (!session(request.cookies.tutor_parent, "parent")) throw new HttpError(401, "Hace falta el PIN de la familia.", "auth");
  }

  function clearAuth(reply: FastifyReply, request: FastifyRequest, scope: "parent" | "child" | "all"): void {
    if (scope === "parent" || scope === "all") {
      const token = request.cookies.tutor_parent;
      if (token) db.run("DELETE FROM auth_sessions WHERE token_hash = ?", hashToken(token));
      reply.clearCookie("tutor_parent", { path: "/" });
    }
    if (scope === "child" || scope === "all") {
      const token = request.cookies.tutor_child;
      if (token) db.run("DELETE FROM auth_sessions WHERE token_hash = ?", hashToken(token));
      reply.clearCookie("tutor_child", { path: "/" });
    }
  }

  app.get("/api/health", async () => ({ ok: true, service: "tutor" }));
  app.get("/api/salud", async () => ({ ok: true, service: "tutor" }));

  app.get("/api/bootstrap", async () => ({
    needsSetup: needsSetup(db),
    children: needsSetup(db) ? [] : listPicker(db),
  }));

  app.post("/api/setup", async (request, reply) => {
    const body = bodyOf(request);
    const childId = setupFamily(db, String(body.pin ?? ""), String(body.name ?? ""), String(body.avatar ?? ""));
    reply.setCookie("tutor_child", issue("child", childId), cookieBase);
    return { childId };
  });

  app.post("/api/login/parent", async (request, reply) => {
    const key = "parent";
    guard(key);
    try {
      checkParentPin(db, String(bodyOf(request).pin ?? ""));
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) noteFailure(key);
      throw error;
    }
    noteSuccess(key);
    reply.setCookie("tutor_parent", issue("parent", null), cookieBase);
    return { ok: true };
  });

  app.post("/api/login/child", async (request, reply) => {
    const body = bodyOf(request);
    const childId = Number(body.childId);
    const key = `child:${childId}`;
    guard(key);
    try {
      checkChildPin(db, childId, body.pin ?? "");
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) noteFailure(key);
      throw error;
    }
    noteSuccess(key);
    reply.setCookie("tutor_child", issue("child", childId), cookieBase);
    return { childId };
  });

  app.post("/api/logout", async (request, reply) => {
    const scope = bodyOf(request).scope;
    clearAuth(reply, request, scope === "parent" || scope === "child" ? scope : "all");
    return { ok: true };
  });

  app.get("/api/child/home", async (request) => childHome(db, requireChild(request)));
  app.get("/api/child/records", async (request) => childRecords(db, requireChild(request)));
  app.post("/api/child/sheet", async (request) => openPractice(db, requireChild(request)));
  app.post("/api/child/sheet/:id/submit", async (request) => {
    const childId = requireChild(request);
    const body = bodyOf(request);
    return submitPractice(db, childId, numberParam(request, "id"), asAnswers(body.answers), Number(body.elapsedMs ?? 0));
  });
  app.post("/api/child/level-test/start", async (request) => openLevelTest(db, requireChild(request)));
  app.post("/api/child/level-test/:id/submit", async (request) => {
    const childId = requireChild(request);
    const body = bodyOf(request);
    return submitLevelTest(db, childId, numberParam(request, "id"), asAnswers(body.answers), Number(body.elapsedMs ?? 0));
  });
  app.post("/api/child/placement/start", async (request) => startPlacement(db, requireChild(request)));
  app.post("/api/child/placement/answer", async (request) => {
    const body = bodyOf(request);
    const fields = Array.isArray(body.fields)
      ? body.fields.filter((item): item is { key: string; value: number | null } => {
          if (!item || typeof item !== "object") return false;
          const field = item as { key?: unknown; value?: unknown };
          return typeof field.key === "string" && (field.value == null || typeof field.value === "number");
        })
      : undefined;
    return answerPlacement(db, requireChild(request), typeof body.value === "number" ? body.value : null, fields);
  });
  app.post("/api/child/placement/confirm", async (request, reply) => {
    const childId = requireChild(request);
    const body = bodyOf(request);
    const key = "parent";
    guard(key);
    try {
      checkParentPin(db, String(body.pin ?? ""));
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) noteFailure(key);
      throw error;
    }
    noteSuccess(key);
    reply.setCookie("tutor_parent", issue("parent", null), cookieBase);
    return confirmPlacement(db, childId, String(body.level ?? ""), Number(body.setIndex));
  });
  app.post("/api/child/review", async (request) => moveChild(db, requireChild(request), { action: "review" }));

  app.get("/api/parent/overview", async (request) => {
    requireParent(request);
    return { children: parentOverview(db) };
  });
  app.get("/api/parent/children/:id", async (request) => {
    requireParent(request);
    return parentChild(db, numberParam(request, "id"));
  });
  app.post("/api/parent/children", async (request) => {
    requireParent(request);
    const body = bodyOf(request);
    const id = addChild(db, String(body.name ?? ""), String(body.avatar ?? ""), typeof body.pin === "string" ? body.pin : null);
    return { id };
  });
  app.put("/api/parent/children/:id", async (request) => {
    requireParent(request);
    const body = bodyOf(request);
    updateChild(db, numberParam(request, "id"), {
      name: typeof body.name === "string" ? body.name : undefined,
      avatar: typeof body.avatar === "string" ? body.avatar : undefined,
      pin: typeof body.pin === "string" ? body.pin : undefined,
      clearPin: body.clearPin === true,
      settings: body.settings,
    });
    return { ok: true };
  });
  app.post("/api/parent/children/:id/move", async (request) => {
    requireParent(request);
    return moveChild(db, numberParam(request, "id"), asMove(bodyOf(request)));
  });
  app.post("/api/parent/children/:id/delete", async (request) => {
    requireParent(request);
    deleteChild(db, numberParam(request, "id"), String(bodyOf(request).name ?? ""));
    return { ok: true };
  });
  app.post("/api/parent/pin", async (request) => {
    requireParent(request);
    const body = bodyOf(request);
    changeParentPin(db, String(body.current ?? ""), String(body.next ?? ""));
    return { ok: true };
  });
  app.get("/api/parent/export", async (request, reply) => {
    requireParent(request);
    const query = request.query as { childId?: string; format?: string };
    const file = exportChild(db, Number(query.childId), query.format === "csv" ? "csv" : "json");
    reply.header("Content-Disposition", `attachment; filename="${file.filename}"`);
    return reply.type(file.type).send(file.body);
  });

  const clientDir = path.join(process.cwd(), "dist/client");
  if (existsSync(clientDir)) {
    await app.register(fastifyStatic, { root: clientDir });
  }
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api")) return reply.code(404).send({ error: "No encontrado" });
    const index = path.join(clientDir, "index.html");
    if (!existsSync(index)) return reply.code(404).send({ error: "No encontrado" });
    return reply.type("text/html; charset=utf-8").send(readFileSync(index));
  });

  return app;
}

function bodyOf(request: FastifyRequest): Record<string, unknown> {
  if (!request.body || typeof request.body !== "object") return {};
  return request.body as Record<string, unknown>;
}

function numberParam(request: FastifyRequest, name: string): number {
  const params = request.params as Record<string, string>;
  const value = Number(params[name]);
  if (!Number.isInteger(value)) throw new HttpError(400, "No encuentro esa página.");
  return value;
}

function asAnswers(value: unknown): AnswerInput[] {
  if (!Array.isArray(value)) throw new HttpError(400, "Faltan las respuestas.");
  return value as AnswerInput[];
}

function asMove(body: Record<string, unknown>): MoveInput {
  const action = body.action;
  if (action === "repeat" || action === "skip" || action === "back" || action === "review") return { action };
  if (action === "jump") return { action, level: String(body.level ?? ""), setIndex: Number(body.setIndex) };
  throw new HttpError(400, "No entiendo ese cambio.");
}
