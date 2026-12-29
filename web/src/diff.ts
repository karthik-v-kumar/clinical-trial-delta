// Word-by-word comparison, for showing how an endpoint's wording changed.

export interface Piece {
  text: string;
  kind: "same" | "cut" | "added";
}

const tokens = (text: string): string[] => text.match(/\S+/g) ?? [];

/** Words that differ only in capitals, closing punctuation or how "at least" is typed read as the same. */
const loose = (word: string): string => word.toLowerCase().replace("≥", ">=").replace("≤", "<=").replace(/[,.;:]+$/, "");

/** What was cut from `before` and added in `after`, in reading order. */
export function wordDiff(before: string, after: string): Piece[] {
  const [a, b] = [tokens(before), tokens(after)];
  const [x, y] = [a.map(loose), b.map(loose)];
  if (a.length * b.length > 250_000) {
    return [
      { text: before, kind: "cut" },
      { text: " ", kind: "same" },
      { text: after, kind: "added" },
    ];
  }
  // Longest common subsequence, from the end so the pieces read forward.
  const width = b.length + 1;
  const best = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      best[i * width + j] =
        x[i] === y[j]
          ? (best[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(best[(i + 1) * width + j] ?? 0, best[i * width + j + 1] ?? 0);
    }
  }
  const pieces: Piece[] = [];
  // Between two unchanged words, everything cut comes first and then everything added.
  let [same, cut, added]: string[][] = [[], [], []];
  const flush = () => {
    for (const [words, kind] of [[same, "same"], [cut, "cut"], [added, "added"]] as const) {
      if (!words?.length) continue;
      if (pieces.length) pieces.push({ text: " ", kind: "same" });
      pieces.push({ text: words.join(" "), kind });
    }
    [same, cut, added] = [[], [], []];
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && x[i] === y[j]) {
      if (cut?.length || added?.length) flush();
      same?.push(b[j] as string);
      i += 1;
      j += 1;
    } else if (j >= b.length || (i < a.length && (best[(i + 1) * width + j] ?? 0) >= (best[i * width + j + 1] ?? 0))) {
      cut?.push(a[i++] as string);
    } else {
      added?.push(b[j++] as string);
    }
  }
  flush();
  return pieces;
}

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);

function likeness(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  let shared = 0;
  for (const word of x) if (y.has(word)) shared += 1;
  return x.size + y.size ? (2 * shared) / (x.size + y.size) : 0;
}

export interface ListDiff {
  /** Lines that were reworded, cut or added; an unchanged line is only counted. */
  lines: Piece[][];
  /** How many of those lines are an old one with new wording, not one cut or added whole. */
  reworded: number;
  unchanged: number;
}

/** Compare two lists of sentences: pair each old line with its closest new one. */
export function listDiff(before: string[], after: string[]): ListDiff {
  const left = after.filter((line) => !before.includes(line));
  const lines: Piece[][] = [];
  let reworded = 0;
  for (const old of before.filter((line) => !after.includes(line))) {
    let match = -1;
    let score = 0.35;
    left.forEach((line, i) => {
      const s = likeness(old, line);
      if (s > score) [match, score] = [i, s];
    });
    const [now] = match >= 0 ? left.splice(match, 1) : [];
    if (now !== undefined) reworded += 1;
    lines.push(now === undefined ? [{ text: old, kind: "cut" }] : wordDiff(old, now));
  }
  for (const line of left) lines.push([{ text: line, kind: "added" }]);
  return { lines, reworded, unchanged: after.filter((line) => before.includes(line)).length };
}
