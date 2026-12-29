// A summary of a trial to print or save as PDF and take to a doctor: the key
// facts, the AI summary when it is current, the eligibility checklist, and
// questions to ask the study team. Everything comes from the same trial file as
// the trial page. print.css sets it on paper.

import { APP_NAME, type Page } from "../config";
import { loadSummary, loadTrial } from "../data";
import { h, link, type Child } from "../dom";
import { drawAges } from "../drawings";
import { ageRange, criteria, givesPlacebo, inYears } from "../eligibility";
import {
  allocationLabel,
  formatDate,
  formatDateValue,
  formatEnrollment,
  formatInt,
  interventionTypeLabel,
  maskingLabel,
  phaseBucket,
  phaseLabel,
  plural,
  registryText,
  sexLabel,
  statusLabel,
} from "../format";
import { openDot } from "../marks";
import type { Meta } from "../types";
import { band, headline, lettersOf } from "../ui";

/** General questions, in the spirit of ClinicalTrials.gov's own guidance for people considering a study. */
const QUESTIONS = [
  "What is this trial trying to find out, and why might it suit me?",
  "What would I have to do: how many visits, tests and how long in total?",
  "Could I be given a placebo instead of the treatment being tested?",
  "What are the possible risks and side effects, and who do I call if something goes wrong?",
  "Would I need to stop or change any of my current medicines?",
  "Will it cost me anything? Are travel and time paid for?",
  "Can I keep seeing my own doctor during the trial?",
  "What happens when the trial ends: can I keep the treatment, and will I hear the results?",
];

const fact = (label: string, ...value: Child[]) => h("div", null, h("dt", null, label), h("dd", null, ...value));

export async function printPage(meta: Meta, nctId: string): Promise<Page> {
  const [trial, summary] = await Promise.all([loadTrial(nctId), loadSummary(nctId)]);
  const current = summary && summary.content_hash === trial.content_hash ? summary : null;
  const recruiting = trial.sites.filter((s) => s.status === "RECRUITING").length;
  const countries = new Set(trial.sites.map((s) => s.country).filter(Boolean)).size;
  const { criteria: original, minimum_age, maximum_age, sex, healthy_volunteers: healthy } = trial.eligibility;
  const [from, to] = [inYears(minimum_age), inYears(maximum_age)];
  const checklist = trial.eligibility_checklist;
  const design = [
    trial.design.allocation ? allocationLabel(trial.design.allocation) : "",
    trial.design.masking ? maskingLabel(trial.design.masking) : "",
  ].filter((part) => part && part !== "—");

  const node = band(
    "mint",
    { class: "sheet-band" },
    h(
      "div",
      { class: "sheet-side" },
      h("p", null, "The facts, who can join, eight questions to ask, and room for notes."),
      h(
        "p",
        { class: "actions" },
        h("button", { type: "button", class: "button button-main", onclick: () => window.print() }, "Print or save as PDF"),
        link(`/t/${trial.nct_id}`, { class: "button" }, "Back to the trial"),
      ),
    ),
    h(
      "article",
      { class: "sheet" },
      h(
        "header",
        { class: "sheet-head" },
        h("p", { class: "sheet-for" }, "A clinical trial to discuss with your doctor"),
        h("h1", { style: lettersOf(trial.brief_title ?? trial.nct_id) }, headline(trial.brief_title ?? trial.nct_id)),
        h("p", null, h("strong", null, trial.nct_id), ` ${trial.registry_url}`),
      ),
      h(
        "dl",
        { class: "sheet-facts" },
        fact("Status", h("span", { class: "status" }, openDot(trial.overall_status), statusLabel(trial.overall_status))),
        fact("Phase", phaseLabel(phaseBucket(trial.phases))),
        fact("For", trial.conditions.join(", ") || "Not listed"),
        fact("What is tested", trial.interventions.length ? trial.interventions.map((iv) => `${iv.name ?? "Unnamed"} (${interventionTypeLabel(iv.type).toLowerCase()})`).join("; ") : "Not listed"),
        fact("Placebo", givesPlacebo(trial) ? "Yes, a placebo or sham is part of this trial" : "None listed"),
        design.length ? fact("Design", design.join(", ").replace(/, ([A-Z])(?=[a-z])/g, (_, letter: string) => `, ${letter.toLowerCase()}`)) : null,
        fact("People", formatEnrollment(trial.enrollment)),
        fact("Sites", trial.sites.length ? `${plural(trial.sites.length, "site")} in ${plural(countries, "country", "countries")}, ${formatInt(recruiting)} recruiting now` : "None listed"),
        fact("Start", trial.start_date ? formatDateValue(trial.start_date) : "Not listed"),
        fact("Main results expected", trial.primary_completion_date ? formatDateValue(trial.primary_completion_date) : "Not listed"),
        fact("Sponsor", trial.lead_sponsor?.name ?? "Not listed"),
      ),
      current
        ? h(
            "section",
            null,
            h("h2", null, "In plain language"),
            h("p", { class: "sheet-summary" }, current.summary),
            h("p", { class: "fine" }, `Written by AI. Summaries are generated from the official registry record; verify on ClinicalTrials.gov (${trial.registry_url}).`),
          )
        : null,
      h(
        "section",
        null,
        h("h2", null, "Who can join"),
        h(
          "div",
          { class: "sheet-ages" },
          h("p", null, h("strong", null, ageRange(minimum_age, maximum_age)), `. ${sexLabel(sex ?? "ALL")}`, healthy ? ", and healthy volunteers." : "."),
          from === null && to === null ? null : drawAges(from ?? 0, to),
        ),
        checklist?.parsed
          ? [
              checklist.notes.map((note) => h("p", null, note)),
              h(
                "div",
                { class: "sheet-criteria" },
                criteria(`You must meet ${checklist.inclusion.length === 1 ? "this" : `these ${formatInt(checklist.inclusion.length)}`}`, checklist.inclusion, "in", Infinity),
                criteria(checklist.exclusion.length === 1 ? "This rules you out" : `Any of these ${formatInt(checklist.exclusion.length)} rules you out`, checklist.exclusion, "out", Infinity),
              ),
            ]
          : original
            ? h("div", { class: "registry-pre" }, registryText(original))
            : h("p", null, "The registry record lists no eligibility criteria."),
        h("p", { class: "fine" }, checklist?.parsed ? "Sorted automatically from the registry's text. " : "", "Only the study team can decide whether someone qualifies."),
      ),
      h("section", { class: "sheet-questions" }, h("h2", null, "Questions to ask the study team"), h("ol", null, QUESTIONS.map((question) => h("li", null, question)))),
      h("section", { class: "sheet-notes" }, h("h2", null, "Notes"), h("div", { "aria-hidden": "true" }, Array.from({ length: 6 }, () => h("div", { class: "sheet-line" })))),
      h(
        "p",
        { class: "fine sheet-foot" },
        `Information only, not medical advice. The study team's contacts and the current record are at ${trial.registry_url}. From ${APP_NAME}, with ClinicalTrials.gov data as of ${formatDate(meta.snapshot_date)}. ${APP_NAME} is independent and not affiliated with ClinicalTrials.gov or the U.S. National Library of Medicine.`,
      ),
    ),
  );
  return { title: `${trial.nct_id} summary for your doctor`, node, tone: "mint" };
}
