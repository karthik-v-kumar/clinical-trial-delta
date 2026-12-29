// A box to type a city into, with matching cities offered underneath as you
// type. Works with a keyboard (arrow keys, Enter, Escape) and by tapping.

import { clear, h } from "./dom";
import { cityName, fold, matchCities, type City } from "./geo";

export interface CityBoxOptions {
  id: string;
  label: string;
  placeholder?: string;
  /** Cities to match; may arrive after the box is on the page. */
  cities: () => City[] | null;
  weight?: (city: City) => number;
  onChoose: (city: City) => void;
  /** The text no longer names the chosen place. */
  onClear?: () => void;
  /** Said when nothing matches. */
  none: string;
  describedBy?: string;
}

export interface CityBox {
  node: HTMLElement;
  input: HTMLInputElement;
  /** Show a place without searching for it. */
  show: (text: string) => void;
  /** Look again, once the cities have loaded. */
  refresh: () => void;
}

export function cityBox(options: CityBoxOptions): CityBox {
  const listId = `${options.id}-list`;
  const list = h("ul", { class: "suggestions", id: listId, role: "listbox", "aria-label": "Cities", hidden: true });
  const input = h("input", {
    type: "search",
    id: options.id,
    class: "input",
    placeholder: options.placeholder ?? "Type a city",
    autocomplete: "off",
    autocorrect: "off",
    spellcheck: "false",
    enterkeyhint: "search",
    role: "combobox",
    "aria-expanded": "false",
    "aria-controls": listId,
    "aria-autocomplete": "list",
    "aria-describedby": options.describedBy,
  });
  let matches: City[] = [];
  let at = -1;
  let settled = ""; // the text of the chosen place

  const close = () => {
    list.hidden = true;
    at = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const choose = (city: City) => {
    settled = cityName(city);
    input.value = settled;
    close();
    options.onChoose(city);
  };
  const point = (to: number) => {
    at = to;
    [...list.children].forEach((item, i) => item.setAttribute("aria-selected", String(i === at)));
    if (at >= 0) {
      input.setAttribute("aria-activedescendant", `${listId}-${at}`);
      list.children[at]?.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };
  const refresh = () => {
    const typed = input.value;
    clear(list);
    matches = [];
    if (fold(typed).length < 2 || (settled && fold(typed) === fold(settled))) return close();
    const cities = options.cities();
    if (!cities) {
      list.append(h("li", { class: "suggestion-note" }, "Loading cities…"));
    } else {
      matches = matchCities(cities, typed, 7, options.weight);
      if (!matches.length) list.append(h("li", { class: "suggestion-note" }, options.none));
      matches.forEach((city, i) => {
        const [first, ...rest] = [city.city, city.state, city.country].filter(Boolean);
        list.append(
          h(
            "li",
            {
              id: `${listId}-${i}`,
              role: "option",
              "aria-selected": "false",
              class: "suggestion",
              // Chosen on press, before the box loses focus and the list closes.
              onpointerdown: (event: Event) => {
                event.preventDefault();
              },
              onclick: () => choose(city),
            },
            h("strong", null, first),
            rest.length ? ` ${rest.join(", ")}` : "",
          ),
        );
      });
    }
    at = -1;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };

  input.addEventListener("input", () => {
    if (settled) {
      settled = "";
      options.onClear?.();
    }
    refresh();
  });
  input.addEventListener("focus", () => {
    if (settled) input.select();
    else refresh();
  });
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      return close();
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const city = matches[Math.max(0, at)];
      if (city) choose(city);
      return;
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && matches.length) {
      event.preventDefault();
      const by = event.key === "ArrowDown" ? 1 : -1;
      point((at + by + matches.length + (at < 0 && by < 0 ? 1 : 0)) % matches.length);
    }
  });

  return {
    node: h("div", { class: "control city" }, h("label", { class: "control-label", for: options.id }, options.label), h("div", { class: "city-box" }, input, list)),
    input,
    show: (text) => {
      settled = text;
      input.value = text;
      close();
    },
    refresh: () => {
      if (document.activeElement === input) refresh();
    },
  };
}
