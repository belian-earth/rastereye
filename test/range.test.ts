// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  acceptBound, endWidth, formatEnds, rangeEdited, resetRange, setAutoRange, setBound, stretchBounds,
} from "../webview/range";
import { state, setBandCount } from "../webview/state";

const $ = (id: string) => document.getElementById(id)!;
const input = (id: string) => $(id) as HTMLInputElement;
const hidden = (id: string) => $(id).classList.contains("hidden");

beforeEach(() => {
  document.body.innerHTML = `
    <div id="range-ends">
      <input type="number" id="min-value">
      <button id="range-scope" class="hidden"></button>
      <button id="range-reset" class="hidden">Reset</button>
      <input type="number" id="max-value">
    </div>`;
  setBandCount(1);
  state.rangeScope = "band";
  state.renderMode = "singleband";
  setAutoRange(0, 100, "percentile");
  resetRange();
});

describe("acceptBound", () => {
  it("takes a finite end short of the other end", () => {
    expect(acceptBound(0, 10, [0, 100])).toBe(true);
    expect(acceptBound(1, 50, [0, 100])).toBe(true);
    expect(acceptBound(0, -5, [0, 100])).toBe(true);
  });

  it("refuses ends that meet or cross, and non-numbers", () => {
    expect(acceptBound(0, 100, [0, 100])).toBe(false);
    expect(acceptBound(0, 150, [0, 100])).toBe(false);
    expect(acceptBound(1, 0, [0, 100])).toBe(false);
    expect(acceptBound(1, NaN, [0, 100])).toBe(false);
    expect(acceptBound(0, Infinity, [0, 100])).toBe(false);
  });
});

describe("formatEnds", () => {
  it("shows at most two decimal places, without trailing zeros", () => {
    expect(formatEnds(3.1813, 17.4382)).toEqual(["3.18", "17.44"]);
    expect(formatEnds(0, 20)).toEqual(["0", "20"]);
    expect(formatEnds(-0.0512, 0.8)).toEqual(["-0.05", "0.8"]);
    expect(formatEnds(1250.5, 30000)).toEqual(["1250.5", "30000"]);
  });

  it("adds places for a nonzero end that would read 0", () => {
    expect(formatEnds(0.0012, 0.4)).toEqual(["0.001", "0.4"]);
    expect(formatEnds(-0.004, 0.004)).toEqual(["-0.004", "0.004"]);
  });

  it("adds places for ends that would read the same", () => {
    expect(formatEnds(1.0012, 1.0047)).toEqual(["1.001", "1.005"]);
  });

  it("keeps equal ends as they are", () => {
    expect(formatEnds(3, 3)).toEqual(["3", "3"]);
  });

  it("leaves very large values to formatNum", () => {
    expect(formatEnds(0, 1.5e10 + 0.25)).toEqual(["0", "1.5000e+10"]);
    expect(formatEnds(0, 3.2e9)).toEqual(["0", "3200000000"]);
  });
});

describe("range ends", () => {
  it("shows the automatic range with its source and no Reset", () => {
    expect(input("min-value").value).toBe("0");
    expect(input("max-value").value).toBe("100");
    expect(hidden("range-scope")).toBe(false);
    expect($("range-scope").textContent).toBe("2–98%");
    expect((input("range-scope") as unknown as HTMLButtonElement).disabled).toBe(true);
    expect(hidden("range-reset")).toBe(true);
    expect(rangeEdited()).toBe(false);
  });

  it("hides the percentile note for the data type's default", () => {
    setAutoRange(0, 255, "type");
    expect(hidden("range-scope")).toBe(true);
  });

  it("sets one end by hand, offering Reset", () => {
    expect(setBound(1, 40)).toBe(true);
    expect([state.valueMin, state.valueMax]).toEqual([0, 40]);
    expect(input("max-value").value).toBe("40");
    expect(rangeEdited()).toBe(true);
    expect(hidden("range-reset")).toBe(false);
    expect(hidden("range-scope")).toBe(true);
  });

  it("shows the current end again when a typed end is refused", () => {
    input("min-value").value = "500";
    expect(setBound(0, 500)).toBe(false);
    expect(state.valueMin).toBe(0);
    expect(input("min-value").value).toBe("0");
  });

  it("is not edited once a typed end matches the automatic one again", () => {
    setBound(0, 5);
    setBound(0, 0);
    expect(rangeEdited()).toBe(false);
    expect(hidden("range-reset")).toBe(true);
  });

  it("Reset returns to the automatic range", () => {
    setBound(0, 20);
    setBound(1, 30);
    resetRange();
    expect([state.valueMin, state.valueMax]).toEqual([0, 100]);
    expect(rangeEdited()).toBe(false);
  });

  it("keeps typed ends through a new automatic range, until Reset", () => {
    setBound(1, 30);
    setAutoRange(-1, 1, "percentile");
    expect([state.valueMin, state.valueMax]).toEqual([0, 30]);
    expect(rangeEdited()).toBe(true);
    resetRange();
    expect([state.valueMin, state.valueMax]).toEqual([-1, 1]);
  });

  it("follows a new automatic range when no end was typed", () => {
    setAutoRange(-1, 1, "percentile");
    expect([state.valueMin, state.valueMax]).toEqual([-1, 1]);
    expect(rangeEdited()).toBe(false);
  });

  it("names the scope when there is more than one band", () => {
    setBandCount(12);
    setAutoRange(0, 100, "percentile");
    const scope = $("range-scope") as HTMLButtonElement;
    expect(scope.disabled).toBe(false);
    expect(scope.textContent).toBe("2–98% · this band");
    state.rangeScope = "all";
    setAutoRange(0, 100, "percentile");
    expect(scope.textContent).toBe("2–98% · all bands");
    state.rangeScope = "band";
    state.renderMode = "3band";
    setAutoRange(0, 100, "percentile");
    expect(scope.textContent).toBe("2–98% · R, G, B");
  });

  it("rounds the text but keeps the full value", () => {
    setAutoRange(3.1813, 17.4382, "percentile");
    expect(input("min-value").value).toBe("3.18");
    expect(input("max-value").value).toBe("17.44");
    expect([state.valueMin, state.valueMax]).toEqual([3.1813, 17.4382]);
  });

  it("sizes each input to its text", () => {
    expect(endWidth("0")).toBe("calc(3.5ch + 8px)");
    expect(endWidth("12345.6")).toBe("calc(7.5ch + 8px)");
    expect(endWidth("-1.23456e-12345")).toBe("calc(12.5ch + 8px)");
    expect(input("max-value").style.width).toBe(endWidth("100"));
  });
});

describe("stretchBounds", () => {
  it("widens equal ends to a unit interval", () => {
    setAutoRange(3, 3, "percentile");
    resetRange();
    expect(stretchBounds()).toEqual([3, 4]);
  });
});
