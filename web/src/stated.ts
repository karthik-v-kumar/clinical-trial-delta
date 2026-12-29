// Where a summary's text mentions the facts stated along with it. No imports, so
// scripts/stated.test.mjs can run it as it is.

const escaped = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");
const PEOPLE = "(?:people|persons?|participants?|adults?|patients?|volunteers?|subjects?|individuals?|children|men|women|adolescents?|students?|veterans?|infants?)";

/** A name or a status as a whole, and a head count only where it counts people: not the 12 of "12 weeks". */
function wayToSay(fact: string | number): RegExp {
  if (typeof fact === "string") return new RegExp(`(?<!\\w)${escaped(fact)}(?!\\w)`, "i");
  const alone = `(?<![\\w.,-])(?:${fact.toLocaleString("en-US")}|${fact})(?![\\w%-]|[.,]\\d)`;
  return new RegExp(`${alone}(?=(?:\\s+[\\w-]+){0,3}\\s+${PEOPLE}\\b)|(?<=\\benroll(?:ed|s|ing|ment of)?\\s)${alone}`, "i");
}

/** The stretches of the text that state one of the facts, in order, none overlapping. */
export function statedAt(text: string, facts: (string | number | null)[]): [start: number, end: number][] {
  const spans: [number, number][] = [];
  for (const fact of facts) {
    const found = fact === null || fact === "" ? null : wayToSay(fact).exec(text);
    if (!found) continue;
    const [start, end] = [found.index, found.index + found[0].length];
    if (!spans.some(([a, b]) => start < b && end > a)) spans.push([start, end]);
  }
  return spans.sort((a, b) => a[0] - b[0]);
}
