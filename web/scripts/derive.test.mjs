// Run with `node --test scripts/` (part of `npm run check`).
import assert from "node:assert/strict";
import { test } from "node:test";
import { areaMask, compareMarks, markOf, packMarks, unpackMarks } from "../src/notation.ts";
import {
  daysFrom,
  deriveDrugActivity,
  deriveFields,
  deriveHistory,
  derivePlaces,
  deriveSiteMoves,
  factsInText,
  pickExample,
  shipSummary,
  uniqueChanges,
} from "./derive.mjs";

const AREAS = ["glp1", "t2d", "lipids"];
const change = (type, old_value, new_value) => ({ type, old_value, new_value });
const site = (lat, lon, status, country = "France") => ({ lat, lon, status, country });
const trial = (nct_id, extra = {}) => ({
  nct_id,
  title: `Trial ${nct_id}`,
  phases: ["PHASE3"],
  overall_status: "RECRUITING",
  enrollment: { count: 100, type: "ESTIMATED" },
  sponsor: "Acme",
  sponsor_class: "INDUSTRY",
  collections: ["glp1"],
  content_hash: "h",
  in_watchlist: true,
  sites: [],
  ...extra,
});
const event = (change_id, nct_id, type, collection, detected_date, old_value = null, new_value = null) => ({
  id: `${collection}:${change_id}`, change_id, nct_id, type, collection, detected_date, field: "f", brief_title: "T", old_value, new_value,
});

test("a mark says what changed and which way", () => {
  const count = (n, type = "ESTIMATED") => ({ count: n, type });
  assert.equal(markOf(change("enrollment_change", count(100), count(120))), "^");
  assert.equal(markOf(change("enrollment_change", count(100), count(80))), "v");
  assert.equal(markOf(change("enrollment_change", count(100), count(100, "ACTUAL"))), "=");
  const day = (date, type = "ESTIMATED") => ({ date, type });
  assert.equal(markOf(change("date_change", day("2026-03"), day("2026-04-01"))), ">");
  assert.equal(markOf(change("date_change", day("2026-03-02"), day("2026-03"))), "<");
  assert.equal(markOf(change("date_change", day("2026-03"), day("2026-03-01", "ACTUAL"))), "~", "a month means its first day");
  assert.equal(markOf(change("date_change", null, day("2026-03"))), "~");
  assert.equal(markOf(change("site_added", null, [])) + markOf(change("site_removed", [], null)), "+-");
});

test("marks survive packing, and stack by area and then by kind", () => {
  const marks = [
    { mark: "+", mask: 1 },
    { mark: "o", mask: 3 },
    { mark: "o", mask: 2 },
    { mark: "c", mask: 1 },
  ].sort(compareMarks);
  assert.equal(packMarks(marks), "c1+1o2o3", "a change in two areas goes last");
  assert.deepEqual(unpackMarks("c1+1o2o3"), marks);
  assert.equal(areaMask(["lipids", "glp1"], AREAS), 5);
});

test("a change listed in two areas is one change", () => {
  const events = [event("a", "NCT1", "status_change", "t2d", "2026-01-02"), event("a", "NCT1", "status_change", "glp1", "2026-01-02")];
  const [only, ...rest] = uniqueChanges(events, new Map([["NCT1", trial("NCT1")]]), AREAS);
  assert.equal(rest.length, 0);
  assert.deepEqual(only.areas, ["glp1", "t2d"]);
  assert.equal(only.sponsor, "Acme");
});

test("history has every day since tracking started, and day files match their marks", () => {
  const trials = new Map([["NCT1", trial("NCT1")], ["NCT2", trial("NCT2")]]);
  const events = [
    event("a", "NCT1", "site_added", "glp1", "2026-01-04", null, []),
    event("b", "NCT2", "new_trial", "glp1", "2026-01-04"),
  ];
  const { days, files } = deriveHistory(uniqueChanges(events, trials, AREAS), AREAS, "2026-01-02", "2026-01-05");
  assert.deepEqual(days, [["2026-01-03", ""], ["2026-01-04", "o1+1"], ["2026-01-05", ""]]);
  assert.deepEqual([...files.keys()], ["2026-01-04"]);
  assert.deepEqual(files.get("2026-01-04").changes.map((c) => markOf(c)), ["o", "+"]);
  assert.deepEqual(daysFrom("2026-02-27", "2026-03-01"), ["2026-02-27", "2026-02-28", "2026-03-01"]);
});

test("places count each trial once per place, and recruiting only where the site is", () => {
  const trials = new Map(
    [
      trial("NCT1", { sites: [site(48.85, 2.35, "RECRUITING"), site(48.851, 2.352, "COMPLETED"), site(45, 5, "COMPLETED")] }),
      trial("NCT2", { collections: ["glp1", "t2d"], overall_status: "COMPLETED", sites: [site(48.85, 2.35, "RECRUITING")] }),
      trial("NCT3", { in_watchlist: false, sites: [site(10, 10, "RECRUITING")] }),
      trial("NCT4", { sites: [site(null, null, "RECRUITING")] }),
    ].map((t) => [t.nct_id, t]),
  );
  const { file, index } = derivePlaces(trials, AREAS);
  assert.deepEqual(file.lat, [4885, 4500]);
  assert.deepEqual([file.any, file.open], [[2, 1], [1, 0]]);
  assert.deepEqual(file.by_area[1], { any: [1, 0], open: [0, 0] });
  assert.equal(file.recruiting_trials, 1);

  const changes = [{ nct_id: "NCT2", detected_date: "2026-01-01" }, { nct_id: "NCT9", detected_date: "2026-01-02" }];
  const activity = deriveDrugActivity({ id: "d", trials: [{ nct_id: "NCT1" }, { nct_id: "NCT2" }] }, changes, trials, index);
  assert.deepEqual(activity.places, [[0, 2, 1], [1, 1, 0]]);
  assert.deepEqual(activity.changes.map((c) => c.nct_id), ["NCT2"]);
});

test("fields count open trials by phase", () => {
  const row = (phases, overall_status) => ({ phases, overall_status });
  const fields = deriveFields([
    { id: "glp1", by_phase: [{ phase: "PHASE2/PHASE3", count: 2 }, { phase: "NA", count: 1 }], trials: [row(["PHASE2", "PHASE3"], "RECRUITING"), row(["PHASE2", "PHASE3"], "NOT_YET_RECRUITING"), row([], "COMPLETED")] },
  ]);
  assert.deepEqual(fields.glp1, [["PHASE2/PHASE3", 2, 1, 1], ["NA", 1, 0, 0]]);
});

test("the example is the largest trial whose current summary states every checked fact", () => {
  const facts = { phase: "Phase 3", sponsor: "Acme", enrollment: 500, status: "Recruiting" };
  const good = "Acme runs this Phase 3 trial. It is recruiting 500 people.";
  assert.deepEqual(factsInText(good, facts).sponsor, [0, 4]);
  assert.equal(factsInText("Acme runs this Phase 3 trial.", facts), null);
  const size = (count) => ({ enrollment: { count, type: "ESTIMATED" } });
  const trials = new Map(
    [trial("NCT1", size(500)), trial("NCT2", size(900)), trial("NCT3", size(800)), trial("NCT4", { ...size(990), sponsor_class: "OTHER" })].map((t) => [t.nct_id, t]),
  );
  const summary = (nct_id, content_hash = "h", text = good) => [nct_id, { nct_id, content_hash, summary: text, facts }];
  const summaries = new Map([summary("NCT1"), summary("NCT2", "old"), summary("NCT3", "h", "No facts here."), summary("NCT4")]);
  assert.equal(pickExample(trials, summaries).nct_id, "NCT1", "a stale summary, one missing a fact and a non-industry trial are passed over");
  assert.equal(pickExample(trials, new Map()), null);
});

test("a summary of an older record leaves its text behind", () => {
  const summary = { schema_version: 1, nct_id: "NCT1", content_hash: "h", summary: "Text.", facts: {} };
  assert.equal(shipSummary(summary, trial("NCT1")), summary);
  const marker = { schema_version: 1, nct_id: "NCT1", content_hash: "h" };
  assert.deepEqual(shipSummary(summary, trial("NCT1", { content_hash: "new" })), marker);
  assert.deepEqual(shipSummary(summary, undefined), marker);
});

test("site moves count every site once, by country and by area", () => {
  const trials = new Map([["NCT1", trial("NCT1")], ["NCT2", trial("NCT2")]]);
  const spain = { city: "Madrid", country: "Spain" };
  const events = [
    event("a", "NCT1", "site_added", "glp1", "2026-01-04", null, [spain, spain, { city: "Lima", country: "Peru" }]),
    event("b", "NCT2", "site_added", "glp1", "2026-01-05", null, [spain]),
    event("b", "NCT2", "site_added", "t2d", "2026-01-05", null, [spain]),
    event("c", "NCT1", "site_removed", "glp1", "2026-01-05", [{ city: null, country: null }]),
    event("d", "NCT1", "site_added", "glp1", "2026-01-01", null, [spain]),
  ];
  assert.deepEqual(deriveSiteMoves(uniqueChanges(events, trials, AREAS), AREAS, "2026-01-02"), [
    ["Spain", [2, 0, 0, 1], [0, 0, 0, 0]],
    ["Peru", [1, 0, 0, 0], [0, 0, 0, 0]],
    ["Country not listed", [0, 0, 0, 0], [1, 0, 0, 0]],
  ]);
});

test("a site respelled in the registry is neither added nor removed", () => {
  const site = (facility, city) => ({ facility, city, country: "Germany" });
  const trials = new Map([["NCT1", trial("NCT1")]]);
  const events = [
    event("a", "NCT1", "site_added", "glp1", "2026-01-04", null, [site("Zentrum für Studien", "Ulm"), site("New clinic", "Ulm"), site("Praxis", "Bonn")]),
    event("b", "NCT1", "site_removed", "glp1", "2026-01-04", [site("Zentrum fuer Studien", "Ulm")]),
  ];
  assert.deepEqual(deriveSiteMoves(uniqueChanges(events, trials, AREAS), AREAS, "2026-01-02"), [["Germany", [2, 0, 0, 0], [0, 0, 0, 0]]]);
});
