import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { buildApp } from "./app.ts";

process.on("warning", (warning) => {
  if (warning.name === "ExperimentalWarning" && String(warning.message).includes("SQLite")) return;
  console.warn(warning);
});

function loadEnvFile(): void {
  const file = path.join(process.cwd(), ".env");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 0) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

const port = Number(process.env.PORT || 8741);
const host = process.env.HOST || "0.0.0.0";
const dataPath = process.env.TUTOR_DATA || path.join(process.cwd(), "data", "tutor.db");
const app = await buildApp(dataPath, { logger: true });
await app.listen({ port, host });
