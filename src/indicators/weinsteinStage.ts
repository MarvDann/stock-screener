import { DailyBar } from "../types";
import { resampleBars } from "./resample";
import { highestHigh, lowestLow, sma } from "./movingAverage";

/**
 * Stan Weinstein's four stages, read off the weekly chart against the
 * 30-week moving average:
 *  1. Basing — the average flattens out after a decline, price chops around it.
 *  2. Advancing — price above a rising average.
 *  3. Topping — the average flattens out after an advance, price chops around it.
 *  4. Declining — price below a falling average.
 */
export type WeinsteinStageNumber = 1 | 2 | 3 | 4;

export interface WeinsteinStage {
  stage: WeinsteinStageNumber;
  label: "Basing" | "Advancing" | "Topping" | "Declining";
  /** Consecutive weeks, including this one, the stock has been in this stage (at least this many). */
  weeks: number;
  /** The 30-week SMA's latest value. */
  ma30: number;
  /** % change in the 30-week SMA over the last SLOPE_WEEKS weeks. */
  maSlopePct: number;
  /** % the latest weekly close sits above (or below) the 30-week SMA. */
  pctFromMa: number;
  /**
   * A stage 2 stock showing the early signs of a top before its slow 30-week
   * average flattens (see `stage3Forming`). Always false outside stage 2.
   */
  stage3Forming: boolean;
  /** Weeks since the highest weekly high of the last year (0 = this week). */
  weeksSinceHigh: number;
}

const MA_WEEKS = 30;
/** How far back the 30-week SMA's direction is measured. */
const SLOPE_WEEKS = 5;
/** A move in the SMA smaller than this, over SLOPE_WEEKS, counts as flat. */
const FLAT_SLOPE_PCT = 1;
/** Stage 2 also needs the daily 200-day SMA above where it was this many trading days (~2 months) ago. */
const LONG_MA_DAYS = 200;
const LONG_MA_LOOKBACK_DAYS = 42;
/** Stage 2 also needs the close at least this % above the 52-week low. */
const MIN_ABOVE_YEAR_LOW_PCT = 30;
const YEAR_DAYS = 252;
const YEAR_WEEKS = 52;
/** "Stage 3 forming" needs at least this many weeks without a new high. */
const FORMING_MIN_WEEKS_SINCE_HIGH = 6;
/** The latest rally: the high of the last this-many weeks, compared with the earlier rally after the peak. */
const FORMING_RECENT_WEEKS = 4;

const LABELS: Record<WeinsteinStageNumber, WeinsteinStage["label"]> = {
  1: "Basing",
  2: "Advancing",
  3: "Topping",
  4: "Declining",
};

type Slope = "rising" | "falling" | "flat";

/**
 * Each week's stage, oldest first, from the first week with enough history:
 *  - price above a rising SMA is stage 2, below a falling one stage 4;
 *  - a flat SMA is a top (3) after an advance or a base (1) after a decline;
 *  - price on the "wrong" side of a sloping SMA (a pullback in an advance, a
 *    rally in a decline) keeps the previous week's stage.
 * Before any clear trend, the SMA's direction since the start of the data decides.
 *
 * Stage 2 also needs the long-term checks: `longTermOk[i]` false (see
 * `longTermChecksByWeek`) turns week i's stage 2 into a base (1) after a
 * decline or a top (3) after an advance.
 */
function weeklyStages(
  weekly: DailyBar[],
  longTermOk: boolean[]
): { stage: WeinsteinStageNumber; ma: number; slopePct: number }[] {
  const stages: { stage: WeinsteinStageNumber; ma: number; slopePct: number }[] = [];
  const firstIndex = MA_WEEKS - 1 + SLOPE_WEEKS;
  const startMa = sma(weekly, MA_WEEKS, firstIndex - SLOPE_WEEKS);
  let lastTrend: "up" | "down" | null = null;
  for (let i = firstIndex; i < weekly.length; i++) {
    const ma = sma(weekly, MA_WEEKS, i);
    const prior = sma(weekly, MA_WEEKS, i - SLOPE_WEEKS);
    if (!prior) continue;
    const slopePct = (ma / prior - 1) * 100;
    const slope: Slope = slopePct > FLAT_SLOPE_PCT ? "rising" : slopePct < -FLAT_SLOPE_PCT ? "falling" : "flat";
    const close = weekly[i].close;
    const previous = stages.at(-1)?.stage;
    let stage: WeinsteinStageNumber;
    if (slope === "rising" && close > ma) stage = 2;
    else if (slope === "falling" && close < ma) stage = 4;
    else if (slope === "flat") stage = (lastTrend ?? (ma >= startMa ? "up" : "down")) === "up" ? 3 : 1;
    else if (previous) stage = previous;
    else stage = slope === "rising" ? 2 : 4;
    // Without the long-term checks, what would be an advance is still a base or a top.
    if (stage === 2 && !longTermOk[i]) stage = previous === 2 || previous === 3 ? 3 : 1;
    if (stage === 2) lastTrend = "up";
    else if (stage === 4) lastTrend = "down";
    stages.push({ stage, ma, slopePct });
  }
  return stages;
}

/**
 * For each week, whether on its last trading day the stock passes the
 * long-term checks stage 2 needs:
 *  - the daily 200-day SMA is above where it was ~2 months earlier (passes
 *    without enough history to tell);
 *  - the close is at least 30% above the 52-week low.
 */
function longTermChecksByWeek(daily: DailyBar[], weekly: DailyBar[]): boolean[] {
  const result: boolean[] = [];
  let d = 0;
  for (let w = 0; w < weekly.length; w++) {
    // Weekly bars are dated by their first trading day: the week ends the day before the next one starts.
    const nextStart = weekly[w + 1]?.date.getTime() ?? Infinity;
    while (d + 1 < daily.length && daily[d + 1].date.getTime() < nextStart) d++;
    const now = sma(daily, LONG_MA_DAYS, d);
    const before = sma(daily, LONG_MA_DAYS, d - LONG_MA_LOOKBACK_DAYS);
    const smaRising = isNaN(now) || isNaN(before) || now > before;
    const offYearLow = daily[d].close >= lowestLow(daily, YEAR_DAYS, d) * (1 + MIN_ABOVE_YEAR_LOW_PCT / 100);
    result.push(smaRising && offYearLow);
  }
  return result;
}

/**
 * Whether a stage 2 stock looks to be topping out, weeks before the 30-week
 * average flattens enough to call it stage 3:
 *  - no new high for at least FORMING_MIN_WEEKS_SINCE_HIGH weeks;
 *  - a lower high — the last few weeks' rally fell short of the one before it,
 *    which itself fell short of the peak;
 *  - the close is below the 50-day SMA.
 */
function stage3Forming(daily: DailyBar[], weekly: DailyBar[], weeksSinceHigh: number): boolean {
  if (weeksSinceHigh < FORMING_MIN_WEEKS_SINCE_HIGH) return false;
  const last = weekly.length - 1;
  const recentHigh = highestHigh(weekly, FORMING_RECENT_WEEKS, last);
  // The weeks between the peak and the latest rally.
  const earlierHigh = highestHigh(weekly, weeksSinceHigh - FORMING_RECENT_WEEKS, last - FORMING_RECENT_WEEKS);
  const end = daily.length - 1;
  const sma50 = sma(daily, 50, end);
  return recentHigh < earlierHigh && !isNaN(sma50) && daily[end].close < sma50;
}

/** Weeks since the highest weekly high of the last year, ties going to the most recent. */
function weeksSinceYearHigh(weekly: DailyBar[]): number {
  const last = weekly.length - 1;
  let peak = last;
  for (let i = last; i >= Math.max(0, last - YEAR_WEEKS + 1); i--) if (weekly[i].high > weekly[peak].high) peak = i;
  return last - peak;
}

/**
 * The stock's current Weinstein stage from its daily bars (oldest first),
 * or null with under ~35 weeks of history. The latest week counts as it
 * stands so far.
 */
export function weinsteinStage(dailyBars: DailyBar[]): WeinsteinStage | null {
  const weekly = resampleBars(dailyBars, "weekly");
  // Too short for a 30-week average and its slope (and weeklyStages would read past the end).
  if (weekly.length < MA_WEEKS + SLOPE_WEEKS) return null;
  const stages = weeklyStages(weekly, longTermChecksByWeek(dailyBars, weekly));
  const latest = stages.at(-1);
  if (!latest) return null;
  let weeks = 0;
  for (let i = stages.length - 1; i >= 0 && stages[i].stage === latest.stage; i--) weeks++;
  const close = weekly[weekly.length - 1].close;
  const weeksSinceHigh = weeksSinceYearHigh(weekly);
  return {
    stage: latest.stage,
    label: LABELS[latest.stage],
    weeks,
    ma30: latest.ma,
    maSlopePct: latest.slopePct,
    pctFromMa: (close / latest.ma - 1) * 100,
    stage3Forming: latest.stage === 2 && stage3Forming(dailyBars, weekly, weeksSinceHigh),
    weeksSinceHigh,
  };
}
