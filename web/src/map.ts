// The map. There is no coastline: every place that has ever hosted one of these
// trials is a small dot, and together they draw the continents. On top, one dot
// is one trial open in one place, packed around the place, so a busy city is a
// crowd and not a bigger circle. Zooming in pulls the crowds apart.

import { h } from "./dom";
import type { PlacesFile } from "./types";

export interface Spot {
  lat: number;
  lon: number;
  /** Each dot at this place: its color, and whether it is open (filled) or planned (ring). */
  dots: { color: string; ring?: boolean }[];
}

export interface Focus {
  lat: number;
  lon: number;
  /** Miles shown as a ring around the focus; 0 for none. */
  radius: number;
  /** Miles to show around the place when it has no ring. */
  span?: number;
}

export interface WorldMap {
  node: HTMLElement;
  setSpots: (spots: Spot[]) => void;
  /** Zoom to a place and its ring, or back out to the whole world. */
  focus: (focus: Focus | null) => void;
  /** Pick out these places and pale the rest; null to show everything alike. */
  light: (places: Place[] | null, color?: string) => void;
}

/** One place to pick out: a ring for a site that is not open yet. */
export interface Place {
  lat: number;
  lon: number;
  ring?: boolean;
}

export interface MapOptions {
  base: PlacesFile | null;
  spots: Spot[];
  label: string;
  /** Height for a given width. */
  height: (width: number) => number;
  /** Called with the coordinates of the nearest dot when the map is pressed. */
  onPick?: (lat: number, lon: number) => void;
  focus?: Focus | null;
  /** Fit the view to the dots instead of the world, when they cover less of it. */
  fit?: boolean;
}

// --- Equal Earth projection (Šavrič, Patterson and Jenny, 2018): areas are true ---

const A1 = 1.340264;
const A2 = -0.081106;
const A3 = 0.000893;
const A4 = 0.003796;
const M = Math.sqrt(3) / 2;
const RAD = Math.PI / 180;

/** For a latitude: how far one degree of longitude reaches, and how far down the page it sits. */
export function project(lat: number): { reach: number; y: number } {
  const p = Math.asin(M * Math.sin(lat * RAD));
  const p2 = p * p;
  const p6 = p2 * p2 * p2;
  return {
    reach: (RAD * Math.cos(p)) / (M * (A1 + 3 * A2 * p2 + p6 * (7 * A3 + 9 * A4 * p2))),
    y: -p * (A1 + A2 * p2 + p6 * (A3 + A4 * p2)),
  };
}

const EARTH_MILES = 3958.8;
/** The point `miles` away from (lat, lon) in the direction `bearing` (radians). */
function destination(lat: number, lon: number, miles: number, bearing: number): [number, number] {
  const d = miles / EARTH_MILES;
  const a = lat * RAD;
  const b = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(bearing));
  const l = lon * RAD + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(b));
  return [b / RAD, l / RAD];
}

/**
 * What the map shows. The world view is centered on Greenwich. Closing in on a
 * place turns the globe to its longitude (`lon`) and evens out width and height
 * there (`stretch`), so a circle of 50 miles is drawn as a circle.
 */
interface View {
  x: number;
  y: number;
  k: number; // pixels per projected unit
  lon: number;
  stretch: number;
}

interface Point {
  lon: number;
  reach: number;
  y: number;
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const GOLDEN = 2.399963;

export function worldMap(options: MapOptions): WorldMap {
  const base = options.base;
  const land: Point[] = base ? base.lat.map((lat, i) => ({ lon: (base.lon[i] ?? 0) / 100, ...project(lat / 100) })) : [];
  let spots: (Point & { lat: number; dots: Spot["dots"] })[] = [];
  let target = options.focus ?? null;
  let lit: (Point & { ring?: boolean })[] | null = null;
  let litColor = "currentColor";
  let width = 0;
  let height = 0;
  let view: View = { x: 0, y: 0, k: 1, lon: 0, stretch: 1 };
  let world: View = view;
  let frame = 0;

  const canvas = h("canvas", { class: "map-canvas", role: "img", "aria-label": options.label });
  const node = h("div", { class: "map" }, canvas);

  const setSpots = (next: Spot[]) => {
    spots = next.map((s) => ({ ...s, ...project(s.lat) })).sort((a, b) => b.dots.length - a.dots.length);
    if (width) {
      world = wholeView();
      if (!target) view = world;
      paint();
    }
  };

  /** The view that holds every place, or just the dots when `fit` is set and they are close together. */
  const wholeView = (): View => {
    let points: Point[] = land;
    if (options.fit && spots.length) points = spots;
    if (!points.length) points = [{ lon: -150, ...project(60) }, { lon: 175, ...project(-45) }];
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of points) {
      x0 = Math.min(x0, p.lon * p.reach);
      x1 = Math.max(x1, p.lon * p.reach);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    const pad = options.fit ? 0.16 : 0.03;
    const w = Math.max(x1 - x0, options.fit ? 0.32 : 0) * (1 + 2 * pad);
    const tall = Math.max(y1 - y0, options.fit ? 0.24 : 0) * (1 + 2 * pad);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min(width / w, height / tall), lon: 0, stretch: 1 };
  };

  const focusView = (at: Focus): View => {
    const { reach, y } = project(at.lat);
    const up = project(at.lat + 0.01).y;
    const [north] = destination(at.lat, at.lon, at.radius || at.span || 120, 0);
    return {
      x: 0,
      y,
      // The ring takes up about three quarters of the shorter side.
      k: (Math.min(width, height) * 0.38) / Math.max(1e-6, Math.abs(project(north).y - y)),
      lon: at.lon,
      stretch: ((y - up) / 0.01) * (Math.cos(at.lat * RAD) / reach),
    };
  };

  const paint = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const style = getComputedStyle(canvas);
    const zoom = view.k / Math.max(world.k, 1e-6);
    const sx = (p: { lon: number; reach: number }) => ((p.lon - view.lon) * p.reach - view.x) * view.k * view.stretch + width / 2;
    const sy = (p: { y: number }) => (p.y - view.y) * view.k + height / 2;
    const seen = (x: number, y: number, pad: number) => x > -pad && y > -pad && x < width + pad && y < height + pad;

    // Land: every place that has ever hosted a trial.
    ctx.fillStyle = style.getPropertyValue("--land").trim() || "#5f9384";
    const land0 = Math.min(1.15, Math.max(0.6, width / 1250)) * Math.min(2.6, zoom ** 0.28);
    ctx.beginPath();
    for (const p of land) {
      const px = sx(p);
      const py = sy(p);
      if (seen(px, py, 4)) ctx.rect(px - land0, py - land0, land0 * 2, land0 * 2);
    }
    ctx.fill();

    // The ring around the chosen place.
    if (target?.radius) {
      ctx.beginPath();
      for (let i = 0; i <= 90; i++) {
        const [lat, lon] = destination(target.lat, target.lon, target.radius, (i / 90) * 2 * Math.PI);
        const p = { lon, ...project(lat) };
        if (i) ctx.lineTo(sx(p), sy(p));
        else ctx.moveTo(sx(p), sy(p));
      }
      ctx.strokeStyle = style.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Trials, packed in a spiral around their place. They grow as the view closes in.
    const r = Math.min(5.5, Math.min(1.5, Math.max(0.8, width / 960)) * zoom ** 0.42);
    const step = r * (1.75 + 0.35 * Math.min(1, Math.log2(Math.max(1, zoom)) / 4));
    const filled = new Map<string, Path2D>();
    const rings = new Map<string, Path2D>();
    for (const spot of spots) {
      const cx = sx(spot);
      const cy = sy(spot);
      if (!seen(cx, cy, 60)) continue;
      spot.dots.forEach((dot, n) => {
        const reach = n ? step * Math.sqrt(n) * 0.98 : 0;
        const x = cx + reach * Math.cos(n * GOLDEN);
        const y = cy + reach * Math.sin(n * GOLDEN);
        const into = dot.ring ? rings : filled;
        let path = into.get(dot.color);
        if (!path) into.set(dot.color, (path = new Path2D()));
        const radius = dot.ring ? r * 0.82 : r;
        path.moveTo(x + radius, y);
        path.arc(x, y, radius, 0, 6.2832);
      });
    }
    const paintOf = (color: string) => (color === "currentColor" ? style.color : color.startsWith("var(") ? style.getPropertyValue(color.slice(4, -1)).trim() || style.color : color);
    ctx.globalAlpha = lit ? 0.28 : 1;
    for (const [color, path] of rings) {
      ctx.strokeStyle = paintOf(color);
      ctx.lineWidth = Math.max(0.8, r * 0.45);
      ctx.stroke(path);
    }
    for (const [color, path] of filled) {
      ctx.fillStyle = paintOf(color);
      ctx.fill(path);
    }
    ctx.globalAlpha = 1;

    // One trial's own places, picked out over the rest.
    if (lit) {
      // A few are drawn large enough to find on a world map; hundreds are not.
      const big = Math.max(lit.length < 6 ? 7 : lit.length < 40 ? 5 : 3.4, r * 1.35);
      ctx.fillStyle = ctx.strokeStyle = paintOf(litColor);
      ctx.lineWidth = Math.max(2, big * 0.4);
      for (const p of lit) {
        const [px, py] = [sx(p), sy(p)];
        if (!seen(px, py, 8)) continue;
        ctx.beginPath();
        ctx.arc(px, py, p.ring ? big - 1 : big, 0, 6.2832);
        if (p.ring) ctx.stroke();
        else ctx.fill();
      }
    }

    // The place itself, and its ring's size in words.
    if (target) {
      const center = { lon: target.lon, ...project(target.lat) };
      const [mx, my] = [sx(center), sy(center)];
      ctx.strokeStyle = style.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [dx, dy] of [[-9, 0], [0, -9]] as const) {
        ctx.moveTo(mx + dx, my + dy);
        ctx.lineTo(mx - dx, my - dy);
      }
      ctx.stroke();
      if (target.radius) {
        const [north] = destination(target.lat, target.lon, target.radius, 0);
        const label = `${target.radius} miles`;
        ctx.font = `700 14px ${style.fontFamily}`;
        const w = ctx.measureText(label).width + 12;
        const ly = Math.max(12, sy(project(north)));
        ctx.fillStyle = style.getPropertyValue("--bg").trim() || "#0b4a3f";
        ctx.fillRect(mx - w / 2, ly - 11, w, 22);
        ctx.fillStyle = style.color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, mx, ly);
      }
    }
  };

  const goTo = (next: View) => {
    cancelAnimationFrame(frame);
    if (reduced.matches || !width) {
      view = next;
      paint();
      return;
    }
    const start = performance.now();
    const old = view;
    const tick = (time: number) => {
      const t = Math.min(1, (time - start) / 900);
      const e = ease(t);
      const k = old.k * (next.k / old.k) ** e;
      // Slide in step with the zoom, so the place grows from where it already is.
      const slide = Math.abs(next.k - old.k) < 1e-6 ? e : (1 / k - 1 / old.k) / (1 / next.k - 1 / old.k);
      const mix = (from: number, to: number) => from + (to - from) * slide;
      view = { x: mix(old.x, next.x), y: mix(old.y, next.y), k, lon: mix(old.lon, next.lon), stretch: mix(old.stretch, next.stretch) };
      paint();
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  const focus = (at: Focus | null) => {
    target = at;
    if (width) goTo(at ? focusView(at) : world);
  };

  if (options.onPick) {
    canvas.classList.add("map-pick");
    canvas.addEventListener("click", (event) => {
      const box = canvas.getBoundingClientRect();
      const [px, py] = [event.clientX - box.left, event.clientY - box.top];
      let best: (typeof spots)[number] | null = null;
      let gap = 44 ** 2;
      for (const spot of spots) {
        const x = ((spot.lon - view.lon) * spot.reach - view.x) * view.k * view.stretch + width / 2;
        const y = (spot.y - view.y) * view.k + height / 2;
        const d = (x - px) ** 2 + (y - py) ** 2;
        if (d < gap) [best, gap] = [spot, d];
      }
      if (best) options.onPick?.(best.lat, best.lon);
    });
  }

  setSpots(options.spots);
  const light = (places: Place[] | null, color = "currentColor") => {
    litColor = color;
    lit = places?.map((p) => ({ lon: p.lon, ring: p.ring, ...project(p.lat) })) ?? null;
    if (width) paint();
  };

  const observer = new ResizeObserver(() => {
    const next = Math.floor(node.clientWidth);
    if (next < 80) return;
    const tall = Math.round(options.height(next));
    if (next === width && tall === height) return;
    width = next;
    height = tall;
    world = wholeView();
    view = target ? focusView(target) : world;
    paint();
  });
  observer.observe(node);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => canvas.isConnected && paint());
  return { node, setSpots, focus, light };
}

/** The recruiting dots of places.json: every area in its color, or one area alone. */
export function openSpots(places: PlacesFile, accents: string[], area?: number): Spot[] {
  const out: Spot[] = [];
  places.lat.forEach((lat, i) => {
    const dots: Spot["dots"] = [];
    places.by_area.forEach((counts, a) => {
      if (area !== undefined && a !== area) return;
      for (let n = counts.open[i] ?? 0; n > 0; n--) dots.push({ color: accents[a] ?? "var(--many)" });
    });
    if (dots.length) out.push({ lat: lat / 100, lon: (places.lon[i] ?? 0) / 100, dots });
  });
  return out;
}
