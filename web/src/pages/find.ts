// Find a trial: trials that are recruiting, or listed as not yet recruiting, near
// a place, narrowed by the age and sex limits the registry lists and by what is
// being tested. Recruiting trials always come first. The map beside the list
// shows every site of every match, and closes in on the place that is chosen.
// Everything runs in the browser from data/finder.json (matching: finder.ts); the
// place, age and other answers a visitor gives are never sent anywhere or saved,
// and nothing is written to the address but the chosen condition and view.
//
// The clinician view adds, per result, the lab cut-offs quoted from the
// eligibility criteria, the design, comparators, primary endpoint and target
// enrollment (data/clinical.json, loaded when the view is first switched on),
// and, with a place set, the nearest institutions from the trial's own file.

import { cityBox } from "../city";
import { REGISTRY_URL, type Page } from "../config";
import { loadClinical, loadFinder, loadPlaces, loadTrial } from "../data";
import { clear, external, h, link, type Child } from "../dom";
import { drawOpen, drawReach } from "../drawings";
import {
  ANY_DISTANCE,
  cityWeights,
  DEFAULT_RADIUS,
  findTrials,
  NO_FILTERS,
  originOf,
  RADII,
  takeOver,
  type Filters,
  type Group,
  type Hit,
  type Origin,
  type View,
} from "../finder";
import { followButton } from "../follow";
import {
  allocationLabel,
  daysBetween,
  DOCTORS_OFFICE,
  formatDate,
  formatDateValue,
  formatEnrollment,
  formatInt,
  maskingLabel,
  modelLabel,
  plural,
  sexLabel,
  sponsorInSentence,
} from "../format";
import { cityName, fold, milesBetween, type City } from "../geo";
import { term } from "../glossary";
import { worldMap, type Place, type Spot, type WorldMap } from "../map";
import { glyph, openTile } from "../marks";
import type { Mark } from "../notation";
import type { ClinicalDetail, ClinicalIndex, FinderIndex, FinderTrial, InterventionKind, Meta } from "../types";
import { areasIn, band, details, emptyState, field, phaseWords, select, showMoreButton } from "../ui";

const GROUP_TITLES: Record<Group, string> = { open: "Recruiting now", soon: "Not open yet" };

const KIND_LABELS: Record<InterventionKind, string> = {
  medicine: "Medicines",
  device: "Devices and tests",
  lifestyle: "Diet, exercise or behavior",
  procedure: "Surgery and other procedures",
  other: "Other",
};
const KINDS = Object.keys(KIND_LABELS) as InterventionKind[];

/** Glossary keys for the labs the clinician view quotes. */
const LAB_TERMS: Record<string, string> = {
  HbA1c: "hba1c",
  BMI: "bmi",
  eGFR: "egfr",
  "LDL-C": "ldl-c",
  Triglycerides: "triglycerides",
  "Lp(a)": "lp-a",
};

/** "Research Site", "Novartis Investigative Site", "Site 104": the registry names no institution. */
const UNNAMED_SITE = /^(?:.*\b)?(?:research|investigative|investigational|clinical|study|trial)\s+(?:site|center|centre)(?:\s*(?:no\.?|#)?\s*\d+)?$|^site\s*(?:no\.?|#)?\s*\d+$/i;
const CLOSED_SITE = new Set(["ACTIVE_NOT_RECRUITING", "COMPLETED", "SUSPENDED", "TERMINATED", "WITHDRAWN"]);
const INSTITUTIONS_SHOWN = 4;

/** Wide enough for the map to stand beside the list and stay there. */
const beside = matchMedia("(min-width: 1000px)");
/** Results shown per group before "Show more"; recruiting trials get the longer first page. */
const PAGE_SIZE: Record<Group, number> = beside.matches ? { open: 15, soon: 8 } : { open: 8, soon: 4 };
const SITE_DOT = 7; // pixels from one site's dot to the next

// --- wording ------------------------------------------------------------------

function years(value: number): string {
  if (value < 1) {
    const months = Math.round(value * 12);
    return months === 1 ? "1 month" : `${months} months`;
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function ageText(min: number | null, max: number | null): string {
  if (min === null && max === null) return "No age limits listed";
  if (min !== null && max !== null) {
    return min < 1 ? `Ages ${years(min)} to ${years(max)} years` : `Ages ${years(min)} to ${years(max)}`;
  }
  if (min !== null) return `Ages ${years(min)} and older`;
  const upper = max ?? 0;
  return upper < 1 ? `Up to ${years(upper)} old` : `Up to age ${years(upper)}`;
}

function distanceText(miles: number): string {
  if (miles < 1) return "less than a mile away";
  const rounded = miles < 10 ? Math.round(miles) : Math.round(miles / 5) * 5;
  return `about ${formatInt(rounded)} ${rounded === 1 ? "mile" : "miles"} away`;
}

/** "in Germany and Japan" for one or two countries, "in 5 countries" for more. */
function countriesText(index: FinderIndex, cities: number[]): string {
  const countries: string[] = [];
  for (const i of cities) {
    const country = index.cities[i]?.country;
    if (country && !countries.includes(country)) countries.push(country);
  }
  if (!countries.length) return "";
  return countries.length <= 2 ? ` in ${countries.join(" and ")}` : ` in ${countries.length} countries`;
}

/** A planned start is the sponsor's estimate; say so plainly when it has already gone by. */
export function plannedStartText(start: string, today: string): string {
  const passed = start < today.slice(0, start.length);
  return passed ? `${formatDate(start)}, now past; the record still says not yet recruiting` : formatDate(start);
}

/** The first three, and how many more there are. */
const few = (items: string[]) => (items.length > 4 ? `${items.slice(0, 3).join(", ")} and ${items.length - 3} more` : items.join(", "));

/** The place in a sentence: its city alone, since the box beside it has the rest. */
const shortPlace = (origin: Origin) => origin.label.split(",")[0] ?? origin.label;

// --- one result -----------------------------------------------------------------

/** What happened to it lately, each line with its mark. */
function newsLines(index: FinderIndex, hit: Hit, filters: Filters): HTMLElement[] {
  const today = index.snapshot_date;
  const recent = (date: string | null | undefined) =>
    Boolean(date) && daysBetween(date as string, today) < index.news_window_days;
  const { origin, radius } = filters;
  const lines: HTMLElement[] = [];
  const line = (mark: Mark, text: string) => lines.push(h("li", null, glyph(mark, 15), h("span", null, text)));
  const { trial } = hit;
  if (trial.opened) line("c", `Started recruiting ${formatDate(trial.opened)}`);
  for (const added of trial.new_sites ?? []) {
    const all = added.cities.flatMap((i) => {
      const city = index.cities[i];
      return city ? [{ city, open: trial.cities.includes(i) }] : [];
    });
    const near = origin ? all.filter((site) => radius === ANY_DISTANCE || milesBetween(origin, site.city) <= radius) : [];
    const named = near.length ? near : all;
    if (!named.length) continue;
    // A site that was added but has not opened is a planned one.
    const noun = named.every((site) => !site.open) ? "planned site" : "site";
    const what = `${named.length === 1 ? "New" : `${named.length} new`} ${noun}${named.length === 1 ? "" : "s"}${near.length ? " nearby" : ""}`;
    const where = named.length === 1 && named[0] ? ` in ${named[0].city.city}` : "";
    line("+", `${what}${where}, added ${formatDate(added.date)}`);
  }
  if (!trial.opened && recent(trial.first_posted)) line("o", `First posted ${formatDate(trial.first_posted)}`);
  return lines;
}

interface ResultContext {
  index: FinderIndex;
  filters: Filters;
  colors: (trial: FinderTrial) => string[];
  clinical: ClinicalIndex | null;
  /** Site dots that fit on one row of the list. */
  perRow: number;
  /** Point the map at one trial's sites, or back at them all. */
  light: (trial: FinderTrial | null) => void;
}

/** Where the trial is, in words and to scale: its distances when a place is set, one dot for each site otherwise. */
function whereBlock(hit: Hit, { index, filters: { origin, radius }, perRow }: ResultContext): HTMLElement {
  const { trial, group, near } = hit;
  const quiet = (text: string) => h("p", { class: "quiet" }, text);
  if (!near || !origin) {
    const open = group === "open" ? trial.site_count : 0;
    const planned = trial.planned_site_count;
    return h(
      "div",
      { class: "found-where" },
      open
        ? h("p", null, h("strong", null, `${plural(open, "site")} recruiting`), countriesText(index, trial.cities), planned ? h("span", { class: "quiet" }, `, ${formatInt(planned)} not open yet`) : null)
        : h("p", null, h("strong", null, `${plural(planned, "site")} planned`), countriesText(index, trial.soon)),
      drawOpen(open, planned, perRow, SITE_DOT),
    );
  }
  const reach = (cities: number[]) =>
    cities.flatMap((i) => {
      const city = index.cities[i];
      const miles = city ? milesBetween(origin, city) : Infinity;
      return miles <= radius ? [miles] : [];
    });
  const more = near.count - 1;
  return h(
    "div",
    { class: "found-where" },
    h("p", null, h("strong", null, [near.city.city, near.city.state ?? near.city.country].filter(Boolean).join(", ")), ` ${distanceText(near.miles)}${more > 0 ? `, and ${plural(more, "more city", "more cities")}` : ""}`),
    radius === ANY_DISTANCE ? null : drawReach(reach(trial.cities), reach(trial.soon), radius),
    hit.closer ? quiet(`A closer site, in ${cityName(hit.closer.city)} (${distanceText(hit.closer.miles)}), is not open yet.`) : null,
    group === "soon" && trial.status === "RECRUITING" && trial.site_count
      ? quiet(`Not open there yet. Recruiting now at ${plural(trial.site_count, "site")} farther away.`)
      : null,
  );
}

const fact = (label: Child, ...value: Child[]) => h("div", null, h("dt", null, label), h("dd", null, ...value));

function resultItem(hit: Hit, context: ResultContext): HTMLElement {
  const { index, filters, clinical, light } = context;
  const { trial, group } = hit;
  const news = newsLines(index, hit, filters).slice(0, 2);
  const about = [trial.tested.length ? `Tests ${few(trial.tested)}` : "", trial.conditions.length ? `for ${few(trial.conditions)}` : ""].filter(Boolean).join(" ");
  const item = h(
    "li",
    { class: "found" },
    openTile(group === "open" ? "RECRUITING" : "NOT_YET_RECRUITING", context.colors(trial)),
    h(
      "div",
      { class: "found-body" },
      h("h3", null, link(`/t/${trial.nct_id}`, null, trial.title ?? trial.nct_id)),
      h(
        "p",
        { class: "found-line" },
        h("span", null, h("strong", null, ageText(trial.min_age, trial.max_age)), trial.sex && trial.sex !== "ALL" ? `, ${sexLabel(trial.sex).toLowerCase()}` : ""),
        phaseWords(trial.phases),
        trial.placebo ? term("placebo", "Placebo group") : null,
      ),
      whereBlock(hit, context),
      news.length ? h("ul", { class: "found-news", "aria-label": "Recent changes" }, news) : null,
      trial.status === "NOT_YET_RECRUITING" && trial.start_date
        ? h("p", null, term("start-date", "Planned start"), ` ${plannedStartText(trial.start_date, index.snapshot_date)}`)
        : null,
      h("p", { class: "quiet found-about" }, about, trial.sponsor ? `${about ? ". " : ""}Run by ${sponsorInSentence(trial.sponsor)}` : ""),
      filters.view === "clinician" && clinical ? clinicalFacts(trial, clinical.trials[trial.nct_id], filters) : null,
      h(
        "p",
        { class: "found-links" },
        followButton(trial.nct_id, trial.title, index.snapshot_date, "text-button"),
        external(`${REGISTRY_URL}study/${trial.nct_id}#contacts-and-locations`, null, "Who to contact", h("span", { class: "sr-only" }, ` about ${trial.nct_id}`)),
      ),
    ),
  );
  item.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && light(trial));
  item.addEventListener("pointerleave", (event) => event.pointerType === "mouse" && light(null));
  item.addEventListener("focusin", () => light(trial));
  item.addEventListener("focusout", () => light(null));
  return item;
}

// --- clinician view ---------------------------------------------------------------

/** The institutions nearest the chosen place, from the trial's own file (sites carry no investigator names). */
function institutions(trial: FinderTrial, filters: Filters): HTMLElement {
  const slot = h("div", { "aria-live": "polite" }, h("span", { class: "quiet" }, "Looking up institutions…"));
  const origin = filters.origin;
  if (!origin) return slot;
  const recruiting = trial.status === "RECRUITING";
  loadTrial(trial.nct_id)
    .then((full) => {
      const rows = full.sites
        .flatMap((site) => {
          if (site.lat === null || site.lon === null || CLOSED_SITE.has(site.status ?? "")) return [];
          const open = recruiting && site.status === "RECRUITING";
          if (recruiting && !open && site.status !== "NOT_YET_RECRUITING") return [];
          const miles = milesBetween(origin, { lat: site.lat, lon: site.lon });
          if (filters.radius !== ANY_DISTANCE && miles > filters.radius) return [];
          return [{ site, open, miles }];
        })
        .sort((a, b) => Number(b.open) - Number(a.open) || a.miles - b.miles);
      clear(slot);
      if (!rows.length) {
        slot.append(h("span", { class: "quiet" }, "No site with a location in this distance."));
        return;
      }
      const more = rows.length - INSTITUTIONS_SHOWN;
      slot.append(
        h(
          "ul",
          { class: "found-list" },
          rows.slice(0, INSTITUTIONS_SHOWN).map(({ site, open, miles }) => {
            const named = site.facility && !UNNAMED_SITE.test(site.facility.trim());
            return h(
              "li",
              null,
              h("strong", { class: named && site.facility !== DOCTORS_OFFICE ? null : "quiet" }, named ? site.facility : "Institution not named in the registry"),
              h(
                "span",
                { class: "quiet" },
                ` ${[site.city, site.state ?? site.country].filter(Boolean).join(", ")}, ${distanceText(miles)}, ${open ? "recruiting" : "not open yet"}`,
              ),
            );
          }),
          more > 0 ? h("li", { class: "quiet" }, `And ${plural(more, "more site")} in this distance, on the trial page.`) : null,
        ),
      );
    })
    .catch(() => {
      clear(slot);
      slot.append(h("span", { class: "quiet" }, "The site list could not be loaded."));
    });
  return slot;
}

function clinicalFacts(trial: FinderTrial, detail: ClinicalDetail | undefined, filters: Filters): HTMLElement {
  if (!detail) return h("p", { class: "quiet" }, "Clinical detail is not available for this trial.");
  const design = [
    allocationLabel(detail.design.allocation),
    maskingLabel(detail.design.masking),
    modelLabel(detail.design.model),
  ].filter((part) => part && part !== "—");
  const quoted = (kind: "inclusion" | "exclusion", label: string) => {
    const mine = detail.criteria.filter((c) => c.kind === kind);
    if (!mine.length) return null;
    return fact(
      label,
      h(
        "ul",
        { class: "found-list" },
        mine.map((c) =>
          h("li", null, h("strong", null, c.labs.map((lab, i) => [i ? ", " : "", LAB_TERMS[lab] ? term(LAB_TERMS[lab] as string, lab) : lab])), h("span", null, ` ${c.text}`)),
        ),
      ),
    );
  };
  return h(
    "div",
    { class: "clinical tone-mint" },
    h(
      "dl",
      { class: "found-facts" },
      quoted("inclusion", "Must have"),
      quoted("exclusion", "Excludes"),
      detail.criteria.length ? null : fact("Lab cut-offs", h("span", { class: "quiet" }, "No HbA1c, BMI, eGFR, LDL-C, triglyceride or Lp(a) cut-off in the criteria.")),
      design.length ? fact("Design", design.join(", ")) : null,
      fact(term("active-comparator", "Against"), detail.comparators.join(", ") || "No comparison group listed"),
      detail.endpoints.length
        ? fact(
            term("primary-endpoint", "Endpoint"),
            h(
              "ul",
              { class: "found-list" },
              detail.endpoints.map((e) => h("li", null, e.measure ?? "Not described", e.time_frame ? h("span", { class: "quiet" }, ` ${e.time_frame}`) : null)),
            ),
          )
        : null,
      fact(
        term("enrollment", "People"),
        formatEnrollment(detail.enrollment),
        detail.primary_completion ? h("span", { class: "quiet" }, `, primary completion ${formatDateValue(detail.primary_completion)}`) : null,
      ),
      filters.origin ? fact("Institutions", institutions(trial, filters)) : null,
    ),
    h("p", { class: "fine" }, "Lab criteria are quoted from the registry; “…” marks an excerpt. ", link(`/t/${trial.nct_id}#eligibility`, null, "Full criteria")),
  );
}

// --- the search -------------------------------------------------------------------

function finder(meta: Meta, index: FinderIndex): HTMLElement {
  const params = new URLSearchParams(location.search);
  const areas = areasIn(meta, index.collections.map((c) => c.id));
  const asked = params.get("area") ?? "";
  const filters: Filters = {
    ...NO_FILTERS,
    q: (params.get("q") ?? "").trim().slice(0, 80),
    area: areas.some((a) => a.id === asked) ? asked : "",
    view: params.get("view") === "clinician" ? "clinician" : "patient",
    origin: takeOver(),
  };
  const colors = (trial: FinderTrial) => areas.filter((a) => trial.collections.includes(a.id)).map((a) => a.accent);
  let clinical: ClinicalIndex | null = null;
  let map: WorldMap | null = null;

  /** Keep only the condition and the view in the address; nothing a visitor types. */
  const remember = (name: "area" | "view" | "q", value: string) => {
    const url = new URL(location.href);
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
    history.replaceState(history.state, "", url.pathname + url.search);
  };

  // --- the answer and the map ---

  const answer = h("p", { class: "find-answer", "aria-live": "polite" });
  const stage = h("div", { class: "map-stage" });
  const results = h("div", { class: "found-groups" });

  const placeOf = (i: number, ring: boolean): Place | null => {
    const city = index.cities[i];
    return city ? { lat: city.lat, lon: city.lon, ring } : null;
  };
  const dotColor = (trial: FinderTrial): string => {
    const [first, second] = colors(trial);
    return first && !second ? first : "var(--many)";
  };
  const light = (trial: FinderTrial | null) =>
    trial ? map?.light([...trial.soon.map((i) => placeOf(i, true)), ...trial.cities.map((i) => placeOf(i, false))].filter((p) => p !== null), dotColor(trial)) : map?.light(null);

  /** One dot for each matching trial in each of its places. */
  const spotsOf = (hits: Hit[]): Spot[] => {
    const at = new Map<number, Spot>();
    const add = (i: number, color: string, ring: boolean) => {
      const city = index.cities[i];
      if (!city) return;
      let spot = at.get(i);
      if (!spot) at.set(i, (spot = { lat: city.lat, lon: city.lon, dots: [] }));
      spot.dots.push({ color, ring });
    };
    for (const { trial } of hits) {
      const color = dotColor(trial);
      if (filters.show !== "soon") for (const i of trial.cities) add(i, color, false);
      if (filters.show !== "open") for (const i of trial.soon) add(i, color, true);
    }
    // Open sites in the middle of each crowd, the ones still to open around them.
    for (const spot of at.values()) spot.dots.sort((a, b) => Number(a.ring ?? false) - Number(b.ring ?? false));
    return [...at.values()];
  };

  const say = (hits: Hit[]) => {
    const open = hits.filter((hit) => hit.group === "open").length;
    const soon = hits.length - open;
    const { origin, radius } = filters;
    const matching = filters.q ? ` matching “${filters.q.trim()}”` : "";
    const where = !origin ? "" : radius === ANY_DISTANCE ? `, nearest to ${shortPlace(origin)} first` : ` within ${radius} miles of ${shortPlace(origin)}`;
    clear(answer);
    if (!hits.length) {
      answer.append(`No trial${matching}${where || " fits these answers"}`);
    } else if (!open) {
      answer.append(h("strong", null, plural(soon, "trial")), `${matching} not open yet${where}, and none recruiting`);
    } else {
      answer.append(h("strong", null, plural(open, "trial")), `${matching} recruiting${origin ? "" : " now"}${where}`);
      if (soon) answer.append(", and ", h("a", { href: "#find-soon" }, `${formatInt(soon)} not open yet`));
    }
  };

  // --- the list ---

  const emptyResult = (): HTMLElement => {
    const { origin, radius } = filters;
    const nearest = origin && radius !== ANY_DISTANCE ? findTrials(index, { ...filters, radius: ANY_DISTANCE })[0] : undefined;
    const wider = nearest?.near ? RADII.find((miles) => miles >= (nearest.near?.miles ?? Infinity)) : undefined;
    const button = (label: string, onclick: () => void) => h("button", { type: "button", class: "button", onclick }, label);
    return h(
      "div",
      { class: "found-none" },
      nearest?.near
        ? emptyState("Nothing that close", `The nearest match is in ${cityName(nearest.near.city)}, ${distanceText(nearest.near.miles)}.`)
        : emptyState("No trial fits all of these answers", "Clear one and look again. Trials open and close every week, and this list is refreshed daily."),
      h(
        "p",
        { class: "actions" },
        nearest?.near
          ? button(wider ? `Search within ${wider} miles` : "Search any distance", () => {
              filters.radius = wider ?? ANY_DISTANCE;
              within.value = String(filters.radius);
              update();
            })
          : null,
        button("Clear all answers", reset),
      ),
    );
  };

  const groupList = (group: Group, hits: Hit[]): HTMLElement => {
    const room = results.clientWidth || (beside.matches ? innerWidth * 0.458 - 100 : innerWidth - 32);
    const context: ResultContext = { index, filters, colors, clinical, light, perRow: Math.max(20, Math.floor((room - 50) / SITE_DOT)) };
    let shown = 0;
    const list = h("ol", { class: "found-items" });
    const more = h("p", { class: "more" });
    const extend = (by: number): HTMLElement | undefined => {
      const next = hits.slice(shown, shown + by).map((hit) => resultItem(hit, context));
      shown += next.length;
      list.append(...next);
      clear(more);
      // The button goes away or moves down, so focus goes to the first trial it added.
      if (shown < hits.length) more.append(showMoreButton(hits.length - shown, PAGE_SIZE.open, () => extend(PAGE_SIZE.open)?.querySelector("a")?.focus({ preventScroll: true })));
      return next[0];
    };
    extend(PAGE_SIZE[group]);
    return h(
      "section",
      { "aria-labelledby": `find-${group}` },
      h("h2", { id: `find-${group}` }, `${GROUP_TITLES[group]} `, h("span", { class: "quiet num" }, formatInt(hits.length))),
      h(
        "p",
        { class: "quiet found-note" },
        group === "soon" ? "Planned dates are the sponsor's estimates and often move. " : null,
        !filters.origin
          ? "1 dot is 1 site: solid is recruiting, a ring is not open yet."
          : filters.radius === ANY_DISTANCE
            ? null
            : `Each line runs from ${shortPlace(filters.origin)} to ${filters.radius} miles away, with a dot where the trial has a site: solid is recruiting, a ring is not open yet.`,
      ),
      list,
      more,
    );
  };

  const update = () => {
    const hits = findTrials(index, filters);
    say(hits);
    clear(results);
    if (!hits.length) results.append(emptyResult());
    for (const group of ["open", "soon"] as const) {
      const mine = hits.filter((hit) => hit.group === group);
      if (mine.length) results.append(groupList(group, mine));
    }
    map?.light(null);
    map?.setSpots(spotsOf(hits));
    const on = Number(Boolean(filters.kind)) + Number(Boolean(filters.show)) + Number(filters.noPlacebo);
    moreCount.textContent = on ? ` ${on} on` : "";
  };
  const aim = () => {
    const { origin, radius } = filters;
    map?.focus(origin ? { lat: origin.lat, lon: origin.lon, radius, span: 900 } : null);
  };

  // --- the questions ---

  const weight = cityWeights(index);
  const goTo = (origin: Origin | null, shownAs?: string) => {
    filters.origin = origin;
    if (shownAs !== undefined) near.show(shownAs);
    update();
    aim();
  };
  const near = cityBox({
    id: "find-place",
    label: "Near",
    placeholder: "Type a city",
    cities: () => index.cities,
    weight,
    onChoose: (city: City) => goTo(originOf(city)),
    onClear: () => goTo(null),
    none: "No trial site in a city with that name. Try the nearest large city, or use your location.",
    describedBy: "find-place-help",
  });
  const placeHelp = h("p", { class: "fine", id: "find-place-help", "aria-live": "polite" });
  const locate = h("button", { type: "button", class: "text-button find-locate" }, "Use my location");
  locate.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      placeHelp.textContent = "This browser cannot share a location. Type a city instead.";
      return;
    }
    locate.setAttribute("disabled", "");
    placeHelp.textContent = "Finding your location. It stays on this device.";
    navigator.geolocation.getCurrentPosition(
      (position) => {
        locate.removeAttribute("disabled");
        placeHelp.textContent = "Using your location. It stays on this device and is not saved.";
        goTo({ lat: position.coords.latitude, lon: position.coords.longitude, label: "your location" }, "My location");
      },
      (error) => {
        locate.removeAttribute("disabled");
        placeHelp.textContent =
          error.code === error.PERMISSION_DENIED
            ? "Location was not shared. Type a city instead."
            : "Your location could not be found. Type a city instead.";
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 10 * 60_000 },
    );
  });

  const areaButtons = [{ id: "", name: "All three", accent: "" }, ...areas].map((area) =>
    h(
      "button",
      { type: "button", class: "segment", "data-area": area.id, "aria-pressed": String(area.id === filters.area), onclick: () => pickArea(area.id) },
      area.accent ? h("span", { class: "swatch", style: `background:${area.accent}`, "aria-hidden": "true" }) : null,
      area.name,
    ),
  );
  const pickArea = (id: string) => {
    filters.area = id;
    for (const button of areaButtons) button.setAttribute("aria-pressed", String(button.dataset.area === id));
    remember("area", id);
    update();
  };

  const within = select(
    "find-radius",
    [...RADII.map((miles): [string, string] => [String(miles), `${miles} miles`]), [String(ANY_DISTANCE), "Any distance"]],
    String(DEFAULT_RADIUS),
  );
  const age = h("input", { type: "number", id: "find-age", class: "input", inputmode: "numeric", min: 0, max: 120, step: 1, placeholder: "Any" });
  const sex = select("find-sex", [["", "Any"], ["FEMALE", "Female"], ["MALE", "Male"]]);
  // The words box is never written into the address: what a visitor types stays
  // in the page. A ?q= link from a drug page fills it in once.
  const words = h("input", {
    type: "search",
    id: "find-q",
    class: "input",
    placeholder: "Wegovy, Novo Nordisk, fatty liver",
    autocomplete: "off",
    enterkeyhint: "search",
    value: filters.q,
  });
  const drugHint = h("p", { class: "fine", "aria-live": "polite" });
  const hintDrug = () => {
    clear(drugHint);
    const typed = fold(filters.q);
    const drug = index.drugs.find((d) => fold(d.name) === typed);
    if (drug) drugHint.append("Every tracked trial of ", link(`/d/${drug.id}`, null, drug.name), ", including finished ones, is on its drug page.");
  };
  const wordsBox = h("div", { class: "control" }, field("Drug, sponsor or keyword", words), drugHint);
  const show = select("find-show", [["", "Recruiting or not open yet"], ["open", "Recruiting now only"], ["soon", "Not open yet only"]]);
  const hasKind = (kind: InterventionKind) => index.trials.some((t) => t.kinds.includes(kind));
  const kind = select("find-kind", [["", "Anything"], ...KINDS.filter(hasKind).map((k): [string, string] => [k, KIND_LABELS[k]])]);
  const noPlacebo = h("input", { type: "checkbox", id: "find-no-placebo" });
  const moreCount = h("span", { class: "quiet" });

  within.addEventListener("change", () => {
    filters.radius = Number(within.value);
    update();
    aim();
  });
  age.addEventListener("input", () => {
    const value = age.value.trim() === "" ? NaN : Number(age.value);
    filters.age = Number.isFinite(value) && value >= 0 && value <= 120 ? Math.floor(value) : null;
    update();
  });
  sex.addEventListener("change", () => {
    filters.sex = sex.value;
    update();
  });
  words.addEventListener("input", () => {
    filters.q = words.value.slice(0, 80);
    hintDrug();
    update();
    // A ?q= that came in on a link no longer describes the page once the box is edited.
    if (new URL(location.href).searchParams.has("q")) remember("q", "");
  });
  show.addEventListener("change", () => {
    filters.show = show.value as Filters["show"];
    update();
  });
  kind.addEventListener("change", () => {
    filters.kind = kind.value;
    update();
  });
  noPlacebo.addEventListener("change", () => {
    filters.noPlacebo = noPlacebo.checked;
    update();
  });
  const reset = () => {
    Object.assign(filters, { ...NO_FILTERS, view: filters.view });
    for (const control of [age, words, sex, show, kind]) control.value = "";
    within.value = String(DEFAULT_RADIUS);
    noPlacebo.checked = false;
    near.show("");
    placeHelp.textContent = "";
    hintDrug();
    remember("q", "");
    pickArea("");
    aim();
  };

  // --- who is searching: the clinician view loads data/clinical.json the first time ---

  const viewNote = h("p", { class: "quiet found-note", "aria-live": "polite" });
  const viewButtons = ([["patient", "Patients"], ["clinician", "Clinical professionals"]] as [View, string][]).map(([view, label]) =>
    h("button", { type: "button", class: "segment", "data-view": view, onclick: () => void setView(view) }, label),
  );
  const setView = async (view: View) => {
    filters.view = view;
    for (const button of viewButtons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
    remember("view", view === "clinician" ? view : "");
    clear(viewNote);
    if (view === "clinician") {
      viewNote.append(
        "Each result adds the lab cut-offs quoted from its criteria, its design, comparators and primary endpoint. Choose a place to see the nearest institutions. Investigators and study contacts are on ClinicalTrials.gov. ",
        link("/clinicians", null, "Trials still adding sites"),
      );
      if (!clinical) {
        try {
          clinical = await loadClinical();
        } catch {
          viewNote.append(" The clinical detail could not be loaded.");
        }
      }
    } else {
      viewNote.append(
        h("strong", null, "Not medical advice. "),
        "Only a trial's study team can say whether you qualify, using its full ",
        term("eligibility", "eligibility criteria"),
        ". Talk to your doctor before you contact a trial or change any treatment.",
      );
    }
    if (filters.view === view) update();
  };

  if (filters.origin) near.show(filters.origin.label);
  hintDrug();
  void setView(filters.view);

  loadPlaces()
    .then((places) => {
      map = worldMap({
        base: places,
        spots: [],
        label: "World map of the matching trials. Type a city to search instead.",
        height: (width) => (beside.matches ? stage.clientHeight : Math.max(236, width * 0.66)),
        onPick: (lat, lon) => {
          let best: City | null = null;
          let gap = Infinity;
          for (const city of index.cities) {
            const miles = milesBetween({ lat, lon }, city) - Math.min(weight(city), 8) * 0.25; // between twins, the busier
            if (miles < gap) [best, gap] = [city, miles];
          }
          if (best) goTo(originOf(best), cityName(best));
        },
      });
      map.setSpots(spotsOf(findTrials(index, filters)));
      aim();
      stage.append(map.node);
    })
    .catch(() => stage.append(h("p", { class: "fine" }, "The map could not be loaded. The list still works.")));

  return h(
    "div",
    { class: "find tone-field" },
    h(
      "section",
      { class: "find-ask", "aria-labelledby": "find-title" },
      h("h1", { class: "tool-title", id: "find-title" }, "Find a trial near you"),
      h("p", { class: "quiet" }, "Nothing you enter is sent or saved."),
      h(
        "form",
        { class: "find-form", role: "search", "aria-labelledby": "find-title", onsubmit: (event: Event) => event.preventDefault() },
        h("div", { class: "control", role: "group", "aria-labelledby": "find-area-label" }, h("span", { class: "control-label", id: "find-area-label" }, "Condition"), h("div", { class: "segments" }, areaButtons)),
        h("div", { class: "find-near" }, near.node, locate, placeHelp),
        h("div", { class: "find-trio" }, field("Within", within), field("Your age", age), field("Sex", sex)),
        beside.matches ? wordsBox : null,
        details(
          [beside.matches ? "More filters" : "Drug, sponsor and other filters", moreCount],
          !beside.matches && Boolean(filters.q),
          beside.matches ? null : wordsBox,
          h("div", { class: "find-pair" }, field("What is tested", kind), field("Trial status", show)),
          h("label", { class: "check" }, noPlacebo, h("span", null, "Leave out trials with a ", term("placebo", "placebo"), " group")),
          h("p", null, h("button", { type: "button", class: "text-button", onclick: reset }, "Clear all answers")),
        ),
      ),
    ),
    h(
      "section",
      { class: "find-map", "aria-label": "Where the matching trials are" },
      answer,
      stage,
      h(
        "p",
        { class: "fine" },
        "1 dot is 1 trial in 1 place. Solid is recruiting, a ring is not open yet, and white is a trial in more than one condition. ",
        h("span", { class: "for-pointer" }, "Select a dot to search from there."),
        h("span", { class: "for-touch" }, "Tap a dot to search from there."),
      ),
    ),
    h(
      "section",
      { class: "find-results tone-paper", "aria-label": "Matching trials" },
      h("div", { class: "segments", role: "group", "aria-label": "Show results for" }, h("span", { class: "segments-label", "aria-hidden": "true" }, "Show for"), viewButtons),
      viewNote,
      results,
    ),
  );
}

// --- how the list is made -----------------------------------------------------------

function aboutResults(meta: Meta, index: FinderIndex): HTMLElement {
  // "2 recruiting trials and 68 that are not yet recruiting name no such site ..."
  const missing = [
    index.trials_without_location ? plural(index.trials_without_location, "recruiting trial") : "",
    index.not_yet_without_location
      ? `${formatInt(index.not_yet_without_location)} that ${index.not_yet_without_location === 1 ? "is" : "are"} not yet recruiting`
      : "",
  ].filter(Boolean);
  const one = index.trials_without_location + index.not_yet_without_location === 1;
  const unlisted = missing.length ? ` ${missing.join(" and ")} ${one ? "names" : "name"} no such site and ${one ? "is" : "are"} on the condition pages only.` : "";
  return band(
    "mint",
    { class: "find-about" },
    h("h2", null, "How this list is made"),
    h(
      "div",
      { class: "about-columns" },
      h("p", null, `It holds every tracked trial whose registry record says recruiting or not yet recruiting, and that names at least one site with a location.${unlisted}`),
      h(
        "p",
        null,
        "With a place chosen, a trial is under “Recruiting now” when one of its recruiting sites is within the distance, and under “Not open yet” when only sites that have not opened are. A trial that has not started gives its sites no status, so all of them count as planned. Distances are straight lines between city centers.",
      ),
      h(
        "p",
        null,
        "Age and sex use only the limits each record lists. Every other criterion is on the trial's page. The keyword box searches titles, sponsors, conditions and what is tested, including brand names and sponsor codes (Wegovy, LY3298176).",
      ),
      h(
        "p",
        null,
        `“Started recruiting” and “new site” come from this site's daily comparison of the registry, over the last ${index.news_window_days} days. A site's status and planned dates can lag behind what is happening there, so confirm with the study contact.`,
      ),
      h("p", null, "Only the three conditions this site tracks are here. For any other, search ", external(REGISTRY_URL, null, "ClinicalTrials.gov"), "."),
      h("p", null, `Data as of ${formatDate(meta.snapshot_date)}.`),
    ),
  );
}

export async function findPage(meta: Meta): Promise<Page> {
  const index = await loadFinder();
  return { title: "Find a trial", tone: "field", node: h("div", { class: "find-page" }, finder(meta, index), aboutResults(meta, index)) };
}
