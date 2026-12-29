// Dot fields: one dot is one trial, stacked into columns that can be regrouped.
// A filled dot is recruiting, a ring is not open yet, a pale dot is closed.
// Because every column holds the same number of dots per row, height is count,
// and the numbered axis at the left is exact.

import { clear, h, link, svg } from "./dom";
import { formatInt, plural } from "./format";

export type Openness = "open" | "soon" | "shut";

export const openness = (status: string | null | undefined): Openness =>
  status === "RECRUITING" ? "open" : status === "NOT_YET_RECRUITING" ? "soon" : "shut";

export interface Grouping {
  name: string;
  /** What the columns are, spoken and shown under the axis: "Phase". */
  groups: string[];
  /** Which column each dot belongs in. */
  of: Int16Array;
}

/** Fields drawn side by side share one dot size, so a bigger field always means more trials. */
export interface SharedScale {
  best: Map<object, number>;
  redraw: Map<object, () => void>;
}
export const sharedScale = (): SharedScale => ({ best: new Map(), redraw: new Map() });

export interface FieldOptions {
  states: Openness[];
  groupings: Grouping[];
  /** Groupings whose data is still on its way: their buttons are there, but cannot be pressed yet. */
  waiting?: string[];
  /** The question the drawing answers, for screen readers. */
  title: string;
  /** Tallest the columns may get, in pixels, for a given width. */
  cap: (width: number) => number;
  /** What a dot is, when dots can be read: its title, address and facts. */
  read?: (dot: number) => { title: string; href: string; facts: string };
  onOpen?: (href: string) => void;
  scale?: SharedScale;
  /** Where the numbers come from, and when: printed under the drawing. */
  source?: string;
}

const AXIS = 40;
const GAP = 10;
const RANK: Record<Openness, number> = { open: 0, soon: 1, shut: 2 };
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function steps(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find((s) => max / s <= 5) ?? Math.ceil(max / 5);
  const out = [];
  for (let v = step; v <= max; v += step) out.push(v);
  return out;
}

export function dotField(options: FieldOptions): HTMLElement {
  const { states, groupings, read, waiting = [] } = options;
  const count = states.length;
  let grouping = groupings[0] as Grouping;
  let pitch = 6;
  let height = 0;
  let width = 0;
  const from = [new Float32Array(count), new Float32Array(count)] as const;
  const to = [new Float32Array(count), new Float32Array(count)] as const;
  const now = [new Float32Array(count), new Float32Array(count)] as const;
  let hovered = -1;
  let frame = 0;

  const canvas = h("canvas", { class: "field-canvas", role: "img" });
  const grid = svg("svg", { class: "field-grid", "aria-hidden": "true", focusable: "false" });
  const labels = h("div", { class: "field-labels" });
  const stage = h("div", { class: "field-stage" }, grid, canvas);
  const readout = h("p", { class: "field-read" });

  const tally = () => {
    const totals = grouping.groups.map(() => ({ all: 0, open: 0 }));
    for (let i = 0; i < count; i++) {
      const group = totals[grouping.of[i] ?? -1];
      if (!group) continue;
      group.all += 1;
      if (states[i] === "open") group.open += 1;
    }
    return totals;
  };

  /** The largest dots that fit, then a place for every dot: recruiting ones at the foot of their column. */
  const arrange = () => {
    const totals = tally();
    const max = Math.max(1, ...totals.map((t) => t.all));
    const cap = options.cap(width);
    const columnWidth = (width - AXIS) / grouping.groups.length;
    const room = Math.max(6, columnWidth - GAP);
    const perRow = (p: number) => Math.max(1, Math.floor(room / p));
    for (pitch = 11; pitch > 1.5; pitch -= 0.05) {
      if (Math.ceil(max / perRow(pitch)) * pitch <= cap) break;
    }
    const { scale } = options;
    if (scale) {
      const before = Math.min(...scale.best.values());
      scale.best.set(grouping, pitch);
      pitch = Math.min(...scale.best.values());
      if (pitch !== before) for (const [other, redraw] of scale.redraw) if (other !== grouping) redraw();
    }
    const per = perRow(pitch);
    height = Math.ceil(max / per) * pitch;
    const order = states.map((_, i) => i).sort((a, b) => RANK[states[a] as Openness] - RANK[states[b] as Openness] || a - b);
    const filled = grouping.groups.map(() => 0);
    for (const i of order) {
      const g = grouping.of[i] ?? 0;
      const n = filled[g] ?? 0;
      filled[g] = n + 1;
      to[0][i] = AXIS + g * columnWidth + ((n % per) + 0.5) * pitch;
      to[1][i] = height - (Math.floor(n / per) + 0.5) * pitch;
    }
    clear(grid);
    grid.setAttribute("width", String(width));
    grid.setAttribute("height", String(height + 1));
    for (const value of steps(max)) {
      const y = height - (value / per) * pitch;
      grid.append(
        svg("line", { x1: AXIS, x2: width, y1: y, y2: y }),
        svg("text", { x: AXIS - 8, y: Math.max(10, y + 4), "text-anchor": "end" }, formatInt(value)),
      );
    }
    grid.append(svg("line", { class: "field-base", x1: AXIS, x2: width, y1: height + 0.5, y2: height + 0.5 }));
    clear(labels);
    labels.style.gridTemplateColumns = `repeat(${grouping.groups.length}, 1fr)`;
    labels.style.paddingInlineStart = `${AXIS}px`;
    grouping.groups.forEach((name, i) => {
      const group = totals[i] ?? { all: 0, open: 0 };
      labels.append(h("p", null, h("span", null, name.replace("Phase ", "Phase\u00a0")), h("strong", { class: "num" }, formatInt(group.all))));
    });
    canvas.setAttribute(
      "aria-label",
      `${options.title} By ${grouping.name.toLowerCase()}: ${grouping.groups
        .map((name, i) => `${name}, ${plural(totals[i]?.all ?? 0, "trial")}, ${formatInt(totals[i]?.open ?? 0)} recruiting`)
        .join("; ")}.`,
    );
  };

  const paint = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const tall = Math.ceil(height);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(tall * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(tall * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${tall}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, tall);
    const style = getComputedStyle(canvas);
    const ink = style.getPropertyValue("--dot").trim() || style.color;
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    const r = pitch * 0.4;
    ctx.lineWidth = Math.max(0.8, r * 0.55);
    for (const state of ["shut", "soon", "open"] as const) {
      const radius = state === "soon" ? Math.max(0.6, r - ctx.lineWidth / 2) : r;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        if (states[i] !== state) continue;
        const x = now[0][i] as number;
        const y = now[1][i] as number;
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, 6.2832);
      }
      ctx.globalAlpha = state === "shut" ? 0.34 : 1;
      if (state === "soon") ctx.stroke();
      else ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (hovered >= 0) {
      ctx.beginPath();
      ctx.arc(now[0][hovered] as number, now[1][hovered] as number, Math.max(6, pitch * 0.95), 0, 6.2832);
      ctx.fill();
    }
  };

  const settle = () => {
    for (const axis of [0, 1] as const) now[axis].set(to[axis]);
    paint();
  };
  const travel = () => {
    cancelAnimationFrame(frame);
    if (reduced.matches) return settle();
    for (const axis of [0, 1] as const) from[axis].set(now[axis]);
    const start = performance.now();
    const tick = (time: number) => {
      const t = Math.min(1, (time - start) / 600);
      const k = ease(t);
      for (let i = 0; i < count; i++) {
        for (const axis of [0, 1] as const) {
          const a = from[axis][i] as number;
          now[axis][i] = a + ((to[axis][i] as number) - a) * k;
        }
      }
      paint();
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  const buttons = groupings.map((g) =>
    h(
      "button",
      {
        type: "button",
        class: "segment",
        "aria-pressed": String(g === grouping),
        onclick: () => {
          if (g === grouping) return;
          grouping = g;
          for (const [i, button] of buttons.entries()) button.setAttribute("aria-pressed", String(groupings[i] === g));
          hovered = -1;
          hint();
          arrange();
          travel();
        },
      },
      g.name,
    ),
  );

  // --- reading a dot ---

  const hint = () => {
    clear(readout);
    if (!read) return;
    readout.append(
      h("span", { class: "for-pointer" }, "Point at a dot to see which trial it is. Select it to open the trial."),
      h("span", { class: "for-touch" }, "Tap a dot to see which trial it is."),
    );
  };
  const nearest = (event: MouseEvent): number => {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let best = -1;
    let gap = Math.max(12, pitch * 2) ** 2;
    for (let i = 0; i < count; i++) {
      const d = ((now[0][i] as number) - x) ** 2 + ((now[1][i] as number) - y) ** 2;
      if (d < gap) [best, gap] = [i, d];
    }
    return best;
  };
  const show = (dot: number) => {
    if (dot === hovered || !read) return;
    hovered = dot;
    canvas.style.cursor = dot >= 0 ? "pointer" : "";
    paint();
    if (dot < 0) return hint();
    const { title, href, facts } = read(dot);
    clear(readout);
    readout.append(link(href, null, title), h("span", null, ` ${facts}`));
  };
  if (read) {
    canvas.addEventListener("pointermove", (event) => {
      if (event.pointerType === "mouse") show(nearest(event));
    });
    canvas.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") show(-1);
    });
    canvas.addEventListener("click", (event) => {
      const dot = nearest(event);
      const wasShown = dot === hovered;
      show(dot);
      const mouse = (event as PointerEvent).pointerType === "mouse";
      if (dot >= 0 && (mouse || wasShown)) options.onOpen?.(read(dot).href);
    });
    hint();
  }

  // A field that shares its scale is redrawn when a neighbor needs smaller dots.
  options.scale?.redraw.set(grouping, () => {
    if (!width) return;
    arrange();
    settle();
  });
  const observer = new ResizeObserver(() => {
    const next = Math.floor(stage.clientWidth);
    if (next < 80 || next === width) return;
    width = next;
    arrange();
    settle();
  });
  observer.observe(stage);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => canvas.isConnected && paint());

  return h(
    "div",
    { class: "field" },
    groupings.length + waiting.length > 1
      ? h(
          "div",
          { class: "segments", role: "group", "aria-label": "Group the trials by" },
          h("span", { class: "segments-label", "aria-hidden": "true" }, "Group by"),
          buttons,
          waiting.map((name) => h("button", { type: "button", class: "segment", disabled: true }, name)),
        )
      : null,
    stage,
    labels,
    read || waiting.length ? readout : null,
    options.source ? h("p", { class: "field-source" }, options.source) : null,
  );
}

/** How to read a field, in its own ink. */
export function fieldKey(counts: Record<Openness, number>, of: "trials" | "sites" = "trials"): HTMLElement {
  const item = (state: Openness, words: string) =>
    h("li", null, h("span", { class: `dot dot-${state}`, "aria-hidden": "true" }), h("span", null, h("strong", { class: "num" }, formatInt(counts[state])), ` ${words}`));
  return h(
    "ul",
    { class: "field-key" },
    counts.open || of === "trials" ? item("open", "recruiting now") : null,
    counts.soon ? item("soon", "not open yet") : null,
    counts.shut || of === "trials" ? item("shut", of === "sites" ? "closed to new people" : "closed or finished") : null,
  );
}
