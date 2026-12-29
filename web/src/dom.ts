// Tiny DOM helpers. Text always goes in through text nodes, never innerHTML,
// because registry text is untrusted input.

export type Child = Node | string | number | null | undefined | false | Child[];
type AttrValue = string | number | boolean | null | undefined | ((event: Event) => void);
export type Attrs = Record<string, AttrValue>;

const SVG_NS = "http://www.w3.org/2000/svg";

function applyAttrs(el: Element, attrs: Attrs | null | undefined): void {
  if (!attrs) return;
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === "function") {
      el.addEventListener(key.replace(/^on/, ""), value as EventListener);
    } else if (value === true) {
      el.setAttribute(key, "");
    } else {
      el.setAttribute(key === "className" ? "class" : key, String(value));
    }
  }
}

/** "GLP-1", "DPP-4", "COVID-19": a browser would break these after the hyphen. */
const CODE = /\b([A-Za-z]\w{1,5}-\d{1,2})\b/;
/** Elements that hold bare text only. */
const PLAIN = new Set(["option", "title", "textarea"]);

/**
 * Text, with each code held on one line. The wrappers have names of their own, so
 * no style meant for a span reaches them, and the text stays one child of its
 * parent, so a button or tag that lays out its children still sees one label.
 */
function appendText(el: Element | DocumentFragment, text: string, plain: boolean): void {
  const parts = plain || !text.includes("-") ? [text] : text.split(CODE);
  if (parts.length === 1) {
    el.appendChild(document.createTextNode(text));
    return;
  }
  const run = el.appendChild(document.createElement("text-run"));
  parts.forEach((part, i) => {
    if (i % 2) run.appendChild(document.createElement("keep-whole")).append(part);
    else run.append(part);
  });
}

function append(el: Element | DocumentFragment, children: Child[], plain = false): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child, plain);
    else if (child instanceof Node) el.appendChild(child);
    else appendText(el, String(child), plain);
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Attrs | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  applyAttrs(el, attrs);
  append(el, children, PLAIN.has(tag));
  return el;
}

export function svg(tag: string, attrs?: Attrs | null, ...children: Child[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  applyAttrs(el, attrs);
  append(el, children, true);
  return el;
}

export function fragment(...children: Child[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  append(frag, children);
  return frag;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Internal link. The router picks up clicks on same-origin anchors. */
export function link(href: string, attrs: Attrs | null, ...children: Child[]): HTMLAnchorElement {
  return h("a", { href, ...attrs }, ...children);
}

/**
 * External link that opens in a new tab and says so. Its arrow is drawn: neither
 * font has that character, and an iPhone may show an emoji in its place. The word
 * joiner before it keeps the arrow on the last word's line.
 */
export function external(href: string, attrs: Attrs | null, ...children: Child[]): HTMLAnchorElement {
  return h(
    "a",
    { href, target: "_blank", rel: "noopener noreferrer", ...attrs },
    ...children,
    h("span", { class: "ext", "aria-hidden": "true" }, "\u2060", svg("svg", { viewBox: "0 0 10 10", focusable: "false" }, svg("path", { d: "M1.2 8.8 8.6 1.4M3 1.4h5.6V7" }))),
    h("span", { class: "sr-only" }, " (opens in a new tab)"),
  );
}
