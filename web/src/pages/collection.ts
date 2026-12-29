// Condition page: every trial as a dot on the condition's color, its history,
// where it is recruiting, the table of all trials, and how the list is built.
// The page opens from two small files. The list itself, a much larger one, then
// makes the dots readable and fills in the table.

import type { Page } from "../config";
import { loadCollection, loadDay, loadHome, NotFoundError } from "../data";
import { external, h, link } from "../dom";
import { formatDate, formatInt, longDay, plural } from "../format";
import { term } from "../glossary";
import { historyDays, historyExplorer } from "../history";
import { openSpots } from "../map";
import { nearMap } from "../near";
import { trialField, trialFieldSoon, trialTable } from "../trials";
import type { Collection, Meta } from "../types";
import { areasIn, areaTitle, band } from "../ui";

function definition(collection: Collection): HTMLElement {
  const sum = collection.queries.reduce((total, q) => total + q.matched, 0);
  const twice = sum - collection.trial_count;
  return band(
    "mint",
    { class: "method" },
    h("h2", null, "How this list is built"),
    h(
      "div",
      { class: "method-body" },
      h(
        "div",
        { class: "prose" },
        h(
          "p",
          null,
          "These trials come from ClinicalTrials.gov searches, limited to ",
          term("study-type", "interventional studies"),
          ". Every refresh checks the counts against the registry's own numbers.",
        ),
        twice > 0
          ? h(
              "p",
              null,
              `${plural(twice, "trial")} ${twice === 1 ? "matches" : "match"} more than one search and ${twice === 1 ? "is" : "are"} counted once, which gives ${formatInt(collection.trial_count)}.`,
            )
          : null,
        collection.sponsors_of_note.length ? h("p", null, `Sponsors searched for by name: ${collection.sponsors_of_note.join(", ")}.`) : null,
        h("p", null, h("a", { class: "alone", href: `/data/feeds/${collection.id}.xml`, type: "application/rss+xml" }, "RSS feed of these changes")),
      ),
      h(
        "ul",
        { class: "queries" },
        collection.queries.map((q) =>
          h(
            "li",
            null,
            h("strong", { class: "num" }, formatInt(q.matched)),
            h("div", null, h("p", null, q.label), q.failed ? h("p", { class: "fine" }, "Not refreshed on the last run, so this is the previous list.") : null, external(q.web_url, null, "Run this search")),
          ),
        ),
      ),
    ),
  );
}

export async function collectionPage(meta: Meta, id: string): Promise<Page> {
  const area = meta.collections.find((c) => c.id === id);
  if (!area) throw new NotFoundError(id);
  const whole = loadCollection(id);
  whole.catch(() => undefined); // answered below, once the page is up
  const home = await loadHome();
  // Already in memory when the reader comes back to this page, which must then be as tall as they left it.
  const kept = await Promise.race([whole, null]);
  const areas = areasIn(meta, home.areas);
  const at = home.areas.indexOf(id);
  const since = meta.tracking_since ?? meta.snapshot_date;
  const name = area.name;
  const source = `Source: ClinicalTrials.gov, ${formatDate(meta.snapshot_date)}`;
  const dots = kept ? trialField(kept.trials, name, source) : trialFieldSoon(home.fields[id] ?? [], name, source);
  const table = h("div", null, kept ? trialTable(kept) : h("p", { class: "loading", role: "status" }, "Loading the list…"));
  const { plot, list } = historyExplorer({
    days: historyDays(home, id),
    areas,
    load: async (date) => (await loadDay(date)).changes.filter((c) => c.areas.includes(id)),
    scope: `in ${name}`,
  });
  const node = h(
    "div",
    { class: "condition-page" },
    band(
      "area",
      { class: "opening", accent: area.accent },
      h(
        "div",
        { class: "opening-text" },
        h("h1", null, areaTitle(name)),
        h("p", { class: "lead" }, area.why_it_matters),
        link(`/find?area=${encodeURIComponent(id)}`, { class: "button button-main" }, "Find one to join"),
        area.partial ? h("p", null, "Some searches could not be refreshed on the last run, so some trials show the previous day's record.") : null,
      ),
      dots,
    ),
    h(
      "section",
      { class: "band tone-field plot-band", "aria-labelledby": "history-title" },
      h("div", { class: "wrap" }, h("h2", { id: "history-title" }, `Every change since ${longDay(since, "")}`), plot),
    ),
    band("paper", { class: "day-band" }, list),
    nearMap({
      title: "Where it is recruiting",
      tone: "area",
      accent: area.accent,
      spots: (places) => openSpots(places, areas.map(() => "currentColor"), at),
      rest: { count: plural(area.recruiting_count, "trial"), words: " recruiting now" },
      scope: (trial) => trial.collections.includes(id),
      findHref: `/find?area=${encodeURIComponent(id)}`,
      findLabel: "Search by age and more",
      key: (places) =>
        places
          ? `One solid dot is one trial recruiting in one place: ${formatInt((places.by_area[at]?.open ?? []).filter(Boolean).length)} cities and towns. The faint dots are every place that has hosted a tracked trial.`
          : "One solid dot is one trial recruiting in one place.",
      list: 8,
    }),
    band("paper", {}, h("h2", null, `All ${plural(area.trial_count, "trial")}`), table),
    kept ? definition(kept) : null,
  );
  if (!kept) {
    whole.then(
      (collection) => {
        dots.replaceWith(trialField(collection.trials, name, source));
        table.replaceChildren(trialTable(collection));
        node.append(definition(collection));
      },
      () => table.replaceChildren(h("p", { role: "alert" }, "The list could not be reached. Check your connection and reload this page.")),
    );
  }
  return { title: name, node, tone: "area", accent: area.accent };
}
