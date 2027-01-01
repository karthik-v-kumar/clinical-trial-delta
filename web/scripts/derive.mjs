// Small files for the drawings, derived at build time from the committed data/.
//
// Nothing here is new information: changes.json already holds every change and
// the trial files every site. These functions only regroup them, so a page can
// load one day's changes or one map instead of the whole feed. Everything they
// read has already passed the allowlists in pipeline/writers.py.
import { areaMask, compareMarks, markOf, packMarks } from "../src/notation.ts";

const DAY = 86_400_000;

/** Every calendar day from `from` to `to`, both included. */
export function daysFrom(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00Z`); t <= Date.parse(`${to}T00:00Z`); t += DAY) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** One entry per registry change: the feed repeats a change for each area its trial is in. */
export function uniqueChanges(events, trials, areas) {
  const byId = new Map();
  for (const event of events) {
    const seen = byId.get(event.change_id);
    if (seen) {
      if (!seen.areas.includes(event.collection)) seen.areas.push(event.collection);
      continue;
    }
    const trial = trials.get(event.nct_id);
    byId.set(event.change_id, {
      change_id: event.change_id,
      type: event.type,
      field: event.field,
      nct_id: event.nct_id,
      title: event.brief_title,
      sponsor: trial?.sponsor ?? null,
      phases: trial?.phases ?? null,
      areas: [event.collection],
      detected_date: event.detected_date,
      old_value: event.old_value,
      new_value: event.new_value,
      ...(event.context ? { context: event.context } : {}),
    });
  }
  for (const change of byId.values()) change.areas.sort((a, b) => areas.indexOf(a) - areas.indexOf(b));
  return [...byId.values()];
}

/**
 * The history: one compact string of marks per day for the plot, and one file
 * per day with the changes themselves, in the same order as the marks.
 */
export function deriveHistory(changes, areas, trackingSince, snapshotDate) {
  const byDate = new Map();
  for (const change of changes) {
    if (!byDate.has(change.detected_date)) byDate.set(change.detected_date, []);
    byDate.get(change.detected_date).push({ change, mark: markOf(change), mask: areaMask(change.areas, areas) });
  }
  const days = [];
  const files = new Map();
  // The first snapshot has nothing to be compared with, so history starts the day after.
  for (const date of daysFrom(trackingSince, snapshotDate).slice(1)) {
    const entries = (byDate.get(date) ?? []).sort(
      (a, b) => compareMarks(a, b) || a.change.nct_id.localeCompare(b.change.nct_id) || a.change.change_id.localeCompare(b.change.change_id),
    );
    days.push([date, packMarks(entries)]);
    if (entries.length) files.set(date, { schema_version: 1, date, changes: entries.map((e) => e.change) });
  }
  return { days, files };
}

/** How each area's trials divide by phase, and how many of each are open: [phase, total, recruiting, not yet]. */
export function deriveFields(collections) {
  const fields = {};
  for (const collection of collections) {
    const rows = new Map(collection.by_phase.map((p) => [p.phase, [p.phase, 0, 0, 0]]));
    for (const trial of collection.trials) {
      const bucket = trial.phases?.length ? trial.phases.join("/") : "NA";
      const row = rows.get(bucket) ?? rows.set(bucket, [bucket, 0, 0, 0]).get(bucket);
      row[1] += 1;
      if (trial.overall_status === "RECRUITING") row[2] += 1;
      if (trial.overall_status === "NOT_YET_RECRUITING") row[3] += 1;
    }
    fields[collection.id] = [...rows.values()];
  }
  return fields;
}

const placeKey = (site) => `${Math.round(site.lat * 100)},${Math.round(site.lon * 100)}`;

/**
 * Every place with a trial site, once: where it is, how many tracked trials
 * list it, and how many are recruiting there now, in all and per area.
 */
export function derivePlaces(trials, areas) {
  const places = new Map();
  const countries = new Set();
  let recruitingTrials = 0;
  for (const trial of trials.values()) {
    if (!trial.in_watchlist) continue;
    const here = new Map(); // place -> recruiting there
    for (const site of trial.sites) {
      if (site.lat === null || site.lon === null) continue;
      const key = placeKey(site);
      const open = trial.overall_status === "RECRUITING" && site.status === "RECRUITING";
      here.set(key, (here.get(key) ?? false) || open);
      if (site.country) countries.add(site.country);
    }
    if ([...here.values()].some(Boolean)) recruitingTrials += 1;
    for (const [key, open] of here) {
      let place = places.get(key);
      if (!place) {
        const [lat, lon] = key.split(",").map(Number);
        place = { lat, lon, any: 0, open: 0, areas: areas.map(() => [0, 0]) };
        places.set(key, place);
      }
      place.any += 1;
      if (open) place.open += 1;
      areas.forEach((id, i) => {
        if (!trial.collections.includes(id)) return;
        place.areas[i][0] += 1;
        if (open) place.areas[i][1] += 1;
      });
    }
  }
  // North to south, so neighbors sit together and the file compresses well.
  const list = [...places.values()].sort((a, b) => b.lat - a.lat || a.lon - b.lon);
  const index = new Map(list.map((p, i) => [`${p.lat},${p.lon}`, i]));
  return {
    index,
    file: {
      schema_version: 1,
      areas,
      countries: countries.size,
      recruiting_trials: recruitingTrials,
      lat: list.map((p) => p.lat),
      lon: list.map((p) => p.lon),
      any: list.map((p) => p.any),
      open: list.map((p) => p.open),
      by_area: areas.map((_, i) => ({ any: list.map((p) => p.areas[i][0]), open: list.map((p) => p.areas[i][1]) })),
    },
  };
}

/**
 * Sites added and removed from `from` on, country by country. Each count is a
 * list: trials in the first area alone, in the second, and so on, and last the
 * trials in several areas. The countries that gained the most come first.
 *
 * The registry gives sites no ID, so a respelled name arrives as one site gone
 * and one new. A trial that lost and gained a site in one city on one day is
 * taken as respelled, and the two cancel out.
 */
export function deriveSiteMoves(changes, areas, from) {
  const cities = new Map(); // one trial, one day, one city
  for (const change of changes) {
    const added = change.type === "site_added";
    if ((!added && change.type !== "site_removed") || change.detected_date < from) continue;
    const kind = change.areas.length > 1 ? areas.length : areas.indexOf(change.areas[0]);
    for (const site of (added ? change.new_value : change.old_value) ?? []) {
      const key = [change.nct_id, change.detected_date, site.country, site.city].join("|").toLowerCase();
      const city = cities.get(key) ?? cities.set(key, { country: site.country ?? "Country not listed", kind, net: 0 }).get(key);
      city.net += added ? 1 : -1;
    }
  }
  const none = () => [...areas.map(() => 0), 0];
  const countries = new Map();
  for (const { country, kind, net } of cities.values()) {
    if (!net) continue;
    const row = countries.get(country) ?? countries.set(country, [country, none(), none()]).get(country);
    row[net > 0 ? 1 : 2][kind] += Math.abs(net);
  }
  const sum = (counts) => counts.reduce((a, b) => a + b, 0);
  return [...countries.values()].sort((a, b) => sum(b[1]) - sum(a[1]) || sum(b[2]) - sum(a[2]) || a[0].localeCompare(b[0]));
}

/** A drug page's history and map: its trials' changes, and [place, trials, recruiting] for each place. */
export function deriveDrugActivity(drug, changes, trials, placeIndex) {
  const ids = new Set(drug.trials.map((t) => t.nct_id));
  const places = new Map();
  for (const id of ids) {
    const trial = trials.get(id);
    if (!trial) continue;
    const here = new Map();
    for (const site of trial.sites) {
      if (site.lat === null || site.lon === null) continue;
      const i = placeIndex.get(placeKey(site));
      if (i === undefined) continue;
      here.set(i, (here.get(i) ?? false) || (trial.overall_status === "RECRUITING" && site.status === "RECRUITING"));
    }
    for (const [i, open] of here) {
      const entry = places.get(i) ?? places.set(i, [i, 0, 0]).get(i);
      entry[1] += 1;
      if (open) entry[2] += 1;
    }
  }
  return {
    schema_version: 1,
    id: drug.id,
    changes: changes.filter((c) => ids.has(c.nct_id)).sort((a, b) => b.detected_date.localeCompare(a.detected_date)),
    places: [...places.values()].sort((a, b) => a[0] - b[0]),
  };
}

/** Where each checked fact is written in a summary, or null when it is not written word for word. */
export function factsInText(text, facts) {
  const at = {};
  for (const key of ["phase", "sponsor", "enrollment", "status"]) {
    const value = String(facts[key] ?? "");
    const start = value ? text.toLowerCase().indexOf(value.toLowerCase()) : -1;
    if (start < 0) return null;
    at[key] = [start, start + value.length];
  }
  return at;
}

/**
 * The real summary the home page shows being checked: the largest recruiting,
 * industry-run trial whose current summary writes out all four checked facts.
 */
export function pickExample(trials, summaries) {
  let best = null;
  for (const trial of trials.values()) {
    if (!trial.in_watchlist || trial.overall_status !== "RECRUITING" || trial.sponsor_class !== "INDUSTRY") continue;
    const summary = summaries.get(trial.nct_id);
    if (!summary || summary.content_hash !== trial.content_hash || !factsInText(summary.summary, summary.facts)) continue;
    const size = trial.enrollment?.count ?? 0;
    if (!best || size > best.size || (size === best.size && trial.nct_id > best.trial.nct_id)) best = { trial, summary, size };
  }
  if (!best) return null;
  const { trial, summary } = best;
  return {
    nct_id: trial.nct_id,
    title: trial.title,
    areas: trial.collections,
    summary: summary.summary,
    facts: summary.facts,
    record: { phases: trial.phases, sponsor: trial.sponsor, enrollment: trial.enrollment, overall_status: trial.overall_status },
  };
}

/**
 * A summary as the site gets it. One written for an older version of the record is never
 * shown, so its text stays behind and only what the trial page needs to say so goes along.
 */
export function shipSummary(summary, trial) {
  const { schema_version, nct_id, content_hash } = summary;
  return trial && trial.content_hash === content_hash ? summary : { schema_version, nct_id, content_hash };
}

/** The parts of a trial file the functions above need, so 6,000 of them fit in memory. */
export function slimTrial(trial) {
  return {
    nct_id: trial.nct_id,
    title: trial.brief_title,
    phases: trial.phases,
    overall_status: trial.overall_status,
    enrollment: trial.enrollment,
    sponsor: trial.lead_sponsor?.name ?? null,
    sponsor_class: trial.lead_sponsor?.class ?? null,
    collections: trial.collections,
    content_hash: trial.content_hash,
    in_watchlist: trial.in_watchlist,
    sites: trial.sites.map((s) => ({ lat: s.lat, lon: s.lon, country: s.country, status: s.status })),
  };
}
