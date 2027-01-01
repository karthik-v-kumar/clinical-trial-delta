import assert from "node:assert/strict";
import { test } from "node:test";
import { statedAt } from "../src/stated.ts";

const marked = (text, ...facts) => statedAt(text, facts).map(([a, b]) => text.slice(a, b));

test("a head count is marked where it counts people, not inside another number", () => {
  assert.deepEqual(marked("A 12-week study of adults. It enrolled 12 people.", 12), ["12"]);
  assert.deepEqual(statedAt("A 12-week study of adults. It enrolled 12 people.", [12]), [[39, 41]]);
  assert.deepEqual(marked("Adults 18 years and older took LY-8 for 8 weeks.", 8), []);
  assert.deepEqual(marked("The trial plans to enroll 11,800 participants.", 11800), ["11,800"]);
  assert.deepEqual(marked("The trial plans to enroll 11800 participants.", 11800), ["11800"]);
  assert.deepEqual(marked("It will enroll 40 adults with obesity, not 1,400 participants.", 400), []);
});

test("names and statuses are marked whole, and nothing is marked twice", () => {
  assert.deepEqual(marked("It is run by an investigator at Acme Clinic.", "An investigator at Acme Clinic"), ["an investigator at Acme Clinic"]);
  assert.deepEqual(marked("Merck runs this Phase 2/3 trial, which is Recruiting.", "Phase 2/3", "Merck", null, "Recruiting"), ["Merck", "Phase 2/3", "Recruiting"]);
  assert.deepEqual(marked("Run by Eli Lilly and Company.", "No phase", "Lilly", 5, "Completed"), ["Lilly"]);
  assert.deepEqual(marked("Uncompleted visits are allowed.", "Completed"), []);
});
