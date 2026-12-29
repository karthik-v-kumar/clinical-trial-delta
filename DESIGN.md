# Design system: one mark, one real thing

Read this before changing anything a visitor sees. The tokens live in
`web/src/styles/tokens.css`; this file says why they are what they are.

## The idea

ClinicalTrials.gov is one of the largest public records of medicine, and almost
nobody sees it move. So the site draws the movement: **every mark on a page is
one real thing.** One mark is one change, one dot is one trial, one figure is a
stated number of people. When there are more things there are more marks, never a
bigger mark. (This is the Isotype rule, from Otto and Marie Neurath's picture
statistics of the 1920s.)

The data is the only picture on the site. No stock photos, no illustrations, no
decoration that does not stand for something in the registry.

## The five-line brief

1. **Type.** Archivo, widened to about 112% and set heavy, for headlines.
   Atkinson Hyperlegible Next for everything you read.
2. **Color.** One surgical green ground. Three bright colors that each mean one
   condition and nothing else.
3. **Avoid** the old look of this site (serif journal, hairlines, boxed stats)
   and the look every generated site has (card grids, small caps labels over
   headings, gradient text, soft shadows). **Aspire to** flat, full-width color
   and heavy type with the calm of an institution.
4. **Claim.** "Version history for the clinical trial registry."
5. **Asset.** The history itself: every change since November 9, 2026, drawn one
   by one, each of which leads to the trial it happened to.

### Where it comes from

- *Patrick Miller* (Refero Styles): flat color fields as sections, type straight
  on the color, no cards, shadows or gradients, a rounded corner only where you
  can press. Kept: all of that. Changed: his colors decorate; ours are data.
- *Wise* (Refero Styles): very heavy display type that still reads as an
  institution, pill buttons, a 4 px base, wide gaps between sections. Kept: the
  weight, the pills, the rhythm. Changed: no brand accent color, because color
  is taken.

## Color

| Token | Light | Dark | Means |
|---|---|---|---|
| `--area` | `#ff7f69` | same | GLP-1 & obesity |
| `--area` | `#8fc9ff` | same | Type 2 diabetes (the international diabetes symbol is a blue circle) |
| `--area` | `#ffd24a` | same | Cholesterol & lipids |
| `--many` | `#ffffff` | same | A trial in more than one condition, on the green |
| `--field` | `#0b4a3f` | `#08352d` | The ground the marks are drawn on |
| `--paper` / `--mint` | `#ffffff` / `#e9f2ee` | `#061915` / `#0a2620` | Reading grounds |
| `--ink` / `--ink-2` | `#08201b` / `#3f5a53` | `#e9f4ef` / `#a7c3ba` | Text, quieter text |

- **Color means a condition.** Never a status, a warning, a link or a mood. The
  hex values come from `accent` in `pipeline/watchlist.json` and are set on the
  element as `--area`, so a new condition needs no CSS.
  `pipeline/test_watchlist.py` checks that each accent is readable.
- **Ink on color, or color on green. Never color on white.** On a light ground a
  condition appears as a solid tile with an ink mark in it.
- **A trial in several conditions** has one hard-edged stripe of each color in its
  tile. Its own page takes the first color and adds a stripe, "Also in …", for
  each of the others.
- **Status is shown by shape and words**, not by hue: a filled dot is recruiting,
  a ring is not open yet, a pale dot is closed or finished.
- Buttons are ink or white. There is no accent color.
- **Dark mode is drawn for the dark**: a color field becomes a dark ground with
  its marks and headline in the color.

The green is the one operating rooms turned to after 1914, when the San
Francisco surgeon Harry Sherman wanted walls and drapes that cut glare and set
off red ([LITFL](https://litfl.com/colour-in-the-operating-room/)). It does the
same work here: it is quiet, and coral, blue and yellow stand out on it.

## Type

- **Archivo** (`wdth` 112, `wght` 800, tracking −0.03em, line height 0.95). Only
  headlines, big numbers and the names of things. Never below 18 px.
- **Atkinson Hyperlegible Next** for all reading text, 17 px on 1.55, controls
  and labels at 15 to 16 px, nothing under 13 px. The Braille Institute drew it
  for readers with low vision, and diabetic eye disease is the leading cause of
  new blindness in working-age adults. Its zero is slashed, which NCT numbers
  need.
- Two families, no monospace, no capitals with wide tracking, no small label
  above a heading.
- Reading measure 65 characters. Numbers in columns use tabular figures.
- Largest size is 112 px, on the home page's one claim. Everything else stops at
  80 px.
- **No word is ever split.** A drug's name or a trial's title is sized from its
  longest word (`lettersOf()` sets `--letters`, and the heading reads it in
  container units), because "Semaglutid-e" on a laptop is a mistake. A short
  hyphenated word stays whole too (`headline()`): "High-risk", never "High-" and
  "risk". Codes such as "GLP-1" and "DPP-4" stay whole everywhere, because browsers
  break them after the hyphen (`h()` in `web/src/dom.ts` does it).
- Dates and short facts never break across lines: `dotted()` breaks only after a
  dot.

## The notation

| Mark | Change | | Mark | Change |
|---|---|---|---|---|
| ● | New trial | | ▲ ▼ | Enrollment up, down |
| ◐ | Status | | ▶ ◀ | Date later, earlier |
| ■ | Results posted | | ＋ | Sites added |
| ◆ | Endpoint changed | | − | Sites removed |

Two bars (＝) mean a planned number or date became the actual one, unchanged, or
that a date was filled in for the first time.
The marks are drawn in `web/src/marks.ts` and never typed as characters. So is the
arrow on a link that leaves the site (`external()`): neither font has that
character, and an iPhone may show an emoji in its place. The same
mark appears in the history plot, in every list of changes, on a trial's own
timeline, and in the legend in the footer. Definitions: `web/src/notation.ts`.

## Drawn to scale

- **Solid has happened, hollow is planned.** It holds for people, dates and sites.
- One figure is a stated number of people, one arrow is one month, one ＋ or − is
  one site, and a status is a step along four stations: not open, recruiting,
  closed to new people, finished. The words beside a drawing always say the same.
- A trial's life is one bar on a real time axis. Its dates hang from poles, so two
  close dates never print over each other, and a date that moved keeps a line back
  to where it was.
- Who can join sits on one 0 to 100 age scale. Who gets what is a tree: everyone,
  branching into the groups.
- Drawings that sit side by side share one scale. The three fields on the home
  page use the same dot size, so a bigger field is more trials. Distances in a
  list of results share one ruler.
- The AI checks are squares: one per summary, one per test case per run. The
  judge's scores are dots on its 1 to 5 scale.

## Layout

- Sections are full-width fields. Content sits in one 1,340 px column with a
  16 to 56 px gutter, aligned left.
- 4 px base: 4, 8, 12, 16, 24, 36, 56, 80, 112. More space above a heading than
  below it. 80 to 112 px between sections on a desktop, 56 on a phone.
- **Round means you can use it.** Buttons, inputs and filters are pills. Nothing
  else has a rounded corner.
- No cards, no shadows, no gradients, no blur, no side stripes, no hairline
  tables of facts. Space and color do the grouping.
- One focal point per screen, one main button per page.
- Vary the device: a plot, then a list, then a map, then fields. Two sections in
  a row never have the same shape.

## Three registers

- **Home**: expressive. The largest type and the whole history.
- **Condition, drug, trial, AI checks**: one expressive field at the top, then
  composed reading.
- **Find, clinicians, following, print**: tools. Headline 28 to 40 px, standard
  controls, 12 to 16 px inside a group and 36 px between groups. On Find the map
  stays beside the list, and pointing at a trial lights up its sites. The printed
  sheet is black on white, and its dots keep their fill.

## Charts

- Every chart has a title that answers a question, a numbered axis or key, a
  source and a date range, and the same facts in words or a table nearby.
- No library. Marks are SVG, dot fields and maps are canvas.
- Days when the registry did not change are drawn narrow, so the marks can be
  large enough to read. The plot opens on a whole day. Once the days no longer
  fit it scrolls, with a bar for a mouse and a line of words that says so.
- The map has no coastline. The places that host trials draw the continents, it
  runs to the edges of the screen, and its words sit in the oceans.
- A table takes its layout from its own width, not the screen's.

## Motion

- One authored moment: the history draws itself in from left to right, once, in
  900 ms. Regrouping dots move to their new places in 600 ms.
- Everything else is under 250 ms, on `transform`, `opacity` or `clip-path`,
  with `cubic-bezier(0.23, 1, 0.32, 1)`.
- Nothing loops, nothing waits for scroll to become visible, nothing animates
  for the keyboard. With reduced motion, everything is simply there.

## Words

- Say what happened, then to what: "240 → 312 people", then the trial.
- Sentence case. No exclamation marks, no slogans, no "seamless".
- Trial terms go through `term()` so they can be tapped for a definition.
- Under every AI summary: "Summaries are generated from the official registry
  record; verify on ClinicalTrials.gov."
- A score that was not run says "not run". No placeholder numbers, ever.

## Speed

- The headline shows within 2.5 seconds on a slow phone. A page opens from small
  files; a large one (a condition's full list) fills in afterward, in room that
  was already kept for it, so nothing jumps.

## The floor

Text contrast 4.5:1, marks and controls 3:1, in both themes. Targets 44 px on a
touch screen, 8 px apart. Inputs 16 px or larger. Visible focus everywhere.
Every state drawn: loading, empty, error, one, many. The site works at 320 px.
