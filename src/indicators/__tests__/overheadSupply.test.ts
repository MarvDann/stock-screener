import { describe, it, expect } from "vitest";
import { overheadSupply } from "../overheadSupply";
import { makeBar } from "../../__tests__/helpers";
import { DailyBar } from "../../types";

/** One daily bar per close, with highs and lows 1% either side, on `volume` (default 1M) a day. */
function bars(closes: number[], volume: (i: number) => number = () => 1_000_000): DailyBar[] {
  return closes.map((close, i) =>
    makeBar({
      date: new Date(Date.UTC(2024, 0, 1 + i)),
      open: close,
      high: close * 1.01,
      low: close * 0.99,
      close,
      volume: volume(i),
    })
  );
}

const line = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 1)) / n);

describe("overheadSupply", () => {
  it("warns of a deep fall whose low is under a year old, with price still below the high", () => {
    const s = overheadSupply(bars([...line(100, 50, 100), ...line(100, 100, 40), ...line(100, 40, 70)]))!;
    expect(s.high).toBeCloseTo(101);
    expect(s.low).toBeCloseTo(39.6);
    expect(s.fallPct).toBeCloseTo(60.8, 0);
    expect(s.lowDate.getTime()).toBeGreaterThan(s.highDate.getTime());
    // Above 70: the last 60 days of the climb to 100 and the first 50 of the fall from it — 109 of 300 days.
    expect(s.volumeAbovePct).toBeCloseTo(36.3, 0);
  });

  it("allows a deep fall the stock has climbed back through, with little volume left above it", () => {
    // Same fall, but trading above today's price was thin: under 10% of the volume.
    const closes = [...line(100, 50, 100), ...line(100, 100, 40), ...line(100, 40, 70)];
    const thinAbove = (i: number) => (closes[i] > 70 ? 100_000 : 1_000_000);
    expect(overheadSupply(bars(closes, thinAbove))).toBeNull();
  });

  it("allows a fall of 25% or less", () => {
    expect(overheadSupply(bars([...line(100, 50, 100), ...line(50, 100, 80), ...line(50, 80, 90)]))).toBeNull();
  });

  it("clears once the low is a year old", () => {
    expect(overheadSupply(bars([...line(100, 50, 100), ...line(100, 100, 40), ...line(260, 40, 70)]))).toBeNull();
  });

  it("clears once price is back above the high", () => {
    expect(overheadSupply(bars([...line(100, 50, 100), ...line(100, 100, 40), ...line(100, 40, 105)]))).toBeNull();
  });

  it("only looks back about 2 years for the high", () => {
    // A peak at 200 three years ago no longer counts; the high is 100 and the fall from it only 20%.
    const closes = [...line(50, 100, 200), ...line(50, 200, 80), ...line(650, 80, 100), ...line(50, 100, 82)];
    expect(overheadSupply(bars(closes))).toBeNull();
  });
});
