import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import PatternBadges from "../PatternBadges.vue";
import type { PatternAnalysis } from "../../types";

type Base = NonNullable<PatternAnalysis["base"]>;

const BASE: Base = {
  pattern: "cup-handle",
  pivot: 100,
  pctFromPivot: -2.34,
  extended: false,
  depthPct: 21.6,
  lengthWeeks: 12,
  priorAdvancePct: 45.2,
  hasPriorAdvance: true,
  contractions: [22, 9, 3.4],
  isContracting: true,
  isFinalTight: true,
  isFinalForming: false,
  isVolumeDryingUp: true,
};

function render(base: Partial<Base> | null, trendTemplate = true) {
  const analysis: PatternAnalysis = { trendTemplate, base: base && { ...BASE, ...base } };
  const wrapper = mount(PatternBadges, { props: { analysis, currency: "USD" } });
  const badge = (key: string) => wrapper.find(`[data-badge="${key}"]`);
  return { wrapper, badge };
}

describe("PatternBadges", () => {
  it("names the pattern and shows every trait met", () => {
    const { wrapper, badge } = render({});
    expect(badge("pattern").text()).toBe("VCP · Cup with handle");
    expect(badge("base").text()).toBe("Base 12 wks");
    expect(badge("advance").text()).toBe("Prior advance +45%");
    expect(badge("contractions").text()).toBe("Contracting 3T 22/9/3%");
    expect(badge("tight").text()).toBe("Final 3% · tight");
    expect(badge("volume").text()).toBe("Volume drying up");
    expect(badge("pivot").text()).toBe("2.3% below pivot $100.00");
    for (const key of ["advance", "contractions", "tight", "volume"]) {
      expect(badge(key).classes()).toContain("met");
    }
    expect(wrapper.findAll("li")).toHaveLength(7);
  });

  it("marks the traits a base lacks", () => {
    const { badge } = render(
      { pattern: null, hasPriorAdvance: false, isContracting: false, isFinalTight: false, isVolumeDryingUp: false, contractions: [14] },
      false
    );
    expect(badge("pattern").exists()).toBe(false);
    expect(badge("contractions").text()).toBe("Not contracting 1T 14%");
    expect(badge("tight").text()).toBe("Final 14% · loose");
    expect(badge("volume").text()).toBe("Volume not drying up");
    for (const key of ["advance", "contractions", "tight", "volume"]) {
      expect(badge(key).classes()).toContain("unmet");
    }
  });

  it("says a shallow final pullback under a week old has just started", () => {
    const { badge } = render({ pattern: null, isFinalTight: false, isFinalForming: true, contractions: [20, 8] });
    expect(badge("tight").text()).toBe("Final 8% · just started");
    expect(badge("tight").classes()).toContain("unmet");
  });

  it("shows a breakout within the buy range, and warns once extended", () => {
    expect(render({ pctFromPivot: 3 }).badge("pivot").text()).toBe("3.0% above pivot $100.00");
    const extended = render({ pctFromPivot: 8.2, extended: true }).badge("pivot");
    expect(extended.text()).toBe("Extended 8.2% above pivot $100.00");
    expect(extended.classes()).toContain("warn");
  });

  it("renders nothing when the stock isn't in a base, e.g. at new highs", () => {
    expect(render(null).wrapper.find("ul").exists()).toBe(false);
  });
});
