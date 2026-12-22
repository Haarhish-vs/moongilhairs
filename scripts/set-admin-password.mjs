// Prompts for the admin password with hidden input and stores ONLY the bcrypt hash
// in .env.local (ADMIN_PASSWORD_HASH). Nothing sensitive is printed.
//   npm run admin:password
import bcrypt from "bcryptjs";
import { setEnvValue } from "./env-file.mjs";

function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) return reject(new Error("Run this in an interactive terminal."));
    process.stdout.write(prompt);
    let buf = "";
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    const onData = (ch) => {
      for (const c of ch) {
        if (c === "\u0003") { process.stdout.write("\n"); process.exit(1); }
        if (c === "\r" || c === "\n") {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(buf);
        }
        if (c === "\u007f" || c === "\b") buf = buf.slice(0, -1);
        else buf += c;
      }
    };
    process.stdin.on("data", onData);
  });
}

const pw = await askHidden("Admin password (hidden, min 10 chars): ");
if (pw.length < 10) { console.error("Password too short."); process.exit(1); }
const again = await askHidden("Confirm password: ");
if (pw !== again) { console.error("Passwords do not match."); process.exit(1); }

const hash = await bcrypt.hash(pw, 12);
if (!(await bcrypt.compare(pw, hash))) { console.error("Hash self-check failed."); process.exit(1); }
// "$" must be escaped so Next.js env expansion keeps the hash intact.
setEnvValue("ADMIN_PASSWORD_HASH", hash.replace(/\$/g, "\\$"), { overwrite: true });
console.log("ADMIN_PASSWORD_HASH saved to .env.local (hash only).");
