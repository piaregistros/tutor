import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { HttpError } from "./errors.ts";

export function assertPin(pin: unknown): string {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) throw new HttpError(400, "El PIN son 4 números.");
  return pin;
}

export function hashPin(pin: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pin, salt, 32).toString("hex");
  return { hash, salt };
}

export function verifyPin(pin: string, hash: string, salt: string): boolean {
  const actual = scryptSync(pin, salt, 32);
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function newToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function cleanName(name: unknown): string {
  if (typeof name !== "string") throw new HttpError(400, "Escribe un nombre.");
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean.length < 1 || clean.length > 24) throw new HttpError(400, "El nombre tiene que tener entre 1 y 24 letras.");
  if (!/^[\p{L}\p{M} .'-]+$/u.test(clean)) throw new HttpError(400, "Usa letras en el nombre.");
  return clean;
}
