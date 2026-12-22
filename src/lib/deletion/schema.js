// Delete confirmations. Pure module (unit tested). The server never deletes unless the typed text matches the record.
import { z } from "zod";

export const deleteBodySchema = z.object({ confirm: z.string().trim().min(1, "Type the name shown to confirm").max(200) }).strict();

const norm = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
export const confirmMatches = (typed, label) => norm(label) !== "" && norm(typed) === norm(label);
