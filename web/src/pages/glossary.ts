// Glossary: every trial word the site uses, in plain language. A word that has a
// mark on this site has the mark beside it.

import type { Page } from "../config";
import { h, type Child } from "../dom";
import { plural } from "../format";
import { GLOSSARY, GLOSSARY_GROUPS } from "../glossary";
import { glyph, openDot } from "../marks";
import type { Mark } from "../notation";
import { band, field } from "../ui";

const MARKS: Record<string, Mark> = {
  "clinical-trial": "o",
  status: "c",
  enrollment: "^",
  site: "+",
  "primary-endpoint": "d",
  "primary-completion": ">",
  completion: ">",
  "results-posted": "s",
};

function markFor(key: string): Child {
  const mark = MARKS[key];
  if (mark) return glyph(mark, 18);
  const status = key.match(/^status-(\w+)$/)?.[1];
  return status ? openDot(status.toUpperCase()) : null;
}

export function glossaryPage(): Page {
  const picked = decodeURIComponent(location.hash.slice(1));
  const words = Object.entries(GLOSSARY).map(([key, entry]) => ({
    group: entry.group,
    text: `${entry.title} ${entry.text}`.toLowerCase(),
    node: h("div", { id: key, class: `word${key === picked ? " word-picked" : ""}` }, h("dt", null, markFor(key), entry.title), h("dd", null, entry.text)),
  }));
  const groups = GLOSSARY_GROUPS.map((group) => {
    const mine = words.filter((word) => word.group === group);
    return { mine, node: band("paper", { class: "word-group" }, h("h2", null, group), h("dl", null, mine.map((word) => word.node))) };
  });

  const search = h("input", { type: "search", class: "input", id: "word-search", placeholder: "placebo, phase, HbA1c", autocomplete: "off", spellcheck: "false" });
  const found = h("p", { class: "quiet", role: "status" });
  search.addEventListener("input", () => {
    const asked = search.value.trim().toLowerCase();
    let shown = 0;
    for (const { mine, node } of groups) {
      let any = false;
      for (const word of mine) {
        const match = word.text.includes(asked);
        word.node.hidden = !match;
        any ||= match;
        shown += Number(match);
      }
      node.hidden = !any;
    }
    found.textContent = asked ? (shown ? plural(shown, "word") : "No word here matches that") : "";
  });

  const node = h(
    "div",
    { class: "glossary-page" },
    band(
      "field",
      { class: "opening-plain" },
      h("h1", null, `${words.length} trial words, in plain language`),
      h("p", { class: "lead" }, "Anywhere on this site, press a word with a dotted line under it to read its meaning."),
      h("form", { class: "word-search", role: "search", onsubmit: (event: Event) => event.preventDefault() }, field("Find a word", search), found),
    ),
    groups.map((group) => group.node),
  );
  return { title: "Glossary", node, tone: "field" };
}
