// Shapes of the committed data files. These mirror the writer allowlists in
// pipeline/writers.py: a key only exists here if a writer publishes it.

export interface DateValue {
  date: string; // YYYY-MM-DD or YYYY-MM
  type: string | null; // ACTUAL | ESTIMATED
}

export interface Enrollment {
  count: number;
  type: string | null; // ACTUAL | ESTIMATED
}

export interface Site {
  facility: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  status: string | null;
  lat: number | null;
  lon: number | null;
}

/** A site as a change event lists it. */
export type SiteRef = Pick<Site, "facility" | "city" | "state" | "country">;

export interface ChecklistItem {
  text: string;
  group?: string;
  sub_items?: string[];
}

export interface Checklist {
  parsed: boolean;
  inclusion: ChecklistItem[];
  exclusion: ChecklistItem[];
  notes: string[];
}

export type EventType =
  | "new_trial"
  | "status_change"
  | "enrollment_change"
  | "endpoint_change"
  | "site_added"
  | "site_removed"
  | "date_change"
  | "results_posted";

export interface ChangeCore {
  change_id: string;
  type: EventType;
  field: string;
  old_value: unknown;
  new_value: unknown;
  detected_date: string;
  context?: Record<string, unknown>;
}

/** One change in days/<date>.json or drug-activity/<id>.json, listed once however many areas its trial is in. */
export interface FeedChange extends ChangeCore {
  nct_id: string;
  title: string | null;
  sponsor: string | null;
  phases: string[] | null;
  areas: string[];
}

/** days/<date>.json: one day's changes, in the same order as its marks in home.json. */
export interface DayFile {
  schema_version: number;
  date: string;
  changes: FeedChange[];
}

/** home.json: every day as a string of marks (see notation.ts), and the counts behind the home page. */
export interface HomeFile {
  schema_version: number;
  snapshot_date: string;
  areas: string[];
  days: [date: string, marks: string][];
  fields: Record<string, [phase: string, total: number, recruiting: number, soon: number][]>;
  places: { total: number; recruiting: number; countries: number; recruiting_trials: number };
  example: {
    nct_id: string;
    title: string | null;
    areas: string[];
    summary: string;
    facts: AISummary["facts"];
    record: { phases: string[]; sponsor: string | null; enrollment: Enrollment | null; overall_status: string | null };
  } | null;
  checks: { published: number; passed: number; stale: number; rejected: number } | null;
}

/** places.json: every place with a trial site, as columns. Coordinates are in hundredths of a degree. */
export interface PlacesFile {
  schema_version: number;
  areas: string[];
  countries: number;
  recruiting_trials: number;
  lat: number[];
  lon: number[];
  any: number[];
  open: number[];
  by_area: { any: number[]; open: number[] }[];
}

/** drug-activity/<id>.json: a drug's changes, newest first, and [place, trials, recruiting] per place. */
export interface DrugActivity {
  schema_version: number;
  id: string;
  changes: FeedChange[];
  places: [place: number, any: number, open: number][];
}

/** One entry of a trial file's history (collections merged). */
export interface HistoryEntry extends ChangeCore {
  collections: string[];
}

export interface Trial {
  schema_version: number;
  nct_id: string;
  brief_title: string | null;
  official_title: string | null;
  acronym: string | null;
  overall_status: string | null;
  last_known_status: string | null;
  why_stopped: string | null;
  study_type: string | null;
  phases: string[];
  design: {
    allocation: string | null;
    intervention_model: string | null;
    primary_purpose: string | null;
    masking: string | null;
    who_masked: string[];
  };
  enrollment: Enrollment | null;
  start_date: DateValue | null;
  primary_completion_date: DateValue | null;
  completion_date: DateValue | null;
  first_posted: string | null;
  last_update_posted: string | null;
  results_first_posted: string | null;
  has_results: boolean;
  lead_sponsor: { name: string | null; class: string | null } | null; // a person reads "An investigator at <institution>"
  collaborators: string[];
  conditions: string[];
  interventions: { type: string | null; name: string | null; other_names: string[] }[];
  arm_groups: { label: string | null; type: string | null; intervention_names: string[] }[];
  primary_outcomes: { measure: string | null; time_frame: string | null }[];
  brief_summary: string | null;
  eligibility: {
    criteria: string | null;
    sex: string | null;
    minimum_age: string | null;
    maximum_age: string | null;
    healthy_volunteers: boolean | null;
    std_ages: string[];
  };
  sites: Site[];
  registry_url: string;
  content_hash: string;
  collections: string[];
  matched_queries: string[];
  sponsors_of_note: string[];
  eligibility_checklist?: Checklist;
  in_watchlist: boolean;
  left_watchlist_date?: string;
  history: HistoryEntry[];
}

export interface TrialRow {
  nct_id: string;
  brief_title: string | null;
  acronym: string | null;
  phases: string[];
  overall_status: string | null;
  enrollment_count: number | null;
  enrollment_type: string | null;
  start_date: string | null;
  primary_completion_date: string | null;
  lead_sponsor: string | null;
  sponsors_of_note: string[];
  has_results: boolean;
  site_count: number;
  recruiting_site_count: number;
  countries: string[];
  matched_queries: string[];
}

export interface CollectionQuery {
  id: string;
  label: string;
  registry_count: number | null;
  matched: number;
  failed: boolean;
  web_url: string;
}

export interface Collection {
  schema_version: number;
  id: string;
  name: string;
  why_it_matters: string;
  accent: string;
  sponsors_of_note: string[];
  partial: boolean;
  queries: CollectionQuery[];
  trial_count: number;
  recruiting_count: number;
  not_yet_recruiting_count: number;
  by_phase: { phase: string; count: number }[];
  by_status: { status: string; count: number }[];
  trials: TrialRow[];
}

/** A city with at least one recruiting site, located by the registry's own coordinates. */
export interface Place {
  city: string;
  state: string | null;
  country: string | null;
  lat: number;
  lon: number;
}

/** What a trial tests, grouped the way a patient would ask (pipeline INTERVENTION_KINDS). */
export type InterventionKind = "medicine" | "device" | "lifestyle" | "procedure" | "other";

/** One trial in data/finder.json: recruiting now, or listed as not yet recruiting. */
export interface FinderTrial {
  nct_id: string;
  title: string | null;
  status: "RECRUITING" | "NOT_YET_RECRUITING";
  collections: string[];
  phases: string[];
  conditions: string[];
  tested: string[];
  also: string[]; // other names of what is tested: brand names, sponsor codes
  drugs: string[]; // ids of the drugs with their own page that the trial tests
  kinds: InterventionKind[];
  placebo: boolean;
  sex: string | null;
  min_age: number | null; // years
  max_age: number | null; // years
  sponsor: string | null;
  first_posted: string | null;
  start_date?: string; // planned start of a trial that is not yet recruiting
  cities: number[]; // where it is recruiting now (indexes into FinderIndex.cities)
  site_count: number;
  soon: number[]; // where a site is listed but has not opened
  planned_site_count: number;
  opened?: string; // date the registry status changed to recruiting, if recent
  new_sites?: { date: string; cities: number[] }[]; // sites added recently
}

export interface FinderIndex {
  schema_version: number;
  snapshot_date: string;
  news_window_days: number;
  collections: { id: string; name: string }[];
  drugs: { id: string; name: string }[];
  cities: Place[];
  trials: FinderTrial[];
  recruiting_trials: number;
  trials_without_location: number;
  not_yet_recruiting_trials: number;
  not_yet_without_location: number;
}

// --- clinician view (data/clinical.json) and trials adding sites (data/expanding.json)

export interface ClinicalCriterion {
  labs: string[]; // HbA1c, BMI, eGFR, LDL-C, Triglycerides, Lp(a)
  kind: "inclusion" | "exclusion";
  text: string; // verbatim from the registry; "…" marks an excerpt of a longer criterion
}

export interface ClinicalDetail {
  criteria: ClinicalCriterion[];
  design: { allocation: string | null; masking: string | null; model: string | null; purpose: string | null };
  comparators: string[];
  endpoints: { measure: string | null; time_frame: string | null }[];
  enrollment: Enrollment | null;
  primary_completion: DateValue | null;
}

export interface ClinicalIndex {
  schema_version: number;
  snapshot_date: string;
  trials: Record<string, ClinicalDetail>;
}

export type ExpandingSignalType = "sites_added" | "enrollment_raised" | "not_yet_recruiting" | "newly_registered";

export interface ExpandingSignal {
  type: ExpandingSignalType;
  date: string | null;
  count?: number;
  countries?: string[];
  from?: number;
  to?: number;
}

export interface ExpandingTrial {
  nct_id: string;
  title: string | null;
  status: string;
  phases: string[];
  sponsor: string | null;
  sponsor_class: string | null;
  collections: string[];
  countries: [string, number][]; // open and planned sites per country, most first
  site_count: number;
  planned_site_count: number;
  start_date: string | null;
  first_posted: string | null;
  signals: ExpandingSignal[];
  latest: string;
}

export interface ExpandingIndex {
  schema_version: number;
  snapshot_date: string;
  window_days: number;
  registered_days: number;
  trials: ExpandingTrial[];
}

/** data/site-moves.json: sites added and removed lately, by country (see scripts/derive.mjs). */
export interface SiteMoves {
  schema_version: number;
  from: string;
  to: string;
  areas: string[];
  /** Country, sites added, sites removed: one count for each area alone, then trials in several areas. */
  countries: [string, number[], number[]][];
}

/** One drug in data/drugs/index.json. */
export interface DrugEntry {
  id: string;
  name: string;
  drug_class: string;
  also_listed_as: string[];
  collections: string[]; // most trials first
  trial_count: number;
  recruiting_count: number;
  not_yet_recruiting_count: number;
}

export interface DrugIndex {
  schema_version: number;
  snapshot_date: string;
  drugs: DrugEntry[];
}

/** data/drugs/<id>.json: the same landscape and table shape as a collection. */
export interface DrugFile extends DrugEntry {
  schema_version: number;
  snapshot_date: string;
  accent: string | null;
  by_phase: { phase: string; count: number }[];
  by_status: { status: string; count: number }[];
  trials: TrialRow[];
}

export interface CollectionSummary {
  id: string;
  name: string;
  why_it_matters: string;
  accent: string;
  partial: boolean;
  trial_count: number;
  recruiting_count: number;
  changes_recent: number;
}

export interface Meta {
  schema_version: number;
  app: string;
  snapshot_date: string;
  tracking_since?: string;
  generated_at: string;
  run: {
    mode: string;
    started_at?: string;
    finished_at?: string;
    compared_against?: string | null;
    baseline?: boolean;
    partial?: boolean;
    failed_queries?: Record<string, string>;
    events_detected?: number;
    records_changed?: number;
    warnings?: string[];
  };
  rebuild?: { mode: string; started_at: string; finished_at: string };
  source: { name: string; url: string; api_version?: string; data_timestamp?: string };
  totals: { trials: number; events_all_time: number; changes_all_time: number };
  recent_window_days: number;
  collections: CollectionSummary[];
  queries: (CollectionQuery & { collection: string })[];
}

// --- AI summaries and evals (pipeline/summarize.py, pipeline/evals.py) ---------

export interface AISummary {
  schema_version: number;
  nct_id: string;
  content_hash: string;
  summary: string;
  facts: { phase: string; sponsor: string | null; enrollment: number | null; status: string };
  provider: string;
  model: string;
  prompt_version: string;
  generated_at: string;
  checks: string;
}

export interface SummaryIndex {
  updated_at: string;
  status: string;
  provider: string | null;
  model: string | null;
  trials: number;
  up_to_date: number;
  to_do: number;
  written: number;
  rejected: number;
  stopped_because: string | null;
}

export interface JudgeSummary {
  status: "scored" | "not_run" | "not_applicable";
  scored: number;
  faithfulness_mean: number | null;
  clarity_mean: number | null;
}

export interface EvalTypeRow {
  type: "summary" | "eligibility" | "refusal";
  label: string;
  cases: number;
  passed: number;
  failed: number;
  no_output: number;
  pass_rate: number | null;
  judge: JudgeSummary;
}

export interface EvalCase {
  id: string;
  type: EvalTypeRow["type"];
  title: string;
  nct_id: string | null;
  input: Record<string, unknown>;
  expected: Record<string, unknown>;
  output: Record<string, unknown> | null;
  output_meta: { model?: string | null; prompt_version?: string; generated_at?: string; cached?: boolean; note?: string };
  status: "pass" | "fail" | "no_output";
  problems: string[];
  judge: {
    status: string;
    faithfulness?: number;
    clarity?: number;
    rationale?: string;
    model?: string;
    error?: string;
  } | null;
}

export interface EvalRun {
  run_at: string;
  date: string;
  provider: string | null;
  model: string | null;
  judge_model: string | null;
  prompt_versions: Record<string, string>;
  judge_prompt_version: string;
  judge_status: "scored" | "not_run";
  judge_note: string | null;
  golden_cases: number;
  passed: number;
  failed: number;
  no_output: number;
}

export interface EvalReport {
  schema_version: number;
  run: EvalRun;
  by_type: EvalTypeRow[];
  production: {
    published: number;
    checked: number;
    passed: number;
    failed: number;
    stale: number;
    rejected: number;
    failures: { nct_id: string; problems: string[]; summary: string | null; rejected?: boolean }[];
  };
  cases: EvalCase[];
}

export interface EvalHistory {
  runs: (EvalRun & {
    by_type: { type: string; cases: number; passed: number; pass_rate: number | null; faithfulness_mean: number | null; clarity_mean: number | null }[];
  })[];
}
