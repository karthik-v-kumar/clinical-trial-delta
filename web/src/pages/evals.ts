// AI checks: the 30 test cases, one press each, with what went in, what came out
// and what was expected; every published summary against today's record; every
// run since the start; and the AI judge's scores, or "not run".

import { criteria } from "../eligibility";
import { checkTable, markedSummary } from "../checked";
import type { Page } from "../config";
import { loadEvalHistory, loadEvalReport, loadSummaryIndex } from "../data";
import { clear, h, link, type Child } from "../dom";
import { formatDate, formatInt, longDay, plural } from "../format";
import { term } from "../glossary";
import { cross, glyph, iconButton, tick } from "../marks";
import { runPlot, scorePlot, summarySquares, type TestRun } from "../squares";
import type { AISummary, Checklist, EvalCase, EvalHistory, EvalReport, SummaryIndex } from "../types";
import { band, details, emptyState } from "../ui";

type Kind = EvalCase["type"];

/** Wide enough for the three panels to stand side by side. */
const beside = matchMedia("(min-width: 1000px)");

/** The kinds of case, in the order they are shown. */
const KINDS: { type: Kind; title: string; ask: Child }[] = [
  {
    type: "refusal",
    title: "Questions it must decline",
    ask: ["The registry record cannot answer these (", term("refusal", "refusal and grounding"), "). The AI has to say so, and invent nothing."],
  },
  {
    type: "summary",
    title: "Trial summaries",
    ask: ["With each one the AI has to state the trial's ", term("phase", "phase"), ", ", term("sponsor", "sponsor"), ", ", term("enrollment", "enrollment"), " and ", term("status", "status"), " exactly as the record has them."],
  },
  {
    type: "eligibility",
    title: "Eligibility checklists",
    ask: "Every criterion has to come through word for word, on the right side. Fixed rules do this, not AI.",
  },
];

/** Pipeline notes are written for maintainers; say the common ones in plain words. */
function plainNote(note: string | null | undefined): string {
  if (!note) return "";
  if (note.startsWith("no LLM provider configured")) return "No AI provider is set up for the daily refresh yet.";
  const budget = note.match(/^request budget of (\d+)/)?.[1];
  return budget ? `It stops after ${budget} requests a day.` : `It stopped early: ${note.replace(/\.$/, "")}.`;
}

const modelWords = (model: string | null, provider: string | null) => (model ? (provider ? `${model} (${provider})` : model) : "no model");
const outOf5 = (value: number) => `${Number.isInteger(value) ? value : value.toFixed(1)} of 5`;

// --- one case, opened ------------------------------------------------------------------

interface CaseRecord {
  display?: { phase?: string; status?: string; sponsor?: string; enrollment_count?: number | null; enrollment_type?: string | null };
  title?: string;
  conditions?: string[];
  interventions?: string[];
  dates?: Record<string, string | null>;
  why_stopped?: string | null;
  results_posted_on_clinicaltrials_gov?: boolean;
}

/** The registry record as the AI was given it. */
function recordFacts(record: CaseRecord): HTMLElement {
  const { display = {}, dates = {} } = record;
  const rows: [string, string | null | undefined][] = [
    ["Title", record.title],
    ["Phase", display.phase],
    ["Status", display.status],
    ["Sponsor", display.sponsor],
    ["Enrollment", display.enrollment_count === null || display.enrollment_count === undefined ? "not listed" : `${formatInt(display.enrollment_count)}${display.enrollment_type ? ` (${display.enrollment_type})` : ""}`],
    ["Conditions", record.conditions?.join(", ")],
    ["Tests", record.interventions?.join(", ")],
    ["Starts", dates["start"]],
    ["Finishes", dates["completion"]],
    ["Results posted", record.results_posted_on_clinicaltrials_gov === undefined ? null : record.results_posted_on_clinicaltrials_gov ? "yes, on ClinicalTrials.gov" : "no"],
    ["Why it stopped", record.why_stopped],
  ];
  const facts = h("dl", { class: "found-facts" }, rows.map(([name, value]) => (value ? h("div", null, h("dt", null, name), h("dd", null, value)) : null)));
  // On a phone the record would push the answer off the screen, so it waits behind a press.
  return beside.matches ? facts : details("The registry record", false, facts);
}

function checklist(list: Checklist | null): Child {
  if (!list) return h("p", null, "Nothing was produced.");
  if (!list.parsed) return h("p", { class: "lead" }, "Not split into two lists. The site shows the sponsor's text as written instead.");
  return [
    list.notes.map((note) => h("p", { class: "quiet" }, note)),
    criteria(`${formatInt(list.inclusion.length)} to meet`, list.inclusion, "in", 5),
    criteria(`${formatInt(list.exclusion.length)} that ${list.exclusion.length === 1 ? "rules" : "rule"} someone out`, list.exclusion, "out", 5),
  ];
}

/** What went in, what came out and what was expected. */
function panels(c: EvalCase): [Child, Child, Child] {
  const missing = h("p", null, "No answer yet. This case is waiting for a model.");
  if (c.type === "eligibility") {
    const [output, expected] = [c.output as unknown as Checklist | null, c.expected as unknown as Checklist];
    return [
      h("div", { class: "registry-pre" }, String(c.input["criteria"] ?? "")),
      checklist(output),
      c.status === "pass"
        ? h("p", { class: "lead" }, expected.parsed ? "The same checklist, item for item." : "The same. Text without two clear lists must be left alone, not guessed at.")
        : checklist(expected),
    ];
  }
  const record = (c.input["record"] ?? {}) as CaseRecord;
  if (c.type === "refusal") {
    const banned = (c.expected["must_not_contain"] ?? []) as string[];
    return [
      [h("p", { class: "case-question" }, String(c.input["question"] ?? "")), recordFacts(record)],
      c.output ? h("blockquote", { class: "case-answer" }, String(c.output["answer"] ?? "")) : missing,
      [
        h("p", { class: "lead" }, String(c.expected["why"] ?? "It must say the record cannot answer this.")),
        banned.length
          ? details(
              `${plural(banned.length, "pattern")} the answer must not contain`,
              false,
              h("p", { class: "quiet" }, "Each is checked to be absent from the record, so a match means the AI made it up."),
              h("ul", { class: "banned" }, banned.map((pattern) => h("li", null, pattern))),
            )
          : null,
      ],
    ];
  }
  const output = c.output as { summary?: string; facts?: AISummary["facts"] } | null;
  const said = output?.facts as Record<string, unknown> | undefined;
  const words = (value: unknown) => (value === null || value === undefined ? "not listed" : typeof value === "number" ? formatInt(value) : String(value));
  return [
    recordFacts(record),
    output?.summary && output.facts ? h("blockquote", { class: "case-answer" }, markedSummary(output.summary, output.facts)) : missing,
    checkTable(
      ["phase", "sponsor", "enrollment", "status"].map((key): [Child, string, string] => [term(key), said ? words(said[key]) : "no answer", words(c.expected[key])]),
      ["The AI stated", "Expected"],
    ),
  ];
}

/** The judge's scores for one case, or why there are none. */
function judged(c: EvalCase): HTMLElement {
  const { judge } = c;
  if (c.type === "eligibility") return h("p", null, h("strong", null, "AI judge:"), " not used here. The checklist is compared with the right one item by item.");
  if (judge?.status !== "scored" || !judge.faithfulness || !judge.clarity) return h("p", null, h("strong", null, "AI judge:"), " not run");
  return h(
    "p",
    null,
    h("strong", null, term("ai-judge", "AI judge"), `: ${outOf5(judge.faithfulness)} for faithfulness, ${outOf5(judge.clarity)} for clarity. `),
    judge.rationale ? `“${judge.rationale}”` : "",
  );
}

const RESULT: Record<EvalCase["status"], string> = { pass: "passed", fail: "failed", no_output: "waiting for a model" };

function openCase(c: EvalCase, at: number, total: number, step: (by: number) => void): HTMLElement[] {
  const [given, produced, expected] = panels(c);
  const { model, generated_at, cached } = c.output_meta;
  const made = c.type === "eligibility" ? "Sorted by fixed rules, with no AI." : model && c.output ? `Written by ${model}${generated_at ? ` on ${formatDate(generated_at.slice(0, 10))}` : ""}${cached ? ", and kept because nothing it depends on has changed" : ""}.` : null;
  return [
    h(
      "div",
      { class: "day-head" },
      h(
        "div",
        null,
        h("h2", { class: "tool-title" }, c.title),
        h("p", { class: "case-line" }, `Case ${formatInt(at + 1)} of ${formatInt(total)}, ${RESULT[c.status]}`, c.nct_id ? [". From ", link(`/t/${c.nct_id}`, null, c.nct_id)] : null),
      ),
      h(
        "div",
        { class: "stepper" },
        iconButton("Previous case", glyph("<", 16), () => step(-1)),
        iconButton("Next case", glyph(">", 16), () => step(1)),
      ),
    ),
    ...(c.problems.length ? [h("ul", { class: "case-problems" }, c.problems.map((problem) => h("li", null, cross(15), h("span", null, problem.charAt(0).toUpperCase() + problem.slice(1)))))] : []),
    h(
      "div",
      { class: "case-panels" },
      h("section", null, h("h3", null, c.type === "eligibility" ? "The sponsor's text" : "What the AI was given"), given),
      h("section", null, h("h3", null, c.type === "eligibility" ? "The checklist made from it" : "What it wrote"), produced),
      h("section", null, h("h3", null, "What was expected"), expected),
    ),
    h("div", { class: "case-foot" }, judged(c), made ? h("p", { class: "quiet" }, made) : null),
  ];
}

/** The cases as buttons, by kind, and the one that is open. */
function explorer(cases: EvalCase[]): { board: HTMLElement; open: HTMLElement } {
  const ordered = KINDS.flatMap((kind) => cases.filter((c) => c.type === kind.type));
  const open = h("div", { class: "case-open" });
  const buttons = ordered.map((c, i) =>
    h(
      "button",
      {
        type: "button",
        class: `case case-${c.status}`,
        "aria-label": `${c.title}: ${RESULT[c.status]}`,
        title: c.title,
        onclick: () => {
          show(i);
          history.replaceState(history.state, "", `#${c.id}`); // so an open case can be sent as a link
          // On a phone the open case is under the buttons, so go there.
          if (open.getBoundingClientRect().top > innerHeight * 0.75) open.scrollIntoView({ block: "start" });
        },
      },
      c.status === "pass" ? tick(18) : c.status === "fail" ? cross(16) : null,
    ),
  );
  const show = (at: number) => {
    const c = ordered[at];
    if (!c) return;
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === at)));
    clear(open);
    open.id = c.id;
    open.append(...openCase(c, at, ordered.length, (by) => {
      show((at + by + ordered.length) % ordered.length);
      open.querySelectorAll<HTMLElement>(".stepper button")[by < 0 ? 0 : 1]?.focus({ preventScroll: true });
    }));
  };
  const linked = ordered.findIndex((c) => `#${c.id}` === location.hash);
  const failing = ordered.findIndex((c) => c.status === "fail");
  show(linked >= 0 ? linked : Math.max(0, failing));
  const board = h(
    "div",
    { class: "case-board" },
    KINDS.map((kind) => {
      const mine = ordered.flatMap((c, i) => (c.type === kind.type ? (buttons[i] ?? []) : []));
      if (!mine.length) return null;
      return h("section", null, h("h2", null, `${formatInt(mine.length)} `, kind.title.charAt(0).toLowerCase() + kind.title.slice(1)), h("p", { class: "quiet" }, kind.ask), h("div", { class: "case-buttons" }, mine));
    }),
  );
  return { board, open };
}

// --- every published summary ---------------------------------------------------------------

function published(report: EvalReport, index: SummaryIndex | null): HTMLElement {
  const p = report.production;
  const failed = p.published - p.passed - p.stale;
  const off = [p.stale ? `${formatInt(p.stale)} ${p.stale === 1 ? "is" : "are"} out of date, because the trial changed` : "", failed ? `${formatInt(failed)} did not pass` : ""].filter(Boolean);
  const total = index ? Math.max(index.trials, p.passed) : p.published;
  const left = total - p.passed;
  return band(
    "mint",
    { id: "production", class: "published-band" },
    h("h2", null, p.published ? `${formatInt(p.passed)} of ${formatInt(p.published)} published summaries match today's record` : "No AI summary published yet"),
    h(
      "p",
      { class: "lead" },
      "A summary is published only when the four facts stated with it match the trial's record, and every one is checked again each day. ",
      off.length ? `${off.join(", and ")}. ${p.stale + failed === 1 ? "It is" : "They are"} hidden until rewritten.` : "",
    ),
    summarySquares({
      total,
      odd: left,
      oddWords: index ? "still to write or rewrite" : "did not pass, so hidden",
      label: `${formatInt(total)} squares, one per ${index ? "tracked trial" : "published summary"}. ${formatInt(p.passed)} are filled: their summary matches the record.`,
    }),
    index
      ? h(
          "p",
          { class: "fine" },
          "1 square is 1 tracked trial. ",
          index.status === "not_run"
            ? `The last run did not call a model. ${plainNote(index.stopped_because)}`
            : `The last run wrote ${plural(index.written, "summary", "summaries")} with ${modelWords(index.model, index.provider)}. ${plainNote(index.stopped_because)}`,
          p.rejected ? ` ${plural(p.rejected, "summary was", "summaries were")} rejected before publishing.` : "",
        )
      : null,
    p.failures.length
      ? details(
          `${plural(p.failures.length, "summary", "summaries")} that did not pass`,
          true,
          h(
            "ul",
            { class: "plain-items" },
            p.failures.map((failure) =>
              h("li", null, link(`/t/${failure.nct_id}`, null, failure.nct_id), `: ${failure.problems.join("; ")}`, failure.summary ? h("p", { class: "quiet" }, failure.summary) : null),
            ),
          ),
        )
      : null,
  );
}

// --- every run -------------------------------------------------------------------------------

/** History keeps a pass rate per kind, which says how many cases had an answer to grade. */
function testRun(run: EvalHistory["runs"][number]): TestRun {
  const out: TestRun = { date: run.date, passed: 0, failed: 0, waiting: 0 };
  for (const kind of run.by_type) {
    const graded = kind.pass_rate ? Math.round(kind.passed / kind.pass_rate) : kind.pass_rate === 0 ? kind.cases : 0;
    out.passed += kind.passed;
    out.failed += graded - kind.passed;
    out.waiting += kind.cases - graded;
  }
  return out;
}

function runTable(history: EvalHistory): HTMLElement {
  const share = (run: EvalHistory["runs"][number], type: Kind) => {
    const row = run.by_type.find((r) => r.type === type);
    return !row || row.pass_rate === null ? "not run" : `${formatInt(row.passed)} of ${formatInt(row.cases)}`;
  };
  return h(
    "div",
    { class: "scroll-x", tabindex: "0", role: "region", "aria-label": "The last 30 runs" },
    h(
      "table",
      { class: "run-table num" },
      h("thead", null, h("tr", null, ["Date", "Declined", "Summaries", "Checklists", "Model", "Judge", "Prompt"].map((label) => h("th", { scope: "col" }, label)))),
      h(
        "tbody",
        null,
        [...history.runs]
          .reverse()
          .slice(0, 30)
          .map((run) =>
            h(
              "tr",
              null,
              h("th", { scope: "row" }, formatDate(run.date)),
              h("td", null, share(run, "refusal")),
              h("td", null, share(run, "summary")),
              h("td", null, share(run, "eligibility")),
              h("td", null, run.model ?? "none"),
              h("td", null, run.judge_status === "scored" ? run.judge_model : "not run"),
              h("td", null, run.prompt_versions?.["summary"] ?? "not recorded"),
            ),
          ),
      ),
    ),
  );
}

function historyBand(history: EvalHistory): HTMLElement {
  const runs = history.runs.map(testRun);
  const cases = Math.max(...runs.map((run) => run.passed + run.failed + run.waiting));
  const failed = runs.reduce((n, run) => n + run.failed, 0);
  return band(
    "field",
    { id: "history", class: "runs-band" },
    h(
      "div",
      { class: "runs-text" },
      h("h2", null, `${plural(runs.length, "run")}, ${failed ? plural(failed, "failed case") : "no failed case"}`),
      h("p", { class: "lead" }, `The checks run with every daily refresh, and have since ${longDay(runs[0]?.date ?? "", "")}. The AI is asked again only when a case, the prompt or the model changes. Until then its saved answer is checked again.`),
      h(
        "ul",
        { class: "runs-key" },
        h("li", null, h("span", { class: "run-square", "aria-hidden": "true" }), "Passed"),
        h("li", null, h("span", { class: "run-square run-failed", "aria-hidden": "true" }), "Failed"),
        runs.some((run) => run.waiting) ? h("li", null, h("span", { class: "run-square run-waiting", "aria-hidden": "true" }), "No model set up yet") : null,
      ),
    ),
    h("div", { class: "runs-figure" }, h("p", { class: "quiet" }, "Cases, one square each, by run"), runPlot(runs, cases)),
    details("Show the runs as a table", false, runTable(history)),
  );
}

// --- the judge ---------------------------------------------------------------------------------

function judgeBand(report: EvalReport): HTMLElement {
  const { run } = report;
  const scored = report.cases.flatMap(({ judge }) => (judge?.status === "scored" && judge.faithfulness && judge.clarity ? [{ faithful: judge.faithfulness, clear: judge.clarity }] : []));
  if (run.judge_status !== "scored" || !scored.length) {
    return band(
      "paper",
      { id: "judge" },
      h("h2", null, "AI judge: not run"),
      h("p", { class: "lead text-lead" }, "The judge scores answers only when an AI provider is available to the daily refresh. No score is estimated or filled in while it has not run."),
      run.judge_note ? h("p", { class: "quiet" }, plainNote(run.judge_note)) : null,
    );
  }
  // Which cases the judge really scored, so a partial run is never read as complete.
  const gaps = report.by_type
    .filter((r) => r.judge.status !== "not_applicable" && r.judge.scored < r.cases - r.no_output)
    .map((r) => `${KINDS.find((k) => k.type === r.type)?.title ?? r.label}: ${r.judge.scored ? `${r.judge.scored} of ${r.cases - r.no_output} scored, the rest on a later run.` : "not run this time, so no score is shown."}`);
  return band(
    "paper",
    { id: "judge", class: "judge-band" },
    h(
      "div",
      null,
      h("h2", null, "What the AI judge thinks"),
      h(
        "p",
        { class: "lead" },
        `A second model, ${run.judge_model ?? "not named"}, reads each answer beside the record and scores it from 1 to 5. A 5 means the judge found nothing wrong. It does not prove that nothing is, so the judge never decides what is published: the exact checks do.`,
      ),
      gaps.map((gap) => h("p", { class: "quiet" }, gap)),
    ),
    h(
      "div",
      { class: "judge-plots" },
      scorePlot([h("strong", null, "Faithful"), " to the record"], scored.map((s) => s.faithful)),
      scorePlot([h("strong", null, "Clear"), " to read"], scored.map((s) => s.clear)),
      h("p", { class: "fine" }, `1 dot is 1 answer, over the score it got. 1 is worst and 5 is best. ${plural(scored.length, "answer")} scored; the checklists have no judge.`),
    ),
  );
}

// --- the page --------------------------------------------------------------------------------------

export async function evalsPage(): Promise<Page> {
  const [report, history, index] = await Promise.all([loadEvalReport(), loadEvalHistory(), loadSummaryIndex()]);
  if (!report) {
    return {
      title: "AI checks",
      tone: "field",
      node: h("div", null, band("field", { class: "opening-plain" }, h("h1", null, "How the AI is checked"), emptyState("No run yet", "Results appear here after the next daily refresh."))),
    };
  }
  const { run } = report;
  const { board, open } = explorer(report.cases);
  const node = h(
    "div",
    { class: "evals-page" },
    band(
      "field",
      { id: "checks", class: "opening-plain" },
      h("h1", null, `${formatInt(run.passed)} of ${formatInt(run.golden_cases)} test cases pass`),
      h(
        "p",
        { class: "lead" },
        "Each case is a real registry record with a hand-written right answer (a ",
        term("golden-set", "golden set"),
        "). Open one to read what went in, what came out and what was expected.",
        run.no_output ? ` ${plural(run.no_output, "case is", "cases are")} waiting for a model.` : "",
      ),
      board,
    ),
    band("paper", { class: "case-band", label: "The open case" }, open),
    published(report, index),
    history?.runs.length ? historyBand(history) : null,
    judgeBand(report),
    band(
      "mint",
      { class: "method" },
      h("h2", null, "How it works"),
      h(
        "div",
        { class: "about-columns" },
        h("p", null, h("strong", null, "Where AI is used."), " Only in the plain-language summaries, and in the test questions on this page. The eligibility checklists, the search and every change on this site come from fixed rules."),
        h("p", null, h("strong", null, "Before publishing."), " If one of the four facts differs from the record, or the text gives another phase or head count or calls a researcher's institution the sponsor, the summary is rejected and never shown."),
        h("p", null, h("strong", null, "When it runs."), ` During the daily refresh, never when someone opens a page. The last run was on ${formatDate(run.date)}.`),
        h("p", null, h("strong", null, "Models."), run.model ? ` ${modelWords(run.model, run.provider)} writes, ${run.judge_model ?? "no model"} judges. The summary prompt is version ${run.prompt_versions["summary"] ?? "not recorded"}.` : " None was set up for the last run, so it wrote and judged nothing."),
        h("p", null, h("strong", null, "What it does not show."), ` ${plural(run.golden_cases, "case")} is a small set. It catches wrong facts and made-up answers, not every awkward sentence.`),
      ),
    ),
  );
  return { title: "AI checks", node, tone: "field" };
}
