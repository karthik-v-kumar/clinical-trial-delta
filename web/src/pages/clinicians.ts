// For clinical professionals: a way into the search's clinician view, where
// sites are being added, and the trials that show a sign they may still be adding
// sites or patients (data/expanding.json). The site lists institutions, never
// investigators: named investigators and study contacts stay on ClinicalTrials.gov.

import { REGISTRY_URL, type Page } from "../config";
import { loadExpanding, loadSiteMoves } from "../data";
import { changeRow } from "../changes";
import { clear, external, h, link, type Child } from "../dom";
import { drawMarks, drawMoves, drawOpen } from "../drawings";
import { formatDate, formatInt, longDay, plural, sponsorClassLabel } from "../format";
import { followButton } from "../follow";
import { term } from "../glossary";
import { openTile, tile } from "../marks";
import type { ExpandingIndex, ExpandingSignal, ExpandingSignalType, ExpandingTrial, Meta, SiteMoves } from "../types";
import { areasIn, areaTag, band, emptyState, field, phaseWords, select, showMoreButton } from "../ui";

const wide = matchMedia("(min-width: 900px)");
const PAGE_SIZE = wide.matches ? 12 : 6;
const COUNTRIES_DRAWN = wide.matches ? 10 : 7;
const COUNTRIES_NAMED = 4;
const SITE_DOT = 7; // pixels from one site's dot to the next

const total = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
/** "industry", but still "U.S. federal agency". */
const sponsorKind = (code: string) => sponsorClassLabel(code).replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());

function listText(items: string[]): string {
  if (items.length > 3) return `${items.slice(0, 3).join(", ")} and ${formatInt(items.length - 3)} more`;
  return items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items.join("");
}

// --- where sites are being added -----------------------------------------------------

/** Every site that joined or left a trial lately: one mark each, country by country. */
function siteMoves(moves: SiteMoves, meta: Meta, listed: Set<string>, pick: (country: string) => void): HTMLElement {
  const areas = areasIn(meta, moves.areas);
  const colors = areas.map((a) => a.accent);
  const added = moves.countries.reduce((n, [, counts]) => n + total(counts), 0);
  const removed = moves.countries.reduce((n, [, , counts]) => n + total(counts), 0);
  const rows = moves.countries.map(([country, plus, minus]) => {
    const drawn = h("div", { class: "move-marks" });
    const node = h(
      "li",
      null,
      h(
        "p",
        { class: "move-words" },
        listed.has(country)
          ? h("button", { type: "button", class: "text-button", onclick: () => pick(country) }, country, h("span", { class: "sr-only" }, ": show its trials"))
          : h("strong", null, country),
        h("span", { class: "quiet num" }, [total(plus) ? `${formatInt(total(plus))} added` : "", total(minus) ? `${formatInt(total(minus))} removed` : ""].filter(Boolean).join(", ")),
      ),
      drawn,
    );
    return { node, draw: (width: number, size: number) => { clear(drawn); drawn.append(drawMoves(plus, minus, colors, width, size)); } };
  });

  const list = h("ul", { class: "moves" }, rows.slice(0, COUNTRIES_DRAWN).map((row) => row.node));
  let drawnAt = 0;
  const draw = () => {
    for (const row of rows) if (row.node.isConnected) row.draw(drawnAt, drawnAt < 500 ? 8 : 10);
  };
  new ResizeObserver(() => {
    const width = Math.floor(list.clientWidth);
    if (width < 80 || width === drawnAt) return;
    drawnAt = width;
    draw();
  }).observe(list);

  const more = rows.length > COUNTRIES_DRAWN
    ? h("button", { type: "button", class: "button", onclick: () => {
        list.append(...rows.slice(COUNTRIES_DRAWN).map((row) => row.node));
        draw();
        more?.remove();
        rows[COUNTRIES_DRAWN]?.node.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
      } }, `Show all ${formatInt(rows.length)} countries`)
    : null;

  return h(
    "figure",
    { class: "moves-figure", "aria-labelledby": "moves-title" },
    h("h2", { id: "moves-title" }, `${plural(added, "site")} added since ${longDay(moves.from, moves.to.slice(0, 4))}, and ${formatInt(removed)} removed`),
    h(
      "ul",
      { class: "field-key" },
      areas.map((area) => h("li", null, areaTag(area))),
      h("li", null, h("span", { class: "swatch", style: "background:var(--many)", "aria-hidden": "true" }), "More than one"),
    ),
    list,
    more,
    h(
      "figcaption",
      { class: "fine" },
      `1 plus is 1 site added to a tracked trial, and 1 minus is 1 site removed. A site that was only respelled counts as neither. Source: ClinicalTrials.gov, ${formatDate(moves.from)} to ${formatDate(moves.to)}.`,
    ),
  );
}

// --- the signs -----------------------------------------------------------------------

function signLabels(index: ExpandingIndex): Record<ExpandingSignalType, string> {
  return {
    sites_added: `Sites added in the last ${index.window_days} days`,
    enrollment_raised: `More people planned in the last ${index.window_days} days`,
    not_yet_recruiting: "Not open yet",
    newly_registered: `First posted in the last ${index.registered_days} days`,
  };
}

/** Why a trial is on the list, said and drawn like any other change. */
function signRow(signal: ExpandingSignal, colors: string[], today: string): HTMLElement {
  const row = (mark: HTMLElement, now: string, after: string, drawing: Child = null) =>
    h(
      "li",
      { class: "change" },
      mark,
      h("div", { class: "change-body" }, h("p", { class: "change-line" }, h("span", { class: "now" }, now)), drawing ? h("div", { class: "change-draw" }, drawing) : null, h("p", { class: "change-after" }, after)),
    );
  switch (signal.type) {
    case "sites_added": {
      const count = signal.count ?? 0;
      const where = signal.countries?.length ? `${listText(signal.countries)}, ` : "";
      return row(tile("+", colors, 16), `${plural(count, "site")} added`, `${where}${formatDate(signal.date)}`, count > 1 && count <= 96 ? drawMarks("+", count, 24) : null);
    }
    case "enrollment_raised":
      return changeRow(
        {
          change_id: "",
          type: "enrollment_change",
          field: "enrollment",
          old_value: { count: signal.from ?? 0, type: "ESTIMATED" },
          new_value: { count: signal.to ?? 0, type: "ESTIMATED" },
          detected_date: signal.date ?? today,
        },
        colors,
        { showDate: true },
      );
    case "not_yet_recruiting": {
      const passed = signal.date !== null && signal.date < today.slice(0, signal.date.length);
      return row(
        openTile("NOT_YET_RECRUITING", colors),
        "Not open yet",
        !signal.date ? "No planned start date" : passed ? `Planned start of ${formatDate(signal.date)} has passed` : `Planned start ${formatDate(signal.date)}`,
      );
    }
    case "newly_registered":
      return row(tile("o", colors, 16), "New trial", `First posted ${formatDate(signal.date)}`);
  }
}

function trialRow(trial: ExpandingTrial, index: ExpandingIndex, colors: string[], perRow: number): HTMLElement {
  const { site_count: open, planned_site_count: soon } = trial;
  const sites = [open ? `${formatInt(open)} recruiting` : "", soon ? `${formatInt(soon)} not open yet` : ""].filter(Boolean).join(", ");
  const named = trial.countries.slice(0, COUNTRIES_NAMED).map(([country, n]) => (trial.countries.length > 1 ? `${country} ${formatInt(n)}` : country));
  const more = trial.countries.length - COUNTRIES_NAMED;
  return h(
    "li",
    { class: "sign" },
    h("ul", { class: "changes", "aria-label": "Why it is listed" }, trial.signals.map((s) => signRow(s, colors, index.snapshot_date))),
    h(
      "div",
      { class: "found-body" },
      h("h3", null, link(`/t/${trial.nct_id}`, null, trial.title ?? trial.nct_id)),
      h(
        "p",
        { class: "found-line" },
        phaseWords(trial.phases),
        h("span", null, trial.sponsor ?? "Sponsor not given", trial.sponsor_class ? h("span", { class: "quiet" }, ` (${sponsorKind(trial.sponsor_class)})`) : null),
      ),
      h(
        "div",
        { class: "found-where" },
        sites
          ? [
              h("p", null, h("strong", null, `Sites: ${sites}`), h("span", { class: "quiet" }, ` in ${named.join(", ")}${more > 0 ? ` and ${plural(more, "more country", "more countries")}` : ""}`)),
              open + soon > 1 ? drawOpen(open, soon, perRow, SITE_DOT) : null,
            ]
          : h("p", { class: "quiet" }, "No sites listed yet"),
      ),
      h(
        "p",
        { class: "found-links" },
        followButton(trial.nct_id, trial.title, index.snapshot_date, "text-button"),
        external(`${REGISTRY_URL}study/${trial.nct_id}#contacts-and-locations`, null, "Sponsor and contacts", h("span", { class: "sr-only" }, ` for ${trial.nct_id}`)),
      ),
    ),
  );
}

/** The list and its filters; `pick` shows one country's trials. */
function signList(index: ExpandingIndex, meta: Meta): { node: HTMLElement; pick: (country: string) => void } {
  const labels = signLabels(index);
  const countryTrials = new Map<string, number>();
  for (const trial of index.trials) {
    for (const [country] of trial.countries) countryTrials.set(country, (countryTrials.get(country) ?? 0) + 1);
  }
  const area = select("sign-area", [["", "All three"], ...meta.collections.map((c): [string, string] => [c.id, c.name])]);
  const country = select("sign-country", [
    ["", "Any country"],
    ...[...countryTrials.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, n]): [string, string] => [name, `${name} (${formatInt(n)})`]),
  ]);
  const sign = select("sign-kind", [["", "Any sign"], ...(Object.keys(labels) as ExpandingSignalType[]).map((type): [string, string] => [type, labels[type]])]);
  const sponsor = select("sign-sponsor", [["", "Any sponsor"], ["INDUSTRY", "Industry"], ["OTHER", "Not industry"]]);
  const count = h("p", { class: "table-count", role: "status" });
  const list = h("ol", { class: "signs" });
  const more = h("div", { class: "more" });
  const colorsOf = (trial: ExpandingTrial) => areasIn(meta, trial.collections).map((a) => a.accent);

  const render = () => {
    const hits = index.trials.filter(
      (t) =>
        (!area.value || t.collections.includes(area.value)) &&
        (!country.value || t.countries.some(([name]) => name === country.value)) &&
        (!sign.value || t.signals.some((s) => s.type === sign.value)) &&
        (!sponsor.value || (sponsor.value === "INDUSTRY") === (t.sponsor_class === "INDUSTRY")),
    );
    count.textContent = hits.length ? `${plural(hits.length, "trial")}${country.value ? ` with sites in ${country.value}` : ""}, newest sign first. 1 dot is 1 site: solid is recruiting, a ring is not open yet.` : "";
    clear(list);
    clear(more);
    if (!hits.length) {
      const all = h("button", { type: "button", class: "button", onclick: () => { for (const control of [area, country, sign, sponsor]) control.value = ""; render(); area.focus(); } }, "Show all of them");
      more.append(emptyState("No trial matches these choices", "Try another country or sign."), h("p", { class: "actions" }, all));
      return;
    }
    const perRow = Math.max(24, Math.min(80, Math.floor((list.clientWidth || innerWidth - 32) * (wide.matches ? 0.5 : 1) / SITE_DOT) - (wide.matches ? 0 : 7)));
    let shown = 0;
    const showMore = () => {
      const next = hits.slice(shown, shown + PAGE_SIZE).map((t) => trialRow(t, index, colorsOf(t), perRow));
      list.append(...next);
      if (shown) next[0]?.querySelector<HTMLElement>("h3 a")?.focus({ preventScroll: true });
      shown += next.length;
      clear(more);
      if (hits.length > shown) more.append(showMoreButton(hits.length - shown, PAGE_SIZE, showMore));
    };
    showMore();
  };
  for (const control of [area, country, sign, sponsor]) control.addEventListener("change", render);
  render();

  const controls = h(
    "form",
    { class: "controls sign-controls", "aria-label": "Filter these trials", onsubmit: (event: Event) => event.preventDefault() },
    field("Condition", area),
    field("Country", country),
    field("Sign", sign),
    field("Sponsor", sponsor),
  );
  return {
    node: h("div", null, controls, count, list, more),
    pick: (name) => {
      country.value = name;
      render();
      controls.scrollIntoView({ block: "start" });
      country.focus({ preventScroll: true });
    },
  };
}

// --- the page --------------------------------------------------------------------------

export async function cliniciansPage(meta: Meta): Promise<Page> {
  const [index, moves] = await Promise.all([loadExpanding(), loadSiteMoves()]);
  const signs = signList(index, meta);
  const listed = new Set(index.trials.flatMap((t) => t.countries.map(([country]) => country)));

  const node = h(
    "div",
    { class: "clinicians-page" },
    band(
      "field",
      { class: "opening" },
      h(
        "div",
        { class: "opening-text" },
        h("h1", { class: "tool-title" }, "Refer a patient, or find a trial that is adding sites"),
        h(
          "p",
          { class: "lead" },
          "The clinician view of the search quotes each trial's HbA1c, BMI, eGFR and lipid cut-offs, and lists its design, comparators, primary endpoint and nearest institutions.",
        ),
        h("p", { class: "actions" }, link("/find?view=clinician", { class: "button button-main" }, "Open the clinician view"), link("/drugs", { class: "button" }, "Browse by drug")),
      ),
      siteMoves(moves, meta, listed, signs.pick),
    ),
    band(
      "paper",
      { id: "signs", class: "sign-band" },
      h("h2", null, `${plural(index.trials.length, "trial")} that may still be adding sites`),
      h(
        "p",
        { class: "lead" },
        "ClinicalTrials.gov has no sign-up for investigators. Sponsors choose the sites (",
        term("site-selection", "site selection"),
        "), often through a ",
        term("cro", "contract research organization"),
        ", so the sponsor's contact is the place to ask.",
      ),
      signs.node,
    ),
    band(
      "mint",
      { class: "method" },
      h("h2", null, "What a sign means"),
      h(
        "div",
        { class: "about-columns" },
        h("p", null, h("strong", null, "A sign is not an invitation."), " Only the sponsor can say whether it is still looking for sites. A new trial may have chosen them all already."),
        h(
          "p",
          null,
          h("strong", null, "Institutions, not investigators."),
          " This site lists the institutions that run each trial. The ",
          term("principal-investigator", "principal investigators"),
          " and study contacts are on ClinicalTrials.gov, which is the official and current source.",
        ),
        h(
          "p",
          null,
          h("strong", null, "Where the signs come from."),
          ` Sites added and larger enrollment targets come from this site's daily comparison of the registry over the last ${index.window_days} days. It began on ${formatDate(meta.tracking_since ?? meta.snapshot_date)}. “Not open yet” and “first posted” come from each trial's own record.`,
        ),
        h("p", null, h("strong", null, "Respelled sites."), " The registry gives sites no ID, so a site whose name is corrected can show up in this list as an added one. The trial's own page shows what was removed the same day."),
        h("p", null, h("strong", null, "Not medical advice."), " The study team decides whether a patient qualifies, using the trial's full criteria."),
      ),
    ),
  );
  return { title: "For clinicians", node, tone: "field" };
}
