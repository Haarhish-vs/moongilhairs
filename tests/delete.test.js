import test from "node:test";
import assert from "node:assert/strict";
import { confirmMatches, deleteBodySchema } from "../src/lib/deletion/schema.js";

test("delete confirmation: must equal the record's name or number (case and spacing forgiving)", () => {
  assert.equal(confirmMatches("ORD00012", "ORD00012"), true);
  assert.equal(confirmMatches("  ord00012 ", "ORD00012"), true);
  assert.equal(confirmMatches("Anita   Rao", "Anita Rao"), true);
  assert.equal(confirmMatches("ORD0001", "ORD00012"), false);
  assert.equal(confirmMatches("ORD000123", "ORD00012"), false);
  assert.equal(confirmMatches("", "ORD00012"), false);
  assert.equal(confirmMatches("anything", ""), false);
  assert.equal(confirmMatches(undefined, "X"), false);
});

test("delete body: confirm text required, no other fields", () => {
  assert.equal(deleteBodySchema.safeParse({ confirm: "ORD00012" }).success, true);
  assert.equal(deleteBodySchema.safeParse({ confirm: "   " }).success, false);
  assert.equal(deleteBodySchema.safeParse({}).success, false);
  assert.equal(deleteBodySchema.safeParse({ confirm: "x", force: true }).success, false);
  assert.equal(deleteBodySchema.safeParse(null).success, false);
});
