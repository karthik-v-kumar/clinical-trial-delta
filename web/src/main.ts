// App shell, "data as of" line and router.

import "@fontsource-variable/archivo/standard.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/components.css";
import "./styles/pages.css";
import "./styles/print.css";

import { APP_NAME, REGISTRY_URL, REPO_URL, type Page } from "./config";
import { clearCache, loadDrug, loadDrugIndex, loadEvalReport, loadExpanding, loadFinder, loadHome, loadMetaFresh, loadTrial, NotFoundError } from "./data";
import { clear, external, h, link, svg } from "./dom";
import { daysBetween, formatDate, longDay, todayInLosAngeles } from "./format";
import { followCount, onFollowChange } from "./follow";
import { closeGlossaryPopup, initGlossaryPopups } from "./glossary";
import { kindGlyphs, markPath } from "./marks";
import { KINDS } from "./notation";
import { cliniciansPage } from "./pages/clinicians";
import { collectionPage } from "./pages/collection";
import { drugPage, drugsPage } from "./pages/drugs";
import { evalsPage } from "./pages/evals";
import { findPage } from "./pages/find";
import { followingPage } from "./pages/following";
import { glossaryPage } from "./pages/glossary";
import { homePage } from "./pages/home";
import { printPage } from "./pages/print";
import { trialPage } from "./pages/trial";
import type { Meta } from "./types";
import { areaTag, errorBox, loading } from "./ui";

type Handler = (meta: Meta, params: string[]) => Promise<Page> | Page;

/** What each address shows, and the file it cannot start without, which the first visit asks for straight away. */
const routes: [pattern: RegExp, handler: Handler, first?: (id: string) => Promise<unknown>][] = [
  [/^\/$/, (meta) => homePage(meta), loadHome],
  [/^\/c\/([a-z0-9-]+)\/?$/, (meta, [id]) => collectionPage(meta, id ?? ""), loadHome],
  [/^\/t\/(NCT\d{8})\/?$/i, (meta, [nct]) => trialPage(meta, (nct ?? "").toUpperCase()), (nct) => loadTrial(nct.toUpperCase())],
  [/^\/t\/(NCT\d{8})\/print\/?$/i, (meta, [nct]) => printPage(meta, (nct ?? "").toUpperCase()), (nct) => loadTrial(nct.toUpperCase())],
  [/^\/drugs\/?$/, (meta) => drugsPage(meta), loadDrugIndex],
  [/^\/d\/([a-z0-9-]+)\/?$/, (meta, [id]) => drugPage(meta, id ?? ""), loadDrug],
  [/^\/following\/?$/, (meta) => followingPage(meta)],
  [/^\/clinicians\/?$/, (meta) => cliniciansPage(meta), loadExpanding],
  [/^\/find\/?$/, (meta) => findPage(meta), loadFinder],
  [/^\/glossary\/?$/, () => glossaryPage()],
  [/^\/evals\/?$/, () => evalsPage(), loadEvalReport],
];

// --- shell -------------------------------------------------------------------

const main = h("main", { id: "main", tabindex: "-1" });
const announcer = h("div", { class: "sr-only", "aria-live": "polite" });
const alertBar = h("div", { class: "alert-bar", role: "status", hidden: true });
const freshness = h("p", { class: "fine" }, "Checking how fresh the data is…");

const NAV: [href: string, label: string, pattern: RegExp][] = [
  ["/find", "Find a trial", /^\/find/],
  ["/drugs", "Drugs", /^\/(drugs|d\/)/],
  ["/clinicians", "For clinicians", /^\/clinicians/],
  ["/evals", "AI checks", /^\/evals/],
  ["/glossary", "Glossary", /^\/glossary/],
];

/** "Following 3", once the visitor follows anything (kept in this browser). */
const followLinks = [link("/following", null), link("/following", null)];
function renderFollowLinks(): void {
  const count = followCount();
  for (const a of followLinks) {
    a.hidden = count === 0;
    a.textContent = `Following ${count}`;
  }
}
onFollowChange(renderFollowLinks);

const navLinks = NAV.map(([href, label]) => link(href, null, label));
const menuLinks = NAV.map(([href, label]) => link(href, null, label));

/** The delta: a triangle, which is also the mark for "more". */
const logo = () => svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", focusable: "false" }, svg("path", { d: markPath("^", 0, 0, 24), fill: "currentColor" }));
const brand = () => link("/", { class: "brand", "aria-label": `${APP_NAME}, home` }, logo(), APP_NAME);

const menuAreas = h("div", { class: "menu-links" });
const menu = h(
  "dialog",
  { class: "menu tone-field", id: "menu", "aria-label": "Menu" },
  h(
    "div",
    { class: "wrap" },
    h("div", { class: "header-row" }, brand(), h("button", { type: "button", class: "button", onclick: () => menu.close() }, "Close")),
    h("nav", { "aria-label": "Site menu" }, h("div", { class: "menu-links" }, menuLinks, followLinks[1]), menuAreas),
  ),
);
const menuButton = h(
  "button",
  { type: "button", class: "button menu-button", "aria-haspopup": "dialog", "aria-controls": "menu", onclick: () => menu.showModal() },
  "Menu",
);
const header = h(
  "header",
  { class: "site-header tone-field" },
  h("div", { class: "wrap header-row" }, brand(), h("nav", { "aria-label": "Site", class: "nav" }, navLinks, followLinks[0]), menuButton),
);

function footer(): HTMLElement {
  return h(
    "footer",
    { class: "site-footer tone-field" },
    h(
      "div",
      { class: "wrap" },
      h(
        "section",
        { class: "footer-key", "aria-labelledby": "key-title" },
        h("h2", { id: "key-title" }, "How to read the marks"),
        h(
          "ul",
          { class: "key-list" },
          KINDS.map((k) => h("li", null, h("span", { class: "key-marks" }, kindGlyphs(k.kind, 20)), h("div", null, h("strong", null, k.name), h("span", { class: "quiet" }, k.meaning)))),
        ),
      ),
      h(
        "div",
        { class: "footer-end" },
        h(
          "div",
          { class: "footer-links" },
          external(REPO_URL, null, "Source code and data"),
          external(REGISTRY_URL, null, "ClinicalTrials.gov"),
          h("a", { href: "/data/feeds/all.xml", type: "application/rss+xml" }, "RSS feed"),
          link("/following", null, "Trials you follow"),
          link("/glossary", null, "Glossary"),
        ),
        freshness,
        h(
          "p",
          { class: "fine" },
          `${APP_NAME} gives information and links only. It is not medical advice; talk to a doctor before making any health decision. It is an independent project, not affiliated with ClinicalTrials.gov or the U.S. National Library of Medicine.`,
        ),
      ),
    ),
  );
}

function shell(): DocumentFragment {
  const all = document.createDocumentFragment();
  all.append(h("a", { class: "skip", href: "#main" }, "Skip to content"), alertBar, header, main, footer(), menu, announcer);
  return all;
}

/** Mark the section the reader is in. */
function updateNav(path: string): void {
  NAV.forEach(([, , pattern], i) => {
    for (const a of [navLinks[i], menuLinks[i]]) {
      if (pattern.test(path)) a?.setAttribute("aria-current", "page");
      else a?.removeAttribute("aria-current");
    }
  });
}

/** The header, and the browser's own bar around it, take the page's first color. */
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
function setTone(page: Page): void {
  header.className = `site-header tone-${page.tone}`;
  if (page.accent) header.style.setProperty("--area", page.accent);
  else header.style.removeProperty("--area");
  if (themeColor) themeColor.content = getComputedStyle(header).backgroundColor;
}
let shownPage: Page | null = null;
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => shownPage && setTone(shownPage));

// --- "data as of" ----------------------------------------------------------------

let meta: Meta | null = null;
let lastCheck = 0;

function renderFreshness(current: Meta | null, failed = false): void {
  clear(freshness);
  clear(alertBar);
  if (!current) {
    freshness.append(failed ? "Could not check how fresh the data is." : "Checking how fresh the data is…");
    if (failed) alertBar.append(h("div", { class: "wrap" }, "Could not check how fresh the data is. Try reloading the page."));
    alertBar.hidden = !failed;
    return;
  }
  const age = daysBetween(current.snapshot_date, todayInLosAngeles());
  const since = current.tracking_since ?? current.snapshot_date;
  freshness.append(
    "Data as of ",
    h("time", { datetime: current.snapshot_date }, formatDate(current.snapshot_date)),
    `. The registry has been copied and compared every day since ${longDay(since, "")}.`,
  );
  const problems = [
    age >= 2 ? `This data is ${age} days old, from ${longDay(current.snapshot_date)}. The daily refresh may have missed a run.` : "",
    current.run?.partial ? "Some searches could not be refreshed in the last run, so part of this data is a day older." : "",
  ].filter(Boolean);
  alertBar.hidden = problems.length === 0;
  if (problems.length) alertBar.append(h("div", { class: "wrap" }, problems.join(" ")));
  clear(menuAreas);
  menuAreas.append(...current.collections.map((c) => areaTag(c, true)));
}

/** Ask the server for meta.json; re-render the page if the data changed underneath us. */
async function refreshMeta(rerender: boolean): Promise<void> {
  lastCheck = Date.now();
  try {
    const fresh = await loadMetaFresh();
    const changed = meta !== null && (meta.snapshot_date !== fresh.snapshot_date || meta.generated_at !== fresh.generated_at);
    meta = fresh;
    renderFreshness(meta);
    if (changed && rerender) {
      clearCache();
      void render(false);
    }
  } catch {
    renderFreshness(meta, true);
  }
}

// --- router --------------------------------------------------------------------

let renderToken = 0;
function showLoading(): void {
  clear(main);
  main.append(loading());
  setTone({ title: "", tone: "field", node: main });
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

async function render(moveFocus: boolean, restoreScroll: number | null = null): Promise<void> {
  const token = ++renderToken;
  closeGlossaryPopup();
  if (menu.open) menu.close();
  const path = location.pathname;
  updateNav(path);
  // The page being left stays up while the next one loads, unless it takes a while.
  const slow = setTimeout(() => token === renderToken && shownPage && showLoading(), 400);
  let page: Page;
  try {
    // Without it no page can say how old its data is, so a missing file is a fault, not a wrong address.
    if (!meta) meta = await loadMetaFresh().catch((): never => {
        throw new Error("The data could not be reached.");
      });
    const match = routes.map(([pattern, handler]) => [pattern.exec(path), handler] as const).find(([m]) => m);
    if (!match || !match[0]) throw new NotFoundError(path);
    page = await match[1](meta, match[0].slice(1));
  } catch (error) {
    page =
      error instanceof NotFoundError
        ? {
            title: "Page not found",
            tone: "paper",
            node: errorBox("There is nothing at this address", "The trial may not be in any condition this site tracks. You can look it up on ClinicalTrials.gov."),
          }
        : {
            title: "Something went wrong",
            tone: "paper",
            node: errorBox("This page could not load", `${error instanceof Error ? error.message : "Something unexpected happened."} Check your connection and try again.`),
          };
  }
  clearTimeout(slow);
  if (token !== renderToken) return; // a newer navigation won
  const swap = () => {
    clear(main);
    main.append(page.node);
    shownPage = page;
    setTone(page);
    document.title = page.title === APP_NAME ? APP_NAME : `${page.title} · ${APP_NAME}`;
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    else window.scrollTo(0, restoreScroll ?? 0);
  };
  if (moveFocus && "startViewTransition" in document && !reducedMotion.matches) {
    await document.startViewTransition(swap).updateCallbackDone;
  } else swap();
  announcer.textContent = page.title;
  if (moveFocus) main.focus({ preventScroll: true });
}

function saveScroll(): void {
  history.replaceState({ ...(history.state ?? {}), scroll: window.scrollY }, "");
}

export function navigate(url: string): void {
  saveScroll();
  history.pushState({}, "", url);
  void render(true);
}

function onLinkClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
  if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
  const url = new URL(anchor.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith("/data/")) return;
  if (url.pathname === location.pathname && url.hash) return; // in-page anchor: let the browser scroll
  event.preventDefault();
  navigate(url.pathname + url.search + url.hash);
}

function boot(): void {
  const root = document.getElementById("app");
  if (!root) return;
  clear(root);
  root.append(shell());
  showLoading();
  renderFollowLinks();
  history.scrollRestoration = "manual";
  initGlossaryPopups();
  document.addEventListener("click", onLinkClick);
  // Dots on a canvas are not links, so the drawings ask for a page this way.
  document.addEventListener("ctd:open", (event) => navigate((event as CustomEvent<string>).detail));
  window.addEventListener("popstate", (event) => {
    const state = event.state as { scroll?: number } | null;
    void render(true, state?.scroll ?? 0);
  });
  // Refresh-on-open: check the data's date when the page loads and whenever the
  // tab comes back into view after a while.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - lastCheck > 5 * 60_000) void refreshMeta(true);
  });
  for (const [pattern, , first] of routes) {
    const match = pattern.exec(location.pathname);
    if (match) void first?.(match[1] ?? "").catch(() => undefined); // the page asks again, and says what went wrong
  }
  void refreshMeta(false).then(() => render(false));
}

boot();
