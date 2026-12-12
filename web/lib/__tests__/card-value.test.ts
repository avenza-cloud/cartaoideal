import { describe, expect, it } from "vitest";
import { ISSUER_FX_SPREAD } from "@/lib/assumptions";
import {
  applyPercentileScores,
  compareCardValueScores,
  DEFAULT_VALUE_ASSUMPTIONS,
  fxSpreadForCard,
  scoreCardValue,
  scoreCardValues,
} from "@/lib/card-value";
import { getAllCards } from "@/lib/cards";
import type { CardValueScore, FeeWaiverRule } from "@/types/cards";
import { makeCard, makeProfile } from "./helpers";

const A = { ...DEFAULT_VALUE_ASSUMPTIONS, usdBrl: 5 };
const score = (
  card: Parameters<typeof scoreCardValue>[0],
  profile = makeProfile(),
  assumptions = A
) => scoreCardValue(card, profile, "profile", assumptions);

const spendWaiver = (threshold: number, discountPct?: number): FeeWaiverRule => ({
  category: "monthly_spend",
  threshold_brl: threshold,
  period: "monthly",
  full_waiver: discountPct === undefined,
  discount_pct: discountPct,
  description: `Gasto de R$ ${threshold}`,
  raw_text: `Gasto de R$ ${threshold}`,
});

describe("decision value", () => {
  it("is rewards minus the fee, per month", () => {
    const s = score(makeCard({ fee: 240, rules: [{ rate: 1 }] }));
    expect(s.grossRewardMonthlyBrl).toBe(40);
    expect(s.decisionMonthlyValueBrl).toBe(20);
    // R$20 of fee at 1% needs R$2,000 of spend.
    expect(s.breakEvenMonthlySpendBrl).toBe(2_000);
    expect(s.components.reduce((sum, c) => sum + c.valueBrl, 0)).toBe(20);
  });

  it("applies partial and full fee waivers", () => {
    const card = makeCard({
      fee: 1_200,
      rules: [{ rate: 1 }],
      waivers: [spendWaiver(4_000, 50), spendWaiver(8_000)],
    });
    const at = (spend: number) =>
      score(card, makeProfile({ avgMonthlySpendBrl: spend })).effectiveAnnualFeeBrl;
    expect([at(3_999), at(4_000), at(8_000)]).toEqual([1_200, 600, 0]);
  });

  it("does not change with reward preferences", () => {
    const card = makeCard({ rules: [{ rate: 1 }] });
    const preferences = { ...makeProfile().preferences, prefersPoints: true };
    expect(score(card, makeProfile({ preferences })).decisionMonthlyValueBrl).toBe(
      score(card).decisionMonthlyValueBrl
    );
  });

  it("charges spread and IOF on international spend, capped at total spend", () => {
    const card = makeCard({ fx: 4 });
    const cost = (international: number) =>
      score(
        card,
        makeProfile({ avgMonthlySpendBrl: 1_000, monthlyInternationalSpendBrl: international })
      ).internationalMonthlyCostBrl;
    // 500 × (1.04 × 1.035 − 1)
    expect(cost(500)).toBe(38.2);
    expect(cost(9_000)).toBe(cost(1_000));
  });

  it("uses the IOF left after the bank's refund", () => {
    const card = makeCard({ fx: 4 });
    card.facets_numeric_or_special.official_forex_or_iof_note = "IOF efetivo de 1,1%.";
    const s = score(card, makeProfile({ monthlyInternationalSpendBrl: 1_000 }));
    // 1,000 × (1.04 × 1.011 − 1)
    expect(s.internationalMonthlyCostBrl).toBe(51.44);
  });

  it("counts the yield lost on a required investment that pays below CDI", () => {
    const card = makeCard({
      eligibility: {
        availability_status: "available",
        minimum_investment_brl_best_estimate: 20_000,
        required_investment_yield_pct_cdi: 80,
      } as never,
    });
    const s = score(card, makeProfile({ avgInvestedBrl: 20_000 }));
    // 20,000 × 13.65% × 20% ÷ 12
    expect(s.requiredInvestmentCostMonthlyBrl).toBe(45.5);
    expect(s.decisionMonthlyValueBrl).toBe(-45.5);
  });

  it("says so when the issuer publishes no rate", () => {
    const s = score(makeCard({ rules: [{ rate: null }] }));
    expect(s.grossRewardMonthlyBrl).toBe(0);
    expect(s.dataQualityNotes.join(" ")).toMatch(/não publica a taxa/);
    expect(s.unpricedRewards).toHaveLength(1);
  });
});

describe("points", () => {
  const card = makeCard({
    rules: [{ kind: "points", rate: 2, unit: "pts_per_usd" }],
    points_program: { id: "latam_pass", expiry: "never" },
  });

  it("the headline uses cash; flights are reported beside it", () => {
    const s = score(card);
    // 4,000 ÷ 5 × 2 = 1,600 points
    expect(s.pointsMonthly).toBe(1_600);
    expect(s.decisionMonthlyValueBrl).toBeCloseTo(1.6 * 23.86, 1);
    expect(s.flightMonthlyValueBrl).toBeCloseTo(1.6 * 30, 1);
    expect(s.decisionLowBrl).toBeLessThan(s.decisionHighBrl);
  });

  it("cashback has one value only", () => {
    const s = score(makeCard({ rules: [{ rate: 1 }] }));
    expect(s.flightMonthlyValueBrl).toBe(s.decisionMonthlyValueBrl);
    expect(s.decisionLowBrl).toBe(s.decisionHighBrl);
  });
});

describe("lounge", () => {
  const card = makeCard({ lounge: { has_lounge_access: true, annual_visits: 4 } });

  it("is reported but not counted until the user says they would pay for it", () => {
    const s = score(card, makeProfile({ travelFrequency: "occasional" }));
    expect(s.loungeVisitsPerYear).toBe(2);
    expect(s.perksMonthlyValueBrl).toBe(0);
    expect(s.decisionMonthlyValueBrl).toBe(0);
  });

  it("uses the value the user gave, limited by the card's visits", () => {
    const preferences = { ...makeProfile().preferences, wantsLounge: true };
    const s = score(
      card,
      makeProfile({ travelFrequency: "frequent", preferences, loungeVisitValueBrl: 150 })
    );
    expect(s.loungeVisitsPerYear).toBe(4);
    expect(s.decisionMonthlyValueBrl).toBe(50);
  });

  it("counts one visit when unlimited access is to a single lounge", () => {
    const visits = (programs: string[]) =>
      score(
        makeCard({ lounge: { has_lounge_access: true, unlimited: true, programs } }),
        makeProfile({ travelFrequency: "frequent" })
      ).loungeVisitsPerYear;
    expect(visits(["Sala VIP Mastercard Black (GRU)"])).toBe(1);
    expect(visits(["Priority Pass"])).toBe(6);
  });

  it("is zero for people who don't fly", () => {
    const preferences = { ...makeProfile().preferences, wantsLounge: true };
    expect(score(card, makeProfile({ preferences })).perksMonthlyValueBrl).toBe(0);
  });
});

describe("paid extras", () => {
  const card = makeCard({
    rules: [{ rate: 1 }, { rate: 3, requires: ["clube_smiles"] }],
    optional_addons: [
      { subscription: "clube_smiles", monthly_cost_brl: 43.7, source_url: "https://example.com" },
    ],
  });

  it("are added only when they pay for themselves", () => {
    expect(score(card, makeProfile({ avgMonthlySpendBrl: 1_000 })).decisionMonthlyValueBrl).toBe(
      10
    );
    expect(score(card).decisionMonthlyValueBrl).toBeCloseTo(120 - 43.7);
  });

  it("cost nothing to people who already subscribe", () => {
    expect(
      score(card, makeProfile({ subscriptions: ["clube_smiles"] })).decisionMonthlyValueBrl
    ).toBe(120);
  });
});

describe("eligibility", () => {
  const withMinimums = (logic?: "any" | "all") =>
    makeCard({
      eligibility: {
        availability_status: "available",
        minimum_income_brl_best_estimate: 15_000,
        minimum_investment_brl_best_estimate: 250_000,
        minimums_logic: logic,
      } as never,
    });

  it("needs both minimums unless the issuer accepts either", () => {
    const highIncome = makeProfile({ monthlySalaryBrl: 20_000 });
    expect(score(withMinimums(), highIncome).eligible).toBe(false);
    expect(score(withMinimums("any"), highIncome).eligible).toBe(true);
    const neither = score(withMinimums("any"));
    expect(neither.eligible).toBe(false);
    expect(neither.eligibilityReasons).toEqual([
      "Exige renda mensal de R$15.000 ou R$250.000 investidos.",
    ]);
  });
});

describe("secured cards", () => {
  it("reward no more spend than the customer has deposited", () => {
    const card = makeCard({
      rules: [{ rate: 3 }],
      eligibility: { availability_status: "available", limit_is_deposit: true } as never,
    });
    const value = (invested: number) =>
      score(card, makeProfile({ avgInvestedBrl: invested })).grossRewardMonthlyBrl;
    expect([value(0), value(1_000), value(50_000)]).toEqual([0, 30, 120]);
  });
});

describe("unknown fee", () => {
  it("is never free, has no break-even and ranks after known fees", () => {
    const unknown = makeCard({ card_stable_id: "unknown", fee: null, rules: [{ rate: 9 }] });
    const known = makeCard({ card_stable_id: "known", fee: 600, rules: [{ rate: 1 }] });
    const ranked = scoreCardValues([unknown, known], makeProfile(), "profile", A);
    expect(ranked.map((s) => s.card.card_stable_id)).toEqual(["known", "unknown"]);
    expect(ranked[1].breakEvenMonthlySpendBrl).toBeNull();
    expect(ranked[1].verdict).toMatch(/Anuidade não informada/);
    expect(ranked[1].scoreDrivers.join(" ")).not.toMatch(/grátis/i);
  });
});

describe("ties", () => {
  it("marks cards whose price ranges overlap, and only those", () => {
    const points = (id: string, rate: number) =>
      makeCard({
        card_stable_id: id,
        rules: [{ kind: "points", rate, unit: "pts_per_usd" }],
        points_program: { id: "smiles", expiry: "never" },
      });
    const ranked = scoreCardValues(
      [points("a", 3), points("b", 2.9), points("c", 1)],
      makeProfile(),
      "profile",
      A
    );
    expect(ranked.map((s) => s.tiedWithPrevious)).toEqual([false, true, false]);
  });
});

describe("FX spread", () => {
  it("every issuer in the spread table exists in the catalog", () => {
    const issuers = new Set(getAllCards().map((card) => card.issuer_id));
    expect(Object.keys(ISSUER_FX_SPREAD).filter((id) => !issuers.has(id))).toEqual([]);
  });

  it("uses the card's number, then an explicit phrase, then the issuer's usual spread", () => {
    expect(fxSpreadForCard(makeCard({ fx: 0 }))).toEqual({ spread: 0, source: "facet" });
    const withNote = (note: string) => {
      const card = makeCard({ issuer_id: "sicredi" });
      card.facets_numeric_or_special.fx_spread_pct = undefined;
      card.facets_numeric_or_special.official_forex_or_iof_note = note;
      return fxSpreadForCard(card);
    };
    expect(withNote("Spread de 2,5% sobre o dólar comercial")).toMatchObject({
      spread: 0.025,
      source: "text",
    });
    expect(withNote("ágio de 40% no câmbio")).toMatchObject({
      spread: 0.01,
      source: "issuer_fallback",
    });
  });
});

function fakeScore(partial: Partial<CardValueScore>): CardValueScore {
  return {
    eligible: true,
    feeKnown: true,
    decisionMonthlyValueBrl: 0,
    score0To100: 0,
    ...partial,
  } as CardValueScore;
}

describe("compareCardValueScores + applyPercentileScores", () => {
  it("orders eligible → known fee → decision value", () => {
    const ineligibleHigh = fakeScore({ eligible: false, decisionMonthlyValueBrl: 999 });
    const unknownFeeHigh = fakeScore({ feeKnown: false, decisionMonthlyValueBrl: 500 });
    const knownLow = fakeScore({ decisionMonthlyValueBrl: 10 });
    const knownHigh = fakeScore({ decisionMonthlyValueBrl: 50 });
    const sorted = [ineligibleHigh, unknownFeeHigh, knownLow, knownHigh].sort(
      compareCardValueScores
    );
    expect(sorted).toEqual([knownHigh, knownLow, unknownFeeHigh, ineligibleHigh]);
  });

  it("score is the percentile among eligible cards; ties share it; ineligible is 0", () => {
    const sorted = [
      fakeScore({ decisionMonthlyValueBrl: 50 }),
      fakeScore({ decisionMonthlyValueBrl: 50 }),
      fakeScore({ decisionMonthlyValueBrl: 10 }),
      fakeScore({ feeKnown: false, decisionMonthlyValueBrl: 80 }),
      fakeScore({ eligible: false, decisionMonthlyValueBrl: 999 }),
    ];
    // 4 elegíveis → índices 0..3: 100, 100 (empate), 100 × (1 − 2/3) = 33, 0.
    expect(applyPercentileScores(sorted).map((s) => s.score0To100)).toEqual([100, 100, 33, 0, 0]);
  });
});
