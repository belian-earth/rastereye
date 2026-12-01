// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createPaletteMenu, type PaletteMenu } from "../webview/palette-menu";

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
let reversed: boolean;
let drawn: Array<[string, boolean]>;
let onSelect: ReturnType<typeof vi.fn>;
let onReverse: ReturnType<typeof vi.fn>;
let menu: PaletteMenu;

const $ = (id: string) => document.getElementById(id)!;
const ramp = () => $("ramp") as HTMLButtonElement;
const options = () => [...$("palette-list").querySelectorAll<HTMLButtonElement>('[role="option"]')];
const key = (el: Element, k: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

beforeEach(() => {
  document.body.innerHTML = BODY;
  selected = "viridis";
  reversed = false;
  drawn = [];
  onSelect = vi.fn((id: string) => { selected = id; });
  onReverse = vi.fn((r: boolean) => { reversed = r; });
  menu = createPaletteMenu({
    anchor: ramp(),
    menu: $("palette-menu"),
    list: $("palette-list"),
    backdrop: $("palette-backdrop"),
    reverse: $("colormap-reversed") as HTMLInputElement,
    items: () => ITEMS,
    selected: () => selected,
    reversed: () => reversed,
    reversible: (id) => id !== "palette",
    drawSwatch: (_c, id, r) => { drawn.push([id, r]); },
    onSelect,
    onReverse,
  });
});

describe("palette menu", () => {
  it("opens from the ramp with one option per colormap, the current one selected and focused", () => {
    expect(menu.isOpen()).toBe(false);
    ramp().click();
    expect(menu.isOpen()).toBe(true);
    expect(ramp().getAttribute("aria-expanded")).toBe("true");
    expect($("palette-backdrop").classList.contains("hidden")).toBe(false);
    expect(options().map((o) => o.dataset.id)).toEqual(ITEMS.map((i) => i.id));
    const current = options().filter((o) => o.getAttribute("aria-selected") === "true");
    expect(current.map((o) => o.dataset.id)).toEqual(["viridis"]);
    expect(document.activeElement).toBe(current[0]);
    expect(drawn.map(([id]) => id)).toEqual(ITEMS.map((i) => i.id));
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
    $("palette-backdrop").click();
    expect(menu.isOpen()).toBe(false);
    expect($("palette-backdrop").classList.contains("hidden")).toBe(true);
  });

  it("toggles closed on a second click on the ramp", () => {
    ramp().click();
    ramp().click();
    expect(menu.isOpen()).toBe(false);
  });

  it("reverses and redraws every swatch but the file palette in the new direction", () => {
    ramp().click();
    drawn = [];
    const rev = $("colormap-reversed") as HTMLInputElement;
    rev.checked = true;
    rev.dispatchEvent(new Event("change"));
    expect(onReverse).toHaveBeenCalledWith(true);
    expect(drawn).toEqual([
      ["palette", false], ["viridis", true], ["magma", true], ["turbo", true],
    ]);
    expect(menu.isOpen()).toBe(true);
  });

  it("disables Reverse while the file palette is selected", () => {
    selected = "palette";
    ramp().click();
    expect(($("colormap-reversed") as HTMLInputElement).disabled).toBe(true);
    menu.close();
    selected = "viridis";
    ramp().click();
    expect(($("colormap-reversed") as HTMLInputElement).disabled).toBe(false);
  });
});
