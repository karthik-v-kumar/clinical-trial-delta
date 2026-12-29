// Distance and city matching for the search near a place. Works entirely from the
// registry's own city coordinates; nothing is sent anywhere.

import type { Place } from "./types";

export type City = Place;

const EARTH_RADIUS_MILES = 3958.8;

export function milesBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Lower-case, accent-free text for matching ("Zürich" matches "zurich"). */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function cityName(city: City): string {
  return [city.city, city.state, city.country].filter(Boolean).join(", ");
}

/**
 * Cities whose name starts with (or, failing that, contains) what was typed.
 * Within each group, cities with more trial sites come first (so "Houston"
 * offers Houston, Texas before Houston, North Carolina), then by name.
 */
export function matchCities(cities: City[], typed: string, limit = 8, weight?: (city: City) => number): City[] {
  const query = fold(typed);
  if (query.length < 2) return [];
  const starts: City[] = [];
  const contains: City[] = [];
  const seen = new Set<string>();
  for (const city of cities) {
    const name = fold(cityName(city));
    if (seen.has(name)) continue;
    seen.add(name);
    if (name.startsWith(query)) starts.push(city);
    else if (name.includes(query)) contains.push(city);
  }
  const order = (a: City, b: City) => (weight ? weight(b) - weight(a) : 0) || cityName(a).localeCompare(cityName(b));
  return [...starts.sort(order), ...contains.sort(order)].slice(0, limit);
}
