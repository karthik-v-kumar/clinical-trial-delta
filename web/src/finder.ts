// Matching for "Find a trial": which open trials are near a place and fit the
// answers given. Everything runs in the browser from data/finder.json. The
// place, age and other answers are never sent anywhere, saved, or written to the
// address bar.

import { cityName, fold, milesBetween, type City } from "./geo";
import type { FinderIndex, FinderTrial, InterventionKind } from "./types";

export const RADII = [10, 25, 50, 100, 250];
export const ANY_DISTANCE = 0;
export const DEFAULT_RADIUS = 50;
/** A site that has not opened is worth a mention when it is at least this much nearer. */
const CLOSER_BY_MILES = 5;

/** "open": a recruiting site is in reach. "soon": only sites that have not opened are. */
export type Group = "open" | "soon";

/** Who is searching: the clinician view adds clinical detail to every result. */
export type View = "patient" | "clinician";

export interface Origin {
  lat: number;
  lon: number;
  label: string;
}

export interface Filters {
  view: View;
  /** Words that must all appear in the trial's title, treatments (with brand names and codes), sponsor or conditions. */
  q: string;
  area: string;
  show: "" | Group;
  origin: Origin | null;
  radius: number;
  age: number | null;
  sex: string;
  kind: string;
  noPlacebo: boolean;
}

export const NO_FILTERS: Filters = {
  view: "patient",
  q: "",
  area: "",
  show: "",
  origin: null,
  radius: DEFAULT_RADIUS,
  age: null,
  sex: "",
  kind: "",
  noPlacebo: false,
};

export interface Near {
  city: City;
  miles: number;
  /** How many of the trial's cities of this kind are within the chosen distance. */
  count: number;
}

export interface Hit {
  trial: FinderTrial;
  group: Group;
  /** Nearest site of the group's kind, when a place is set. */
  near: Near | null;
  /** For a recruiting hit: a site that has not opened and is clearly nearer. */
  closer: Near | null;
}

// --- matching -----------------------------------------------------------------

/** Within the trial's listed age limits (inclusive); no age given matches every trial. */
export function fitsAge(trial: FinderTrial, age: number | null): boolean {
  if (age === null) return true;
  if (trial.min_age !== null && age < trial.min_age) return false;
  if (trial.max_age !== null && age > trial.max_age) return false;
  return true;
}

/** A trial for one sex only does not match the other; "ALL" or unlisted matches everyone. */
export function fitsSex(trial: FinderTrial, sex: string): boolean {
  if (!sex || !trial.sex || trial.sex === "ALL") return true;
  return trial.sex === sex;
}

function nearestOf(index: FinderIndex, cities: number[], distance: number[], radius: number): Near | null {
  let best = -1;
  let count = 0;
  for (const i of cities) {
    const miles = distance[i] ?? Infinity;
    if (radius !== ANY_DISTANCE && miles > radius) continue;
    count += 1;
    if (best === -1 || miles < (distance[best] ?? Infinity)) best = i;
  }
  const city = index.cities[best];
  return city ? { city, miles: distance[best] ?? 0, count } : null;
}

/**
 * Matching trials, recruiting ones first. With a place, a trial counts as
 * recruiting when a recruiting site is within the distance, and as "not
 * recruiting yet" when only sites that have not opened are. Without one, the
 * trial's own status decides.
 */
/** What the keyword box searches, folded once per trial. */
const searchText = new WeakMap<FinderTrial, string>();
function haystack(index: FinderIndex, trial: FinderTrial): string {
  let text = searchText.get(trial);
  if (text === undefined) {
    const drugNames = trial.drugs.map((id) => index.drugs.find((d) => d.id === id)?.name ?? "");
    text = fold(
      [trial.title, trial.nct_id, trial.sponsor, ...trial.tested, ...trial.also, ...drugNames, ...trial.conditions].join(" | "),
    );
    searchText.set(trial, text);
  }
  return text;
}

export function matchesWords(text: string, query: string): boolean {
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

export function findTrials(index: FinderIndex, filters: Filters): Hit[] {
  const { origin, radius, show } = filters;
  const distance = origin ? index.cities.map((city) => milesBetween(origin, city)) : null;
  const hits: Hit[] = [];
  for (const trial of index.trials) {
    if (filters.area && !trial.collections.includes(filters.area)) continue;
    if (filters.q && !matchesWords(haystack(index, trial), filters.q)) continue;
    if (!fitsAge(trial, filters.age) || !fitsSex(trial, filters.sex)) continue;
    if (filters.kind && !trial.kinds.includes(filters.kind as InterventionKind)) continue;
    if (filters.noPlacebo && trial.placebo) continue;
    if (!distance) {
      const group: Group = trial.status === "RECRUITING" ? "open" : "soon";
      if (!show || show === group) hits.push({ trial, group, near: null, closer: null });
      continue;
    }
    const open = nearestOf(index, trial.cities, distance, radius);
    const soon = nearestOf(index, trial.soon, distance, radius);
    if (open) {
      if (show === "soon") continue;
      const closer = !show && soon && soon.miles + CLOSER_BY_MILES <= open.miles ? soon : null;
      hits.push({ trial, group: "open", near: open, closer });
    } else if (soon && show !== "open") {
      hits.push({ trial, group: "soon", near: soon, closer: null });
    }
  }
  const byGroup = (a: Hit, b: Hit) => (a.group === b.group ? 0 : a.group === "open" ? -1 : 1);
  if (distance) {
    return hits.sort(
      (a, b) => byGroup(a, b) || (a.near?.miles ?? 0) - (b.near?.miles ?? 0) || a.trial.nct_id.localeCompare(b.trial.nct_id),
    );
  }
  // No place given: the newest news first, then the most recently registered.
  const newest = (t: FinderTrial) =>
    [t.opened ?? "", t.new_sites?.[0]?.date ?? "", t.first_posted ?? ""].sort().at(-1) ?? "";
  return hits.sort(
    (a, b) => byGroup(a, b) || newest(b.trial).localeCompare(newest(a.trial)) || b.trial.nct_id.localeCompare(a.trial.nct_id),
  );
}

// --- places -------------------------------------------------------------------

/** How many trials list each city, so the busier of two cities with one name is offered first. */
export function cityWeights(index: FinderIndex): (city: City) => number {
  const trials = new Map<City, number>();
  for (const trial of index.trials) {
    for (const i of [...trial.cities, ...trial.soon]) {
      const city = index.cities[i];
      if (city) trials.set(city, (trials.get(city) ?? 0) + 1);
    }
  }
  return (city) => trials.get(city) ?? 0;
}

export const originOf = (city: City): Origin => ({ lat: city.lat, lon: city.lon, label: cityName(city) });

/** A place chosen on another page, handed to /find in memory so it never appears in an address. */
let handed: Origin | null = null;
export function handOver(origin: Origin | null): void {
  handed = origin;
}
export function takeOver(): Origin | null {
  const origin = handed;
  handed = null;
  return origin;
}
