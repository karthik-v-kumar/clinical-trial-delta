// The history: every change ever recorded, one mark each, stacked by the day it
// was seen. The plot is a slider over days. Point at a mark to read it, pick a
// day to list its changes underneath, or show one kind of change at a time.

import { byTrial, trialEntry } from "./changes";
import { clear, h, link, svg, type Child } from "./dom";
import { changeLine, daysBetween, formatInt, longDay, plural, shiftDate, shortDay } from "./format";
import { iconButton, kindGlyphs, markPath, tile } from "./marks";
import { areaMask, compareMarks, kindOf, KINDS, markOf, unpackMarks, type Kind, type Mark } from "./notation";
import type { CollectionSummary, FeedChange, HomeFile } from "./types";

export interface HistoryDay {
  date: string;
  marks: { mark: Mark; mask: number }[];
}

/** home.json's days, optionally only the changes in one area. */
export function historyDays(home: HomeFile, area?: string): HistoryDay[] {
  const bit = area === undefined ? 0 : 1 << home.areas.indexOf(area);
  return home.days.map(([date, text]) => ({
    date,
    marks: unpackMarks(text).filter(({ mask }) => !bit || mask & bit),
  }));
}

/** The same from a list of changes, for a drug: every day after `since`, busy or not, up to `until`. */
export function historyOf(
  changes: FeedChange[],
  areas: string[],
  since: string,
  until: string,
): { days: HistoryDay[]; load: (date: string) => Promise<FeedChange[]> } {
  const byDay = new Map<string, { change: FeedChange; mark: Mark; mask: number }[]>();
  for (const change of changes) {
    const day = byDay.get(change.detected_date) ?? [];
    day.push({ change, mark: markOf(change), mask: areaMask(change.areas, areas) });
    byDay.set(change.detected_date, day);
  }
  const days: HistoryDay[] = [];
  for (let i = 1; i <= daysBetween(since, until); i++) {
    const date = shiftDate(since, i);
    days.push({ date, marks: (byDay.get(date) ?? []).sort(compareMarks) });
  }
  return { days, load: async (date) => (byDay.get(date) ?? []).map((entry) => entry.change) };
}

export interface HistoryOptions {
  days: HistoryDay[];
  areas: CollectionSummary[];
  /** A day's changes, in the order of its marks. */
  load: (date: string) => Promise<FeedChange[]>;
  /** Names what the plot covers, for screen readers: "in type 2 diabetes". */
  scope?: string;
  /** Changes nobody would see from the list heading alone, such as a feed link. */
  note?: Child;
  headingId?: string;
}

interface Column {
  day: HistoryDay;
  x: number;
  width: number;
}

const AXIS = 34; // room for the numbered axis at the left
const FOOT = 26; // room for the dates
const HEAD = 34; // room for the flag over the tallest column
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

/** Even steps for the count axis. */
function ticks(max: number): number[] {
  const step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => max / s <= 5) ?? Math.ceil(max / 5);
  const out = [];
  for (let v = step; v <= max; v += step) out.push(v);
  return out.length ? out : [max];
}

export function historyExplorer(options: HistoryOptions): { plot: HTMLElement; list: HTMLElement } {
  const { days, areas, load } = options;
  const active = days.flatMap((d, i) => (d.marks.length ? [i] : []));
  const maxCount = Math.max(1, ...days.map((d) => d.marks.length));
  const colorOf = (mask: number): string => {
    const mine = areas.filter((_, i) => mask & (1 << i));
    return mine.length === 1 && mine[0] ? mine[0].accent : "var(--many)";
  };

  let pinned = active[active.length - 1] ?? -1;
  let hover: { day: number; index: number } | null = null;
  let only: Kind | null = null;
  let columns: Column[] = [];
  let dates: [left: number, label: SVGElement][] = [];
  let pitch = 12;
  let perRow = 3;
  let height = 0;

  // --- the reader: which day, how many, and of what kind (also the filter) ---

  const dayName = h("p", { class: "history-day" });
  const present = new Set(days.flatMap((d) => d.marks.map((m) => kindOf(m.mark))));
  const counts = new Map<Kind, HTMLElement>();
  const chips = KINDS.filter((k) => present.has(k.kind)).map(({ kind, name, plural: many }) => {
    const count = h("span", { class: "num chip-count" });
    counts.set(kind, count);
    return h(
      "button",
      {
        type: "button",
        class: "filter",
        "aria-pressed": "false",
        "data-kind": kind,
        "aria-label": `Show only ${many.toLowerCase()}`,
        onclick: () => setOnly(only === kind ? null : kind),
      },
      h("span", { class: "filter-marks" }, kindGlyphs(kind, 14)),
      name,
      count,
    );
  });
  const legend = h("div", { class: "filters", role: "group", "aria-label": "Show one kind of change" }, chips);

  const renderReader = () => {
    const day = days[hover?.day ?? pinned];
    clear(dayName);
    if (!day) {
      dayName.append("No changes recorded yet");
      return;
    }
    dayName.append(h("strong", null, longDay(day.date)), h("span", null, plural(day.marks.length, "change")));
    const tally = new Map<Kind, number>();
    for (const { mark } of day.marks) tally.set(kindOf(mark), (tally.get(kindOf(mark)) ?? 0) + 1);
    for (const [kind, el] of counts) {
      const n = tally.get(kind) ?? 0;
      el.textContent = formatInt(n);
      el.parentElement?.classList.toggle("filter-none", n === 0);
    }
  };
  const setOnly = (kind: Kind | null) => {
    only = kind;
    for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.kind === kind));
    drawMarks();
  };

  // --- the plot ---

  const picture = svg("svg", { class: "history-svg", "aria-hidden": "true", focusable: "false" });
  const axis = svg("svg", { class: "history-axis", "aria-hidden": "true", focusable: "false", width: AXIS });
  const scroller = h(
    "div",
    {
      class: "history-scroll",
      tabindex: 0,
      role: "slider",
      "aria-label": `Day${options.scope ? ` ${options.scope}` : ""}`,
      "aria-valuemin": 0,
      "aria-valuemax": Math.max(0, active.length - 1),
    },
    picture,
  );
  const unit = h("p", { class: "history-unit", "aria-hidden": "true" }, "changes in a day");
  const readout = h("p", { class: "history-read" });
  const plot = h(
    "figure",
    { class: "history" },
    h("figcaption", { class: "sr-only" }, `Every change recorded${options.scope ? ` ${options.scope}` : ""}, by the day it was seen`),
    h("div", { class: "history-frame" }, axis, scroller, unit),
    h("div", { class: "history-reader" }, dayName, legend),
    readout,
  );

  const band = svg("rect", { class: "history-band" });
  const lines = svg("g", { class: "history-lines" });
  const marks = svg("g", { class: "history-marks" });
  const labels = svg("g", { class: "history-dates" });
  const lens = svg("path", { class: "history-lens" });
  const flag = svg("g", { class: "history-flag" });
  picture.append(lines, band, marks, labels, lens, flag);

  const place = (column: Column, i: number): [number, number] => [
    column.x + (i % perRow) * pitch,
    HEAD + height - (Math.floor(i / perRow) + 1) * pitch,
  ];

  /** Fit the marks to the space: as large as they can be, never so small they cannot be read. */
  const measure = (width: number) => {
    const phone = width < 700;
    // On a laptop the whole plot fits under the headline without scrolling.
    const cap = Math.max(phone ? 230 : 250, Math.min(phone ? 330 : 440, phone ? innerHeight * 0.4 : innerHeight - 510));
    const quiet = days.length - active.length;
    const least = phone ? 10 : 9;
    pitch = 0;
    for (let per = 3; per <= 12; per++) {
      const units = active.length * (per + 0.8) + quiet * 0.62;
      const fit = Math.max(least, Math.min(15, width / Math.max(units, 1)));
      const p = Math.min(fit, cap / Math.ceil(maxCount / per));
      if (p > pitch + 0.01) [pitch, perRow] = [p, per];
    }
    height = Math.ceil(maxCount / perRow) * pitch;
    // Whatever room is left over goes between the days. When there are more days than fit, that is
    // the room beside the latest ones, so the plot opens on a whole day and never on half of one.
    const widthOf = (day: HistoryDay) => (day.marks.length ? perRow + 0.8 : 0.62) * pitch;
    let shown = 0;
    let used = 0;
    while (shown < days.length) {
      const next = used + widthOf(days[days.length - 1 - shown] as HistoryDay);
      if (next > width + 0.5) break;
      used = next;
      shown += 1;
    }
    const extra = Math.max(0, Math.min((width - used) / Math.max(shown, 1), pitch));
    let x = 0;
    columns = days.map((day) => {
      const w = widthOf(day) + extra;
      const column = { day, x, width: w };
      x += w;
      return column;
    });
    return shown < days.length ? x : width;
  };

  const drawMarks = () => {
    clear(marks);
    const size = pitch * 0.82;
    for (const column of columns) {
      const lit = new Map<string, string[]>();
      const dim = new Map<string, string[]>();
      column.day.marks.forEach(({ mark, mask }, i) => {
        const [x, y] = place(column, i);
        const into = !only || kindOf(mark) === only ? lit : dim;
        const color = colorOf(mask);
        into.set(color, [...(into.get(color) ?? []), markPath(mark, x, y, size)]);
      });
      for (const [color, paths] of dim) marks.append(svg("path", { d: paths.join(""), fill: color, opacity: 0.2 }));
      for (const [color, paths] of lit) marks.append(svg("path", { d: paths.join(""), fill: color }));
    }
  };

  const drawFrame = (total: number) => {
    const full = HEAD + height + FOOT;
    for (const el of [picture, axis]) el.setAttribute("height", String(full));
    picture.setAttribute("width", String(total));
    clear(lines);
    clear(axis);
    clear(labels);
    const base = HEAD + height + 2;
    for (const value of ticks(maxCount)) {
      const y = HEAD + height - (value / perRow) * pitch;
      lines.append(svg("line", { x1: 0, x2: total, y1: y, y2: y }));
      axis.append(svg("text", { x: AXIS - 8, y: y + 4, "text-anchor": "end" }, value));
    }
    axis.append(svg("text", { x: AXIS - 8, y: base + 4, "text-anchor": "end" }, 0));
    lines.append(svg("line", { class: "history-base", x1: 0, x2: total, y1: base, y2: base }));
    // Dates read from the latest day back, wherever there is room.
    dates = [];
    let free = Infinity;
    for (let i = columns.length - 1; i >= 0; i--) {
      const column = columns[i] as Column;
      if (!column.day.marks.length) continue;
      const end = column.x + column.width > total - 30;
      const left = end ? column.x + perRow * pitch - 44 : column.x;
      if (left + 46 > free) continue;
      free = left - 14;
      const label = svg("text", { x: end ? column.x + perRow * pitch : column.x, y: base + 19, "text-anchor": end ? "end" : "start" }, shortDay(column.day.date));
      dates.push([left, label]);
      labels.append(label);
    }
  };
  /** A date whose day has been scrolled away goes with it, instead of leaving half a word behind. */
  const trimDates = () => {
    for (const [left, label] of dates) label.style.visibility = left < scroller.scrollLeft - 2 ? "hidden" : "";
  };
  scroller.addEventListener("scroll", trimDates, { passive: true });

  const drawCursor = () => {
    const at = hover?.day ?? pinned;
    const column = columns[at];
    clear(flag);
    lens.setAttribute("d", "");
    if (!column) {
      band.setAttribute("width", "0");
      return;
    }
    const inner = perRow * pitch;
    band.setAttribute("x", String(column.x - pitch * 0.4));
    band.setAttribute("y", String(HEAD - 6));
    band.setAttribute("width", String(inner + pitch * 0.62));
    band.setAttribute("height", String(height + 8));
    if (hover && hover.index >= 0) {
      const entry = column.day.marks[hover.index];
      if (entry) {
        const [x, y] = place(column, hover.index);
        const big = pitch * 1.9;
        const shift = (big - pitch * 0.82) / 2;
        lens.setAttribute("d", markPath(entry.mark, x - shift, y - shift, big));
        lens.setAttribute("fill", colorOf(entry.mask));
      }
    }
    // The flag names the day. It stays inside the picture, over its own column and over any
    // taller neighbor it would otherwise cover: every mark is a real change, so none is hidden.
    const text = `${shortDay(column.day.date)}: ${column.day.marks.length}`;
    const w = text.length * 7.6 + 18;
    const total = Number(picture.getAttribute("width"));
    const x = Math.max(0, Math.min(column.x + inner / 2 - w / 2, total - w));
    const beneath = columns.filter((c) => c.x < x + w + 4 && c.x + inner > x - 4).map((c) => c.day.marks.length);
    const y = Math.max(0, HEAD + height - Math.ceil(Math.max(...beneath) / perRow) * pitch - 32);
    flag.append(
      svg("rect", { x, y, width: w, height: 24 }),
      svg("text", { x: x + w / 2, y: y + 17, "text-anchor": "middle" }, text),
    );
  };

  const announce = () => {
    const day = days[pinned];
    if (!day) return;
    scroller.setAttribute("aria-valuenow", String(active.indexOf(pinned)));
    scroller.setAttribute("aria-valuetext", `${longDay(day.date)}: ${plural(day.marks.length, "change")}`);
  };

  let drawnWidth = 0;
  const draw = () => {
    const width = scroller.clientWidth - parseFloat(getComputedStyle(scroller).paddingInlineEnd);
    // A plot whose page has been left has no style to read, so its width is not a number.
    if (!(width >= 60) || width === drawnWidth) return;
    const first = drawnWidth === 0;
    drawnWidth = width;
    const total = measure(width);
    drawFrame(total);
    drawMarks();
    drawCursor();
    plot.classList.toggle("history-scrolls", total > width + 1);
    if (first) {
      scroller.scrollLeft = total;
      if (!reduced.matches) {
        plot.classList.add("history-enter");
        marks.addEventListener("animationend", () => plot.classList.remove("history-enter"), { once: true });
      }
    }
    trimDates();
  };

  // --- reading a mark ---

  const hint = () => {
    const from = days[active[0] ?? 0]?.date;
    const back = plot.classList.contains("history-scrolls") && from ? ` back as far as ${longDay(from)}.` : "";
    clear(readout);
    readout.append(
      h("span", { class: "for-pointer" }, `Point at a mark to read it. Choose a day to see all of its changes below.${back ? ` Scroll sideways to go${back}` : ""}`),
      h("span", { class: "for-touch" }, `Tap a mark to read it.${back ? ` Swipe${back}` : ""}`),
    );
  };
  let reading = 0;
  const read = async (dayIndex: number, index: number) => {
    const token = ++reading;
    const day = days[dayIndex];
    if (!day) return;
    let change: FeedChange | undefined;
    try {
      change = (await load(day.date))[index];
    } catch {
      return; // the plot still works without the words
    }
    if (token !== reading || !change) return;
    clear(readout);
    const colors = areas.filter((a) => change.areas.includes(a.id)).map((a) => a.accent);
    readout.append(
      tile(day.marks[index]?.mark as Mark, colors, 12),
      h("span", { class: "history-read-text" }, h("strong", null, changeLine(change)), " ", link(`/t/${change.nct_id}`, null, change.title ?? change.nct_id)),
    );
  };

  /** The day under a point, and the mark if there is one there. */
  const locate = (event: MouseEvent): { day: number; index: number } | null => {
    const box = picture.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let near = -1;
    let gap = Infinity;
    for (const i of active) {
      const c = columns[i] as Column;
      const d = x < c.x ? c.x - x : x > c.x + perRow * pitch ? x - c.x - perRow * pitch : 0;
      if (d < gap) [near, gap] = [i, d];
    }
    const column = columns[near];
    if (!column || gap > pitch * 2.5) return null;
    const col = Math.floor((x - column.x) / pitch);
    const row = Math.floor((HEAD + height - y) / pitch);
    const index = row * perRow + col;
    const hit = col >= 0 && col < perRow && row >= 0 && index < column.day.marks.length;
    return { day: near, index: hit ? index : -1 };
  };

  scroller.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const at = locate(event);
    if (at?.day === hover?.day && at?.index === hover?.index) return;
    hover = at;
    drawCursor();
    renderReader();
    if (at && at.index >= 0) void read(at.day, at.index);
  });
  scroller.addEventListener("pointerleave", () => {
    hover = null;
    drawCursor();
    renderReader();
  });
  scroller.addEventListener("click", (event) => {
    const at = locate(event);
    if (!at) return;
    if (at.index >= 0) {
      hover = at;
      void read(at.day, at.index);
    }
    pin(at.day, at.index);
  });
  scroller.addEventListener("keydown", (event) => {
    const at = active.indexOf(pinned);
    const jump: Record<string, number> = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      PageDown: at - 5,
      PageUp: at + 5,
      Home: 0,
      End: active.length - 1,
    };
    const to = jump[event.key];
    if (to === undefined) return;
    event.preventDefault();
    hover = null;
    pin(active[Math.max(0, Math.min(active.length - 1, to))] ?? pinned);
    reveal();
  });

  /** Keep the chosen day in view when it was not chosen by pointing at it. */
  const reveal = () => {
    const column = columns[pinned];
    if (!column) return;
    const { scrollLeft, clientWidth } = scroller;
    if (column.x < scrollLeft + 20 || column.x + column.width > scrollLeft + clientWidth - 20) {
      scroller.scrollTo({ left: column.x - clientWidth / 2, behavior: reduced.matches ? "auto" : "smooth" });
    }
  };

  // --- the chosen day's changes ---

  const wide = matchMedia("(min-width: 900px)").matches;
  const FIRST = wide ? 6 : 3;
  const LINES = wide ? 5 : 3;
  const heading = h("h2", { id: options.headingId ?? "changes" });
  const summary = h("p", { class: "fine" });
  const entries = h("div", { class: "entries-wrap", "aria-live": "off" });
  const older = iconButton("Earlier day", stepIcon("back"), () => step(-1));
  const newer = iconButton("Later day", stepIcon("on"), () => step(1));
  const list = h(
    "section",
    { class: "day", "aria-labelledby": options.headingId ?? "changes" },
    h("div", { class: "day-head" }, heading, h("div", { class: "stepper" }, older, newer)),
    summary,
    entries,
  );
  const step = (by: number) => {
    hover = null;
    pin(active[active.indexOf(pinned) + by] ?? pinned);
    reveal();
  };

  let listing = 0;
  const renderDay = async (picked: number) => {
    const token = ++listing;
    const day = days[pinned];
    if (!day) {
      heading.textContent = "No changes yet";
      return;
    }
    heading.textContent = `What changed on ${longDay(day.date)}`;
    older.disabled = active.indexOf(pinned) <= 0;
    newer.disabled = active.indexOf(pinned) >= active.length - 1;
    entries.setAttribute("aria-busy", "true");
    let changes: FeedChange[];
    try {
      changes = await load(day.date);
    } catch {
      if (token !== listing) return;
      entries.removeAttribute("aria-busy");
      clear(entries);
      entries.append(h("p", null, "This day's changes could not be loaded. Check your connection and choose the day again."));
      return;
    }
    if (token !== listing) return;
    const trials = byTrial(changes);
    const chosen = changes[picked]?.nct_id;
    if (chosen) trials.sort((a, b) => Number(b.nct_id === chosen) - Number(a.nct_id === chosen));
    clear(summary);
    summary.append(
      `${plural(changes.length, "change")} to ${plural(trials.length, "trial")}, compared with the day before.`,
      options.note ? " " : "",
      h("span", null, options.note),
    );
    const show = (count: number) => {
      clear(entries);
      entries.append(h("ul", { class: "entries" }, trials.slice(0, count).map((t) => trialEntry(t, areas, t.nct_id === chosen ? undefined : LINES))));
      if (trials.length > count) {
        entries.append(
          h(
            "button",
            { type: "button", class: "button", onclick: () => show(trials.length) },
            `Show all ${formatInt(trials.length)} trials`,
          ),
        );
      }
    };
    entries.removeAttribute("aria-busy");
    show(trials.length <= FIRST + 2 ? trials.length : FIRST);
    if (chosen) document.getElementById(`change-${chosen}`)?.classList.add("entry-picked");
  };

  const pin = (day: number, index = -1) => {
    const moved = day !== pinned;
    pinned = day;
    drawCursor();
    renderReader();
    announce();
    if (moved || index >= 0) void renderDay(index);
  };

  // --- start ---

  renderReader();
  announce();
  void renderDay(-1);
  const observer = new ResizeObserver(() => {
    draw();
    if (!hover) hint();
  });
  observer.observe(scroller);
  return { plot, list };
}

/** The stepper's arrows: the same triangles as "date earlier" and "date later". */
function stepIcon(direction: "back" | "on"): SVGElement {
  return svg(
    "svg",
    { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" },
    svg("path", { d: markPath(direction === "back" ? "<" : ">", 1, 1, 14), fill: "currentColor" }),
  );
}
