// The notation: one mark for each kind of registry change.
//
// This module is pure (no DOM, no imports at run time) because two places need
// exactly the same marks: the pages, and scripts/derive.mjs, which packs each
// day's changes into the compact strings the history plot draws.

import type { DateValue, Enrollment, EventType } from "./types";

/** One character per mark; the direction is part of the mark. */
export type Mark =
  | "o" // new trial
  | "c" // status
  | "d" // primary endpoint
  | "s" // results posted
  | "^" // enrollment up
  | "v" // enrollment down
  | "=" // enrollment: same number, now final (or planned)
  | ">" // date later
  | "<" // date earlier
  | "~" // date: same day, now final (or planned)
  | "+" // sites added
  | "-"; // sites removed

/** The order marks stack in, bottom of a day's column first. */
export const MARK_ORDER = "ocdsv^=<>~-+";

export type Kind = "new" | "status" | "endpoint" | "results" | "enrollment" | "date" | "site-added" | "site-removed";

/** The eight kinds a reader can pick out, in legend order. `marks` are drawn as one sample each. */
export const KINDS: { kind: Kind; name: string; plural: string; marks: Mark[]; meaning: string }[] = [
  { kind: "new", name: "New trial", plural: "New trials", marks: ["o"], meaning: "A trial appeared in the registry" },
  { kind: "status", name: "Status", plural: "Status changes", marks: ["c"], meaning: "Opened, closed, finished or stopped" },
  { kind: "results", name: "Results", plural: "Results posted", marks: ["s"], meaning: "The sponsor posted results" },
  { kind: "endpoint", name: "Endpoint", plural: "Endpoint changes", marks: ["d"], meaning: "Main measure rewritten, added or dropped" },
  { kind: "enrollment", name: "Enrollment", plural: "Enrollment changes", marks: ["^", "v"], meaning: "More or fewer people" },
  { kind: "date", name: "Date", plural: "Date changes", marks: [">", "<"], meaning: "A finish date moved later or earlier" },
  { kind: "site-added", name: "Sites added", plural: "Sites added", marks: ["+"], meaning: "New places to take part" },
  { kind: "site-removed", name: "Sites removed", plural: "Sites removed", marks: ["-"], meaning: "Places dropped from the record" },
];

const KIND_OF: Record<Mark, Kind> = {
  o: "new",
  c: "status",
  d: "endpoint",
  s: "results",
  "^": "enrollment",
  v: "enrollment",
  "=": "enrollment",
  ">": "date",
  "<": "date",
  "~": "date",
  "+": "site-added",
  "-": "site-removed",
};

export const kindOf = (mark: Mark): Kind => KIND_OF[mark];

/** "2026-03" and "2026-03-01" compare as the same day. */
export const fullDate = (date: string): string => (date.length === 7 ? `${date}-01` : date);

/** The mark for one change, including which way it moved. */
export function markOf(change: { type: EventType; old_value: unknown; new_value: unknown }): Mark {
  switch (change.type) {
    case "new_trial":
      return "o";
    case "status_change":
      return "c";
    case "endpoint_change":
      return "d";
    case "results_posted":
      return "s";
    case "site_added":
      return "+";
    case "site_removed":
      return "-";
    case "enrollment_change": {
      const before = (change.old_value as Enrollment | null)?.count ?? 0;
      const after = (change.new_value as Enrollment | null)?.count ?? 0;
      return after > before ? "^" : after < before ? "v" : "=";
    }
    case "date_change": {
      const before = (change.old_value as DateValue | null)?.date;
      const after = (change.new_value as DateValue | null)?.date;
      if (!before || !after) return "~"; // a date was added or cleared, so nothing moved
      const [a, b] = [fullDate(before), fullDate(after)];
      return b > a ? ">" : b < a ? "<" : "~";
    }
  }
}

// --- the compact form -----------------------------------------------------------

/** Which areas a trial is in, one bit per area in the order given: 1, 2, 4, ... */
export function areaMask(collections: string[], areas: string[]): number {
  return areas.reduce((mask, id, i) => (collections.includes(id) ? mask | (1 << i) : mask), 0);
}

const isSingle = (mask: number): boolean => mask !== 0 && (mask & (mask - 1)) === 0;

/** Single areas first, in order; a change in more than one area goes last. */
export function compareMarks(a: { mark: Mark; mask: number }, b: { mark: Mark; mask: number }): number {
  const area = (mask: number) => (isSingle(mask) ? mask : 1 << 20);
  return (
    area(a.mask) - area(b.mask) || MARK_ORDER.indexOf(a.mark) - MARK_ORDER.indexOf(b.mark) || a.mask - b.mask
  );
}

/** Two characters per change: the mark, then its area mask in base 36. */
export const packMarks = (marks: { mark: Mark; mask: number }[]): string =>
  marks.map(({ mark, mask }) => mark + mask.toString(36)).join("");

export function unpackMarks(text: string): { mark: Mark; mask: number }[] {
  const out: { mark: Mark; mask: number }[] = [];
  for (let i = 0; i + 1 < text.length; i += 2) {
    out.push({ mark: text[i] as Mark, mask: parseInt(text[i + 1] as string, 36) });
  }
  return out;
}
