// Trial page: the trial drawn to scale in time and people, its summary with the
// facts checked, every change this site has recorded, what is tested, who can
// join, and where.

import { changeRow } from "../changes";
import { aiNote, factCheck, markedSummary } from "../checked";
import type { Page, Tone } from "../config";
import { loadDrugIndex, loadPlaces, loadSummary, loadTrial } from "../data";
import { external, h, link, type Child } from "../dom";
import { crowd, drawAges } from "../drawings";
import { ageRange, criteria, inYears } from "../eligibility";
import { fieldKey, openness, type Openness } from "../field";
import { followButton } from "../follow";
import {
  allocationLabel,
  armTypeLabel,
  DOCTORS_OFFICE,
  formatDate,
  formatInt,
  interventionTypeLabel,
  longDay,
  maskingLabel,
  modelLabel,
  phaseLabel,
  phaseBucket,
  plural,
  registryText,
  sexLabel,
  sponsorKind,
  statusLabel,
  whoMaskedLabel,
} from "../format";
import { term } from "../glossary";
import { lane } from "../lane";
import { worldMap, type Spot } from "../map";
import { openDot } from "../marks";
import { mapHeight, whenNear } from "../near";
import type { AISummary, Checklist, CollectionSummary, DrugEntry, Enrollment, HistoryEntry, Meta, Site, Trial } from "../types";
import { areasIn, band, details, headline, lettersOf, phaseWords, statusWords } from "../ui";
import { drugsIn } from "./drugs";

/** Countries whose sites are listed without opening them. */
const SITES_OPEN_LIMIT = 12;
const COUNTRIES_SHOWN = 15;

// --- the opening ---------------------------------------------------------------------

/** The earliest target we recorded, if enrollment has since been replaced by an actual count. */
function earlierTarget(trial: Trial): Enrollment | null {
  if (trial.enrollment?.type !== "ACTUAL") return null;
  for (let i = trial.history.length - 1; i >= 0; i--) {
    const entry = trial.history[i];
    const before = entry?.old_value as Enrollment | null;
    if (entry?.type === "enrollment_change" && before?.type === "ESTIMATED") return before;
  }
  return null;
}

function people(trial: Trial): HTMLElement | null {
  const size = trial.enrollment;
  if (!size) return null;
  const enrolled = size.type === "ACTUAL";
  const target = earlierTarget(trial);
  return h(
    "div",
    { class: "trial-people" },
    h(
      "p",
      null,
      h("strong", null, plural(size.count, "person", "people")),
      " ",
      term("enrollment", enrolled ? "enrolled" : "planned"),
      target ? `, of ${formatInt(target.count)} planned` : "",
    ),
    size.count ? crowd(enrolled ? size.count : 0, target?.count ?? size.count) : null,
  );
}

function opening(trial: Trial, meta: Meta, areas: CollectionSummary[]): HTMLElement {
  const title = trial.brief_title ?? trial.nct_id;
  const open = trial.overall_status === "RECRUITING" || trial.overall_status === "NOT_YET_RECRUITING";
  const accent = areas[0]?.accent;
  const changes = trial.history.length;
  return h(
    "section",
    { class: `band tone-${accent ? "area" : "mint"} opening trial-opening`, style: accent ? `--area:${accent}` : null },
    h(
      "div",
      { class: "wrap" },
      h("h1", { class: title.length > 120 ? "title-long" : title.length > 60 ? "title-medium" : "title-short", style: lettersOf(title) }, headline(title)),
      h(
        "p",
        { class: "trial-line" },
        statusWords(trial.overall_status),
        phaseWords(trial.phases),
        trial.lead_sponsor?.name ? h("span", null, trial.lead_sponsor.name) : null,
        areas[0] ? link(`/c/${areas[0].id}`, null, areas[0].name) : null,
        external(trial.registry_url, null, trial.nct_id),
      ),
      trial.why_stopped ? h("p", { class: "trial-stopped" }, h("strong", null, "Why it stopped: "), registryText(trial.why_stopped)) : null,
      trial.has_results
        ? h(
            "p",
            null,
            term("results-posted", "Results posted"),
            trial.results_first_posted ? ` ${formatDate(trial.results_first_posted)}. ` : ". ",
            external(`${trial.registry_url}?tab=results`, null, "Read the results"),
          )
        : null,
      trial.in_watchlist
        ? null
        : h(
            "p",
            { class: "trial-stopped" },
            `This trial stopped matching this site's searches on ${formatDate(trial.left_watchlist_date)}. What follows is the last version saved, and it is no longer updated.`,
          ),
      h(
        "div",
        { class: "actions" },
        open ? external(`${trial.registry_url}#contacts-and-locations`, { class: "button button-main" }, "See who to contact") : null,
        followButton(trial.nct_id, title, meta.snapshot_date),
        link(`/t/${trial.nct_id}/print`, { class: "button" }, "Print for your doctor"),
      ),
      lane(trial, meta.snapshot_date),
      people(trial),
      h(
        "nav",
        { class: "trial-jump", "aria-label": "On this page" },
        changes ? h("a", { href: "#history" }, `${plural(changes, "change")} seen`) : null,
        h("a", { href: "#tested" }, "What is tested"),
        h("a", { href: "#eligibility" }, "Who can join"),
        h("a", { href: "#sites" }, trial.sites.length ? `Where: ${plural(trial.sites.length, "site")}` : "Where"),
      ),
    ),
    // A trial in more than one condition carries a stripe of each of the others.
    areas.slice(1).map((a) => h("div", { class: "trial-stripe", style: `background:${a.accent}` }, h("div", { class: "wrap" }, "Also in ", link(`/c/${a.id}`, null, a.name)))),
  );
}

// --- the summary ------------------------------------------------------------------------

const paragraphs = (text: string): HTMLElement[] =>
  text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => h("p", null, part));

function summarySection(trial: Trial, summary: AISummary | null, tone: Tone, accent: string | undefined): HTMLElement {
  const stale = summary !== null && summary.content_hash !== trial.content_hash;
  const current = summary !== null && !stale;
  const own = trial.brief_summary ? registryText(trial.brief_summary) : null;
  if (!current) {
    // Never show a summary of an older version of the record.
    return band(
      tone,
      { id: "summary", class: "trial-summary" },
      h("h2", null, "What this trial is about"),
      h("div", { class: "sponsor-words" }, own ? paragraphs(own) : h("p", null, "The registry record has no summary from the sponsor.")),
      h(
        "p",
        { class: "fine" },
        own ? "In the sponsor's own words, from the registry record. " : "",
        stale
          ? "The record changed after the AI summary was written, so it is hidden until a new one is ready."
          : "A plain-language AI summary has not been written for this trial yet; a few are added each day.",
      ),
    );
  }
  return band(
    tone,
    { id: "summary", class: "trial-summary", accent },
    h("h2", null, "What this trial is about"),
    h(
      "div",
      { class: "ai-example" },
      h(
        "div",
        null,
        h("p", { class: "ai-quote" }, markedSummary(summary.summary, summary.facts)),
        aiNote(trial.registry_url),
        own ? details("The sponsor's own summary", false, paragraphs(own)) : null,
      ),
      h(
        "div",
        null,
        factCheck(summary.facts, {
          phases: trial.phases,
          sponsor: trial.lead_sponsor?.name ?? null,
          enrollment: trial.enrollment,
          overall_status: trial.overall_status,
        }),
        h(
          "p",
          { class: "fine" },
          term("ai-summary", "Written by AI"),
          ` (${summary.model}) on ${formatDate(summary.generated_at.slice(0, 10))}, then checked against the record. `,
          link("/evals", null, "How the AI is checked"),
        ),
      ),
    ),
  );
}

// --- every change ---------------------------------------------------------------------------

function historySection(trial: Trial, since: string, areas: CollectionSummary[], tone: Tone): HTMLElement {
  const colors = areas.map((a) => a.accent);
  const days = new Map<string, HistoryEntry[]>();
  for (const entry of trial.history) days.set(entry.detected_date, [...(days.get(entry.detected_date) ?? []), entry]);
  return band(
    tone,
    { id: "history", class: "trial-history" },
    h("h2", null, `${plural(trial.history.length, "change")} since ${longDay(since, "")}`),
    h(
      "ol",
      { class: "trial-days" },
      [...days].map(([date, entries]) =>
        h(
          "li",
          null,
          h("h3", null, h("time", { datetime: date }, longDay(date))),
          h("ul", { class: "changes" }, entries.map((entry) => changeRow(entry, colors, { endpoints: Infinity }))),
        ),
      ),
    ),
  );
}

// --- what is tested ---------------------------------------------------------------------------

const MODEL_WORDS: Record<string, string> = {
  SINGLE_GROUP: "everyone gets the same treatment",
  PARALLEL: "the groups run side by side",
  CROSSOVER: "each person gets every treatment in turn",
  FACTORIAL: "treatments are tested in combination",
  SEQUENTIAL: "groups start one after another",
};

/** The design in the registry's words, each with what it means for someone in the trial. */
function design(trial: Trial): HTMLElement | null {
  const { allocation, masking, who_masked, intervention_model: model } = trial.design;
  const rows: Child[] = [];
  const row = (name: Child, meaning: string) => rows.push(h("li", null, h("strong", null, name), h("span", null, meaning)));
  if (allocation === "RANDOMIZED") row(term("randomized", "Randomized"), "chance decides who gets what");
  else if (allocation && allocation !== "NA") row(allocationLabel(allocation), "chance does not decide who gets what");
  if (masking === "NONE") row(term("open-label", "Open label"), "everyone knows who gets what");
  else if (masking) row(term("masking", maskingLabel(masking)), who_masked.length ? `hidden from ${whoMaskedLabel(who_masked)}` : "who gets what is hidden");
  if (model) row(term("intervention-model", modelLabel(model).replace(/ \(.*/, "")), MODEL_WORDS[model] ?? "");
  return rows.length ? h("ul", { class: "design" }, rows) : null;
}

/** "Drug: Vicadrostat" -> "Vicadrostat" */
const plainName = (name: string) => name.replace(/^(Drug|Device|Biological|Procedure|Radiation|Behavioral|Genetic|Dietary Supplement|Combination Product|Diagnostic Test|Other): /, "");

function armType(type: string | null): Child {
  if (type === "PLACEBO_COMPARATOR") return term("placebo", armTypeLabel(type));
  if (type === "ACTIVE_COMPARATOR") return term("active-comparator", armTypeLabel(type));
  return armTypeLabel(type);
}

/** Everyone in the trial, branching into its groups. */
function branches(trial: Trial): HTMLElement | null {
  const arms = trial.arm_groups;
  if (!arms.length) return null;
  const count = trial.enrollment ? plural(trial.enrollment.count, "person", "people") : "Everyone who joins";
  const chance = trial.design.allocation === "RANDOMIZED" && arms.length > 1;
  return h(
    "div",
    { class: "tree" },
    h("p", { class: "tree-root" }, h("strong", null, count), arms.length === 1 ? " in one " : chance ? ` split by chance into ${formatInt(arms.length)} ` : ` in ${formatInt(arms.length)} `, term("arm", arms.length === 1 ? "group" : "groups")),
    h(
      "ul",
      { class: "tree-arms" },
      arms.map((arm) =>
        h(
          "li",
          null,
          h("strong", null, arm.label ?? "Unnamed group"),
          h("p", null, arm.type ? [armType(arm.type), arm.intervention_names.length ? ": " : ""] : null, arm.intervention_names.map(plainName).join(" + ")),
        ),
      ),
    ),
  );
}

function testedSection(trial: Trial, drugs: DrugEntry[], tone: Tone): HTMLElement {
  return band(
    tone,
    { id: "tested", class: "trial-tested" },
    h("h2", null, "What is tested"),
    h(
      "div",
      { class: "tested-body" },
      h("div", null, branches(trial), design(trial)),
      h(
        "div",
        { class: "tested-lists" },
        h("h3", null, term("primary-endpoint", trial.primary_outcomes.length > 1 ? "Primary endpoints" : "Primary endpoint")),
        trial.primary_outcomes.length
          ? h(
              "ul",
              { class: "plain-items" },
              trial.primary_outcomes.map((o) => h("li", null, h("strong", null, o.measure ?? "Not described"), o.time_frame ? h("p", { class: "quiet" }, `Measured: ${o.time_frame}`) : null)),
            )
          : h("p", null, "The record lists none."),
        trial.interventions.length
          ? [
              h("h3", null, term("intervention", trial.interventions.length > 1 ? "Treatments" : "Treatment")),
              h(
                "ul",
                { class: "plain-items" },
                trial.interventions.map((item) => {
                  const match = drugsIn({ interventions: [item] }, drugs);
                  return h(
                    "li",
                    null,
                    h("strong", null, item.name ?? "Unnamed"),
                    h("p", { class: "quiet" }, [interventionTypeLabel(item.type), item.other_names.length ? `also called ${item.other_names.join(", ")}` : null].filter(Boolean).join(", ")),
                    match.map((drug) => h("p", null, link(`/d/${drug.id}`, null, `All ${plural(drug.trial_count, "trial")} of ${drug.name.toLowerCase()}`))),
                  );
                }),
              ),
            ]
          : null,
        trial.conditions.length ? [h("h3", null, term("condition", trial.conditions.length > 1 ? "Conditions" : "Condition")), h("p", null, trial.conditions.join("; "))] : null,
      ),
    ),
  );
}

// --- who can join -----------------------------------------------------------------------------------

function eligibilitySection(trial: Trial, tone: Tone): HTMLElement {
  const { criteria: original, minimum_age, maximum_age, sex, healthy_volunteers: healthy } = trial.eligibility;
  const list: Checklist | undefined = trial.eligibility_checklist;
  const [from, to] = [inYears(minimum_age), inYears(maximum_age)];
  return band(
    tone,
    { id: "eligibility", class: "trial-join" },
    h(
      "div",
      { class: "join-top" },
      h(
        "div",
        null,
        h("h2", null, "Who can join"),
        h("p", { class: "lead" }, sexLabel(sex ?? "ALL"), healthy === null ? "" : [". ", term("healthy-volunteers", "Healthy volunteers"), healthy ? " are accepted" : " are not accepted"], "."),
      ),
      h("div", { class: "join-ages" }, h("p", { class: "ages-words" }, ageRange(minimum_age, maximum_age)), from === null && to === null ? null : drawAges(from ?? 0, to)),
    ),
    list?.parsed
      ? [
          list.notes.map((note) => h("p", { class: "registry-text" }, note)),
          h("div", { class: "criteria" }, criteria(`You must meet ${list.inclusion.length === 1 ? "this" : `these ${formatInt(list.inclusion.length)}`}`, list.inclusion, "in"), criteria(list.exclusion.length === 1 ? "This rules you out" : `Any of these ${formatInt(list.exclusion.length)} rules you out`, list.exclusion, "out")),
        ]
      : original
        ? h("div", { class: "registry-pre" }, registryText(original))
        : h("p", null, "The registry record lists no eligibility criteria."),
    h(
      "p",
      { class: "fine join-note" },
      list?.parsed
        ? "Sorted automatically from the registry's text. "
        : original
          ? "This record does not separate its criteria into two lists, so they are shown as the registry has them. "
          : "",
      "Only the study team can decide whether someone qualifies.",
    ),
    list?.parsed && original ? details("The registry's original text", false, h("div", { class: "registry-pre" }, registryText(original))) : null,
  );
}

// --- where ----------------------------------------------------------------------------------------------

function siteLine(site: Site): HTMLElement {
  const place = [site.city, site.state].filter(Boolean).join(", ") || "Place not given";
  return h(
    "li",
    null,
    openDot(site.status),
    h("div", null, h("strong", null, place), site.facility ? h("p", null, site.facility) : null, site.status && site.status !== "RECRUITING" ? h("p", { class: "quiet" }, statusLabel(site.status)) : null),
  );
}

function sitesSection(trial: Trial, accent: string | undefined): HTMLElement {
  const { sites } = trial;
  if (!sites.length) {
    return band("field", { id: "sites" }, h("h2", null, "Where"), h("p", { class: "lead" }, "The registry record lists no sites yet."));
  }
  const byCountry = new Map<string, Site[]>();
  const counts: Record<Openness, number> = { open: 0, soon: 0, shut: 0 };
  const waiting = trial.overall_status === "NOT_YET_RECRUITING";
  // Before a trial opens, the registry gives its sites no status: all of them are planned.
  const stateOf = (site: Site): Openness => (waiting && !site.status ? "soon" : openness(site.status));
  const spots = new Map<string, Spot>();
  let unplaced = 0;
  for (const site of sites) {
    const country = site.country ?? "Country not given";
    byCountry.set(country, [...(byCountry.get(country) ?? []), site]);
    const state = stateOf(site);
    counts[state] += 1;
    if (site.lat === null || site.lon === null) {
      unplaced += 1;
      continue;
    }
    const key = `${site.lat},${site.lon}`;
    const spot = spots.get(key) ?? { lat: site.lat, lon: site.lon, dots: [] };
    spot.dots.push({ color: state === "shut" ? "var(--fg-2)" : (accent ?? "currentColor"), ring: state === "soon" });
    spots.set(key, spot);
  }
  for (const spot of spots.values()) spot.dots.sort((a, b) => Number(a.color === "var(--fg-2)") - Number(b.color === "var(--fg-2)"));
  const countries = [...byCountry].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const stage = h("div", { class: "map-stage" });
  const only = countries.length === 1 ? countries[0]?.[0] : null;
  const words = `${plural(sites.length, "site")} in ${only ? only.replace(/^(United|Netherlands|Philippines)/, "the $1") : plural(countries.length, "country", "countries")}`;
  if (spots.size) {
    whenNear(stage, () => {
      const draw = (base: Parameters<typeof worldMap>[0]["base"]) =>
        stage.append(worldMap({ base, spots: [...spots.values()], fit: true, height: mapHeight, label: `Map of ${words}, one dot each. They are listed below.` }).node);
      loadPlaces().then(draw, () => draw(null));
    });
  }
  const open = sites.length <= SITES_OPEN_LIMIT || (countries.length === 1 && sites.length <= 40);
  const country = ([name, list]: [string, Site[]]) =>
    details([name, h("span", { class: "quiet" }, ` ${formatInt(list.length)}`)], open, h("ul", { class: "site-list" }, list.map(siteLine)));
  const columns = h("div", { class: "countries" }, countries.slice(0, COUNTRIES_SHOWN + 3 < countries.length ? COUNTRIES_SHOWN : Infinity).map(country));
  const rest = countries.slice(columns.childElementCount);
  return h(
    "section",
    { class: "band tone-field trial-where", id: "sites", "aria-labelledby": "sites-title" },
    h("div", { class: "wrap" }, h("h2", { id: "sites-title" }, words), fieldKey(counts, "sites")),
    spots.size ? stage : null,
    h(
      "div",
      { class: "wrap" },
      unplaced ? h("p", { class: "fine" }, `${plural(unplaced, "site")} ${unplaced === 1 ? "has" : "have"} no location in the registry, so ${unplaced === 1 ? "it is" : "they are"} listed but not on the map.`) : null,
      sites.some((site) => site.facility === DOCTORS_OFFICE)
        ? h("p", { class: "fine" }, "Doctors' names are left out here. They are in the ", external(trial.registry_url, {}, "official record"), ".")
        : null,
      countries.length === 1 && open
        ? h("ul", { class: "site-list" }, sites.map(siteLine))
        : columns,
      rest.length
        ? h(
            "button",
            {
              type: "button",
              class: "button",
              onclick: (event: Event) => {
                columns.append(...rest.map(country));
                (event.currentTarget as HTMLElement).remove();
              },
            },
            `Show all ${formatInt(countries.length)} countries`,
          )
        : null,
    ),
  );
}

// --- the official record ----------------------------------------------------------------------------------

function recordSection(trial: Trial, meta: Meta, since: string, tone: Tone): HTMLElement {
  const fact = (name: Child, ...value: Child[]) => h("div", null, h("dt", null, name), h("dd", null, ...value));
  const sponsor = trial.lead_sponsor;
  const kind = sponsorKind(sponsor?.class);
  return band(
    tone,
    { id: "record", class: "trial-record" },
    h("h2", null, "The official record"),
    h(
      "dl",
      { class: "record-facts" },
      trial.official_title && trial.official_title !== trial.brief_title ? fact("Full title", trial.official_title) : null,
      fact(term("sponsor"), sponsor?.name ?? "Not listed", kind ? h("span", { class: "quiet" }, `, ${kind}`) : null),
      trial.collaborators.length ? fact(term("collaborator", trial.collaborators.length > 1 ? "Collaborators" : "Collaborator"), trial.collaborators.join("; ")) : null,
      trial.acronym ? fact("Short name", trial.acronym) : null,
      fact("In the registry", `First posted ${formatDate(trial.first_posted)}, last updated ${formatDate(trial.last_update_posted)}`),
      fact(
        "On this site",
        `Copied ${formatDate(meta.snapshot_date)}. `,
        trial.history.length ? "" : `No tracked change since ${longDay(since, "")}, when daily comparison began.`,
      ),
    ),
    h("p", null, external(trial.registry_url, { class: "button" }, "Open it on ClinicalTrials.gov")),
  );
}

export async function trialPage(meta: Meta, nctId: string): Promise<Page> {
  const [trial, summary, drugIndex] = await Promise.all([
    loadTrial(nctId),
    loadSummary(nctId),
    loadDrugIndex().catch(() => null), // drug links are extra; the page works without them
  ]);
  const areas = areasIn(meta, trial.collections);
  const accent = areas[0]?.accent;
  const since = meta.tracking_since ?? meta.snapshot_date;
  // Reading grounds take turns, whichever sections this trial has.
  let turns = 0;
  const ground = (): Tone => (turns++ % 2 ? "mint" : "paper");
  const node = h(
    "article",
    { class: "trial-page" },
    opening(trial, meta, areas),
    summarySection(trial, summary, ground(), accent),
    trial.history.length ? historySection(trial, since, areas, ground()) : null,
    testedSection(trial, drugIndex?.drugs ?? [], ground()),
    eligibilitySection(trial, ground()),
    sitesSection(trial, accent),
    recordSection(trial, meta, since, ground()),
  );
  return {
    title: `${trial.brief_title ?? trial.nct_id} (${phaseLabel(phaseBucket(trial.phases))})`,
    node,
    tone: accent ? "area" : "mint",
    accent,
  };
}
