<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { fetchStockChart, fetchStockDetail } from "../api";
import type { ChartTimeframe, StockChart, StockDetail, WeinsteinStage } from "../types";
import { useQueryParam } from "../composables/useQueryParam";
import PriceChart, { type PriceStyle } from "../components/PriceChart.vue";
import EpsChart from "../components/EpsChart.vue";
import WatchlistMenu from "../components/WatchlistMenu.vue";
import PatternBadges from "../components/PatternBadges.vue";
import SymbolPicker from "../components/SymbolPicker.vue";
import { loadSymbolSuggestions, type SymbolSuggestion } from "../utils/symbolSuggestions";
import { SMA_COLORS, SMA_LINE_OPACITY, withAlpha } from "../utils/chartTheme";
import {
  formatAbbreviatedCurrency,
  formatContractions,
  formatPattern,
  formatPercent,
  formatPrice,
  formatRatio,
  formatTimeAgo,
} from "../utils/format";

const route = useRoute();
const router = useRouter();
const symbol = route.params.symbol as string;
const data = ref<StockDetail | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    data.value = await fetchStockDetail(symbol);
  } catch (err) {
    error.value = err instanceof Error ? err.message : "Failed to load stock data";
  } finally {
    loading.value = false;
  }
}

const TIMEFRAMES: { value: ChartTimeframe; label: string; unit: string }[] = [
  { value: "daily", label: "Daily", unit: "day" },
  { value: "weekly", label: "Weekly", unit: "week" },
  { value: "monthly", label: "Monthly", unit: "month" },
];

/** The chart's timeframe, kept in the URL (`?chart=weekly`) so reloads and links keep it. */
const timeframeParam = useQueryParam("chart", "daily");
const timeframe = computed<ChartTimeframe>({
  get: () => (TIMEFRAMES.some((t) => t.value === timeframeParam.value) ? (timeframeParam.value as ChartTimeframe) : "daily"),
  set: (value) => (timeframeParam.value = value),
});

const PRICE_STYLES: { value: PriceStyle; label: string }[] = [
  { value: "candles", label: "Candles" },
  { value: "bars", label: "HLC bars" },
];

/** Candles or HLC bars, remembered across stocks and visits. */
const PRICE_STYLE_KEY = "chart-price-style";
const priceStyle = ref<PriceStyle>(
  (() => {
    try {
      const stored = localStorage.getItem(PRICE_STYLE_KEY);
      if (PRICE_STYLES.some((s) => s.value === stored)) return stored as PriceStyle;
    } catch {}
    return "candles";
  })()
);

function setPriceStyle(style: PriceStyle) {
  priceStyle.value = style;
  try {
    localStorage.setItem(PRICE_STYLE_KEY, style);
  } catch {}
}

/** Weekly and monthly charts, fetched the first time each is picked. */
// A 500px chart fills a whole phone screen, so phones get a shorter one.
const chartHeight = window.matchMedia?.("(max-width: 760px)").matches ? 340 : 500;

const longTermCharts = ref<Partial<Record<StockChart["timeframe"], StockChart>>>({});
const chartLoading = ref(false);
const chartError = ref<string | null>(null);

async function loadChart(tf: ChartTimeframe) {
  if (tf === "daily" || longTermCharts.value[tf]) return;
  chartLoading.value = true;
  chartError.value = null;
  try {
    const chart = await fetchStockChart(symbol, tf);
    longTermCharts.value = { ...longTermCharts.value, [tf]: chart };
  } catch (err) {
    if (timeframe.value === tf) chartError.value = err instanceof Error ? err.message : "Failed to load chart";
  } finally {
    if (timeframe.value === tf) chartLoading.value = false;
  }
}

function selectTimeframe(tf: ChartTimeframe) {
  timeframe.value = tf;
  chartError.value = null;
  chartLoading.value = false;
  loadChart(tf);
}

/** The moving-average slots, in legend order. */
type MaSlot = "fast" | "slow" | "long";
const MA_SLOTS: MaSlot[] = ["fast", "slow", "long"];
const MA_COLORS: Record<MaSlot, string> = { fast: SMA_COLORS.sma50, slow: SMA_COLORS.sma150, long: SMA_COLORS.sma200 };

/** Which moving averages are switched on, remembered across stocks and visits. */
const MA_VISIBILITY_KEY = "chart-moving-averages";
const maVisible = ref<Record<MaSlot, boolean>>(
  (() => {
    const all = { fast: true, slow: true, long: true };
    try {
      const stored = JSON.parse(localStorage.getItem(MA_VISIBILITY_KEY) ?? "null");
      if (stored && typeof stored === "object") {
        for (const slot of MA_SLOTS) if (typeof stored[slot] === "boolean") all[slot] = stored[slot];
      }
    } catch {}
    return all;
  })()
);

function toggleMovingAverage(slot: MaSlot) {
  maVisible.value = { ...maVisible.value, [slot]: !maVisible.value[slot] };
  try {
    localStorage.setItem(MA_VISIBILITY_KEY, JSON.stringify(maVisible.value));
  } catch {}
}

/** What the price chart draws: the detail's daily bars, or a fetched weekly/monthly chart. */
const chartSource = computed(() => {
  const unit = TIMEFRAMES.find((t) => t.value === timeframe.value)!.unit;
  if (timeframe.value === "daily") {
    if (!data.value) return null;
    return {
      bars: data.value.bars,
      lines: [
        { slot: "fast" as const, label: "50-day SMA", values: data.value.sma50Series },
        { slot: "slow" as const, label: "150-day SMA", values: data.value.sma150Series },
        { slot: "long" as const, label: "200-day SMA", values: data.value.sma200Series },
      ],
    };
  }
  const longTerm = longTermCharts.value[timeframe.value];
  if (!longTerm) return null;
  const [fast, slow] = longTerm.smaPeriods;
  return {
    bars: longTerm.bars,
    lines: [
      { slot: "fast" as const, label: `${fast}-${unit} SMA`, values: longTerm.smaFastSeries },
      { slot: "slow" as const, label: `${slow}-${unit} SMA`, values: longTerm.smaSlowSeries },
      ...(longTerm.smaLong
        ? [{ slot: "long" as const, label: `${longTerm.smaLong.period}-${unit} SMA`, values: longTerm.smaLong.series }]
        : []),
    ],
  };
});

const chart = computed(() => {
  const source = chartSource.value;
  if (!source) return null;
  const lines = source.lines.map((line) => ({ ...line, color: MA_COLORS[line.slot], visible: maVisible.value[line.slot] }));
  return { bars: source.bars, lines };
});

/** The overhead supply warning's tooltip: where the fall ran, and why it matters. */
const supplyTooltip = computed(() => {
  const s = data.value?.overheadSupply;
  if (!s) return "";
  const month = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const price = (n: number) => formatPrice(n, data.value?.currency ?? null);
  return [
    `Fell ${Math.round(s.fallPct)}% from ${price(s.high)} (${month(s.highDate)}) to ${price(s.low)} (${month(s.lowDate)}).`,
    `${Math.round(s.volumeAbovePct)}% of the last 2 years' trading happened above today's price, and the low is less than a year old.`,
    "People who bought on the way down may sell into rallies.",
  ].join("\n");
});

/** Pattern badges show when there's a pattern to point out, or the stock is in a Stage 2 uptrend. */
const patternAnalysis = computed(() => {
  const analysis = data.value?.pattern;
  if (!analysis) return null;
  return analysis.base?.pattern || data.value?.stage?.stage === 2 ? analysis : null;
});

/** Latest close — from the screen when the stock qualifies, otherwise the last bar. */
const lastClose = computed(() => data.value?.details?.close ?? data.value?.bars.at(-1)?.close ?? null);

/** One-line plain explanation of each Weinstein stage, for the badge's tooltip. */
const STAGE_MEANINGS: Record<WeinsteinStage["stage"], string> = {
  1: "Basing: the 30-week average has flattened after a decline and price is moving sideways around it.",
  2: "Advancing: price is above a rising 30-week average, the 200-day average is higher than 2 months ago, and price is at least 30% above its 52-week low.",
  3: "Topping: the 30-week average has flattened after an advance and price is moving sideways around it.",
  4: "Declining: price is below a falling 30-week average.",
};

const stageTooltip = computed(() => {
  const s = data.value?.stage;
  if (!s) return "";
  const weeks = `${s.weeks} week${s.weeks === 1 ? "" : "s"}`;
  const side = `${Math.abs(s.pctFromMa).toFixed(1)}% ${s.pctFromMa >= 0 ? "above" : "below"}`;
  const slope = `${s.maSlopePct >= 0 ? "up" : "down"} ${Math.abs(s.maSlopePct).toFixed(1)}%`;
  const summary = `Weinstein Stage ${s.stage} — ${STAGE_MEANINGS[s.stage]}\nIn this stage for ${weeks}. Price is ${side} the 30-week average, which is ${slope} over 5 weeks.`;
  if (!s.stage3Forming) return summary;
  return [
    summary,
    "",
    `Stage 3 forming: no new high for ${s.weeksSinceHigh} weeks, the latest rally peaked lower than the one before, and price is below its 50-day average.`,
    "The 30-week average reacts slowly, so it may not flatten into Stage 3 for weeks yet.",
  ].join("\n");
});

/** Business summaries longer than this start collapsed. */
const SUMMARY_PREVIEW_CHARS = 320;
const summaryExpanded = ref(false);
const summaryIsLong = computed(() => (data.value?.profile?.summary?.length ?? 0) > SUMMARY_PREVIEW_CHARS);

/** The profile's one-line facts, skipping any Yahoo doesn't have. */
const profileFacts = computed(() => {
  const p = data.value?.profile;
  if (!p) return [];
  const facts: { label: string; value: string }[] = [
    { label: "Sector", value: p.sector ?? "" },
    { label: "Industry", value: p.industry ?? "" },
    { label: "Headquarters", value: p.headquarters ?? "" },
    { label: "Employees", value: p.employees != null ? p.employees.toLocaleString("en-US") : "" },
  ];
  return facts.filter((f) => f.value);
});

/** Only http(s) links are rendered, shown as the bare host, e.g. "apple.com". */
const website = computed(() => {
  const url = data.value?.profile?.website;
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return { href: parsed.href, host: parsed.hostname.replace(/^www\./, "") };
  } catch {
    return null;
  }
});

function formatNumber(n: number, decimals = 2): string {
  return n.toFixed(decimals);
}

/**
 * Where the back button goes: the page you came from — filters, sector and
 * all — when it's a titled page, otherwise Home (e.g. opened from a link).
 */
const backTarget = (() => {
  const previous = router.options.history.state.back;
  if (typeof previous === "string") {
    const title = router.resolve(previous).meta.title;
    if (typeof title === "string") return { title, inHistory: true };
  }
  return { title: "Home", inHistory: false };
})();

/** Every tracked ticker and ETF, for the search box's suggestions. */
const suggestions = ref<SymbolSuggestion[]>([]);

/**
 * Opens another stock in place of this one, keeping the chart settings.
 * It replaces this page in history, so Back still returns to where you came from.
 */
function openStock(next: string) {
  if (next === symbol) return;
  router.replace({ path: `/stock/${encodeURIComponent(next)}`, query: route.query });
}

function back() {
  if (backTarget.inHistory) router.back();
  else router.push("/");
}

onMounted(() => {
  load();
  loadSymbolSuggestions().then((s) => (suggestions.value = s));
  loadChart(timeframe.value);
});
</script>

<template>
  <div>
    <div class="detail-header">
      <button class="back-btn" @click="back">&larr; {{ backTarget.title }}</button>
      <div class="title-group">
        <h2>{{ data?.name || symbol }}</h2>
        <span class="ticker-badge">{{ symbol }}</span>
        <span
          v-if="data?.stage"
          class="stage-badge"
          :class="data.stage.stage3Forming ? 'stage-forming' : `stage-${data.stage.stage}`"
          :title="stageTooltip"
          data-testid="stage-badge"
        >
          Stage {{ data.stage.stage }} · {{ data.stage.stage3Forming ? "Stage 3 forming" : data.stage.label }}
        </span>
        <span v-if="data?.overheadSupply" class="supply-badge" :title="supplyTooltip" data-testid="supply-badge">
          Overhead supply
        </span>
      </div>
      <span v-if="data && lastClose != null" class="price">{{ formatPrice(lastClose, data.currency) }}</span>
      <WatchlistMenu :symbol="symbol" />
    </div>

    <div v-if="loading" class="loading">Loading...</div>

    <div v-if="error" class="error-state">
      <p>Failed to load data for {{ symbol }}.</p>
      <p class="detail">{{ error }}</p>
      <button @click="load">Retry</button>
    </div>

    <template v-if="data">
      <PatternBadges v-if="patternAnalysis" :analysis="patternAnalysis" :currency="data.currency" />

      <div class="chart-toolbar">
        <div class="timeframes" role="group" aria-label="Chart timeframe">
          <button
            v-for="tf in TIMEFRAMES"
            :key="tf.value"
            class="timeframe-btn"
            :class="{ active: timeframe === tf.value }"
            :aria-pressed="timeframe === tf.value"
            @click="selectTimeframe(tf.value)"
          >
            {{ tf.label }}
          </button>
        </div>
        <div class="timeframes" role="group" aria-label="Chart style">
          <button
            v-for="style in PRICE_STYLES"
            :key="style.value"
            class="timeframe-btn icon-btn"
            :class="{ active: priceStyle === style.value }"
            :aria-pressed="priceStyle === style.value"
            :aria-label="style.label"
            :title="style.label"
            @click="setPriceStyle(style.value)"
          >
            <svg v-if="style.value === 'candles'" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M5 1.5v13M11 3v3M11 10v3" stroke="currentColor" stroke-width="1.25" fill="none" />
              <rect x="3" y="4.5" width="4" height="7" rx="0.5" fill="currentColor" />
              <rect x="9.5" y="6" width="3" height="4" rx="0.5" stroke="currentColor" stroke-width="1.25" fill="none" />
            </svg>
            <svg v-else viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M5 1.5v13M5 5.5h3M11 3v10M11 10h3" stroke="currentColor" stroke-width="1.5" fill="none" />
            </svg>
          </button>
        </div>
        <div class="toolbar-search">
          <SymbolPicker
            :options="suggestions"
            :exclude="[symbol]"
            label="Open another stock"
            placeholder="Search stocks and ETFs…"
            @pick="openStock"
          />
        </div>
      </div>

      <div class="chart-container">
        <PriceChart
          v-if="chart"
          :bars="chart.bars"
          :moving-averages="chart.lines"
          :price-style="priceStyle"
          :height="chartHeight"
        />
        <div v-else-if="chartError" class="chart-status error-state">
          <p>Failed to load the {{ timeframe }} chart.</p>
          <p class="detail">{{ chartError }}</p>
          <button @click="loadChart(timeframe)">Retry</button>
        </div>
        <div v-else-if="chartLoading" class="chart-status loading">Loading chart...</div>
      </div>

      <div v-if="chart" class="legend" role="group" aria-label="Moving averages">
        <button
          v-for="line in chart.lines"
          :key="line.slot"
          type="button"
          class="legend-item"
          :class="{ off: !line.visible }"
          :aria-pressed="line.visible"
          :title="line.visible ? `Hide the ${line.label}` : `Show the ${line.label}`"
          @click="toggleMovingAverage(line.slot)"
        >
          <span class="swatch" :style="{ background: line.visible ? withAlpha(line.color, SMA_LINE_OPACITY) : undefined }"></span>{{ line.label }}
        </button>
      </div>

      <div v-if="data.details || data.financials || data.epsHistory.length > 0" class="stats-grid">
        <template v-if="data.details">
          <div class="stat-card">
            <span class="stat-label">Close</span>
            <span class="stat-value">{{ formatPrice(data.details.close, data.currency) }}</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">50-day SMA</span>
            <span class="stat-value">{{ formatPrice(data.details.sma50, data.currency) }}</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">Pattern</span>
            <span class="stat-value">{{ formatPattern(data.details.pattern) }}</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">Pivot</span>
            <span class="stat-value">{{ formatPrice(data.details.pivot, data.currency) }}</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">% vs Pivot</span>
            <span class="stat-value" :class="data.details.pctFromPivot < 0 ? 'neg' : 'pos'">
              {{ formatNumber(data.details.pctFromPivot) }}%
            </span>
          </div>
          <div class="stat-card">
            <span class="stat-label">Base</span>
            <span class="stat-value">
              {{ formatNumber(data.details.baseDepthPct, 0) }}% deep · {{ data.details.baseLengthWeeks }} wks
            </span>
          </div>
          <div class="stat-card">
            <span class="stat-label">Contractions</span>
            <span class="stat-value">{{ formatContractions(data.details.contractions) }}</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">Volume Ratio</span>
            <span class="stat-value">{{ formatNumber(data.details.volumeRatio, 1) }}x</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">RS Rating</span>
            <span class="stat-value">{{ data.details.rsRating ?? "—" }}</span>
          </div>
          <div class="stat-card">
            <span class="stat-label">RS Line</span>
            <span class="stat-value" :class="{ pos: data.details.rsLineNewHigh }">
              {{ data.details.rsLineNewHigh == null ? "—" : data.details.rsLineNewHigh ? "New high" : "Below high" }}
            </span>
          </div>
        </template>
        <div v-if="data.financials" class="stat-card">
          <span class="stat-label">Gross Margin</span>
          <span class="stat-value">{{ formatPercent(data.financials.grossMargin) }}</span>
        </div>
        <div v-if="data.financials" class="stat-card">
          <span class="stat-label">Operating Margin</span>
          <span class="stat-value">{{ formatPercent(data.financials.operatingMargin) }}</span>
        </div>
        <div v-if="data.financials" class="stat-card">
          <span class="stat-label">Free Cash Flow</span>
          <span class="stat-value">{{ formatAbbreviatedCurrency(data.financials.freeCashflow, data.financials.financialCurrency ?? "USD") }}</span>
        </div>
        <div v-if="data.financials" class="stat-card">
          <span class="stat-label">Debt / Equity</span>
          <span class="stat-value">{{ formatRatio(data.financials.debtToEquity) }}</span>
        </div>
        <div v-if="data.financials" class="stat-card">
          <span class="stat-label">Trailing P/E Ratio</span>
          <span class="stat-value">{{ formatRatio(data.financials.trailingPE) }}</span>
        </div>
        <div v-if="data.epsHistory.length > 0" class="stat-card eps-card">
          <span class="stat-label">EPS (Trailing 4 Quarters)</span>
          <EpsChart :values="data.epsHistory" />
        </div>
      </div>

      <div v-if="data.profile || data.news.length > 0" class="overview">
        <section v-if="data.profile" class="panel about">
          <h3 class="panel-title">About</h3>
          <dl v-if="profileFacts.length > 0 || website" class="facts">
            <div v-for="fact in profileFacts" :key="fact.label" class="fact">
              <dt>{{ fact.label }}</dt>
              <dd>{{ fact.value }}</dd>
            </div>
            <div v-if="website" class="fact">
              <dt>Website</dt>
              <dd><a :href="website.href" target="_blank" rel="noopener noreferrer">{{ website.host }}</a></dd>
            </div>
          </dl>
          <p v-if="data.profile.summary" class="summary" :class="{ clamped: summaryIsLong && !summaryExpanded }">
            {{ data.profile.summary }}
          </p>
          <button v-if="summaryIsLong" class="more-btn" @click="summaryExpanded = !summaryExpanded">
            {{ summaryExpanded ? "Show less" : "Show more" }}
          </button>
        </section>

        <section v-if="data.news.length > 0" class="panel news">
          <h3 class="panel-title">Recent News</h3>
          <ul class="news-list">
            <li v-for="item in data.news" :key="item.link" class="news-item">
              <a :href="item.link" target="_blank" rel="noopener noreferrer" class="news-title">{{ item.title }}</a>
              <span class="news-meta">{{ item.publisher }} · {{ formatTimeAgo(item.publishedAt) }}</span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.detail-header {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 20px;
}
.back-btn {
  background: none;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-secondary);
  font-size: 13px;
  font-family: var(--font-ui);
  padding: 6px 12px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}
.back-btn:hover {
  color: var(--text-primary);
  border-color: var(--text-muted);
}
.title-group {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex: 1;
}
.title-group h2 {
  margin: 0;
  color: var(--text-primary);
  letter-spacing: -0.01em;
}
.ticker-badge {
  font-size: 12px;
  font-weight: 500;
  font-family: var(--font-mono);
  color: var(--text-muted);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 2px 6px;
  letter-spacing: 0.04em;
}
.stage-badge {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  border-radius: 999px;
  padding: 2px 9px;
  border: 1px solid var(--border);
  color: var(--text-secondary);
  background: var(--surface);
  cursor: help;
}
.supply-badge {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  border-radius: 999px;
  padding: 2px 9px;
  color: var(--negative);
  background: var(--negative-soft);
  cursor: help;
}
.stage-badge.stage-2 {
  color: var(--positive);
  background: var(--positive-soft);
  border-color: transparent;
}
.stage-badge.stage-forming {
  color: var(--warning-text);
  background: var(--warning-bg);
  border-color: var(--warning-border);
}
.stage-badge.stage-4 {
  color: var(--negative);
  background: var(--negative-soft);
  border-color: transparent;
}
.price {
  font-size: 20px;
  font-weight: 600;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.loading {
  color: var(--text-secondary);
  font-size: 14px;
  padding: 40px 0;
}
.chart-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.toolbar-search {
  margin-left: auto;
  width: 260px;
  max-width: 100%;
}
.timeframes {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 6px;
}
.timeframe-btn {
  background: none;
  border: none;
  border-radius: 4px;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  font-family: var(--font-ui);
  padding: 4px 10px;
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
}
.timeframe-btn:hover {
  color: var(--text-primary);
}
.timeframe-btn.active {
  color: var(--accent);
  background: var(--border-subtle);
}
.chart-status {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.chart-container {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  /* Holds the space while loading; grows when the price readout above the chart wraps. */
  min-height: 532px;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0 20px;
  font-size: 12px;
  color: var(--text-secondary);
}
.legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.legend-item:hover {
  color: var(--text-primary);
}
.legend-item.off {
  opacity: 0.45;
}
.legend-item.off .swatch {
  background: var(--text-muted);
}
.swatch {
  display: inline-block;
  width: 14px;
  height: 3px;
  border-radius: 1px;
}
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 12px;
}
.stat-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.eps-card {
  min-height: 90px;
}
.eps-card .eps-chart,
.eps-card .eps-empty {
  flex: 1;
}
.stat-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.stat-value {
  font-size: 18px;
  font-weight: 600;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.stat-value.pos {
  color: var(--positive);
}
.stat-value.neg {
  color: var(--negative);
}
.overview {
  display: grid;
  grid-template-columns: 3fr 2fr;
  gap: 12px;
  margin-top: 20px;
}
.overview > .panel:only-child {
  grid-column: 1 / -1;
}
.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px 18px;
  min-width: 0;
}
.panel-title {
  margin: 0 0 12px;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.facts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px 16px;
  margin: 0 0 14px;
}
.fact dt {
  font-size: 11px;
  color: var(--text-muted);
  margin-bottom: 2px;
}
.fact dd {
  margin: 0;
  font-size: 13px;
  color: var(--text-primary);
}
.fact a,
.news-title {
  color: var(--text-primary);
  text-decoration: none;
}
.fact a {
  color: var(--accent);
}
.fact a:hover,
.news-title:hover {
  color: var(--accent-hover);
}
.summary {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
}
.summary.clamped {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.more-btn {
  margin-top: 6px;
  padding: 0;
  background: none;
  border: none;
  color: var(--accent);
  font-size: 12px;
  font-family: var(--font-ui);
  cursor: pointer;
}
.more-btn:hover {
  color: var(--accent-hover);
}
.news-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.news-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 0;
  border-top: 1px solid var(--border-subtle);
}
.news-item:first-child {
  padding-top: 0;
  border-top: none;
}
.news-item:last-child {
  padding-bottom: 0;
}
.news-title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
}
.news-meta {
  font-size: 11px;
  color: var(--text-muted);
}
@media (max-width: 760px) {
  .overview {
    grid-template-columns: 1fr;
  }
  .chart-container {
    min-height: 372px;
    padding: 12px;
  }
  /* Back and Watchlists share the top row; the name and price go underneath. */
  .detail-header {
    flex-wrap: wrap;
    gap: 0 12px;
  }
  .detail-header > :last-child {
    order: 1;
    margin-left: auto;
  }
  /* Forces the line break after the buttons. */
  .detail-header::after {
    content: "";
    order: 2;
    flex-basis: 100%;
    height: 14px;
  }
  .title-group {
    order: 3;
    flex: 1 1 auto;
    min-width: 0;
    flex-wrap: wrap;
  }
  .title-group h2 {
    font-size: 22px;
  }
  .price {
    order: 4;
  }
}
</style>
