<script setup lang="ts">
import { computed } from "vue";
import type { PatternAnalysis } from "../types";
import { formatContractions, formatPattern, formatPrice } from "../utils/format";

const props = defineProps<{ analysis: PatternAnalysis; currency: string | null }>();

/** met: a VCP trait the stock has. unmet: one it lacks. pattern: the pattern itself. info: plain facts. */
type Tone = "pattern" | "met" | "unmet" | "info" | "warn";
interface Badge {
  key: string;
  label: string;
  tone: Tone;
  title: string;
}

const badges = computed<Badge[]>(() => {
  const { base } = props.analysis;
  const list: Badge[] = [];

  if (base?.pattern) {
    list.push({
      key: "pattern",
      label: `VCP · ${formatPattern(base.pattern)}`,
      tone: "pattern",
      title: "The base meets every rule of a volatility contraction pattern.",
    });
  }

  if (!base) return list;

  const pct = (n: number) => `${Math.round(n)}%`;
  list.push(
    {
      key: "base",
      label: `Base ${base.lengthWeeks} wks`,
      tone: "info",
      title: "How long the stock has been in this base, from its left-side high.",
    },
    {
      key: "advance",
      label: `Prior advance +${pct(base.priorAdvancePct)}`,
      tone: base.hasPriorAdvance ? "met" : "unmet",
      title: "The rise into the base.\nA VCP needs at least 25%.",
    },
    {
      key: "contractions",
      label: `${base.isContracting ? "Contracting" : "Not contracting"} ${formatContractions(base.contractions)}`,
      tone: base.isContracting ? "met" : "unmet",
      title: "Each pullback in the base, oldest first.\nA VCP has 2 to 6, each shallower than the one before.",
    },
    {
      key: "tight",
      label: `Final ${pct(base.contractions.at(-1) ?? 0)} · ${base.isFinalTight ? "tight" : base.isFinalForming ? "just started" : "loose"}`,
      tone: base.isFinalTight ? "met" : "unmet",
      title: "The last pullback.\nIt should be under 10% and last at least a week.",
    },
    {
      key: "volume",
      label: base.isVolumeDryingUp ? "Volume drying up" : "Volume not drying up",
      tone: base.isVolumeDryingUp ? "met" : "unmet",
      title: "Volume during the last pullback compared with the 50 days before it.\nIt should be lighter.",
    }
  );

  const pivot = formatPrice(base.pivot, props.currency);
  const distance = `${Math.abs(base.pctFromPivot).toFixed(1)}%`;
  list.push(
    base.pctFromPivot <= 0
      ? { key: "pivot", label: `${distance} below pivot ${pivot}`, tone: "info", title: "The buy point is the high of the last pullback." }
      : base.extended
        ? { key: "pivot", label: `Extended ${distance} above pivot ${pivot}`, tone: "warn", title: "More than 5% past the buy point.\nToo late to buy safely." }
        : { key: "pivot", label: `${distance} above pivot ${pivot}`, tone: "met", title: "Broken out, and still within 5% of the buy point." }
  );
  return list;
});
</script>

<template>
  <ul v-if="badges.length > 0" class="pattern-badges" aria-label="Chart pattern" data-testid="pattern-badges">
    <li v-for="b in badges" :key="b.key" class="badge" :class="b.tone" :title="b.title" :data-badge="b.key">
      {{ b.label }}
    </li>
  </ul>
</template>

<style scoped>
.pattern-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  list-style: none;
  margin: 0 0 10px;
  padding: 0;
}
.badge {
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
.badge.pattern {
  color: var(--accent);
  border-color: var(--accent);
}
.badge.met {
  color: var(--positive);
  background: var(--positive-soft);
  border-color: transparent;
}
.badge.unmet {
  color: var(--text-muted);
  border-style: dashed;
}
/* Phones need the room for the chart. */
@media (max-width: 760px) {
  .pattern-badges {
    display: none;
  }
}
.badge.warn {
  color: var(--negative);
  background: var(--negative-soft);
  border-color: transparent;
}
</style>
