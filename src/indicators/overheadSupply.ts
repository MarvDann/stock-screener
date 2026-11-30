import { DailyBar } from "../types";

/** How far back the high a stock fell from is looked for, in trading days (~2 years). */
const LOOKBACK_BARS = 504;
/** A fall deeper than this, in %, from that high leaves heavy overhead supply. */
const MAX_FALL_PCT = 25;
/** The fall's low must be at least this many trading days (~1 year) old for its supply to have cleared. */
const CLEARED_AFTER_BARS = 252;
/** At least this % of the lookback's volume must have traded above today's price for the supply to be heavy. */
const MIN_VOLUME_ABOVE_PCT = 10;

export interface OverheadSupply {
  /** The highest high of the last ~2 years, where the fall started. */
  high: number;
  highDate: Date;
  /** The lowest low since that high. */
  low: number;
  lowDate: Date;
  /** (high - low) / high * 100. */
  fallPct: number;
  /** % of the last ~2 years' volume that traded above today's close. */
  volumeAbovePct: number;
}

/**
 * Heavy overhead supply: in the last ~2 years the stock fell more than 25%
 * from its high, the fall's low is less than a year old, price is still
 * below that high, and at least 10% of the period's volume traded above
 * today's price — so holders who bought higher are waiting to sell. A stock
 * that has already climbed back through most of its fall (little volume
 * left above it) doesn't count. Null when there's no such supply.
 */
export function overheadSupply(bars: DailyBar[]): OverheadSupply | null {
  const end = bars.length - 1;
  if (end < 1) return null;
  const start = Math.max(0, end - LOOKBACK_BARS + 1);
  let hi = start;
  for (let i = hi + 1; i <= end; i++) if (bars[i].high > bars[hi].high) hi = i;
  let lo = hi;
  for (let i = hi + 1; i <= end; i++) if (bars[i].low < bars[lo].low) lo = i;

  const high = bars[hi].high;
  const low = bars[lo].low;
  const fallPct = ((high - low) / high) * 100;
  const close = bars[end].close;
  if (fallPct <= MAX_FALL_PCT || end - lo >= CLEARED_AFTER_BARS || close >= high) return null;

  // Each day's volume is placed at its typical price, (high + low + close) / 3.
  let total = 0;
  let above = 0;
  for (let i = start; i <= end; i++) {
    const b = bars[i];
    total += b.volume;
    if ((b.high + b.low + b.close) / 3 > close) above += b.volume;
  }
  const volumeAbovePct = total > 0 ? (above / total) * 100 : 0;
  if (volumeAbovePct < MIN_VOLUME_ABOVE_PCT) return null;
  return { high, highDate: bars[hi].date, low, lowDate: bars[lo].date, fallPct, volumeAbovePct };
}
