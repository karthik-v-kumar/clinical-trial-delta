// Turning registry codes into plain words, plus date and number formatting.

import { listDiff } from "./diff";
import type { ChangeCore, DateValue, Enrollment, SiteRef } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatInt(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : value.toLocaleString("en-US");
}

/** "2018-06-04" -> "Jun 4, 2018"; "2027-06" -> "Jun 2027". No timezone math. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  const name = MONTHS[Number(month) - 1];
  if (!year || !name) return value;
  return day ? `${name} ${Number(day)}, ${year}` : `${name} ${year}`;
}

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-28" -> "December 28", with the year when it is not `thisYear`. */
export function longDay(date: string, thisYear = date.slice(0, 4)): string {
  const [year, month, day] = date.split("-");
  return `${LONG_MONTHS[Number(month) - 1] ?? month} ${Number(day)}${year === thisYear ? "" : `, ${year}`}`;
}

/** "2026-12-28" -> "Dec 28", for axes. */
export function shortDay(date: string): string {
  const [, month, day] = date.split("-");
  return `${MONTHS[Number(month) - 1] ?? month} ${Number(day)}`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatInt(count)} ${count === 1 ? one : many}`;
}

/** SOME_CODE -> "Some code", for codes we have no nicer wording for. */
export function sentenceCase(code: string | null | undefined): string {
  if (!code) return "—";
  const words = code.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// --- status ------------------------------------------------------------------

export const STATUS_ORDER = [
  "NOT_YET_RECRUITING",
  "RECRUITING",
  "ENROLLING_BY_INVITATION",
  "ACTIVE_NOT_RECRUITING",
  "SUSPENDED",
  "TERMINATED",
  "COMPLETED",
  "WITHDRAWN",
  "UNKNOWN",
];

const STATUS_LABELS: Record<string, string> = {
  NOT_YET_RECRUITING: "Not yet recruiting",
  RECRUITING: "Recruiting",
  ENROLLING_BY_INVITATION: "Enrolling by invitation",
  ACTIVE_NOT_RECRUITING: "Active, not recruiting",
  SUSPENDED: "Suspended",
  TERMINATED: "Terminated",
  COMPLETED: "Completed",
  WITHDRAWN: "Withdrawn",
  UNKNOWN: "Unknown status",
};

export function statusLabel(status: string | null | undefined): string {
  if (!status) return "Status not given";
  return STATUS_LABELS[status] ?? sentenceCase(status);
}

export function statusTermKey(status: string | null | undefined): string {
  return status && STATUS_LABELS[status] ? `status-${status.toLowerCase()}` : "status";
}

// --- phase -------------------------------------------------------------------

export const PHASE_ORDER = [
  "EARLY_PHASE1",
  "PHASE1",
  "PHASE1/PHASE2",
  "PHASE2",
  "PHASE2/PHASE3",
  "PHASE3",
  "PHASE4",
  "NA",
];

const PHASE_INFO: Record<string, { label: string; short: string; term: string }> = {
  EARLY_PHASE1: { label: "Early Phase 1", short: "Early 1", term: "phase-early1" },
  PHASE1: { label: "Phase 1", short: "1", term: "phase-1" },
  "PHASE1/PHASE2": { label: "Phase 1/2", short: "1/2", term: "phase-1-2" },
  PHASE2: { label: "Phase 2", short: "2", term: "phase-2" },
  "PHASE2/PHASE3": { label: "Phase 2/3", short: "2/3", term: "phase-2-3" },
  PHASE3: { label: "Phase 3", short: "3", term: "phase-3" },
  PHASE4: { label: "Phase 4", short: "4", term: "phase-4" },
  NA: { label: "No phase", short: "None", term: "phase-na" },
};

/** The bucket key the pipeline uses: ["PHASE2","PHASE3"] -> "PHASE2/PHASE3". */
export function phaseBucket(phases: string[] | null | undefined): string {
  const real = (phases ?? []).filter((p) => p !== "NA");
  return real.length ? real.join("/") : "NA";
}

export function phaseLabel(bucket: string): string {
  return PHASE_INFO[bucket]?.label ?? sentenceCase(bucket);
}

export function phaseShort(bucket: string): string {
  return PHASE_INFO[bucket]?.short ?? sentenceCase(bucket);
}

export function phaseTermKey(bucket: string): string {
  return PHASE_INFO[bucket]?.term ?? "phase";
}

export function phaseRank(bucket: string): number {
  const index = PHASE_ORDER.indexOf(bucket);
  return index === -1 ? PHASE_ORDER.length : index;
}

// --- design ------------------------------------------------------------------

const MASKING: Record<string, string> = {
  NONE: "Open label (no masking)",
  SINGLE: "Single-blind",
  DOUBLE: "Double-blind",
  TRIPLE: "Triple-blind",
  QUADRUPLE: "Quadruple-blind",
};
const WHO_MASKED: Record<string, string> = {
  PARTICIPANT: "participants",
  CARE_PROVIDER: "care providers",
  INVESTIGATOR: "investigators",
  OUTCOMES_ASSESSOR: "the people assessing results",
};
const ALLOCATION: Record<string, string> = {
  RANDOMIZED: "Randomized",
  NON_RANDOMIZED: "Not randomized",
  NA: "Single group (no assignment)",
};
const MODEL: Record<string, string> = {
  SINGLE_GROUP: "Single group",
  PARALLEL: "Parallel groups",
  CROSSOVER: "Crossover (each person gets every treatment in turn)",
  FACTORIAL: "Factorial (treatments tested in combination)",
  SEQUENTIAL: "Sequential groups",
};
const INTERVENTION_TYPE: Record<string, string> = {
  DRUG: "Drug",
  DEVICE: "Device",
  BIOLOGICAL: "Biological",
  PROCEDURE: "Procedure",
  RADIATION: "Radiation",
  BEHAVIORAL: "Behavioral",
  GENETIC: "Genetic",
  DIETARY_SUPPLEMENT: "Dietary supplement",
  COMBINATION_PRODUCT: "Combination product",
  DIAGNOSTIC_TEST: "Diagnostic test",
  OTHER: "Other",
};
const ARM_TYPE: Record<string, string> = {
  EXPERIMENTAL: "Experimental",
  ACTIVE_COMPARATOR: "Active comparator",
  PLACEBO_COMPARATOR: "Placebo comparator",
  SHAM_COMPARATOR: "Sham comparator",
  NO_INTERVENTION: "No intervention",
  OTHER: "Other",
};
const SPONSOR_CLASS: Record<string, string> = {
  INDUSTRY: "Industry",
  NIH: "U.S. National Institutes of Health",
  FED: "U.S. federal agency",
  OTHER_GOV: "Government",
  NETWORK: "Research network",
  OTHER: "University, hospital or other",
  UNKNOWN: "Unknown",
};
const SEX: Record<string, string> = { ALL: "All sexes", FEMALE: "Female only", MALE: "Male only" };

const lookup = (map: Record<string, string>) => (code: string | null | undefined) =>
  code ? (map[code] ?? sentenceCase(code)) : "—";

export const maskingLabel = lookup(MASKING);
export const allocationLabel = lookup(ALLOCATION);
export const modelLabel = lookup(MODEL);
export const interventionTypeLabel = lookup(INTERVENTION_TYPE);
export const armTypeLabel = lookup(ARM_TYPE);
export const sexLabel = lookup(SEX);

/** What kind of organization a sponsor is, to follow its name. Nothing for a person: "An individual" has said it. */
export const sponsorKind = (code: string | null | undefined): string | null =>
  code && code !== "INDIV" ? lookup(SPONSOR_CLASS)(code).replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase()) : null;

/** A sponsor inside a sentence: "an investigator at…", while an organization keeps its capital. */
export const sponsorInSentence = (name: string): string => name.replace(/^An (?=investigator at |individual$)/, "an ");

export function whoMaskedLabel(who: string[]): string {
  return who.map((w) => WHO_MASKED[w] ?? sentenceCase(w).toLowerCase()).join(", ");
}

export function estimatedOrActual(type: string | null | undefined): string {
  if (type === "ACTUAL") return "actual";
  if (type === "ESTIMATED") return "estimated";
  return "";
}

export function formatDateValue(value: DateValue | null | undefined): string {
  if (!value?.date) return "—";
  const kind = estimatedOrActual(value.type);
  return kind ? `${formatDate(value.date)} (${kind})` : formatDate(value.date);
}

export function formatEnrollment(value: Enrollment | null | undefined): string {
  if (!value) return "—";
  const kind = value.type === "ACTUAL" ? "actual" : value.type === "ESTIMATED" ? "target" : "";
  return `${plural(value.count, "person", "people")}${kind ? ` (${kind})` : ""}`;
}

// --- sites -------------------------------------------------------------------

/** Stands in for a doctor's name where a study site goes by one (pipeline/people.py). */
export const DOCTORS_OFFICE = "A doctor's office";

// --- changes -----------------------------------------------------------------

function placeName(site: SiteRef): string {
  return [site.city, site.state ?? site.country].filter(Boolean).join(", ") || site.facility || "unnamed site";
}

function listPlaces(sites: SiteRef[]): string {
  const names = [...new Set(sites.map(placeName))];
  const shown = names.slice(0, 3).join("; ");
  return names.length > 3 ? `${shown}; and ${formatInt(names.length - 3)} more` : shown;
}

export function monthsBetween(from: string, to: string): number | null {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  if (!fy || !fm || !ty || !tm) return null;
  return (ty - fy) * 12 + (tm - fm);
}

/** One change in words: what it was, what it is now, and what that means. */
export interface ChangeWords {
  /** What moved, when the values alone do not say ("Primary completion"). */
  subject: string | null;
  subjectTerm?: string;
  was: string | null;
  now: string;
  /** Finishes the line: "3 months later", "Boston; Houston". */
  after: string | null;
  details: string[];
}

export function changeWords(change: ChangeCore): ChangeWords {
  const context = change.context ?? {};
  const words = (now: string, rest: Partial<ChangeWords> = {}): ChangeWords => ({
    subject: null,
    was: null,
    after: null,
    details: [],
    now,
    ...rest,
  });
  switch (change.type) {
    case "new_trial": {
      const info = (change.new_value ?? {}) as { overall_status?: string; first_posted?: string };
      const facts = [
        info.overall_status ? statusLabel(info.overall_status).toLowerCase() : "",
        info.first_posted ? `first posted ${formatDate(info.first_posted)}` : "",
      ].filter(Boolean);
      return words("New trial", { after: facts.join(", ") || null });
    }
    case "status_change":
      return words(statusLabel(change.new_value as string), {
        was: statusLabel(change.old_value as string),
        details: context["why_stopped"] ? [`Reason given: ${registryText(String(context["why_stopped"]))}`] : [],
      });
    case "enrollment_change": {
      const before = change.old_value as Enrollment | null;
      const after = change.new_value as Enrollment | null;
      const kind = (value: Enrollment | null) => (value?.type === "ACTUAL" ? "enrolled" : "planned");
      if (!before || !after) {
        const value = after ?? before;
        return words(after ? `${formatInt(value?.count)} ${kind(value)}` : "Enrollment removed from the record");
      }
      const same = before.count === after.count;
      if (same && before.type !== after.type) {
        return words(`${plural(after.count, "person", "people")} ${kind(after)}`, {
          after: after.type === "ACTUAL" ? "exactly as planned" : "now listed as a plan",
        });
      }
      return words(`${plural(after.count, "person", "people")} ${kind(after)}`, {
        was: before.type === after.type ? formatInt(before.count) : `${formatInt(before.count)} ${kind(before)}`,
      });
    }
    case "endpoint_change": {
      const before = (change.old_value ?? []) as string[];
      const after = (change.new_value ?? []) as string[];
      if (before.length !== after.length) {
        return words(formatInt(after.length), { subject: "Primary endpoints", subjectTerm: "primary-endpoint", was: formatInt(before.length) });
      }
      const { lines, reworded } = listDiff(before, after);
      const what = !lines.length ? "reordered" : reworded === lines.length ? "reworded" : "changed";
      return words(what, { subject: after.length === 1 ? "Primary endpoint" : "Primary endpoints", subjectTerm: "primary-endpoint" });
    }
    case "site_added": {
      const sites = (change.new_value ?? []) as SiteRef[];
      return words(`${plural(sites.length, "site")} added`, { after: listPlaces(sites) + siteTotal(context) });
    }
    case "site_removed": {
      const sites = (change.old_value ?? []) as SiteRef[];
      return words(`${plural(sites.length, "site")} removed`, { after: listPlaces(sites) + siteTotal(context) });
    }
    case "date_change": {
      const before = change.old_value as DateValue | null;
      const after = change.new_value as DateValue | null;
      const primary = change.field === "primary_completion_date";
      const subject = {
        subject: primary ? "Primary completion" : "Completion",
        subjectTerm: primary ? "primary-completion" : "completion",
      };
      if (!before?.date || !after?.date) {
        return after?.date
          ? words(formatDate(after.date), { ...subject, after: "date added" })
          : words("date removed", { ...subject, was: formatDate(before?.date) });
      }
      const final = after.type === "ACTUAL" && before.type !== "ACTUAL";
      const months = monthsBetween(before.date, after.date);
      const exact = before.date.length === 10 && after.date.length === 10;
      const days = exact ? daysBetween(before.date, after.date) : 0;
      // Under a month, say it in days: Sep 28 to Oct 3 is five days, not "a month".
      const [gap, unit] = exact && Math.abs(days) < 28 ? [days, "day"] : [months ?? 0, "month"];
      const moved = gap ? `${plural(Math.abs(gap), unit)} ${gap > 0 ? "later" : "earlier"}` : null;
      if (formatDate(before.date) === formatDate(after.date)) {
        return words(formatDate(after.date), { ...subject, after: final ? "reached on the planned date" : "now an estimate" });
      }
      return words(formatDate(after.date), {
        ...subject,
        was: formatDate(before.date),
        after: [moved, final ? "now reached" : null].filter(Boolean).join(", ") || null,
      });
    }
    case "results_posted":
      return words("Results posted", { after: "on ClinicalTrials.gov" });
  }
}

function siteTotal(context: Record<string, unknown>): string {
  const after = context["site_count_after"];
  return typeof after === "number" ? ` (${formatInt(after)} in all now)` : "";
}

/** The same words as one plain line, for read-outs. */
export function changeLine(change: ChangeCore): string {
  const { subject, was, now, after } = changeWords(change);
  const moved = was ? `${was} to ${now}` : now;
  return `${subject ? `${subject}: ` : ""}${moved}${after ? `, ${after}` : ""}`;
}

// --- "data as of" ------------------------------------------------------------

/** Today's calendar date in Los Angeles (the pipeline's clock), YYYY-MM-DD. */
export function todayInLosAngeles(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function daysBetween(fromDate: string, toDate: string): number {
  const from = Date.UTC(Number(fromDate.slice(0, 4)), Number(fromDate.slice(5, 7)) - 1, Number(fromDate.slice(8, 10)));
  const to = Date.UTC(Number(toDate.slice(0, 4)), Number(toDate.slice(5, 7)) - 1, Number(toDate.slice(8, 10)));
  return Math.round((to - from) / 86_400_000);
}

export function shiftDate(date: string, days: number): string {
  const base = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))));
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/** The registry escapes its own Markdown ("BMI \>= 27"); a reader wants the character alone. */
export const registryText = (text: string): string => text.replace(/\\([\\`*_{}[\]()#+\-.!<>~|^&])/g, "$1");
