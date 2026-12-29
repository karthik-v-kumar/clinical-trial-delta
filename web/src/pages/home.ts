// Home: the whole history first, then the day's changes, trials near a city,
// the three conditions, the drugs, and one AI summary next to its check.

import { aiNote, factCheck, markedSummary } from "../checked";
import { APP_NAME, REGISTRY_URL, type Page } from "../config";
import { loadDay, loadDrugIndex, loadHome } from "../data";
import { h, link } from "../dom";
import { dotField, fieldKey, sharedScale, type SharedScale } from "../field";
import { formatDate, formatInt, plural } from "../format";
import { term } from "../glossary";
import { historyDays, historyExplorer } from "../history";
import { openSpots } from "../map";
import { nearMap } from "../near";
import { summarySquares } from "../squares";
import { phaseDots } from "../trials";
import type { CollectionSummary, DrugEntry, HomeFile, Meta } from "../types";
import { areasIn, areaTitle, band } from "../ui";

const DRUGS_SHOWN = 14;

function hero(meta: Meta, plot: HTMLElement): HTMLElement {
  return h(
    "section",
    { class: "hero tone-field", "aria-labelledby": "claim" },
    h(
      "div",
      { class: "wrap" },
      h("h1", { id: "claim", class: "claim" }, "Version history for the clinical trial registry"),
      h(
        "div",
        { class: "hero-line" },
        h(
          "p",
          { class: "lead" },
          `Every mark is one change to one of ${formatInt(meta.totals.trials)} trials, caught by comparing ClinicalTrials.gov with itself every day.`,
        ),
        h("a", { class: "button button-main", href: "#near-title" }, "Find a trial near you"),
      ),
      plot,
    ),
  );
}

function near(home: HomeFile, areas: CollectionSummary[]): HTMLElement {
  const { places } = home;
  return nearMap({
    title: "Find a trial near you",
    tone: "field",
    spots: (file) => openSpots(file, areas.map((a) => a.accent)),
    rest: { count: plural(places.recruiting_trials, "trial"), words: ` recruiting in ${formatInt(places.recruiting)} cities and towns` },
    findHref: "/find",
    findLabel: "See every open trial",
    key: () =>
      `One bright dot is one trial recruiting in one place. The faint dots are all ${formatInt(places.total)} cities and towns that have hosted these trials, in ${formatInt(places.countries)} countries.`,
    foot: h("p", { class: "near-pro" }, "Clinical professional? ", link("/clinicians", null, "See the clinician view and trials adding sites")),
  });
}

/** One condition as a field of its color, with a dot for each of its trials. */
function condition(area: CollectionSummary, home: HomeFile, days: number, scale: SharedScale): HTMLElement {
  const { states, byPhase, counts } = phaseDots(home.fields[area.id] ?? []);
  return h(
    "section",
    { class: "condition tone-area", style: `--area:${area.accent}`, "aria-labelledby": `area-${area.id}` },
    h("h2", { id: `area-${area.id}` }, link(`/c/${area.id}`, null, areaTitle(area.name))),
    h("p", { class: "condition-why" }, area.why_it_matters),
    h(
      "div",
      { class: "condition-field" },
      h("p", { class: "condition-count" }, h("strong", null, plural(states.length, "trial")), `, ${plural(area.changes_recent, "change")} in ${days} days`),
      fieldKey(counts),
      dotField({
        states,
        groupings: [byPhase],
        title: `${plural(states.length, "trial")} in ${area.name}, one dot each.`,
        cap: (width) => (width < 420 ? 360 : 400),
        scale,
        source: `Source: ClinicalTrials.gov, ${formatDate(home.snapshot_date)}`,
      }),
    ),
  );
}

function drugIndex(drugs: DrugEntry[], areas: CollectionSummary[]): HTMLElement {
  const shown = [...drugs].sort((a, b) => b.trial_count - a.trial_count).slice(0, DRUGS_SHOWN);
  return band(
    "paper",
    { class: "drugs-band" },
    h("h2", null, "Or start from a drug"),
    h("p", { class: "lead" }, "With the number of tracked trials that test it."),
    h(
      "ul",
      { class: "drug-run" },
      shown.map((drug) => {
        const area = areas.find((a) => a.id === drug.collections[0]);
        return h(
          "li",
          { style: area ? `--area:${area.accent}` : null },
          link(`/d/${drug.id}`, null, h("span", { class: "drug-run-name" }, drug.name), " ", h("span", { class: "num" }, formatInt(drug.trial_count))),
        );
      }),
    ),
    h("p", { class: "drugs-all" }, link("/drugs", { class: "button" }, `All ${drugs.length} drugs`)),
  );
}

function aiSection(home: HomeFile, areas: CollectionSummary[]): HTMLElement | null {
  const { example, checks } = home;
  if (!example || !checks) return null;
  const mine = areas.filter((a) => example.areas.includes(a.id));
  const odd = checks.stale + (checks.published - checks.passed - checks.stale);
  return band(
    "mint",
    { class: "ai-band", accent: mine[0]?.accent ?? null },
    h("h2", null, "AI writes the summaries. The record checks them."),
    h(
      "div",
      { class: "ai-example" },
      h(
        "div",
        null,
        h("blockquote", { class: "ai-quote" }, h("p", null, markedSummary(example.summary, example.facts))),
        h("p", { class: "fine" }, "The published summary of ", link(`/t/${example.nct_id}`, null, example.title ?? example.nct_id)),
        aiNote(`${REGISTRY_URL}study/${example.nct_id}`),
      ),
      h(
        "div",
        null,
        factCheck(example.facts, example.record),
        h(
          "p",
          { class: "fine" },
          "A summary is published only when the ",
          term("phase", "phase"),
          ", ",
          term("sponsor", "sponsor"),
          ", ",
          term("enrollment", "enrollment"),
          " and ",
          term("status", "status"),
          " the AI states with it match the record exactly.",
        ),
      ),
    ),
    h(
      "div",
      { class: "ai-all" },
      h("h3", null, `${formatInt(checks.passed)} of ${formatInt(checks.published)} published summaries match today's record`),
      summarySquares({
        total: checks.published,
        odd,
        oddWords: odd === checks.stale ? "out of date, so hidden for now" : "did not pass, so hidden",
        label: `${formatInt(checks.published)} squares, one per published summary. ${formatInt(checks.passed)} are filled.`,
      }),
      h("p", { class: "ai-more" }, link("/evals", { class: "button" }, "See every check")),
    ),
  );
}

export async function homePage(meta: Meta): Promise<Page> {
  const [home, drugs] = await Promise.all([loadHome(), loadDrugIndex()]);
  const areas = areasIn(meta, home.areas);
  const since = meta.tracking_since ?? meta.snapshot_date;
  const { plot, list } = historyExplorer({
    days: historyDays(home),
    areas,
    load: async (date) => (await loadDay(date)).changes,
    note: [
      `${formatInt(meta.totals.changes_all_time)} recorded since ${formatDate(since)}. `,
      h("a", { href: "/data/feeds/all.xml", type: "application/rss+xml" }, "RSS feed"),
    ],
  });
  const scale = sharedScale();
  const node = h(
    "div",
    { class: "home" },
    hero(meta, plot),
    band("paper", { class: "day-band" }, list),
    near(home, areas),
    h("div", { class: "conditions" }, areas.map((area) => condition(area, home, meta.recent_window_days, scale))),
    drugIndex(drugs.drugs, areas),
    aiSection(home, areas),
  );
  return { title: APP_NAME, node, tone: "field" };
}
