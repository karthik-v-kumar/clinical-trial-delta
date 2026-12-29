// The checks, drawn: one square per summary, one per test case on every run, and
// one dot per answer the AI judge scored.

import { clear, h, svg, type Child } from "./dom";
import { formatInt, longDay, plural, shortDay } from "./format";

const f = (n: number) => n.toFixed(1);

/** Draw into `node` at its real width, and again whenever that changes. */
function atWidth(node: HTMLElement, draw: (width: number) => void): void {
  let drawn = 0;
  new ResizeObserver(() => {
    const width = Math.floor(node.clientWidth);
    if (width < 120 || width === drawn) return;
    drawn = width;
    draw(width);
  }).observe(node);
}

// --- one square per summary ---------------------------------------------------------

export interface SquaresOptions {
  total: number;
  /** How many are not filled, and what they are: "out of date, and hidden". */
  odd: number;
  oddWords: string;
  label: string;
}

const LINE = 34; // room under the grid for the pointer and its words

/** A filled square matched its registry record; the outlined ones come last, and a line points to them. */
export function summarySquares({ total, odd, oddWords, label }: SquaresOptions): HTMLElement {
  const canvas = h("canvas", { class: "squares-canvas", role: "img", "aria-label": label });
  const note = svg("svg", { class: "squares-note", "aria-hidden": "true", focusable: "false" });
  const node = h("div", { class: "squares" }, canvas, note);
  let width = 0;

  const paint = () => {
    const pitch = width < 700 ? 5 : 8;
    const per = Math.floor(width / pitch);
    const rows = Math.ceil(total / per);
    const height = rows * pitch;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const color = getComputedStyle(canvas).color;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    const size = pitch - (pitch > 6 ? 2 : 1.4);
    ctx.beginPath();
    for (let i = 0; i < total - odd; i++) ctx.rect((i % per) * pitch, Math.floor(i / per) * pitch, size, size);
    ctx.fill();
    ctx.lineWidth = 1.2;
    for (let i = total - odd; i < total; i++) ctx.strokeRect((i % per) * pitch + 0.6, Math.floor(i / per) * pitch + 0.6, size - 1.2, size - 1.2);

    while (note.firstChild) note.removeChild(note.firstChild);
    note.setAttribute("width", String(width));
    note.setAttribute("height", String(odd ? LINE : 0));
    if (!odd) return;
    const last = total - 1;
    const x = (last % per) * pitch + size / 2;
    const words = `${formatInt(odd)} ${oddWords}`;
    ctx.font = `600 15px ${getComputedStyle(canvas).fontFamily}`;
    const flip = x + 24 + ctx.measureText(words).width > width && x > width / 2;
    note.append(
      svg("path", { d: `M${x} 3V22H${flip ? x - 12 : x + 12}`, fill: "none", stroke: "currentColor", "stroke-width": 1.5 }),
      svg("text", { x: flip ? x - 18 : x + 18, y: 27, "text-anchor": flip ? "end" : "start", fill: "currentColor" }, words),
    );
  };

  new ResizeObserver(() => {
    const next = Math.floor(node.clientWidth);
    if (next < 60 || next === width) return;
    width = next;
    paint();
  }).observe(node);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => canvas.isConnected && paint());
  return node;
}

// --- one square per test case per run -------------------------------------------------

export interface TestRun {
  date: string;
  passed: number;
  failed: number;
  /** Cases with no answer yet, because no model was set up. */
  waiting: number;
}

/** Every test case on every run: a column of squares for each run, oldest first. */
export function runPlot(runs: TestRun[], cases: number): HTMLElement {
  const failed = runs.filter((run) => run.failed);
  const last = failed.at(-1);
  const node = h("div", {
    class: "runs",
    role: "img",
    "aria-label":
      `${plural(cases, "test case")} on each of ${plural(runs.length, "run")} since ${longDay(runs[0]?.date ?? "", "")}. ` +
      (last ? `${plural(failed.reduce((n, run) => n + run.failed, 0), "case")} failed, most recently on ${longDay(last.date, "")}.` : "No case has failed."),
  });
  const left = 30;
  const top = last ? 30 : 8;
  atWidth(node, (width) => {
    const pitch = Math.max(5, Math.min(11, Math.floor((width - left) / runs.length)));
    const shown = runs.slice(-Math.floor((width - left) / pitch)); // the newest runs that fit
    const size = pitch - (pitch > 7 ? 2 : 1.4);
    const x = (run: number) => left + run * pitch;
    const y = (row: number) => top + (cases - row - 1) * pitch;
    const base = top + cases * pitch;
    const paths = { passed: "", failed: "", waiting: "" };
    shown.forEach((run, i) => {
      const box = (row: number, inset: number) => `M${f(x(i) + inset)} ${f(y(row) + inset)}h${f(size - 2 * inset)}v${f(size - 2 * inset)}h${f(2 * inset - size)}Z`;
      for (let row = 0; row < run.passed; row++) paths.passed += box(row, 0);
      for (let row = run.passed; row < run.passed + run.failed; row++) paths.failed += box(row, 0.75);
      for (let row = run.passed + run.failed; row < run.passed + run.failed + run.waiting; row++) paths.waiting += box(row, size * 0.33);
    });
    const parts: Child[] = [];
    for (let tick = 0; tick <= cases; tick += 10) {
      const at = base - tick * pitch;
      parts.push(svg("text", { x: left - 8, y: at + (tick ? 9 : 0), "text-anchor": "end" }, tick));
    }
    parts.push(
      svg("path", { d: paths.passed, fill: "currentColor" }),
      svg("path", { d: paths.waiting, fill: "currentColor", opacity: 0.6 }),
      svg("path", { d: paths.failed, fill: "none", stroke: "currentColor", "stroke-width": 1.5 }),
    );
    const every = Math.ceil(76 / pitch);
    for (let i = 0; i < shown.length; i += every) {
      if (i && x(i) + 44 > width) break;
      parts.push(svg("text", { x: x(i), y: base + 20 }, shortDay(shown[i]?.date ?? "")));
    }
    const at = shown.map((run) => run.failed > 0).lastIndexOf(true);
    const run = shown[at];
    if (run) {
      const cx = x(at) + size / 2;
      const flip = cx > width * 0.6;
      parts.push(
        svg("path", { d: `M${f(cx)} ${top - 4}V12H${f(flip ? cx - 10 : cx + 10)}`, fill: "none", stroke: "currentColor", "stroke-width": 1.5 }),
        svg("text", { class: "runs-note", x: flip ? cx - 16 : cx + 16, y: 17, "text-anchor": flip ? "end" : "start" }, `${plural(run.failed, "case")} failed on ${longDay(run.date)}`),
      );
    }
    clear(node);
    node.append(svg("svg", { width, height: base + 28, "aria-hidden": "true", focusable: "false" }, ...parts));
  });
  return node;
}

// --- one dot per scored answer ----------------------------------------------------------

/** How many answers the judge gave each score: a pile of dots over each number from 1 to 5. */
export function scorePlot(name: Child, scores: number[]): HTMLElement {
  const counts = [1, 2, 3, 4, 5].map((score) => scores.filter((s) => Math.round(s) === score).length);
  const node = h("div", {
    class: "scores",
    role: "img",
    "aria-label": counts.map((n, i) => (n ? `${plural(n, "answer")} scored ${i + 1}` : "")).filter(Boolean).reverse().join(", "),
  });
  atWidth(node, (width) => {
    const column = width / 5;
    const step = 15;
    const perRow = Math.max(1, Math.floor((column - 14) / step));
    const rows = Math.max(...counts.map((n) => Math.ceil(n / perRow)), 1);
    const base = rows * step + 26;
    const parts: Child[] = counts.map((count, i) => {
      const x0 = i * column + 7;
      const dots = Array.from({ length: count }, (_, n) => {
        const cx = x0 + (n % perRow) * step + 6;
        const cy = base - 10 - Math.floor(n / perRow) * step;
        return `M${f(cx - 6)} ${f(cy)}a6 6 0 1 0 12 0a6 6 0 1 0 -12 0Z`;
      }).join("");
      return [
        svg("line", { x1: x0, x2: x0 + column - 14, y1: base, y2: base }),
        count ? svg("path", { d: dots, fill: "currentColor" }) : null,
        count ? svg("text", { class: "scores-count", x: x0, y: base - 10 - Math.ceil(count / perRow) * step - 2 }, count) : null,
        svg("text", { x: x0, y: base + 22 }, i + 1),
      ];
    });
    clear(node);
    node.append(svg("svg", { width, height: base + 30, "aria-hidden": "true", focusable: "false" }, ...parts));
  });
  return h("figure", null, h("figcaption", null, name), node);
}
