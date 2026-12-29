// Small shared pieces used by more than one page.

import { h, link, type Child } from "./dom";
import { formatInt, phaseBucket, phaseLabel, phaseTermKey, statusLabel, statusTermKey } from "./format";
import { term } from "./glossary";
import { openDot } from "./marks";
import type { CollectionSummary, Meta } from "./types";
import type { Tone } from "./config";

/** A full-width field of one tone, with its content in the page column. */
export function band(tone: Tone, attrs: { id?: string; class?: string; accent?: string | null; label?: string }, ...children: Child[]): HTMLElement {
  return h(
    "section",
    {
      id: attrs.id,
      class: `band tone-${tone}${attrs.class ? ` ${attrs.class}` : ""}`,
      style: attrs.accent ? `--area:${attrs.accent}` : null,
      "aria-label": attrs.label,
    },
    h("div", { class: "wrap" }, ...children),
  );
}

/** The areas with these ids, in this order: the order of the bits in a mark's area mask. */
export function areasIn(meta: Meta, ids: string[]): CollectionSummary[] {
  return ids.flatMap((id) => meta.collections.find((c) => c.id === id) ?? []);
}

/** A trial's status in words, with its shape: filled is open, a ring is not open yet. */
export function statusWords(status: string | null | undefined): HTMLElement {
  return h("span", { class: "status", "data-status": status ?? undefined }, openDot(status), term(statusTermKey(status), statusLabel(status)));
}

export function phaseWords(phases: string[] | null | undefined): HTMLElement {
  const bucket = phaseBucket(phases);
  return term(phaseTermKey(bucket), phaseLabel(bucket));
}

/** A condition's name with a square of its color. */
export function areaTag(area: CollectionSummary, linked = false): HTMLElement {
  const inside = [h("span", { class: "swatch", style: `background:${area.accent}`, "aria-hidden": "true" }), area.name];
  return linked ? link(`/c/${area.id}`, { class: "area-tag" }, inside) : h("span", { class: "area-tag" }, inside);
}

export function emptyState(title: string, ...body: Child[]): HTMLElement {
  return h("div", { class: "empty" }, h("p", { class: "empty-title" }, title), h("p", null, ...body));
}

/** A "Show more" pager over a list that can be re-rendered. */
export function showMoreButton(remaining: number, step: number, onClick: () => void): HTMLElement {
  return h(
    "button",
    { type: "button", class: "button", onclick: onClick },
    remaining > step ? `Show ${formatInt(step)} more` : `Show the last ${formatInt(remaining)}`,
    remaining > step ? h("span", { class: "quiet" }, ` of ${formatInt(remaining)}`) : null,
  );
}

export function select(id: string, options: [value: string, label: string][], value = ""): HTMLSelectElement {
  return h(
    "select",
    { id, class: "input" },
    options.map(([v, label]) => h("option", { value: v, selected: v === value }, label)),
  );
}

export function field(label: Child, control: HTMLElement, extra = ""): HTMLElement {
  return h("label", { class: `control ${extra}`.trim() }, h("span", { class: "control-label" }, label), control);
}

/** "A disclosure": a summary line that opens. */
export function details(summary: Child, open: boolean, ...children: Child[]): HTMLElement {
  return h("details", { class: "more-detail", open }, h("summary", null, summary), h("div", { class: "more-body" }, ...children));
}

export function errorBox(title: string, message: string): HTMLElement {
  return h(
    "section",
    { class: "band tone-paper" },
    h(
      "div",
      { class: "wrap message", role: "alert" },
      h("h1", { class: "tool-title" }, title),
      h("p", { class: "lead" }, message),
      h("p", null, link("/", { class: "button" }, "Go to the home page")),
    ),
  );
}

/** Short facts on one line, "Phase 2 · GLP-1 & obesity": a line breaks after a dot, never inside a short fact. */
export function dotted(facts: (string | null | undefined | false)[]): Child {
  const kept = facts.filter((fact): fact is string => !!fact);
  return kept.map((fact, i) => {
    const text = i < kept.length - 1 ? `${fact}\u00a0·` : fact;
    return [fact.length > 30 ? text : h("span", { class: "keep" }, text), " "];
  });
}

/** "High-risk" and "Double-blind" stay on one line of a headline. Only a longer word may break, at its hyphen or slash. */
const WHOLE = 13;
const JOINED = /[-–—/]/;

/** The length of the longest unbroken word, for CSS to size a headline that no word is ever split in. */
export const lettersOf = (text: string): string =>
  `--letters:${Math.max(6, ...text.split(/\s+/).flatMap((word) => (word.length <= WHOLE ? word.length : word.split(JOINED).map((part) => part.length))))}`;

/** A headline's text, with each short hyphenated word held together. */
export const headline = (text: string): Child =>
  text.split(/(\s+)/).map((word) => (word.length <= WHOLE && JOINED.test(word) ? h("span", { class: "keep" }, word) : word));

/** A condition's name as a headline: a line may start with "&" but never end on it. */
export const areaTitle = (name: string): string => name.replace("& ", "&\u00a0");

/** Holds the screen in the site's green until a page that takes a while is ready. */
export function loading(): HTMLElement {
  return h("section", { class: "band tone-field page-loading" }, h("div", { class: "wrap" }, h("p", { class: "loading", role: "status" }, "Loading…")));
}
