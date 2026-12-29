// The marks, drawn. One path per mark so a whole day of them is a single
// element. DESIGN.md has the table; notation.ts says which change gets which.

import { h, svg, type Child } from "./dom";
import { kindOf, KINDS, type Kind, type Mark } from "./notation";

const f = (n: number) => n.toFixed(2);

/** The outline of one mark in a box of size `s` whose top left corner is (x, y). */
export function markPath(mark: Mark, x: number, y: number, s: number): string {
  const r = s / 2;
  const cx = x + r;
  const cy = y + r;
  switch (mark) {
    case "o":
      return `M${f(x)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(s)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-s)} 0Z`;
    case "c": {
      // A ring with its left half filled: something turned over.
      const q = r * 0.96;
      const i = r * 0.56;
      return (
        `M${f(cx)} ${f(cy - q)}a${f(q)} ${f(q)} 0 0 0 0 ${f(2 * q)}Z` +
        `M${f(cx)} ${f(cy - q)}a${f(q)} ${f(q)} 0 0 1 0 ${f(2 * q)}v${f(-(q - i))}a${f(i)} ${f(i)} 0 0 0 0 ${f(-2 * i)}Z`
      );
    }
    case "^":
      return `M${f(cx)} ${f(y + s * 0.04)}L${f(x + s)} ${f(y + s * 0.94)}H${f(x)}Z`;
    case "v":
      return `M${f(cx)} ${f(y + s * 0.96)}L${f(x + s)} ${f(y + s * 0.06)}H${f(x)}Z`;
    case ">":
      return `M${f(x + s * 0.96)} ${f(cy)}L${f(x + s * 0.06)} ${f(y + s)}V${f(y)}Z`;
    case "<":
      return `M${f(x + s * 0.04)} ${f(cy)}L${f(x + s * 0.94)} ${f(y + s)}V${f(y)}Z`;
    case "+": {
      const t = s * 0.32;
      const a = r - t / 2;
      return (
        `M${f(cx - t / 2)} ${f(y)}h${f(t)}v${f(a)}h${f(a)}v${f(t)}h${f(-a)}v${f(a)}h${f(-t)}v${f(-a)}h${f(-a)}v${f(-t)}h${f(a)}Z`
      );
    }
    case "-":
      return `M${f(x)} ${f(cy - s * 0.16)}h${f(s)}v${f(s * 0.32)}h${f(-s)}Z`;
    case "=":
    case "~": {
      const t = s * 0.26;
      return `M${f(x)} ${f(cy - s * 0.37)}h${f(s)}v${f(t)}h${f(-s)}ZM${f(x)} ${f(cy + s * 0.11)}h${f(s)}v${f(t)}h${f(-s)}Z`;
    }
    case "d":
      return `M${f(cx)} ${f(y - s * 0.06)}L${f(x + s * 1.06)} ${f(cy)}L${f(cx)} ${f(y + s * 1.06)}L${f(x - s * 0.06)} ${f(cy)}Z`;
    case "s":
      return `M${f(x + s * 0.06)} ${f(y + s * 0.06)}h${f(s * 0.88)}v${f(s * 0.88)}h${f(-s * 0.88)}Z`;
  }
}

/** One mark as an inline picture. It is decoration for the words beside it, so it is hidden from screen readers. */
export function glyph(mark: Mark, size = 14): SVGElement {
  return svg(
    "svg",
    { class: "glyph", width: size, height: size, viewBox: "-1 -1 18 18", "aria-hidden": "true", focusable: "false" },
    svg("path", { d: markPath(mark, 0, 0, 16), fill: "currentColor" }),
  );
}

/** The sample marks of one kind, for legends: enrollment shows both of its directions. */
export const kindGlyphs = (kind: Kind, size = 14): SVGElement[] =>
  (KINDS.find((k) => k.kind === kind)?.marks ?? []).map((mark) => glyph(mark, size));

/** A trial's conditions as a ground: one flat color, or a hard-edged stripe of each. */
const ground = (colors: string[]): string =>
  colors.length > 1
    ? `linear-gradient(90deg, ${colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`).join(", ")})`
    : (colors[0] ?? "var(--many)");

/**
 * A mark in a square of its condition's color: ink on color, readable on any
 * ground. A trial in several conditions gets one stripe of each color.
 */
export function tile(mark: Mark, colors: string[], size = 14): HTMLElement {
  return h("span", { class: "tile", style: `background:${ground(colors)}`, "aria-hidden": "true" }, glyph(mark, size));
}

/** The same square, holding whether the trial is open: a solid dot, or a ring for not yet. */
export function openTile(status: string | null | undefined, colors: string[]): HTMLElement {
  return h("span", { class: "tile", style: `background:${ground(colors)}`, "aria-hidden": "true" }, openDot(status));
}

/** Small arrow for "from this to that", drawn so it matches the marks. */
export function arrow(size = 20): SVGElement {
  return svg(
    "svg",
    { class: "arrow", width: size, height: size, viewBox: "0 0 20 20", "aria-hidden": "true", focusable: "false" },
    svg("path", { d: "M2 8.6h11V4l6 6-6 6v-4.6H2Z", fill: "currentColor" }),
  );
}

/** A tick, for things checked against the record. */
export function tick(size = 16): SVGElement {
  return svg(
    "svg",
    { class: "tick-mark", width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" },
    svg("path", { d: "M1.4 8.7 3.6 6.4l2.9 2.8 6-6.5 2.3 2.1-8.2 8.9Z", fill: "currentColor" }),
  );
}

/** A cross, for things that rule someone out. */
export function cross(size = 16): SVGElement {
  return svg(
    "svg",
    { class: "cross-mark", width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" },
    svg("path", { d: "M2.2 4.3 4.3 2.2 8 5.9l3.7-3.7 2.1 2.1L10.1 8l3.7 3.7-2.1 2.1L8 10.1l-3.7 3.7-2.1-2.1L5.9 8Z", fill: "currentColor" }),
  );
}

/** A trial's openness by shape: filled is recruiting, a ring is not open yet, pale is anything else. */
export function openDot(status: string | null | undefined): HTMLElement {
  const state = status === "RECRUITING" ? "open" : status === "NOT_YET_RECRUITING" ? "soon" : "shut";
  return h("span", { class: `dot dot-${state}`, "aria-hidden": "true" });
}

/** A round button that holds only a glyph; the label is spoken. */
export function iconButton(label: string, icon: Child, onclick: () => void, extra = ""): HTMLButtonElement {
  return h("button", { type: "button", class: `button button-icon ${extra}`.trim(), "aria-label": label, onclick }, icon);
}

export { kindOf };
