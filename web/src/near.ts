// "Near you": type a city or tap the map, and the map closes in on it while the
// count of open trials within reach appears. The home page shows every trial;
// condition and drug pages show their own and list the nearest ones.
// The city stays in this page's memory; it is never sent or put in an address.

import { cityBox } from "./city";
import type { Tone } from "./config";
import { loadFinder, loadPlaces } from "./data";
import { clear, h, link } from "./dom";
import { cityWeights, DEFAULT_RADIUS, findTrials, handOver, NO_FILTERS, originOf, type Hit } from "./finder";
import { formatInt, phaseBucket, phaseLabel, plural } from "./format";
import { cityName, milesBetween, type City } from "./geo";
import { worldMap, type Spot, type WorldMap } from "./map";
import { openDot } from "./marks";
import type { FinderIndex, FinderTrial, PlacesFile } from "./types";
import { dotted } from "./ui";

/** Run `then` once, shortly before `el` scrolls into view. */
export function whenNear(el: Element, then: () => void): void {
  if (!("IntersectionObserver" in window)) return then();
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      then();
    },
    { rootMargin: "900px 0px" },
  );
  observer.observe(el);
}

export const mapHeight = (width: number): number => (width < 700 ? Math.max(250, width * 0.7) : Math.min(760, width * 0.46));

export interface NearOptions {
  title: string;
  tone: Tone;
  accent?: string | null;
  /** The dots to draw once the map's places have loaded. */
  spots: (places: PlacesFile) => Spot[];
  /** What the map shows before a city is chosen: "482 trials", " recruiting in 2,080 cities and towns". */
  rest: { count: string; words: string };
  /** Which open trials count here; all of them when left out. */
  scope?: (trial: FinderTrial) => boolean;
  /** Where the full search opens, already narrowed to this page's trials. */
  findHref: string;
  findLabel: string;
  key: (places: PlacesFile | null) => string;
  /** How many of the nearest trials to list under the map. */
  list?: number;
  foot?: Node | null;
}

function nearestList(hits: Hit[], most: number): HTMLElement {
  return h(
    "ol",
    { class: "near-list" },
    hits.slice(0, most).map(({ trial, near, group }) =>
      h(
        "li",
        null,
        openDot(trial.status === "RECRUITING" && group === "open" ? "RECRUITING" : "NOT_YET_RECRUITING"),
        h(
          "div",
          null,
          link(`/t/${trial.nct_id}`, null, trial.title ?? trial.nct_id),
          h(
            "p",
            { class: "fine" },
            dotted([
              near ? (near.miles < 1 ? near.city.city : `${near.city.city ?? cityName(near.city)}, ${Math.round(near.miles)} miles`) : null,
              phaseLabel(phaseBucket(trial.phases)),
              group === "soon" ? "not open yet" : null,
            ]),
          ),
        ),
      ),
    ),
  );
}

export function nearMap(options: NearOptions): HTMLElement {
  let index: FinderIndex | null = null;
  let map: WorldMap | null = null;
  let weight: (city: City) => number = () => 0;

  const answer = h("p", { class: "near-answer", "aria-live": "polite" });
  const actions = h("div", { class: "actions" });
  const stage = h("div", { class: "map-stage" });
  const nearest = h("div", { class: "near-nearest" });
  const key = h("p", { class: "fine near-key" }, options.key(null));

  const rest = () => {
    clear(answer);
    clear(nearest);
    answer.append(h("strong", null, options.rest.count), options.rest.words);
    clear(actions);
    actions.append(link(options.findHref, { class: "button button-main" }, options.findLabel));
  };

  const loadCities = async (): Promise<FinderIndex | null> => {
    try {
      const all = await loadFinder();
      if (!index) {
        const trials = options.scope ? all.trials.filter(options.scope) : all.trials;
        index = { ...all, trials };
        const count = cityWeights(index);
        weight = count;
        // Only cities where one of these trials has a site are offered.
        if (options.scope) index = { ...index, cities: all.cities };
      }
      box.refresh();
    } catch {
      clear(answer);
      answer.append("The list of trial sites could not be loaded. Check your connection and try again.");
    }
    return index;
  };

  const choose = (city: City) => {
    if (!index) return;
    const origin = originOf(city);
    const hits = findTrials(index, { ...NO_FILTERS, origin });
    const open = hits.filter((hit) => hit.group === "open").length;
    const soon = hits.length - open;
    clear(answer);
    answer.append(
      h("strong", null, open ? plural(open, "trial") : "No trial"),
      ` recruiting within ${DEFAULT_RADIUS} miles of ${city.city ?? "there"}`,
      soon ? `, and ${formatInt(soon)} not open yet` : "",
    );
    clear(actions);
    actions.append(
      link(
        options.findHref,
        { class: "button button-main", onclick: () => handOver(origin) },
        !hits.length ? "Widen the search" : hits.length === 1 ? "See it" : options.list && hits.length > options.list ? `See all ${formatInt(hits.length)}` : "See them",
      ),
      h(
        "button",
        {
          type: "button",
          class: "button",
          onclick: () => {
            box.show("");
            map?.focus(null);
            rest();
          },
        },
        "Back to the world",
      ),
    );
    clear(nearest);
    if (options.list && hits.length) nearest.append(nearestList(hits, options.list));
    map?.focus({ lat: origin.lat, lon: origin.lon, radius: DEFAULT_RADIUS });
  };

  const box = cityBox({
    id: "near-city",
    label: "Your city",
    placeholder: "Type a city",
    cities: () => index?.cities ?? null,
    weight: (city) => weight(city),
    onChoose: choose,
    onClear: () => {
      map?.focus(null);
      rest();
    },
    none: "No trial site in a city with that name. Try the nearest large city.",
  });
  box.input.addEventListener("focus", () => void loadCities(), { once: true });

  const pick = async (lat: number, lon: number) => {
    const loaded = await loadCities();
    if (!loaded) return;
    let best: City | null = null;
    let gap = Infinity;
    for (const city of loaded.cities) {
      const miles = milesBetween({ lat, lon }, city) - Math.min(weight(city), 8) * 0.25; // between twins, the busier
      if (miles < gap) [best, gap] = [city, miles];
    }
    if (!best) return;
    box.show(cityName(best));
    choose(best);
  };

  whenNear(stage, () => {
    loadPlaces()
      .then((places) => {
        map = worldMap({
          base: places,
          spots: options.spots(places),
          label: `World map. ${options.rest.count}${options.rest.words}. Type a city to search instead.`,
          height: mapHeight,
          onPick: (lat, lon) => void pick(lat, lon),
        });
        stage.append(map.node);
        key.textContent = options.key(places);
      })
      .catch(() => stage.append(h("p", { class: "fine wrap" }, "The map could not be loaded. The search above still works.")));
  });
  rest();

  return h(
    "section",
    { class: `band tone-${options.tone} near`, style: options.accent ? `--area:${options.accent}` : null, "aria-labelledby": "near-title" },
    h(
      "div",
      { class: "wrap near-top" },
      h("h2", { id: "near-title" }, options.title),
      h("div", { class: "near-form" }, box.node, answer, actions),
    ),
    stage,
    h("div", { class: "wrap near-foot" }, key, options.foot ?? null),
    options.list ? h("div", { class: "wrap" }, nearest) : null,
  );
}
