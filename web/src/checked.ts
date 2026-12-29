// An AI summary shown with its check: the four facts the AI has to state along
// with its text, next to what the registry record says, and picked out wherever
// the text mentions them. The pipeline compares them, and any phase or head count
// in the text, before a summary is published (pipeline/ai.py); this only shows it.

import { external, h, type Child } from "./dom";
import { formatInt, phaseBucket, phaseLabel, statusLabel } from "./format";
import { term } from "./glossary";
import { cross, tick } from "./marks";
import { statedAt } from "./stated";
import type { AISummary, Enrollment } from "./types";

export interface RecordFacts {
  phases: string[];
  sponsor: string | null;
  enrollment: Enrollment | null;
  overall_status: string | null;
}

type Facts = AISummary["facts"];

/** The summary's text with each checked fact marked where it is written. */
export function markedSummary(text: string, facts: Facts): Child[] {
  const out: Child[] = [];
  let at = 0;
  for (const [start, end] of statedAt(text, [facts.phase, facts.sponsor, facts.enrollment, facts.status])) {
    out.push(text.slice(at, start), h("mark", { class: "checked-fact" }, text.slice(start, end)));
    at = end;
  }
  out.push(text.slice(at));
  return out;
}

/** Facts as they were stated, each beside what it should be: a tick where they agree, a cross where they do not. */
export function checkTable(rows: [name: Child, said: string, right: string][], heads: [string, string]): HTMLElement {
  const table = h(
    "table",
    // The roles are spelled out because a narrow column lays the rows out as a grid.
    { class: "fact-check", role: "table" },
    h(
      "thead",
      { role: "rowgroup" },
      h("tr", { role: "row" }, h("th", { scope: "col", role: "columnheader" }, h("span", { class: "sr-only" }, "Fact")), heads.map((head) => h("th", { scope: "col", role: "columnheader" }, head))),
    ),
    h(
      "tbody",
      { role: "rowgroup" },
      rows.map(([name, said, right]) => {
        const same = said.toLowerCase() === right.toLowerCase();
        return h(
          "tr",
          { role: "row" },
          h("th", { scope: "row", role: "rowheader" }, name),
          h("td", { role: "cell" }, said),
          h("td", { role: "cell" }, h("span", { class: "fact-match" }, same ? tick(15) : cross(13), h("span", { class: "sr-only" }, same ? "matches: " : "does not match: "), right)),
        );
      }),
    ),
  );
  return h("div", { class: "fact-box" }, table);
}

/** The four facts, each as the AI stated it and as the record has it. */
export function factCheck(facts: Facts, record: RecordFacts): HTMLElement {
  return checkTable(
    [
      [term("phase"), facts.phase, phaseLabel(phaseBucket(record.phases))],
      [term("sponsor"), facts.sponsor ?? "not listed", record.sponsor ?? "not listed"],
      [term("enrollment"), facts.enrollment === null ? "not listed" : formatInt(facts.enrollment), record.enrollment ? formatInt(record.enrollment.count) : "not listed"],
      [term("status"), facts.status, statusLabel(record.overall_status)],
    ],
    ["The AI stated", "The registry says"],
  );
}

/** The note that goes with every AI summary, wherever one appears. */
export function aiNote(registryUrl: string): HTMLElement {
  return h(
    "p",
    { class: "ai-note" },
    "Summaries are generated from the official registry record; verify on ",
    external(registryUrl, null, "ClinicalTrials.gov"),
    ".",
  );
}
