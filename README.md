# Clinical Trial Delta

Version history for the clinical trial registry, in three conditions: GLP-1 and
obesity, type 2 diabetes, and cholesterol.

ClinicalTrials.gov shows how a record changed one study at a time, on that
study's Record History tab. Clinical Trial Delta copies more than 6,000 trials
every day, compares each copy with the one before, and lists every change across
a whole condition: new trials, status flips, enrollment, endpoints, dates, sites
and posted results.

Live at [clinical-trial-delta-delta.vercel.app](https://clinical-trial-delta-delta.vercel.app).
Public registry data only. Information and links, not medical advice.

It also has a **Find a trial** page for patients and caregivers: the trials in
these three areas that are recruiting now or listed as not yet recruiting,
searched by distance from a city or the visitor's own location, by the age and
sex limits each record lists, and by what is being tested. Recruiting trials
come first; trials and sites that have not opened are listed separately, with
the planned start date. It flags trials that started recruiting or added a site
recently, and a keyword box finds trials by drug (generic name, brand name or
sponsor code), sponsor or condition. The search runs entirely in the browser
from `data/finder.json`; the place, age and keywords a visitor enters are never
sent anywhere or saved.

Visitors can also:

- **Follow trials.** The list is saved in the visitor's own browser
  (localStorage) and never leaves it; `/following` shows what changed in each
  followed trial since they last looked.
- **Subscribe to RSS feeds** of the latest changes, overall and per collection
  (`data/feeds/*.xml`).
- **Browse by drug.** 27 drugs, defined in `pipeline/watchlist.json` (`drugs`),
  each with every tracked trial that lists it as a treatment, drawn one dot per
  trial, its changes, and where it is recruiting.
- **Print a summary for their doctor** (`/t/<NCT>/print`): key facts, the AI
  summary with its verification note, the eligibility checklist and questions to
  ask the study team.

For clinical professionals (`/clinicians`):

- **Clinician view of Find a trial** (`/find?view=clinician`): each result adds
  the HbA1c, BMI, eGFR, LDL-C, triglyceride and Lp(a) cut-offs quoted verbatim
  from the eligibility criteria (an excerpt, marked with "…", for long ones), the
  design, comparators, primary endpoint, target enrollment and, with a place
  set, the nearest institutions. Detail comes from `data/clinical.json`, loaded
  only when the view is switched on; institutions come from the trial files.
- **Trials that may still be adding sites** (`data/expanding.json`): recruiting
  or not-yet-recruiting trials with a sign of expansion (sites added or the
  enrollment target raised in the last 60 days, not yet recruiting, or first
  posted in the last 90), filterable by area, country, sign and sponsor type.
- The site lists institutions, never investigators: investigator names and
  contact details are not fetched, and every trial links to its
  ClinicalTrials.gov record for those. Where the registered sponsor is a person,
  the site shows "An investigator at" and the institution. A study site that goes
  by its doctor's name reads "A doctor's office", or shows only its city. Hospitals
  and clinics named after someone keep their names. Text the registry's authors
  wrote, such as a summary or a list of criteria, is shown as it is, and in a few
  trials it mentions a doctor.

**Status:** milestones M1 (data pipeline), M2 (site) and M3 (AI summaries and
evals) are built. See [BUILD_BRIEF.md](BUILD_BRIEF.md) for the full spec and
[REFERENCE_FRH.md](REFERENCE_FRH.md) for the financial-research-hub conventions
this repo mirrors.

## How it works

```
watchlist.json ──► fetch ──► normalize ──► snapshot ──► diff ──► data/*.json
   (what to track)  (API v2)   (stable record)  (one per day)  (typed events)
```

- **Fetch** (`pipeline/fetch/ctgov.py`): ClinicalTrials.gov API v2, about one
  request per second, following `nextPageToken` to the end. Every query's trials
  must add up to the API's own `totalCount`.
- **Normalize:** turns each study into a deterministic record. Site contacts,
  investigator names, phone numbers and e-mails are never requested from the
  API. The registry also lets a person be a trial's sponsor or collaborator, and
  lets a study site go by a doctor's name. `pipeline/people.py` takes those names
  out before anything is saved: a sponsor is shown by where they work, a
  collaborator is left out, and a doctor is cut out of the site's name. A rule
  finds most of them by a title or a word such as "Praxis". The rest were found by
  reading the list, and are stored as fingerprints, so the file does not publish
  the names it hides.
- **Snapshot:** `data/snapshots/YYYY-MM-DD.json` is written once a day and
  never overwritten. It points to content-addressed records in
  `data/snapshots/records/`, so an unchanged trial is stored only once. The
  registry's public API serves only the current record, so these snapshots are
  the history this site compares.
- **Diff:** compares today's snapshot with the previous one and emits change
  events of these types: `new_trial`, `status_change`, `enrollment_change`,
  `endpoint_change`, `site_added`, `site_removed`, `date_change`,
  `results_posted`.
- **Write** (`pipeline/writers.py`, the only path into `data/`): each data file
  gets an explicit allowlist of keys, and everything else is dropped. A field
  that nobody allowlisted fails the tests instead of quietly never reaching the
  site.

A failure in one place never stops the whole run. A query that can't be fetched
keeps yesterday's trial list, and its collection is marked partial. A record
that can't be read keeps its previous version. Both are recorded in `meta.json`
and shown as a warning on the Actions run.

The refresh runs once a day on GitHub Actions
([`.github/workflows/refresh.yml`](.github/workflows/refresh.yml)). It checks out
`main`, runs the tests, runs the `daily` mode, reconciles counts, and commits
`data/` back to `main`. The data pipeline uses only the repository's own token;
the one secret is the optional AI provider key below. Nothing runs at page-view
time. Timestamps are America/Los_Angeles.

## AI summaries and evals

Trial pages show a short plain-language summary written by an AI model from the
registry record only, next to the note "Summaries are generated from the official
registry record; verify on ClinicalTrials.gov".

- **Where it runs:** only in the daily GitHub Actions refresh, never when a page
  is viewed.
- **When it runs:** only for trials whose record is new or changed since its
  summary was written, or whose prompt changed, within a daily request budget
  (default 100), open and running trials first. If the provider's daily quota
  runs out mid-run, the run stops cleanly and the next day carries on. Until a
  changed trial's summary is rewritten, the old one is hidden and its text is not
  sent to the site.
- **Checks before publishing:** the summary's phase, sponsor, enrollment and
  status must match the record exactly, any phase or head count in the prose must
  agree, an investigator's institution must not be called the sponsor, and any
  NCT number cited must exist. Failures are not published; they show on the AI
  checks page (`/evals`). A published summary that fails a check added later is
  withdrawn and written again.
- **Evals** (`python -m pipeline.evals`, every refresh): 30 hand-written cases in
  `evals/golden.json` (summary faithfulness, eligibility parsing, refusal and
  grounding), free automatic checks, and an AI judge that scores faithfulness and
  clarity from 1 to 5. Without a provider the judge shows "not run", never a
  number. Results: `data/evals/`, shown at `/evals`.

### Setting up the AI provider

Any provider with an OpenAI-compatible chat-completions API works. Nothing is
built in: until these settings exist, the AI steps report "not run" and the site
says so. In the repository, open **Settings → Secrets and variables → Actions**:

| Kind | Name | Value |
|---|---|---|
| Secret | `LLM_API_KEY` | The provider's API key (never commit it) |
| Variable | `LLM_BASE_URL` | The provider's OpenAI-compatible base URL, without `/chat/completions` |
| Variable | `LLM_MODEL` | Model that writes summaries |
| Variable (optional) | `JUDGE_MODEL` | Model that grades them; defaults to `LLM_MODEL` |
| Variable (optional) | `LLM_PROVIDER` | Name shown on the site; defaults to the URL's host |
| Variable (optional) | `LLM_MIN_INTERVAL` | Seconds between requests (default 6, i.e. 10 a minute) |
| Variable (optional) | `LLM_REASONING_EFFORT` | Sent as `reasoning_effort`, for "thinking" models |
| Variable (optional) | `SUMMARY_BUDGET`, `EVAL_GENERATION_BUDGET`, `EVAL_JUDGE_BUDGET` | Requests per run (defaults 100, 40, 30) |

Then run **Actions → LLM probe → Run workflow**. It lists the models your key
can use (so you can set `LLM_MODEL` after adding just the key and URL), then
sends one tiny request to each chosen model and prints the reply, so a wrong
URL, model name or key shows up before the daily run.

For Google's Gemini API: create a key at aistudio.google.com (Get API key →
Create API key) and use `LLM_BASE_URL` =
`https://generativelanguage.googleapis.com/v1beta/openai`. Free tiers change often; set the budgets below the daily
limits your provider's dashboard shows.

GitHub Models, the first provider used here, was retired by GitHub on
2026-07-30. Its endpoint now answers every request with a plain-text "OK".

## The watchlist

[`pipeline/watchlist.json`](pipeline/watchlist.json) defines three collections.
Each collection is a set of ClinicalTrials.gov searches plus display metadata.
You can edit it without touching any code:

| Collection | Searches (interventional studies only) |
|---|---|
| GLP-1 & obesity | Obesity or overweight **and** a GLP-1 medicine · obesity or overweight **and** a sponsor of note |
| Type 2 diabetes | Type 2 diabetes **and** metformin / insulin / SGLT2 / DPP-4 medicines · type 2 diabetes **and** a sponsor of note |
| Cholesterol & lipid disorders | High cholesterol, dyslipidemia or high triglycerides **and** a statin / PCSK9 / other lipid medicine · the same conditions **and** a sponsor of note |

A collection's trials are all the trials its searches return, with duplicates
removed. Each search maps one-to-one to a search on clinicaltrials.gov/search:
the Condition, Intervention and Sponsor boxes plus the "Interventional" filter.
Every run checks our counts against the registry's API. It also compares them with
the website's own search, which has refused this lookup since December 4, 2026
(`web_error` in `data/reconciliation.json`).

When you edit a collection's searches, that collection is re-baselined on the next
run, so trials that match only because of the edit are not reported as "new trials".

## Data files

| File | What it holds |
|---|---|
| `data/meta.json` | Snapshot date, run info, per-collection counts (trials, recruiting, recent changes) |
| `data/changes.json` | Every change event ever detected, oldest first (append-only) |
| `data/collections/<id>.json` | Collection metadata, trials-by-phase and trials-by-status counts, trial table rows |
| `data/sites/<id>.json` | Cities where a collection's trials are recruiting (not read by the site, which makes its maps from the trial files) |
| `data/finder.json` | Every trial that is recruiting or not yet recruiting and names a mappable site: cities recruiting now, cities with sites not open yet, planned start, age and sex limits, what is tested, placebo group, and recent news (started recruiting, sites added) for the Find a trial page |
| `data/clinical.json` | For the clinician view: per open trial, lab cut-offs quoted from the criteria, design, comparators, primary endpoints, target enrollment and primary completion |
| `data/expanding.json` | Open trials that may still be adding sites, with their signs (sites added, enrollment raised, not yet recruiting, newly posted) and sites per country |
| `data/drugs/index.json`, `data/drugs/<id>.json` | The drugs with their own page and, per drug, trial counts by phase and status plus table rows (the same shape as a collection file) |
| `data/feeds/all.xml`, `data/feeds/<id>.xml` | RSS feeds of the latest 50 changes, overall and per collection |
| `data/trials/<NCT>.json` | One trial: the normalized record, its eligibility checklist, its collections, and its full change history |
| `data/summaries/<NCT>.json` | A trial's AI summary, with the record hash it was written from |
| `data/evals/latest.json`, `history.json` | Latest eval run (every case, output and expected answer) and one row per run |
| `data/reconciliation.json` | Latest count check against ClinicalTrials.gov |
| `data/snapshots/` | Daily manifests and content-addressed records (pipeline state; not read by the site) |

## Layout

```
pipeline/            Python package (standard library only)
  run.py             entrypoint: python -m pipeline.run <mode>
  fetch/ctgov.py     ClinicalTrials.gov API v2 client (one module per source)
  normalize.py       raw study -> stable record
  people.py          takes people's names out of a record
  snapshot.py        write-once daily snapshots
  diff.py            typed change events
  eligibility.py     criteria text -> inclusion/exclusion checklist
  writers.py         allowlisted writers; the only path into data/
  reconcile.py       count check against ClinicalTrials.gov
  watchlist.json     what to track
  test_*.py          tests, next to the code (fixtures in pipeline/fixtures/)
data/                committed JSON; the site reads nothing else
web/                 the site: Vite + TypeScript, no framework, no chart library
  src/data.ts        the only network code: same-origin GETs of /data/*.json
  src/pages/         one file per page
  src/notation.ts    which mark stands for which change (drawn in marks.ts)
  src/history.ts     the history plot: one mark per change, day by day
  src/field.ts       dot fields: one dot per trial
  src/map.ts         the maps, drawn from the places that host trials
  src/lane.ts        a trial's dates, to scale
  src/drawings.ts    each change, to scale
  src/glossary.ts    plain-language explanations for every trial term
  src/styles/        tokens.css holds every color, size and space
  scripts/           copy-data.mjs and derive.mjs (build step),
                     check-fetch-targets.mjs (CI), tests
  vercel.json        Vercel settings; the Vercel project root is web/
DESIGN.md            the design system: read it before changing what visitors see
docs/                acceptance notes
.github/workflows/   refresh.yml (daily), tests.yml
```

## The site

A static single-page app. The design follows one rule, set out in
[DESIGN.md](DESIGN.md): every mark is one real thing. One mark is one change, one
dot is one trial, and color only ever means a condition.

| Page | What it shows |
|---|---|
| `/` | Every change since November 9, 2026, one mark each; the latest day's changes; a map to search near a city; the three conditions and the drugs; one AI summary next to its check |
| `/c/<id>` | A condition: every trial as a dot, grouped by phase, status, start or size; its history; where it is recruiting; the table of all its trials |
| `/t/<NCT>` | A trial: its dates and enrollment to scale, the AI summary beside the record it was checked against, every change, what is tested, who can join, and where |
| `/t/<NCT>/print` | The same trial on paper, for a doctor's visit |
| `/drugs`, `/d/<id>` | The 27 drugs, and one page for each |
| `/find` | Trials near a place, by age and sex, with a view for clinicians |
| `/clinicians` | Sites added and removed, country by country, and trials that may still be adding sites |
| `/evals` | AI checks: every test case, the judge's scores, and the check against the record |
| `/following`, `/glossary` | Trials a visitor follows; every term explained |

Every trial term can be tapped for a plain-language explanation. The footer gives
the date of the data, and a bar across the top warns when it is stale.

The site reads only files made from the committed JSON. `web/scripts/copy-data.mjs`
copies what the pages need from `data/` into the build, and `web/scripts/derive.mjs`
regroups the same facts into small files, so a page loads one day's changes or one
map instead of the whole feed:

| Built file | What it holds |
|---|---|
| `home.json` | Every day's marks, and the counts behind the home page's drawings |
| `days/<date>.json` | One day's changes |
| `places.json` | Every place with a trial site, for the maps |
| `drug-activity/<id>.json` | One drug's changes and places |
| `site-moves.json` | Sites added and removed in the last 60 days, by country; a site whose name was only respelled is left out |

No page calls an LLM, an API or any third-party host; `npm run check` fails the
build if that changes.

```bash
cd web
```

```bash
npm ci
```

```bash
npm run dev
```

```bash
npm run check
```

```bash
npm run build
```

Deployment is on Vercel with the project root set to `web/`. Each data commit to
`main` redeploys the site.

## Running it

Requires Python 3.11 or newer.

```bash
pip install -r requirements-dev.txt
```

```bash
python -m pytest
```

```bash
python -m pipeline.run daily --dry-run
```

```bash
python -m pipeline.run daily
```

```bash
python -m pipeline.reconcile
```

There are two modes, both documented at the top of `pipeline/run.py` and recorded
in `meta.json`. `daily` writes today's snapshot (Los Angeles date) and the site
files; if a snapshot already exists for today, it does nothing. `rebuild`
re-writes the site files from the latest snapshot without contacting the
registry, for use after changing a writer or the eligibility parser. `--dry-run`
fetches and diffs without writing anything. `pipeline.reconcile` compares the latest snapshot's counts with
ClinicalTrials.gov's.
