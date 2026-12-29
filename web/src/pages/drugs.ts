// Drug pages: every tracked trial that lists a drug among its treatments, by its
// generic name, a brand name or a sponsor code (pipeline/writers.py drug_matcher).
// A drug file has a collection's shape, so the dots, the table and the map are
// the condition page's own.

import type { Page } from "../config";
import { loadDrug, loadDrugActivity, loadDrugIndex, loadHome } from "../data";
import { h, link } from "../dom";
import { drawOpen } from "../drawings";
import { formatDate, formatInt, longDay, plural } from "../format";
import { term } from "../glossary";
import { historyExplorer, historyOf } from "../history";
import { nearMap } from "../near";
import { trialField, trialTable } from "../trials";
import type { CollectionSummary, DrugEntry, Meta, Trial } from "../types";
import { areasIn, band, emptyState, lettersOf } from "../ui";

/** Whole-word pattern for a drug term; spaces and hyphens match either, as in the pipeline. */
function termPattern(text: string): string {
  const words = text
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return `(?<![\\w-])${words.join("[\\s-]?")}(?!\\w)`;
}

/**
 * The drugs with a page that this trial tests, matched like the pipeline's
 * drug_matcher: intervention names and other names, placebo left out. The
 * index carries each drug's name and other names, which cover its terms.
 */
export function drugsIn(trial: Pick<Trial, "interventions">, drugs: DrugEntry[]): DrugEntry[] {
  const text = trial.interventions
    .filter((iv) => !/\b(placebo|sham)\b/i.test(iv.name ?? ""))
    .map((iv) => [iv.name ?? "", ...iv.other_names].join(" | "))
    .join(" || ");
  if (!text) return [];
  return drugs.filter((drug) =>
    new RegExp([drug.name, ...drug.also_listed_as].map(termPattern).join("|"), "i").test(text),
  );
}

function method(): HTMLElement {
  return band(
    "mint",
    { class: "method" },
    h("h2", null, "How these lists are built"),
    h(
      "div",
      { class: "prose method-body" },
      h(
        "p",
        null,
        "A trial is listed for a drug when one of the treatments in its registry record (the ",
        term("intervention", "interventions"),
        ") names the drug: by its generic name, a brand name or the sponsor's code for it. A placebo made to look like the drug does not count, and neither does a mention only in the title or description.",
      ),
      h(
        "p",
        null,
        "Only trials in this site's three conditions are counted. Older drugs that appear in hundreds of trials as standard care, such as metformin and statins, have no page; search for them in ",
        link("/find", null, "Find a trial"),
        " or in a condition's table.",
      ),
    ),
  );
}

function drugRow(drug: DrugEntry): HTMLElement {
  const { recruiting_count: open, not_yet_recruiting_count: soon } = drug;
  const words = [open ? `${formatInt(open)} recruiting` : "", soon ? `${formatInt(soon)} not open yet` : ""].filter(Boolean).join(", ");
  return h(
    "li",
    { class: "drug-row" },
    h("div", null, h("h3", null, link(`/d/${drug.id}`, null, drug.name)), h("p", null, drug.drug_class)),
    h("div", { class: "drug-open" }, open + soon ? drawOpen(open, soon) : null, h("p", null, words || "None open now")),
    h("p", { class: "drug-total" }, h("strong", { class: "num" }, formatInt(drug.trial_count)), drug.trial_count === 1 ? " trial" : " trials"),
  );
}

export async function drugsPage(meta: Meta): Promise<Page> {
  const index = await loadDrugIndex();
  const groups: { area: CollectionSummary | null; drugs: DrugEntry[] }[] = [
    ...meta.collections.map((area) => ({ area, drugs: index.drugs.filter((d) => d.collections[0] === area.id) })),
    { area: null, drugs: index.drugs.filter((d) => !d.collections.length) },
  ].filter((group) => group.drugs.length);

  const node = h(
    "div",
    { class: "drugs-page" },
    band(
      "field",
      { class: "opening-plain" },
      h("h1", null, `${formatInt(index.drugs.length)} drugs, trial by trial`),
      h(
        "p",
        { class: "lead" },
        "Each dot is one trial you could join: solid is recruiting now, a ring is not open yet. A drug is listed under the condition where most of its trials are.",
      ),
    ),
    groups.map(({ area, drugs }) =>
      band(
        area ? "area" : "paper",
        { class: "drug-band", accent: area?.accent, id: `drugs-${area?.id ?? "other"}` },
        h("h2", null, area ? link(`/c/${area.id}`, null, area.name) : "No tracked trials yet"),
        h("ul", null, [...drugs].sort((a, b) => b.trial_count - a.trial_count).map(drugRow)),
      ),
    ),
    method(),
  );
  return { title: "Drugs", node, tone: "field" };
}

export async function drugPage(meta: Meta, id: string): Promise<Page> {
  const [drug, activity, home] = await Promise.all([loadDrug(id), loadDrugActivity(id), loadHome()]);
  const areas = areasIn(meta, home.areas);
  const mine = drug.collections.flatMap((cid) => areas.find((a) => a.id === cid) ?? []);
  const lower = drug.name.toLowerCase();
  const since = meta.tracking_since ?? meta.snapshot_date;
  const tone = drug.accent ? "area" : "mint";
  const find = `/find?q=${encodeURIComponent(lower)}`;
  const anyOpen = drug.recruiting_count + drug.not_yet_recruiting_count > 0;

  const history = historyOf(activity.changes, home.areas, since, meta.snapshot_date);
  const explorer = activity.changes.length
    ? historyExplorer({ ...history, areas, scope: `in trials of ${lower}` })
    : null;
  const openPlaces = activity.places.filter(([, , open]) => open > 0);

  const node = h(
    "div",
    { class: "condition-page drug-page" },
    band(
      tone,
      { class: "opening", accent: drug.accent },
      h(
        "div",
        { class: "opening-text" },
        h("h1", { style: lettersOf(drug.name) }, drug.name),
        h("p", { class: "lead" }, drug.drug_class, drug.also_listed_as.length ? `. Trials also list it as ${drug.also_listed_as.join(", ")}.` : ""),
        anyOpen ? link(find, { class: "button button-main" }, "Find one to join") : null,
        mine.length
          ? h("p", { class: "opening-areas" }, "In ", mine.map((a, i) => [i ? (i === mine.length - 1 ? " and " : ", ") : null, link(`/c/${a.id}`, null, a.name)]))
          : null,
      ),
      drug.trial_count
        ? trialField(drug.trials, drug.name, `Source: ClinicalTrials.gov, ${formatDate(meta.snapshot_date)}`)
        : emptyState("No tracked trials", `No trial this site tracks lists ${lower} as a treatment right now.`),
    ),
    explorer
      ? [
          h(
            "section",
            { class: "band tone-field plot-band", "aria-labelledby": "history-title" },
            h(
              "div",
              { class: "wrap" },
              h("h2", { id: "history-title" }, `${plural(activity.changes.length, "change")} since ${longDay(since, "")}`),
              explorer.plot,
            ),
          ),
          band("paper", { class: "day-band" }, explorer.list),
        ]
      : band(
          "field",
          {},
          h("h2", null, "No changes yet"),
          h("p", { class: "lead" }, `None of these trials has changed since tracking began on ${longDay(since, "")}.`),
        ),
    openPlaces.length
      ? nearMap({
          title: "Where it is recruiting",
          tone,
          accent: drug.accent,
          spots: (places) =>
            openPlaces.map(([place, , open]) => ({
              lat: (places.lat[place] ?? 0) / 100,
              lon: (places.lon[place] ?? 0) / 100,
              dots: Array.from({ length: open }, () => ({ color: "currentColor" })),
            })),
          rest: { count: plural(drug.recruiting_count, "trial"), words: ` recruiting in ${plural(openPlaces.length, "city or town", "cities and towns")}` },
          scope: (trial) => trial.drugs.includes(id),
          findHref: find,
          findLabel: "Search by age and more",
          key: () => "One solid dot is one trial recruiting in one place. The faint dots are every place that has hosted a tracked trial.",
          list: 8,
        })
      : null,
    drug.trial_count ? band("paper", {}, h("h2", null, `All ${plural(drug.trial_count, "trial")}`), trialTable(drug)) : null,
    method(),
  );
  return { title: drug.name, node, tone, accent: drug.accent };
}

