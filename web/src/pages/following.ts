// Following: the trials a visitor follows in this browser, each with its changes
// on one line of time and what is new since they last looked. The list lives only
// in this browser (see follow.ts); the trial files are the ones every page reads.

import { changeRow } from "../changes";
import type { Page } from "../config";
import { loadTrial } from "../data";
import { clear, h, link, svg, type Child } from "../dom";
import { formatDate, longDay, plural, shortDay } from "../format";
import { canFollow, followedTrials, markSeen, onFollowChange, unfollow } from "../follow";
import { term } from "../glossary";
import { markPath } from "../marks";
import { compareMarks, markOf } from "../notation";
import type { HistoryEntry, Meta, Trial } from "../types";
import { areasIn, band, emptyState, phaseWords, statusWords } from "../ui";

const CHANGES_SHOWN = 5;

interface Row {
  nctId: string;
  title: string | null;
  seen: string;
  since: string;
  trial: Trial | null;
  fresh: HistoryEntry[];
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00Z`) / 86_400_000;

/**
 * One trial's changes on a line of time, from the first day of tracking to
 * today. The days since the visitor last looked are in the condition's color.
 */
function changeLane(trial: Trial, seen: string, since: string, today: string, colors: string[]): HTMLElement {
  const changes = trial.history.filter((entry) => entry.detected_date > since);
  const node = h("div", {
    class: "watch",
    role: "img",
    "aria-label": changes.length
      ? `${plural(changes.length, "change")} since tracking began on ${longDay(since, "")}: ${[...new Set(changes.map((c) => c.detected_date))].sort().map((date) => longDay(date)).join(", ")}`
      : `No change since tracking began on ${longDay(since, "")}`,
  });
  const byDay = new Map<string, HistoryEntry[]>();
  for (const entry of changes) byDay.set(entry.detected_date, [...(byDay.get(entry.detected_date) ?? []), entry]);
  const tallest = Math.max(1, ...[...byDay.values()].map((day) => day.length));
  let drawn = 0;
  new ResizeObserver(() => {
    const width = Math.floor(node.clientWidth);
    if (width < 120 || width === drawn) return;
    drawn = width;
    const size = 13;
    const step = size + 3;
    const base = Math.max(3, Math.min(tallest, 6)) * step + 12;
    const [from, to] = [dayNumber(since), Math.max(dayNumber(today), dayNumber(since) + 1)];
    const side = size / 2 + 5;
    const day = (width - side * 2) / (to - from);
    const x = (date: string) => side + (dayNumber(date) - from) * day;
    const looked = seen >= today ? width : seen <= since ? 0 : x(seen) + day / 2;
    const parts: Child[] = [svg("rect", { class: "watch-seen", width: looked, height: base })];
    colors.forEach((color, i) => {
      const height = base / colors.length;
      if (looked < width) parts.push(svg("rect", { x: looked, y: i * height, width: width - looked, height, fill: color }));
    });
    parts.push(svg("line", { x1: 0, x2: width, y1: base, y2: base }));
    for (const [date, entries] of byDay) {
      const marks = entries.map((entry) => ({ mark: markOf(entry), mask: 1 })).sort(compareMarks);
      const d = marks.slice(0, 6).map(({ mark }, i) => markPath(mark, x(date) - size / 2, base - 6 - size - i * step, size)).join("");
      parts.push(svg("path", { d, class: date > seen ? "watch-mark-new" : "watch-mark" }));
    }
    parts.push(svg("text", { x: 0, y: base + 18 }, shortDay(since)), svg("text", { x: width, y: base + 18, "text-anchor": "end" }, shortDay(today)));
    if (looked > 70 && width - looked > 160) parts.push(svg("text", { x: looked, y: base + 18 }, "Since you last looked"));
    clear(node);
    node.append(svg("svg", { width, height: base + 24, "aria-hidden": "true", focusable: "false" }, ...parts));
  }).observe(node);
  return node;
}

/** The list re-renders itself on every change to it (see onFollowChange below). */
function followedTrial(row: Row, meta: Meta): HTMLElement {
  const { trial, fresh } = row;
  const actions = h(
    "p",
    { class: "actions" },
    fresh.length ? h("button", { type: "button", class: "button", onclick: () => markSeen([row.nctId], meta.snapshot_date) }, "Mark as seen") : null,
    h("button", { type: "button", class: "text-button", onclick: () => unfollow(row.nctId) }, "Stop following", h("span", { class: "sr-only" }, ` ${row.title ?? row.nctId}`)),
  );
  if (!trial) {
    return h(
      "li",
      { class: "followed" },
      h("div", null, h("h2", null, row.title ?? row.nctId), h("p", { class: "quiet" }, `${row.nctId} could not be loaded. This site may no longer track it.`)),
      actions,
    );
  }
  const colors = areasIn(meta, trial.collections).map((area) => area.accent);
  const since = meta.tracking_since ?? meta.snapshot_date;
  return h(
    "li",
    { class: "followed" },
    h(
      "div",
      { class: "followed-text" },
      h("h2", null, link(`/t/${trial.nct_id}`, null, trial.brief_title ?? trial.nct_id)),
      h("p", { class: "found-line" }, statusWords(trial.overall_status), phaseWords(trial.phases)),
      h("p", { class: "quiet" }, `Followed since ${formatDate(row.since)}`),
      trial.in_watchlist ? null : h("p", null, `This trial left this site's three conditions on ${formatDate(trial.left_watchlist_date)}, so later changes are not recorded here.`),
      actions,
    ),
    h(
      "div",
      { class: "followed-changes" },
      changeLane(trial, row.seen, since, meta.snapshot_date, colors),
      h("p", { class: "followed-news" }, fresh.length ? h("strong", null, `${plural(fresh.length, "change")} since you last looked on ${longDay(row.seen, meta.snapshot_date.slice(0, 4))}`) : `Nothing new since ${longDay(row.seen, meta.snapshot_date.slice(0, 4))}`),
      fresh.length ? h("ul", { class: "changes" }, fresh.slice(0, CHANGES_SHOWN).map((entry) => changeRow(entry, colors, { showDate: true }))) : null,
      fresh.length > CHANGES_SHOWN ? h("p", null, link(`/t/${trial.nct_id}#history`, null, `${plural(fresh.length - CHANGES_SHOWN, "more change")} on the trial's page`)) : null,
    ),
  );
}

export async function followingPage(meta: Meta): Promise<Page> {
  const list = h("div", { class: "followed-list" });
  const summary = h("p", { class: "lead", role: "status" });
  const all = h("div", { class: "actions" });

  let latest = 0;
  const render = async () => {
    const token = ++latest;
    const store = followedTrials();
    const ids = Object.keys(store);
    clear(list);
    clear(summary);
    clear(all);
    if (!canFollow()) {
      list.append(
        emptyState(
          "This browser is not keeping a list",
          "It blocks this site from saving anything, for example in a private window. The list is kept only on this device, so following needs that. The RSS feeds below work in any feed reader.",
        ),
      );
      return;
    }
    if (!ids.length) {
      list.append(
        emptyState("You are not following any trials yet", "Select “Follow” on a trial's page or on a search result. This page then shows each change to its registry record."),
        h("p", { class: "actions followed-start" }, link("/find", { class: "button button-main" }, "Find a trial")),
      );
      return;
    }
    list.append(h("p", { class: "loading", role: "status" }, `Loading ${plural(ids.length, "trial")}…`));
    const loaded = await Promise.allSettled(ids.map((id) => loadTrial(id)));
    if (token !== latest) return; // the list changed while loading; a newer render owns the page
    const rows: Row[] = ids.map((nctId, i) => {
      const entry = store[nctId] as (typeof store)[string];
      const result = loaded[i];
      const trial = result?.status === "fulfilled" ? result.value : null;
      const fresh = (trial?.history ?? []).filter((change) => change.detected_date > entry.seen);
      return { nctId, title: entry.title, seen: entry.seen, since: entry.since, trial, fresh };
    });
    rows.sort(
      (a, b) =>
        Number(b.fresh.length > 0) - Number(a.fresh.length > 0) ||
        (a.trial?.brief_title ?? a.title ?? a.nctId).localeCompare(b.trial?.brief_title ?? b.title ?? b.nctId),
    );
    const withNews = rows.filter((row) => row.fresh.length);
    clear(list);
    summary.append(
      `${plural(rows.length, "trial")}. `,
      withNews.length ? `${plural(withNews.length, "has", "have")} changed since you last looked.` : "Nothing has changed since you last looked.",
    );
    if (withNews.length > 1) {
      all.append(h("button", { type: "button", class: "button", onclick: () => markSeen(withNews.map((row) => row.nctId), meta.snapshot_date) }, "Mark all as seen"));
    }
    list.append(h("ul", null, rows.map((row) => followedTrial(row, meta))));
  };

  // Re-render on any change to the list: a button here, or another tab.
  const stop = onFollowChange(() => {
    if (list.isConnected) void render();
    else stop();
  });
  void render();

  const node = h(
    "div",
    { class: "following-page" },
    band(
      "field",
      { class: "opening-plain" },
      h("h1", { class: "tool-title" }, "Trials you follow"),
      summary,
      h("p", { class: "following-note" }, "The list is saved in this browser only. Nothing about it is sent anywhere, and clearing this site's data empties it."),
      all,
    ),
    band("paper", { label: "Your trials" }, list),
    band(
      "mint",
      { id: "feeds" },
      h("h2", null, "Changes in a feed reader"),
      h("p", { class: "lead text-lead" }, "These RSS feeds hold the latest 50 changes, to ", term("status", "status"), ", ", term("enrollment", "enrollment"), ", dates, ", term("site", "sites"), " and results. They update with each daily refresh."),
      h(
        "p",
        { class: "actions" },
        h("a", { class: "button", href: "/data/feeds/all.xml", type: "application/rss+xml" }, "All changes"),
        meta.collections.map((c) => h("a", { class: "button", href: `/data/feeds/${c.id}.xml`, type: "application/rss+xml" }, h("span", { class: "swatch", style: `background:${c.accent}`, "aria-hidden": "true" }), c.name)),
      ),
    ),
  );
  return { title: "Trials you follow", node, tone: "field" };
}
