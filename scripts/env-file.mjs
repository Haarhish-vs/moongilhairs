// Helpers for safely editing .env.local without printing values.
import fs from "node:fs";
import path from "node:path";

export const ENV_PATH = path.resolve(process.cwd(), ".env.local");

export function readEnvFile() {
  return fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";
}

export function getEnvValue(text, key) {
  const m = text.match(new RegExp(`^${key}=(.*)$`, "m"));
  return m ? m[1].trim() : undefined;
}

/** Set key. If overwrite is false, an existing non-empty value is kept. Returns true if changed. */
export function setEnvValue(key, value, { overwrite = false } = {}) {
  let text = readEnvFile();
  const re = new RegExp(`^${key}=(.*)$`, "m");
  const m = text.match(re);
  if (m && m[1].trim() !== "" && !overwrite) return false;
  const line = `${key}=${value}`;
  if (m) text = text.replace(re, () => line);
  else text += (text && !text.endsWith("\n") ? "\n" : "") + line + "\n";
  fs.writeFileSync(ENV_PATH, text, { mode: 0o600 });
  return true;
}
