// Changes in words: each one is its mark in a tile of the condition's color,
// then what it was and what it is now. A trial that changed in several ways on
// one day is one entry with several lines, like a commit and its diff.

import { h, link, type Child } from "./dom";
import { changeWords, formatDate, formatInt, monthsBetween, phaseBucket, phaseLabel } from "./format";
import { term } from "./glossary";
import { listDiff, type Piece } from "./diff";
import { drawingLine } from "./drawings";
import { arrow, tile } from "./marks";
import { markOf } from "./notation";
import { dotted } from "./ui";
import type { ChangeCore, CollectionSummary, Enrollment, FeedChange, SiteRef } from "./types";

const pieces = (list: Piece[]): Child[] =>
  list.map((p) => (p.kind === "same" ? p.text : h(p.kind === "cut" ? "del" : "ins", null, p.text)));

/** The endpoint's old wording struck out and its new wording marked; `most` lines, for lists of many trials. */
function endpointDiff(change: ChangeCore, most: number): Child {
  const { lines, unchanged } = listDiff((change.old_value ?? []) as string[], (change.new_value ?? []) as string[]);
  const more = lines.length - most;
  const rest = [more > 0 ? `${formatInt(more)} more changed` : "", unchanged ? `${formatInt(unchanged)} unchanged` : ""].filter(Boolean);
  return h(
    "ul",
    { class: "reworded" },
    lines
      .slice(0, most)
      .map((line) => h("li", null, pieces(line), line.every((p) => p.kind === "same") ? h("span", { class: "quiet" }, " (capitals or punctuation only)") : null)),
    rest.length ? h("li", { class: "quiet" }, rest.join(", ")) : null,
  );
}

export interface RowOptions {
  showDate?: boolean;
  /** How many changed endpoints to spell out. */
  endpoints?: number;
}

/** One change as a line: tile, was, now, and the change drawn to scale. */
export function changeRow(change: ChangeCore, colors: string[], { showDate = false, endpoints = 2 }: RowOptions = {}): HTMLElement {
  const words = changeWords(change);
  // "Nov 15, 2027" stays on one line.
  const whole = (text: string) => (change.type === "date_change" ? text.replaceAll(" ", "\u00a0") : text);
  return h(
    "li",
    { class: "change", "data-type": change.type },
    tile(markOf(change), colors, 16),
    h(
      "div",
      { class: "change-body" },
      h(
        "p",
        { class: "change-line" },
        words.subject ? h("span", { class: "change-subject" }, words.subjectTerm ? term(words.subjectTerm, words.subject) : words.subject, " ") : null,
        words.was ? [h("span", { class: "was" }, whole(words.was)), h("span", { class: "sr-only" }, " to "), arrow(18)] : null,
        h("span", { class: "now" }, whole(words.now)),
      ),
      drawingLine(change, colors, words.after),
      change.type === "endpoint_change" ? endpointDiff(change, endpoints) : null,
      words.details.map((line) => h("p", { class: "change-after" }, line)),
      showDate ? h("p", { class: "change-date" }, h("time", { datetime: change.detected_date }, `Seen ${formatDate(change.detected_date)}`)) : null,
    ),
  );
}

// --- which changes matter most ------------------------------------------------------

const STATUS_WEIGHT: Record<string, number> = {
  TERMINATED: 95,
  WITHDRAWN: 95,
  SUSPENDED: 92,
  RECRUITING: 82,
  COMPLETED: 76,
};

/** How much a reader would want to know this first: results and stopped trials, then the rest by size. */
export function changeWeight(change: ChangeCore): number {
  switch (change.type) {
    case "results_posted":
      return 100;
    case "status_change":
      return STATUS_WEIGHT[change.new_value as string] ?? 60;
    case "endpoint_change":
      return 86;
    case "new_trial":
      return 70;
    case "enrollment_change": {
      const before = (change.old_value as Enrollment | null)?.count ?? 0;
      const after = (change.new_value as Enrollment | null)?.count ?? 0;
      if (!before || !after) return 40;
      return 38 + Math.min(42, Math.abs(Math.log2(after / before)) * 45);
    }
    case "date_change": {
      const from = (change.old_value as { date?: string } | null)?.date;
      const to = (change.new_value as { date?: string } | null)?.date;
      return 30 + Math.min(28, Math.abs((from && to && monthsBetween(from, to)) || 0));
    }
    case "site_added":
    case "site_removed": {
      const sites = (change.type === "site_added" ? change.new_value : change.old_value) as SiteRef[] | null;
      return 22 + Math.min(25, sites?.length ?? 0);
    }
  }
}

export interface TrialChanges {
  nct_id: string;
  title: string | null;
  sponsor: string | null;
  phases: string[] | null;
  areas: string[];
  changes: FeedChange[];
}

/** One entry per trial, the most telling first; inside an entry the same order. */
export function byTrial(changes: FeedChange[]): TrialChanges[] {
  const trials = new Map<string, TrialChanges>();
  for (const change of changes) {
    const entry = trials.get(change.nct_id);
    if (entry) entry.changes.push(change);
    else {
      const { nct_id, title, sponsor, phases, areas } = change;
      trials.set(nct_id, { nct_id, title, sponsor, phases, areas, changes: [change] });
    }
  }
  const weigh = (entry: TrialChanges) =>
    Math.max(...entry.changes.map(changeWeight)) + Math.min(entry.changes.length, 6) * 1.5;
  for (const entry of trials.values()) entry.changes.sort((a, b) => changeWeight(b) - changeWeight(a));
  return [...trials.values()].sort((a, b) => weigh(b) - weigh(a) || b.nct_id.localeCompare(a.nct_id));
}

/** A trial and what happened to it: at most `most` changes, the most telling first. */
export function trialEntry(entry: TrialChanges, areas: CollectionSummary[], most = Infinity): HTMLElement {
  const hidden = entry.changes.length - most > 1 ? entry.changes.length - most : 0;
  const mine = areas.filter((a) => entry.areas.includes(a.id));
  const colors = mine.map((a) => a.accent);
  const facts = [
    entry.sponsor,
    entry.phases ? phaseLabel(phaseBucket(entry.phases)) : null,
    mine.map((a) => a.name).join(" and "),
  ];
  return h(
    "li",
    { class: "entry", id: `change-${entry.nct_id}` },
    h("ul", { class: "changes" }, entry.changes.slice(0, entry.changes.length - hidden).map((change) => changeRow(change, colors))),
    hidden ? h("p", { class: "fine entry-more" }, `and ${formatInt(hidden)} more changes`) : null,
    h(
      "div",
      { class: "entry-trial" },
      h("h3", null, link(`/t/${entry.nct_id}`, null, entry.title ?? entry.nct_id)),
      h("p", { class: "fine" }, dotted(facts)),
    ),
  );
}
