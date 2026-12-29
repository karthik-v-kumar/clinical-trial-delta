// A trial's life drawn to scale: when it started, where it is now, and when it
// is due to finish. The solid part has happened and the hollow part is planned.
// A finish date that moved while this site was watching keeps a line from where
// it was to where it is.

import { clear, h, svg } from "./dom";
import { formatDate } from "./format";
import { term } from "./glossary";
import { markPath } from "./marks";
import { fullDate } from "./notation";
import type { DateValue, Trial } from "./types";

interface Stop {
  key: "start" | "primary" | "completion";
  at: number;
  label: HTMLElement;
  /** Where this site first saw the date, if it has moved since. */
  was: number | null;
}

const BAR = 26;
const FLAG = 24; // room for "Now" under the bar
const STOPPED = new Set(["TERMINATED", "WITHDRAWN", "SUSPENDED"]);
const FINISHED = new Set(["COMPLETED", "TERMINATED", "WITHDRAWN"]);

/** A date as months since year 0. */
function months(date: string): number {
  const [y, m, d] = fullDate(date).split("-").map(Number);
  return (y ?? 0) * 12 + (m ?? 1) - 1 + ((d ?? 1) - 1) / 31;
}

/** The date a field had when this site first saw it, if it has changed since. */
function firstSeen(trial: Trial, name: "primary_completion_date" | "completion_date"): DateValue | null {
  const moves = trial.history.filter((entry) => entry.type === "date_change" && entry.field === name);
  const first = moves[moves.length - 1]?.old_value as DateValue | null | undefined; // newest first
  return first?.date && first.date !== trial[name]?.date ? first : null;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function lane(trial: Trial, today: string): HTMLElement | null {
  const status = trial.overall_status ?? "";
  const now = months(today);
  const stops: Stop[] = [];
  const add = (key: Stop["key"], value: DateValue | null, name: string, first: DateValue | null) => {
    if (!value?.date) return;
    const planned = value.type === "ESTIMATED" || (value.type === null && months(value.date) > now);
    stops.push({
      key,
      at: months(value.date),
      was: first ? months(first.date) : null,
      label: h(
        "div",
        { class: "lane-label" },
        h("p", null, term(key === "start" ? "start-date" : key === "primary" ? "primary-completion" : "completion", name)),
        h("p", null, h("strong", null, formatDate(value.date)), planned ? " planned" : null),
        first ? h("p", null, `was ${formatDate(first.date)}`) : null,
      ),
    });
  };
  add("start", trial.start_date, "Start", null);
  add("primary", trial.primary_completion_date, "Primary completion", firstSeen(trial, "primary_completion_date"));
  add("completion", trial.completion_date, "Completion", firstSeen(trial, "completion_date"));
  const start = stops.find((s) => s.key === "start");
  const ends = stops.filter((s) => s.key !== "start");
  if (!start || !ends.length) return null;

  const end = Math.max(...ends.map((s) => s.at), start.at + 0.2);
  const done = FINISHED.has(status);
  // A trial that ended long ago is shown on its own, without the empty years since.
  const nowShown = !done || now - end < Math.max(8, (end - start.at) * 0.4);
  // Status unknown: the sponsor stopped updating the record, so nothing after its last word is certain.
  const sure = status === "UNKNOWN" && trial.last_update_posted ? months(trial.last_update_posted) : now;
  const solidTo = status === "WITHDRAWN" ? start.at : done ? end : Math.min(sure, end);

  const all = [...stops.flatMap((s) => (s.was === null ? [s.at] : [s.at, s.was])), end, ...(nowShown ? [now] : [])];
  const first = Math.min(...all);
  const span = Math.max(Math.max(...all) - first, 3);

  const picture = svg("svg", { class: "lane-picture", "aria-hidden": "true", focusable: "false" });
  const stage = h("div", { class: "lane-stage" }, picture, stops.map((s) => s.label));

  const draw = (width: number) => {
    const inner = width - 2;
    const x = (at: number) => 1 + ((at - first) / span) * inner;
    // --- labels: each hangs from a pole at its date, stacked where they would touch ---
    interface Flag {
      stop: Stop;
      pole: number;
      left: number;
      right: number;
      tall: number;
      row: number;
    }
    const flags: Flag[] = [];
    for (const stop of [start, ...ends.sort((a, b) => a.at - b.at)]) {
      stop.label.removeAttribute("style");
      const w = stop.label.offsetWidth;
      const pole = Math.max(1, Math.min(x(stop.at), width - 1));
      let left = stop === start ? pole + 9 : pole - 9 - w;
      if (left < 0) left = pole + 9;
      // Another date's pole just to the right would run along the words, so they start after it.
      for (const other of ends) {
        const beside = Math.min(x(other.at), width - 1);
        if (other !== stop && left > pole && beside > pole && beside < left + 6) left = beside + 9;
      }
      if (left + w > width) left = Math.max(0, pole - 9 - w);
      const right = left + w;
      const touches = (row: number) => flags.some((f) => f.row === row && left < f.right + 14 && right > f.left - 14);
      const crosses = (row: number) =>
        flags.some((f) => (f.row >= row && f.pole > left - 4 && f.pole < right + 4) || (f.row < row && pole > f.left - 4 && pole < f.right + 4));
      const rows = [0, 1, 2];
      const row = rows.find((r) => !touches(r) && !crosses(r)) ?? rows.find((r) => !touches(r)) ?? 0;
      flags.push({ stop, pole, left, right, tall: stop.label.offsetHeight, row });
    }
    const heights = [0, 1, 2].map((r) => Math.max(0, ...flags.filter((f) => f.row === r).map((f) => f.tall)));
    const moved = stops.filter((s) => s.was !== null);
    // The top of a row, counted from the top of the drawing; row 0 is the one nearest the bar.
    const rowTop = (row: number) => heights.slice(row + 1).reduce((sum, tall) => sum + (tall ? tall + 8 : 0), 0);
    const top = rowTop(-1) + (moved.length ? 18 : 6); // where the bar starts
    for (const f of flags) {
      f.stop.label.setAttribute("style", `left:${f.left}px;top:${rowTop(f.row) + (heights[f.row] ?? 0) - f.tall}px`);
    }

    // --- the drawing ---
    const base = top + BAR + FLAG + 6;
    const height = base + 26;
    clear(picture);
    picture.setAttribute("width", String(width));
    picture.setAttribute("height", String(height));
    stage.style.height = `${height}px`;

    // Years, or months when the trial is short.
    const step = [1, 2, 3, 6, 12, 24, 60, 120].find((s) => (s / span) * inner >= Math.max(s < 12 ? 78 : 48, inner / 12)) ?? 240;
    let free = -Infinity;
    const say = (at: number, text: string, room: number) => {
      const left = Math.max(1, at);
      if (left < free || left + room > width) return;
      picture.append(svg("text", { class: "lane-year", x: left, y: base + 18 }, text));
      free = left + room;
    };
    const opening = Math.ceil(first / step) * step;
    const year = (at: number) => String(Math.floor(at / 12));
    if (x(opening) > (step >= 12 ? 50 : 78)) {
      say(1, step >= 12 ? year(first) : `${MONTH_NAMES[Math.floor(first) % 12] ?? ""} ${year(first)}`, step >= 12 ? 44 : 72);
    }
    for (let at = opening; at <= first + span; at += step) {
      const line = x(at);
      picture.append(svg("line", { class: "lane-tick", x1: line, x2: line, y1: top + BAR, y2: base + 20 }));
      const name = step >= 12 || at % 12 === 0 ? year(at) : (MONTH_NAMES[at % 12] ?? "");
      say(line + 6, at === opening && step < 12 && at % 12 && free < 0 ? `${name} ${year(at)}` : name, at === opening && step < 12 ? 70 : 38);
    }

    // The bar: solid is past, hollow is planned.
    const [a, b, z] = [x(start.at), x(Math.max(solidTo, start.at)), x(end)];
    picture.append(svg("rect", { class: "lane-plan", x: a + 1.5, y: top + 1.5, width: Math.max(1, z - a - 3), height: BAR - 3 }));
    if (b > a) picture.append(svg("rect", { class: "lane-past", x: a, y: top, width: b - a, height: BAR }));
    if (STOPPED.has(status)) picture.append(svg("rect", { class: "lane-past", x: z - 5, y: top - 9, width: 5, height: BAR + 18 }));

    // The poles, and a notch in the bar for a primary completion that comes before the end.
    for (const f of flags) {
      picture.append(svg("line", { class: "lane-lead", x1: f.pole, x2: f.pole, y1: rowTop(f.row) + (heights[f.row] ?? 0) - f.tall + 3, y2: top + 1 }));
      if (f.stop.key === "primary" && x(end) - f.pole > 3) {
        picture.append(svg("line", { class: f.stop.at <= solidTo ? "lane-notch" : "lane-lead", x1: f.pole, x2: f.pole, y1: top, y2: top + BAR }));
      }
    }

    // How far a date has moved, in the mark for a date that moved.
    for (const s of moved) {
      if (s.was === null) continue;
      const [from, to] = [x(s.was), x(s.at)];
      const y = top - 9;
      const later = to > from;
      if (Math.abs(to - from) < 12) continue;
      picture.append(
        svg("line", { class: "lane-move", x1: from, x2: to + (later ? -8 : 8), y1: y, y2: y }),
        svg("circle", { class: "lane-from", cx: from, cy: y, r: 3.5 }),
        svg("path", { class: "lane-head", d: markPath(later ? ">" : "<", later ? to - 11 : to, y - 5.5, 11) }),
      );
    }

    if (nowShown) {
      const at = x(now);
      const w = 44;
      const left = Math.max(0, Math.min(at - w / 2, width - w));
      picture.append(
        svg("line", { class: "lane-now-line", x1: at, x2: at, y1: top - 5, y2: top + BAR + 8 }),
        svg("rect", { class: "lane-now", x: left, y: top + BAR + 6, width: w, height: 22 }),
        svg("text", { class: "lane-now-text", x: left + w / 2, y: top + BAR + 22, "text-anchor": "middle" }, "Now"),
      );
    }
  };

  let drawn = 0;
  const observer = new ResizeObserver(() => {
    const width = Math.floor(stage.clientWidth);
    if (width < 80 || width === drawn) return;
    drawn = width;
    draw(width);
  });
  observer.observe(stage);
  // The labels are measured, so they are placed again once the page's own font is in.
  void document.fonts?.ready.then(() => stage.isConnected && drawn && draw(drawn));

  return h(
    "figure",
    { class: "lane" },
    h("figcaption", { class: "sr-only" }, "The trial from start to completion, to scale. The solid part has happened; the hollow part is planned."),
    stage,
  );
}
