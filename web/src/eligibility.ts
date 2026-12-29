// Who can join: ages in words, and the eligibility checklist the pipeline sorts
// out of the sponsor's own text (pipeline/eligibility.py).

import { h } from "./dom";
import { formatInt, registryText } from "./format";
import { cross, tick } from "./marks";
import type { ChecklistItem, Trial } from "./types";

const CRITERIA_SHOWN = 8;

/** "18 Years" -> 18, "6 Months" -> 0.5 */
export function inYears(age: string | null): number | null {
  const [, amount, unit] = age?.match(/^(\d+)\s+(\w+)/) ?? [];
  if (!amount || !unit) return null;
  const per = /^year/i.test(unit) ? 1 : /^month/i.test(unit) ? 12 : /^week/i.test(unit) ? 52 : 365;
  return Number(amount) / per;
}

export function ageRange(minimum: string | null, maximum: string | null): string {
  const lower = (text: string) => text.toLowerCase();
  if (minimum && maximum) {
    const [a, b] = [minimum.split(" "), maximum.split(" ")];
    return a[1] === b[1] ? `${a[0]} to ${lower(maximum)}` : `${lower(minimum)} to ${lower(maximum)}`;
  }
  if (minimum) return `${lower(minimum)} and older`;
  if (maximum) return `Up to ${lower(maximum)}`;
  return "No age limit listed";
}

/** Whether anyone gets a placebo or sham, by the trial's groups or by what it lists as given. */
export function givesPlacebo(trial: Trial): boolean {
  return (
    trial.arm_groups.some((arm) => arm.type === "PLACEBO_COMPARATOR" || arm.type === "SHAM_COMPARATOR") ||
    trial.interventions.some((given) => /\b(placebo|sham)\b/i.test(given.name ?? ""))
  );
}

/**
 * One side of a trial's eligibility checklist: ticks for what someone must meet,
 * crosses for what rules them out. A long one shows its first items and a button.
 */
export function criteria(title: string, items: ChecklistItem[], kind: "in" | "out", shown = CRITERIA_SHOWN): HTMLElement | null {
  if (!items.length) return null;
  const row = (item: ChecklistItem, i: number) => {
    // The registry's own sub-headings ("Main phase", "Extension phase") stay where they were.
    const heading = item.group && item.group !== items[i - 1]?.group ? h("li", { class: "check-group" }, h("h4", null, item.group)) : null;
    return [
      heading,
      h(
        "li",
        { class: "check-item" },
        h("span", { class: "check-mark" }, kind === "in" ? tick(17) : cross(15)),
        h("div", null, registryText(item.text), item.sub_items?.length ? h("ul", { class: "sub-items" }, item.sub_items.map((sub) => h("li", null, sub))) : null),
      ),
    ];
  };
  const list = h("ul", { class: `checks checks-${kind}` });
  const all = items.map(row);
  const few = items.length > shown + 3;
  list.append(...all.slice(0, few ? shown : all.length).flat().filter((el) => el !== null));
  const button = few
    ? h(
        "button",
        {
          type: "button",
          class: "button",
          onclick: () => {
            list.append(...all.slice(shown).flat().filter((el) => el !== null));
            button?.remove();
          },
        },
        `Show all ${formatInt(items.length)}`,
      )
    : null;
  return h("div", null, h("h3", null, title), list, button);
}
