// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { initBandControl, setBands, SETTLE_MS } from "../webview/band-control";

const BODY = (() => {
  const html = readFileSync("webview/viewer.html", "utf8");
  return html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));
})();

const YEARS = ["2017", "2018", "2019", "2020", "2021"];
const $ = (id: string) => document.getElementById(id)!;
const slider = () => $("band-slider") as HTMLInputElement;
const hidden = (id: string) => $(id).classList.contains("hidden");
let chosen: number[];

function drag(to: number): void {
  slider().value = String(to);
  slider().dispatchEvent(new Event("input"));
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = BODY;
  chosen = [];
  initBandControl((b) => chosen.push(b));
  setBands(YEARS.length, (b) => YEARS[b]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("band control", () => {
  it("shows the band's name, the slider's stops and a tick per band", () => {
    expect($("band-name-text").textContent).toBe("2017");
    expect(slider().max).toBe("4");
    expect(slider().value).toBe("0");
    expect($("band-ticks").children.length).toBe(5);
    expect($("band-ticks").children[0].classList.contains("on")).toBe(true);
    expect(($("band-prev") as HTMLButtonElement).disabled).toBe(true);
    expect(($("band-next") as HTMLButtonElement).disabled).toBe(false);
  });

  it("follows the slider at once, and chooses the band once it rests", () => {
    drag(1);
    drag(2);
    drag(3);
    expect($("band-name-text").textContent).toBe("2020");
    expect($("band-ticks").children[3].classList.contains("on")).toBe(true);
    expect(chosen).toEqual([]);
    vi.advanceTimersByTime(SETTLE_MS);
    expect(chosen).toEqual([3]);
  });

  it("chooses each band as the slider moves when a band change draws at once", () => {
    document.body.innerHTML = BODY;
    initBandControl((b) => chosen.push(b), () => true);
    setBands(YEARS.length, (b) => YEARS[b]);
    drag(1);
    drag(2);
    expect(chosen).toEqual([1, 2]);
  });

  it("steps one band at a time, stopping at the ends", () => {
    ($("band-next") as HTMLButtonElement).click();
    ($("band-next") as HTMLButtonElement).click();
    expect(chosen).toEqual([1, 2]);
    expect(slider().value).toBe("2");
    setBands(YEARS.length, (b) => YEARS[b], 4);
    expect(($("band-next") as HTMLButtonElement).disabled).toBe(true);
    ($("band-prev") as HTMLButtonElement).click();
    expect(chosen).toEqual([1, 2, 3]);
  });

  it("chooses a band from the list", () => {
    ($("band-name") as HTMLButtonElement).click();
    const options = [...$("band-list").querySelectorAll<HTMLButtonElement>('[role="option"]')];
    expect(options.map((o) => o.querySelector(".band-label")!.textContent)).toEqual(YEARS);
    expect(options.map((o) => o.querySelector(".band-idx")!.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    options[3].click();
    expect(chosen).toEqual([3]);
    expect($("band-name-text").textContent).toBe("2020");
    expect(hidden("band-menu")).toBe(true);
  });

  it("drops a pending slider choice when a step chooses first", () => {
    drag(3);
    ($("band-prev") as HTMLButtonElement).click();
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(chosen).toEqual([2]);
  });

  it("hides the slider and steppers for a single band", () => {
    setBands(1, () => "elevation");
    expect(hidden("band-scrub")).toBe(true);
    expect(hidden("band-prev")).toBe(true);
    expect(hidden("band-next")).toBe(true);
    expect(($("band-name") as HTMLButtonElement).disabled).toBe(true);
    expect($("band-name-text").textContent).toBe("elevation");
  });

  it("leaves out the ticks when there are too many bands to tell apart", () => {
    setBands(64, (b) => `A${b}`);
    expect($("band-ticks").children.length).toBe(0);
    expect(hidden("band-scrub")).toBe(false);
  });
});
