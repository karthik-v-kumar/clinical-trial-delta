// The two views of a set of trials that condition and drug pages share: every
// trial as a dot that can be regrouped, and the table to search and sort.

import { clear, h, link, svg } from "./dom";
import { dotField, fieldKey, openness, type Grouping, type Openness } from "./field";
import {
  formatDate,
  formatInt,
  phaseBucket,
  phaseLabel,
  phaseRank,
  plural,
  STATUS_ORDER,
  statusLabel,
} from "./format";
import { fold } from "./geo";
import { term } from "./glossary";
import { markPath } from "./marks";
import type { Collection, HomeFile, TrialRow } from "./types";
import { dotted, field, phaseWords, select, showMoreButton, statusWords } from "./ui";

// --- every trial as a dot --------------------------------------------------------

/** The eight registry phases as five columns; a combined phase counts with the later one. */
export const PHASE_COLUMNS = ["Phase 1", "2", "3", "4", "None"];
export function phaseColumn(bucket: string): number {
  const last = bucket.match(/PHASE(\d)$/)?.[1];
  return last ? Number(last) - 1 : 4;
}

const STATUS_COLUMNS = ["Not open yet", "Open", "Under way", "Finished", "Stopped", "Not known"];
const STATUS_COLUMN: Record<string, number> = {
  NOT_YET_RECRUITING: 0,
  RECRUITING: 1,
  ENROLLING_BY_INVITATION: 2,
  ACTIVE_NOT_RECRUITING: 2,
  COMPLETED: 3,
  SUSPENDED: 4,
  TERMINATED: 4,
  WITHDRAWN: 4,
};

const YEAR_COLUMNS = ["Before 2005", "2005 to 09", "2010 to 14", "2015 to 19", "2020 to 24", "2025 on"];
function yearColumn(date: string | null): number {
  const year = Number(date?.slice(0, 4) ?? 0);
  return year < 2005 ? 0 : Math.min(5, Math.floor((year - 2000) / 5));
}

const SIZE_COLUMNS = ["Under 50 people", "50 to 199", "200 to 499", "500 to 999", "1,000 or more"];
const sizeColumn = (count: number | null): number => {
  const n = count ?? 0;
  return n < 50 ? 0 : n < 200 ? 1 : n < 500 ? 2 : n < 1000 ? 3 : 4;
};

/** One dot per trial, from nothing but the counts by phase in home.json. */
export function phaseDots(rows: HomeFile["fields"][string]): { states: Openness[]; byPhase: Grouping; counts: Record<Openness, number> } {
  const states: Openness[] = [];
  const columns: number[] = [];
  const counts: Record<Openness, number> = { open: 0, soon: 0, shut: 0 };
  for (const [bucket, total, open, soon] of rows) {
    for (let i = 0; i < total; i++) {
      const state: Openness = i < open ? "open" : i < open + soon ? "soon" : "shut";
      states.push(state);
      columns.push(phaseColumn(bucket));
      counts[state] += 1;
    }
  }
  return { states, byPhase: { name: "Phase", groups: PHASE_COLUMNS, of: Int16Array.from(columns) }, counts };
}

const fieldTitle = (count: number, name: string) => `${plural(count, "trial")} of ${name}, one dot each.`;
const fieldCap = (width: number) => (width < 500 ? 340 : 400);

/** The same drawing while the list of trials is on its way: exact by phase, but its dots have no names yet. */
export function trialFieldSoon(rows: HomeFile["fields"][string], name: string, source: string): HTMLElement {
  const { states, byPhase, counts } = phaseDots(rows);
  return h(
    "div",
    { class: "trial-field" },
    fieldKey(counts),
    dotField({ states, groupings: [byPhase], waiting: ["Status", "Start", "Size"], title: fieldTitle(states.length, name), cap: fieldCap, source }),
  );
}

/** Every trial as a dot, with buttons that regroup them by phase, status, start year or size. */
export function trialField(trials: TrialRow[], name: string, source: string): HTMLElement {
  const rows = [...trials].sort((a, b) => (a.start_date ?? "").localeCompare(b.start_date ?? ""));
  const states = rows.map((row) => openness(row.overall_status));
  const by = (label: string, groups: string[], column: (row: TrialRow) => number): Grouping => ({
    name: label,
    groups,
    of: Int16Array.from(rows.map(column)),
  });
  const counts: Record<Openness, number> = { open: 0, soon: 0, shut: 0 };
  for (const state of states) counts[state] += 1;
  return h(
    "div",
    { class: "trial-field" },
    fieldKey(counts),
    dotField({
      states,
      groupings: [
        by("Phase", PHASE_COLUMNS, (row) => phaseColumn(phaseBucket(row.phases))),
        by("Status", STATUS_COLUMNS, (row) => STATUS_COLUMN[row.overall_status ?? ""] ?? 5),
        by("Start", YEAR_COLUMNS, (row) => yearColumn(row.start_date)),
        by("Size", SIZE_COLUMNS, (row) => sizeColumn(row.enrollment_count)),
      ],
      title: fieldTitle(rows.length, name),
      cap: fieldCap,
      source,
      read: (dot) => {
        const row = rows[dot] as TrialRow;
        return {
          title: row.brief_title ?? row.nct_id,
          href: `/t/${row.nct_id}`,
          facts: [
            phaseLabel(phaseBucket(row.phases)),
            statusLabel(row.overall_status).toLowerCase(),
            row.enrollment_count ? plural(row.enrollment_count, "person", "people") : null,
            row.start_date ? `started ${formatDate(row.start_date)}` : null,
          ]
            .filter(Boolean)
            .join(", "),
        };
      },
      onOpen: (href) => document.dispatchEvent(new CustomEvent("ctd:open", { detail: href })),
    }),
  );
}

// --- the table ---------------------------------------------------------------------

/** Rows shown before "Show more": fewer on a phone, where each is a small paragraph. */
const PAGE_SIZE = matchMedia("(min-width: 900px)").matches ? 25 : 10;

type SortKey = "start" | "phase" | "status" | "enrollment";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "start", label: "Start date" },
  { key: "phase", label: "Phase" },
  { key: "status", label: "Status" },
  { key: "enrollment", label: "Enrollment" },
];

function compareRows(key: SortKey, descending: boolean): (a: TrialRow, b: TrialRow) => number {
  const direction = descending ? -1 : 1;
  // Rows with no value always sort last, whichever direction is chosen.
  const withMissingLast = <T>(get: (row: TrialRow) => T | null, compare: (x: T, y: T) => number) => {
    return (a: TrialRow, b: TrialRow) => {
      const x = get(a);
      const y = get(b);
      if (x === null && y === null) return a.nct_id.localeCompare(b.nct_id);
      if (x === null) return 1;
      if (y === null) return -1;
      return compare(x, y) * direction || b.nct_id.localeCompare(a.nct_id);
    };
  };
  switch (key) {
    case "start":
      return withMissingLast((row) => row.start_date, (x, y) => x.localeCompare(y));
    case "enrollment":
      return withMissingLast((row) => row.enrollment_count, (x, y) => x - y);
    case "phase":
      return withMissingLast((row) => phaseRank(phaseBucket(row.phases)), (x, y) => x - y);
    case "status":
      return withMissingLast(
        (row) => (row.overall_status ? STATUS_ORDER.indexOf(row.overall_status) : null),
        (x, y) => x - y,
      );
  }
}

export type TableSource = Pick<Collection, "trials" | "by_phase" | "by_status">;

export function trialTable(source: TableSource): HTMLElement {
  let sortKey: SortKey = "start";
  let descending = true;
  let shown = PAGE_SIZE;

  const search = h("input", { type: "search", class: "input", placeholder: "Title, sponsor or NCT number", id: "trial-search" });
  const statusFilter = select("status-filter", [
    ["", "Any status"],
    ...source.by_status.map((s): [string, string] => [s.status, `${statusLabel(s.status)} (${formatInt(s.count)})`]),
  ]);
  const phaseFilter = select("phase-filter", [
    ["", "Any phase"],
    ...source.by_phase.map((p): [string, string] => [p.phase, `${phaseLabel(p.phase)} (${formatInt(p.count)})`]),
  ]);
  const sortSelect = select("sort-key", SORTS.map((s): [string, string] => [s.key, s.label]));
  const directionButton = h("button", { type: "button", class: "button", id: "sort-direction" });
  const count = h("p", { class: "table-count", "aria-live": "polite" });
  const body = h("tbody");
  const more = h("div", { class: "more" });
  const headers = new Map<SortKey, HTMLElement>();

  const sortHeader = (key: SortKey, label: string, termKey: string) => {
    const arrow = svg("svg", { class: "sort-mark", width: 10, height: 10, viewBox: "0 0 10 10", "aria-hidden": "true" }, svg("path", { d: markPath("v", 0, 0, 10), fill: "currentColor" }));
    const help = term(termKey, "?");
    help.classList.add("term-help");
    help.setAttribute("aria-label", `What does ${label.toLowerCase()} mean?`);
    const cell = h("th", { scope: "col" }, h("button", { type: "button", class: "sort-button", onclick: () => setSort(key) }, label, arrow), help);
    headers.set(key, cell);
    return cell;
  };

  const setSort = (key: SortKey) => {
    if (sortKey === key) descending = !descending;
    else {
      sortKey = key;
      descending = key === "start" || key === "enrollment";
    }
    shown = PAGE_SIZE;
    render();
  };

  const filtered = (): TrialRow[] => {
    const query = fold(search.value);
    const status = statusFilter.value;
    const phase = phaseFilter.value;
    return source.trials.filter((row) => {
      if (status && row.overall_status !== status) return false;
      if (phase && phaseBucket(row.phases) !== phase) return false;
      if (!query) return true;
      return fold(`${row.brief_title ?? ""} ${row.acronym ?? ""} ${row.lead_sponsor ?? ""} ${row.nct_id}`).includes(query);
    });
  };

  const render = () => {
    const rows = filtered().sort(compareRows(sortKey, descending));
    sortSelect.value = sortKey;
    const directionWords: Record<SortKey, [string, string]> = {
      start: ["Newest first", "Oldest first"],
      enrollment: ["Largest first", "Smallest first"],
      phase: ["Latest phase first", "Earliest phase first"],
      status: ["Finished first", "Not started first"],
    };
    directionButton.textContent = directionWords[sortKey][descending ? 0 : 1];
    for (const [key, cell] of headers) {
      cell.setAttribute("aria-sort", key === sortKey ? (descending ? "descending" : "ascending") : "none");
    }
    count.textContent = rows.length
      ? `Showing ${formatInt(Math.min(shown, rows.length))} of ${plural(rows.length, "trial")}`
      : "No trials match. Try fewer words, or set the status and phase back to any.";
    clear(body);
    for (const row of rows.slice(0, shown)) {
      body.appendChild(
        h(
          "tr",
          null,
          h(
            "td",
            { class: "cell-trial" },
            link(`/t/${row.nct_id}`, null, row.brief_title ?? row.nct_id),
            h("span", { class: "fine" }, dotted([row.nct_id, row.lead_sponsor, row.has_results && "results posted"])),
          ),
          h("td", { "data-label": "Phase" }, phaseWords(row.phases)),
          h("td", { "data-label": "Status" }, statusWords(row.overall_status)),
          h(
            "td",
            { class: "num", "data-label": "People" },
            row.enrollment_count === null
              ? "Not given"
              : [formatInt(row.enrollment_count), row.enrollment_type === "ESTIMATED" ? h("span", { class: "quiet" }, " planned") : null],
          ),
          h("td", { class: "num", "data-label": "Start" }, row.start_date ? formatDate(row.start_date) : "Not given"),
        ),
      );
    }
    clear(more);
    if (rows.length > shown) {
      more.appendChild(
        showMoreButton(rows.length - shown, PAGE_SIZE, () => {
          shown += PAGE_SIZE;
          render();
        }),
      );
    }
  };

  const resetAndRender = () => {
    shown = PAGE_SIZE;
    render();
  };
  search.addEventListener("input", resetAndRender);
  statusFilter.addEventListener("change", resetAndRender);
  phaseFilter.addEventListener("change", resetAndRender);
  sortSelect.addEventListener("change", () => {
    sortKey = sortSelect.value as SortKey;
    descending = sortKey === "start" || sortKey === "enrollment";
    resetAndRender();
  });
  directionButton.addEventListener("click", () => {
    descending = !descending;
    resetAndRender();
  });

  const table = h(
    "table",
    { class: "trials" },
    h(
      "thead",
      null,
      h(
        "tr",
        null,
        h("th", { scope: "col" }, "Trial"),
        sortHeader("phase", "Phase", "phase"),
        sortHeader("status", "Status", "status"),
        sortHeader("enrollment", "People", "enrollment"),
        sortHeader("start", "Start", "start-date"),
      ),
    ),
    body,
  );
  render();
  return h(
    "div",
    { class: "trial-table" },
    h(
      "div",
      { class: "controls" },
      field("Search", search, "control-wide"),
      field("Status", statusFilter),
      field("Phase", phaseFilter),
      field("Sort by", sortSelect, "control-sort"),
      h("div", { class: "control control-sort" }, h("span", { class: "control-label" }, "Order"), directionButton),
    ),
    count,
    table,
    more,
  );
}
