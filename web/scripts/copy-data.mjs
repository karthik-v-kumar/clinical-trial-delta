// Copies the site's data files from the repo's committed data/ into public/data,
// so `vite dev` serves them and `vite build` ships them in dist/data.
//
// Only what the pages read is copied: meta.json, finder.json, clinical.json,
// expanding.json, collections/, trials/, summaries/, drugs/ and evals/ (top-level
// files only, so the eval caches stay behind), plus the RSS feeds in feeds/
// (copied byte for byte). Snapshots are pipeline state and never ship.
// JSON files are re-serialized without indentation to keep downloads small.
//
// changes.json, the full feed, is regrouped rather than copied, so no page has
// to load all of it (see derive.mjs):
//   home.json                 every day's marks, the counts behind the home page's drawings
//   days/<date>.json          one day's changes
//   places.json               every place with a trial site, for the maps
//   drug-activity/<id>.json   one drug's changes and places
//   site-moves.json           sites added and removed lately, by country
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  deriveDrugActivity,
  deriveFields,
  deriveHistory,
  derivePlaces,
  deriveSiteMoves,
  pickExample,
  shipSummary,
  slimTrial,
  uniqueChanges,
} from "./derive.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = process.env.CTD_DATA_DIR ? path.resolve(process.env.CTD_DATA_DIR) : path.resolve(here, "../../data");
const target = path.resolve(here, "../public/data");

const FILES = ["meta.json", "finder.json", "clinical.json", "expanding.json"];
const DIRECTORIES = ["collections", "trials", "summaries", "drugs", "evals"];
const FEEDS = "feeds";

const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const save = (name, value) => writeFile(path.join(target, name), JSON.stringify(value));

/** Copy one JSON file and hand back what it holds. `change` can trim it on the way. */
async function copyJson(name, change = (parsed) => parsed) {
  const parsed = change(await readJson(path.join(source, name)));
  await save(name, parsed);
  return parsed;
}

async function main() {
  if (!existsSync(path.join(source, "meta.json"))) {
    throw new Error(`No data found at ${source}. Run "python -m pipeline.run daily" first.`);
  }
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  let count = 0;
  const copied = new Map();
  for (const name of FILES) {
    copied.set(name, await copyJson(name));
    count += 1;
  }
  // What the drawings are derived from, kept as the files go by.
  const trials = new Map();
  const summaries = new Map();
  const collections = new Map();
  const drugs = [];
  let evals = null;
  for (const dir of DIRECTORIES) {
    const from = path.join(source, dir);
    if (!existsSync(from)) continue;
    await mkdir(path.join(target, dir), { recursive: true });
    const names = (await readdir(from)).filter((n) => n.endsWith(".json"));
    // Small batches keep memory flat with thousands of trial files.
    for (let i = 0; i < names.length; i += 200) {
      await Promise.all(
        names.slice(i, i + 200).map(async (n) => {
          // The trials have been read by now: DIRECTORIES lists them first.
          const trim = (file) => (dir === "summaries" && file.nct_id ? shipSummary(file, trials.get(file.nct_id)) : file);
          const parsed = await copyJson(path.join(dir, n), trim);
          if (dir === "trials") trials.set(parsed.nct_id, slimTrial(parsed));
          else if (dir === "summaries" && parsed.nct_id) summaries.set(parsed.nct_id, parsed);
          else if (dir === "collections") collections.set(parsed.id, parsed);
          else if (dir === "drugs" && parsed.id) drugs.push(parsed);
          else if (dir === "evals" && n === "latest.json") evals = parsed;
        }),
      );
    }
    count += names.length;
  }
  const feeds = path.join(source, FEEDS);
  if (existsSync(feeds)) {
    await mkdir(path.join(target, FEEDS), { recursive: true });
    for (const name of (await readdir(feeds)).filter((n) => n.endsWith(".xml"))) {
      await writeFile(path.join(target, FEEDS, name), await readFile(path.join(feeds, name)));
      count += 1;
    }
  }

  const meta = copied.get("meta.json");
  const areas = meta.collections.map((c) => c.id);
  const events = (await readJson(path.join(source, "changes.json"))).events;
  const changes = uniqueChanges(events, trials, areas);
  const history = deriveHistory(changes, areas, meta.tracking_since ?? meta.snapshot_date, meta.snapshot_date);
  await mkdir(path.join(target, "days"), { recursive: true });
  for (const [date, file] of history.files) await save(path.join("days", `${date}.json`), file);
  const places = derivePlaces(trials, areas);
  await save("places.json", places.file);
  await mkdir(path.join(target, "drug-activity"), { recursive: true });
  for (const drug of drugs) {
    await save(path.join("drug-activity", `${drug.id}.json`), deriveDrugActivity(drug, changes, trials, places.index));
  }
  // The same window as expanding.json, or since tracking began if that is shorter.
  const days = copied.get("expanding.json").window_days;
  const start = new Date(Date.parse(`${meta.snapshot_date}T00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const from = [start, history.days[0]?.[0] ?? start].sort().at(-1);
  await save("site-moves.json", { schema_version: 1, from, to: meta.snapshot_date, areas, countries: deriveSiteMoves(changes, areas, from) });
  await save("home.json", {
    schema_version: 1,
    snapshot_date: meta.snapshot_date,
    areas,
    days: history.days,
    fields: deriveFields(areas.flatMap((id) => collections.get(id) ?? [])),
    places: {
      total: places.file.lat.length,
      recruiting: places.file.open.filter(Boolean).length,
      countries: places.file.countries,
      recruiting_trials: places.file.recruiting_trials,
    },
    example: pickExample(trials, summaries),
    checks: evals?.production
      ? {
          published: evals.production.published,
          passed: evals.production.passed,
          stale: evals.production.stale,
          rejected: evals.production.rejected,
        }
      : null,
  });
  count += history.files.size + drugs.length + 3;
  console.log(`copy-data: ${count} files -> ${path.relative(process.cwd(), target)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
