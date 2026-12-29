// A change drawn to scale, under the line that states it. One figure is a
// stated number of people, one arrow is one month, one plus is one site, and a
// status is a step along the life of a trial. The words beside each drawing say
// the same thing, so the drawings are hidden from screen readers.

import { clear, h, svg, type Child } from "./dom";
import { daysBetween, formatInt, monthsBetween } from "./format";
import { markPath } from "./marks";
import type { ChangeCore, DateValue, Enrollment, SiteRef } from "./types";

const f = (n: number) => n.toFixed(1);
const picture = (width: number, height: number, ...children: Child[]) =>
  svg("svg", { class: "drawing", width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true", focusable: "false" }, ...children);

// --- people ----------------------------------------------------------------------

const FIGURE = { width: 8, height: 19, step: 10.5 };
const UNITS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000];

/** A person: a head and shoulders that narrow to the feet. */
export function figurePath(x: number, y: number, height: number = FIGURE.height): string {
  const s = height / 19;
  const cx = x + 4 * s;
  return (
    `M${f(cx - 2.3 * s)} ${f(y + 2.4 * s)}a${f(2.3 * s)} ${f(2.3 * s)} 0 1 0 ${f(4.6 * s)} 0a${f(2.3 * s)} ${f(2.3 * s)} 0 1 0 ${f(-4.6 * s)} 0Z` +
    `M${f(x + 0.4 * s)} ${f(y + 5.7 * s)}h${f(7.2 * s)}v${f(6 * s)}h${f(-1.4 * s)}v${f(7.3 * s)}h${f(-4.4 * s)}v${f(-7.3 * s)}h${f(-1.4 * s)}Z`
  );
}

/** The smallest round number of people per figure that keeps the row under `most` figures. */
export const peoplePerFigure = (people: number, most: number): number => UNITS.find((u) => people / u <= most) ?? Math.ceil(people / most);

export function drawPeople(before: number, after: number, color: string, most = 24): { node: SVGElement; unit: number } | null {
  const unit = peoplePerFigure(Math.max(before, after), most);
  const was = Math.round(before / unit);
  const now = Math.round(after / unit);
  if (was === now) return null; // the difference is smaller than one figure
  const kept = Math.min(was, now);
  const all = Math.max(was, now);
  const at = (i: number) => i * FIGURE.step + 1;
  const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => figurePath(at(from + i), 2)).join("");
  const gained = now > was;
  return {
    unit,
    node: picture(
      Math.ceil(all * FIGURE.step + 3),
      FIGURE.height + 4,
      gained ? svg("rect", { x: at(kept) - 1.5, y: 0, width: (all - kept) * FIGURE.step + 1, height: FIGURE.height + 4, fill: color }) : null,
      svg("path", { d: range(0, kept), fill: "currentColor" }),
      gained
        ? svg("path", { d: range(kept, all), fill: "var(--ink-on-color)" })
        : svg("path", { d: range(kept, all), fill: "none", stroke: "currentColor", "stroke-width": 0.9, opacity: 0.75 }),
    ),
  };
}

/**
 * Everyone in a trial, one figure for a stated number of people, as wide as the
 * page allows. Solid figures have enrolled and hollow ones are planned; a trial
 * that enrolled fewer than it planned shows the rest hollow.
 */
export function crowd(enrolled: number, planned: number): HTMLElement {
  const most = Math.max(enrolled, planned);
  const row = h("div", { class: "crowd-row" });
  const key = h("span", { class: "crowd-key" });
  let drawn = 0;
  const observer = new ResizeObserver(() => {
    const width = Math.floor(row.clientWidth);
    if (width < 80 || width === drawn) return;
    drawn = width;
    const tall = width < 600 ? 27 : 38;
    const step = (tall / 19) * 10.6;
    const unit = peoplePerFigure(most, Math.floor((width + step * 0.25) / step));
    const solid = Math.min(Math.round(enrolled / unit), Math.ceil(most / unit));
    const all = Math.max(1, Math.round(most / unit));
    const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => figurePath((from + i) * step + 1, 1.5, tall)).join("");
    clear(row);
    row.append(
      picture(
        Math.ceil(all * step + 2),
        tall + 3,
        svg("path", { d: range(0, solid), fill: "currentColor" }),
        svg("path", { d: range(solid, all), fill: "none", stroke: "currentColor", "stroke-width": 1.5 }),
      ),
    );
    key.textContent = `1 figure is ${unit === 1 ? "1 person" : `${formatInt(unit)} people`}`;
  });
  observer.observe(row);
  return h("div", { class: "crowd" }, row, key);
}

// --- ages --------------------------------------------------------------------------

/** The ages a trial takes, on a scale from birth to 100. An open end runs off the scale. */
export function drawAges(from: number, to: number | null): SVGElement {
  const width = 100;
  const x = (age: number) => Math.min(age, width);
  const parts: Child[] = [];
  for (let age = 0; age <= 100; age += 10) {
    const big = age % 20 === 0;
    parts.push(svg("line", { class: "ages-tick", x1: `${age}%`, x2: `${age}%`, y1: 30, y2: big ? 40 : 35 }));
    if (big) parts.push(svg("text", { x: `${age}%`, y: 57, "text-anchor": age === 0 ? "start" : age === 100 ? "end" : "middle" }, age));
  }
  return svg(
    "svg",
    { class: "ages", width: "100%", height: 62, "aria-hidden": "true", focusable: "false" },
    svg("line", { class: "ages-base", x1: 0, x2: "100%", y1: 30, y2: 30 }),
    svg("rect", { class: "ages-bar", x: `${x(from)}%`, y: 4, width: `${x(to ?? 100) - x(from)}%`, height: 22 }),
    parts,
  );
}

// --- distance ------------------------------------------------------------------------

/**
 * How far each of a trial's sites is, in miles, on one scale shared by a whole
 * list, so the eye can compare down it. Solid is recruiting, a ring is not open.
 */
export function drawReach(open: number[], soon: number[], radius: number): HTMLElement {
  const x = (miles: number) => `${((Math.min(miles, radius) / radius) * 100).toFixed(2)}%`;
  const dot = (kind: string, r: number) => (miles: number) => svg("circle", { class: kind, cx: x(miles), cy: 9, r });
  return h(
    "div",
    { class: "reach num", "aria-hidden": "true" },
    h("span", null, "0"),
    svg(
      "svg",
      { class: "reach-line", width: "100%", height: 18, focusable: "false" },
      [0, 25, 50, 75, 100].map((at) => svg("line", { x1: `${at}%`, x2: `${at}%`, y1: 5, y2: 13 })),
      svg("line", { x1: 0, x2: "100%", y1: 9, y2: 9 }),
      soon.map(dot("reach-soon", 4.5)),
      open.map(dot("reach-open", 5.5)),
    ),
    h("span", null, `${radius} miles`),
  );
}

// --- months and sites ----------------------------------------------------------------

/** `count` copies of a mark, in groups, wrapped. */
export function drawMarks(mark: "<" | ">" | "+" | "-", count: number, group: number, size = 9): SVGElement {
  const step = size + 3;
  const perRow = 24;
  const x = (i: number) => (i % perRow) * step + Math.floor((i % perRow) / group) * 5;
  const y = (i: number) => Math.floor(i / perRow) * (step + 1) + 1;
  const last = Math.min(count, perRow) - 1;
  return picture(
    x(last) + size + 1,
    y(count - 1) + size + 1,
    svg("path", { d: Array.from({ length: count }, (_, i) => markPath(mark, x(i), y(i), size)).join(""), fill: "currentColor" }),
  );
}

/**
 * Sites that joined, then sites that left: one plus or minus each, in the color
 * of the trial's condition (white for several), wrapped to `width` pixels.
 */
export function drawMoves(added: number[], removed: number[], colors: string[], width: number, size: number): SVGElement {
  const step = size + 3;
  const perRow = Math.max(8, Math.floor((width + 3) / step));
  const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
  const parts: Child[] = [];
  let at = 0;
  const lay = (mark: "+" | "-", counts: number[]) => {
    counts.forEach((count, i) => {
      if (!count) return;
      const d = Array.from({ length: count }, (_, n) => markPath(mark, ((at + n) % perRow) * step, Math.floor((at + n) / perRow) * step + 1, size)).join("");
      parts.push(svg("path", { d, fill: colors[i] ?? "var(--many)" }));
      at += count;
    });
  };
  lay("+", added);
  // The ones that left start after a gap, or on a row of their own when they would wrap.
  if (at && sum(removed)) at = (at % perRow) + 2 + sum(removed) <= perRow ? at + 2 : Math.ceil(at / perRow) * perRow;
  lay("-", removed);
  const rows = Math.max(1, Math.ceil(at / perRow));
  return picture(Math.min(at, perRow) * step, rows * step, ...parts);
}

/** One dot per trial, or per site: solid is recruiting, a ring is not open yet. */
export function drawOpen(open: number, soon: number, perRow = 22, step = 12): SVGElement {
  const all = open + soon;
  const half = step * 0.42;
  const x = (i: number) => (i % perRow) * step + half;
  const y = (i: number) => Math.floor(i / perRow) * step + half;
  const ring = (i: number, r: number) => `M${f(x(i) - r)} ${f(y(i))}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  const span = (from: number, to: number, r: number) => Array.from({ length: to - from }, (_, i) => ring(from + i, r)).join("");
  const size = (dots: number) => Math.ceil(Math.max(1, dots) * step - (step - 2 * half));
  return picture(
    size(Math.min(all, perRow)),
    size(Math.ceil(all / perRow)),
    svg("path", { d: span(0, open, step * 0.375), fill: "currentColor" }),
    svg("path", { d: span(open, all, step * 0.29), fill: "none", stroke: "currentColor", "stroke-width": step * 0.15 }),
  );
}

// --- status ------------------------------------------------------------------------------

const STATIONS: Record<string, number> = { NOT_YET_RECRUITING: 0, RECRUITING: 1, ENROLLING_BY_INVITATION: 1, ACTIVE_NOT_RECRUITING: 2, COMPLETED: 3 };
const STOPPED = new Set(["TERMINATED", "WITHDRAWN", "SUSPENDED"]);

/** Four stations: not open, recruiting, closed to new people, finished. A stopped trial ends in a bar. */
export function drawStatus(before: string, after: string, color: string): SVGElement | null {
  const stopped = STOPPED.has(after);
  const at = stopped ? (STATIONS[before] ?? 0) : STATIONS[after];
  if (at === undefined) return null;
  const gap = 34;
  const x = (i: number) => 9 + i * gap;
  const end = stopped ? x(at) + gap / 2 : x(at);
  const parts: Child[] = [
    svg("line", { x1: x(0), x2: x(3), y1: 9, y2: 9, stroke: "currentColor", "stroke-width": 1.5, opacity: 0.35 }),
    svg("line", { x1: x(0), x2: end, y1: 9, y2: 9, stroke: "currentColor", "stroke-width": 3 }),
  ];
  for (let i = 0; i < 4; i++) {
    const here = i === at && !stopped;
    const passed = i < at || (stopped && i === at);
    parts.push(
      svg("circle", {
        cx: x(i),
        cy: 9,
        r: here ? 7.5 : 4,
        fill: here ? color : passed ? "currentColor" : "var(--bg)",
        stroke: here ? "currentColor" : passed ? "currentColor" : "color-mix(in srgb, currentColor 55%, var(--bg))",
        "stroke-width": here ? 2.5 : 1.5,
      }),
    );
  }
  if (stopped) parts.push(svg("rect", { x: end - 2, y: 0, width: 4, height: 18, fill: "currentColor" }));
  return picture(x(3) + 9, 18, ...parts);
}

// --- the drawing for a change ------------------------------------------------------------

/** The change drawn to scale, with a key where the scale needs one; null when the words say it all. */
export function drawChange(change: ChangeCore, colors: string[]): { node: SVGElement; key?: string } | null {
  const color = colors[0] ?? "var(--well)";
  switch (change.type) {
    case "enrollment_change": {
      const before = (change.old_value as Enrollment | null)?.count ?? 0;
      const after = (change.new_value as Enrollment | null)?.count ?? 0;
      if (!before || before === after) return null;
      const people = drawPeople(before, after, color);
      if (!people) return null;
      return { node: people.node, key: people.unit === 1 ? "1 figure is 1 person" : `1 figure is ${formatInt(people.unit)} people` };
    }
    case "date_change": {
      const from = (change.old_value as DateValue | null)?.date;
      const to = (change.new_value as DateValue | null)?.date;
      const months = from && to ? monthsBetween(from, to) : 0;
      if (!from || !to || !months || Math.abs(months) > 96) return null;
      if (from.length === 10 && to.length === 10 && Math.abs(daysBetween(from, to)) < 28) return null; // said in days
      return { node: drawMarks(months > 0 ? ">" : "<", Math.abs(months), 12) };
    }
    case "site_added":
    case "site_removed": {
      const added = change.type === "site_added";
      const sites = ((added ? change.new_value : change.old_value) as SiteRef[] | null)?.length ?? 0;
      return sites > 1 && sites <= 96 ? { node: drawMarks(added ? "+" : "-", sites, 24) } : null;
    }
    case "status_change": {
      const node = drawStatus(change.old_value as string, change.new_value as string, color);
      return node ? { node } : null;
    }
    default:
      return null;
  }
}

/** The drawing, its key and the words that go with it, on one line where they fit. */
export function drawingLine(change: ChangeCore, colors: string[], words: Child): HTMLElement | null {
  const drawn = drawChange(change, colors);
  if (!drawn && !words) return null;
  return h("div", { class: "change-draw" }, drawn?.node ?? null, drawn?.key ? h("span", null, drawn.key) : null, words ? h("span", null, words) : null);
}
