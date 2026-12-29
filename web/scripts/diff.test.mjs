// Checks how two lists of endpoints are compared. Run: node --test "scripts/*.test.mjs"

import assert from "node:assert/strict";
import { test } from "node:test";

import { listDiff } from "../src/diff.ts";

/** The words of a line, without the spaces between them. */
const text = (line) => line.filter((piece) => piece.text.trim()).map((piece) => `${piece.kind}:${piece.text}`);

test("a new wording is paired with the line it replaces", () => {
  const { lines, reworded, unchanged } = listDiff(["Change in HbA1c at week 26", "Body weight"], ["Body weight", "Change in HbA1c at week 52"]);
  assert.equal(lines.length, 1);
  assert.equal(reworded, 1);
  assert.equal(unchanged, 1);
  assert.deepEqual(text(lines[0]), ["same:Change in HbA1c at week", "cut:26", "added:52"]);
});

test("a dropped line is a cut, never a rewording", () => {
  const { lines, reworded, unchanged } = listDiff(["Change in LDL cholesterol", "Coronary artery stenosis"], ["Change in LDL cholesterol"]);
  assert.deepEqual(lines.map(text), [["cut:Coronary artery stenosis"]]);
  assert.equal(reworded, 0);
  assert.equal(unchanged, 1);
});

test("lines with little in common are one cut and one added", () => {
  const { lines, reworded } = listDiff(["Hepatic fat fraction"], ["Number of participants with adverse events"]);
  assert.equal(lines.length, 2);
  assert.equal(reworded, 0);
});

test("a new order alone changes no line", () => {
  assert.deepEqual(listDiff(["A", "B"], ["B", "A"]), { lines: [], reworded: 0, unchanged: 2 });
});
