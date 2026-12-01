// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createListMenu, type ListMenu } from "../webview/list-menu";

/// The viewer's own markup, so the ids the menu is wired to stay in step.
const BODY = (() => {
  const html = readFileSync("webview/viewer.html", "utf8");
  return html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));
})();

const ITEMS = [
  { id: "palette", label: "File palette" },
  { id: "viridis", label: "Viridis" },
  { id: "magma", label: "Magma" },
  { id: "turbo", label: "Turbo" },
];

let selected: string;
let rendered: string[];
let onSelect: ReturnType<typeof vi.fn>;
let onRender: ReturnType<typeof vi.fn>;
let menu: ListMenu;

const $ = (id: string) => document.getElementById(id)!;
const ramp = () => $("ramp") as HTMLButtonElement;
const options = () => [...$("palette-list").querySelectorAll<HTMLButtonElement>('[role="option"]')];
const key = (el: Element, k: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

beforeEach(() => {
  document.body.innerHTML = BODY;
  selected = "viridis";
  rendered = [];
  onSelect = vi.fn((id: string) => { selected = id; });
  onRender = vi.fn();
  menu = createListMenu({
    anchor: ramp(),
    menu: $("palette-menu"),
    list: $("palette-list"),
    backdrop: $("menu-backdrop"),
    items: () => ITEMS,
    selected: () => selected,
    renderOption: (button, item) => {
      rendered.push(item.id);
      button.textContent = item.label;
    },
    onSelect,
    onRender,
  });
});

describe("list menu", () => {
  it("opens from the ramp with one option per colormap, the current one selected and focused", () => {
    expect(menu.isOpen()).toBe(false);
    ramp().click();
    expect(menu.isOpen()).toBe(true);
    expect(ramp().getAttribute("aria-expanded")).toBe("true");
    expect($("menu-backdrop").classList.contains("hidden")).toBe(false);
    expect(options().map((o) => o.dataset.id)).toEqual(ITEMS.map((i) => i.id));
    const current = options().filter((o) => o.getAttribute("aria-selected") === "true");
    expect(current.map((o) => o.dataset.id)).toEqual(["viridis"]);
    expect(document.activeElement).toBe(current[0]);
    expect(rendered).toEqual(ITEMS.map((i) => i.id));
    expect(onRender).toHaveBeenCalledTimes(1);
  });

  it("selects a colormap by click and closes, returning focus to the ramp", () => {
    ramp().click();
    options()[2].click();
    expect(onSelect).toHaveBeenCalledWith("magma");
    expect(menu.isOpen()).toBe(false);
    expect(ramp().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(ramp());
  });

  it("moves through the options with the arrow, Home and End keys", () => {
    ramp().click();
    key(document.activeElement!, "ArrowDown");
    expect((document.activeElement as HTMLElement).dataset.id).toBe("magma");
    key(document.activeElement!, "End");
    expect((document.activeElement as HTMLElement).dataset.id).toBe("turbo");
    key(document.activeElement!, "ArrowDown");
    expect((document.activeElement as HTMLElement).dataset.id).toBe("turbo");
    key(document.activeElement!, "Home");
    expect((document.activeElement as HTMLElement).dataset.id).toBe("palette");
    // One tab stop: only the focused option is in the tab order.
    expect(options().filter((o) => o.tabIndex === 0).length).toBe(1);
  });

  it("opens from the keyboard with ArrowDown on the ramp", () => {
    key(ramp(), "ArrowDown");
    expect(menu.isOpen()).toBe(true);
  });

  it("closes on Escape without selecting", () => {
    ramp().click();
    key(document.activeElement!, "Escape");
    expect(menu.isOpen()).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(ramp());
  });

  it("closes on a click on the backdrop, so the click does not reach the map", () => {
    ramp().click();
    $("menu-backdrop").click();
    expect(menu.isOpen()).toBe(false);
    expect($("menu-backdrop").classList.contains("hidden")).toBe(true);
  });

  it("toggles closed on a second click on the ramp", () => {
    ramp().click();
    ramp().click();
    expect(menu.isOpen()).toBe(false);
  });

  it("redraws in place, keeping the menu open", () => {
    ramp().click();
    rendered = [];
    selected = "turbo";
    menu.render();
    expect(rendered).toEqual(ITEMS.map((i) => i.id));
    expect(menu.isOpen()).toBe(true);
    const current = options().filter((o) => o.getAttribute("aria-selected") === "true");
    expect(current.map((o) => o.dataset.id)).toEqual(["turbo"]);
  });

  it("aligns to the given element rather than the anchor", () => {
    const wide = document.createElement("div");
    document.body.append(wide);
    wide.getBoundingClientRect = () => ({ left: 10, width: 300, top: 0, bottom: 0, right: 310, height: 0, x: 10, y: 0, toJSON() {} });
    const m = createListMenu({
      anchor: $("band-name") as HTMLButtonElement,
      alignTo: wide,
      menu: $("band-menu"),
      list: $("band-list"),
      backdrop: $("menu-backdrop"),
      items: () => ITEMS,
      selected: () => "magma",
      renderOption: () => {},
      onSelect: () => {},
    });
    m.open();
    expect($("band-menu").style.left).toBe("10px");
    expect($("band-menu").style.width).toBe("300px");
  });
});
