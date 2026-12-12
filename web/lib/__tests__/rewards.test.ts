import { describe, expect, it } from "vitest";
import { POINT_EXPIRY_LOSS, POINT_VALUES } from "@/lib/assumptions";
import {
  applicableRules,
  computeRewards,
  habitGains,
  pointValueBrl,
  spendSlices,
  unpricedRewards,
} from "@/lib/rewards";
import { CHANNEL_IDS, MERCHANT_IDS, SPEND_CATEGORY_IDS } from "@/lib/spend-targets";
import type { CatalogCard, EarningRule, SpendHabit, UserProfile } from "@/types/cards";
import { makeCard, makeProfile, randomFrom } from "./helpers";

const CTX = { usdBrl: 5, basis: "cash", today: "2026-12-12" } as const;
const amazon = { type: "merchant", id: "amazon" } as const;

function habit(overrides: Partial<SpendHabit> = {}): SpendHabit {
  return { target: amazon, monthlyBrl: 500, certainty: 1, source: "stated", ...overrides };
}

const total = (card: CatalogCard, profile: UserProfile) =>
  computeRewards(card, profile, CTX).totalBrl;

describe("spendSlices", () => {
  it("splits spend by the national average when the user said nothing", () => {
    const slices = spendSlices(makeProfile({ avgMonthlySpendBrl: 1_000 }));
    expect(slices.find((s) => s.target?.id === "supermercado")?.monthlyBrl).toBeCloseTo(310);
    expect(slices.every((s) => s.source === "estimated")).toBe(true);
    expect(slices.reduce((sum, s) => sum + s.monthlyBrl, 0)).toBeCloseTo(1_000);
  });

  it("uses the stated amount and stops estimating that category", () => {
    const slices = spendSlices(makeProfile({ habits: [habit()] }));
    expect(slices.find((s) => s.target?.id === "amazon")?.monthlyBrl).toBe(500);
    expect(slices.some((s) => s.target?.id === "compras_online")).toBe(false);
  });

  it("scales habits down when they exceed domestic spend", () => {
    const slices = spendSlices(
      makeProfile({
        avgMonthlySpendBrl: 1_000,
        monthlyInternationalSpendBrl: 200,
        habits: [habit({ monthlyBrl: 1_600 })],
      })
    );
    expect(slices.find((s) => s.international)?.monthlyBrl).toBe(200);
    expect(slices.find((s) => s.target?.id === "amazon")?.monthlyBrl).toBe(800);
  });
});

describe("computeRewards", () => {
  const amazonCard = makeCard({
    rules: [{ rate: 1 }, { rate: 5, scope: amazon, requires: ["amazon_prime"] }],
  });

  it("pays the store rate only on what is spent there, and only to subscribers", () => {
    const profile = makeProfile({ habits: [habit()] });
    expect(total(amazonCard, profile)).toBeCloseTo(40);
    // 500 × 5% + 3,500 × 1%
    expect(total(amazonCard, { ...profile, subscriptions: ["amazon_prime"] })).toBeCloseTo(60);
  });

  it("a store counts for its category rule, not the other way round", () => {
    const byCategory = makeCard({
      rules: [{ rate: 2, scope: { type: "category", id: "compras_online" } }],
    });
    expect(total(byCategory, makeProfile({ habits: [habit()] }))).toBeCloseTo(10);
    const byStore = makeCard({ rules: [{ rate: 2, scope: amazon }] });
    expect(total(byStore, makeProfile())).toBe(0);
  });

  it("sends spend above a cap to the next best rule", () => {
    const capped = makeCard({
      rules: [{ rate: 1 }, { rate: 5, scope: amazon, cap_brl_month: 10 }],
    });
    // R$10 covers R$200 at 5%; the other 3,800 earn 1%.
    expect(total(capped, makeProfile({ habits: [habit()] }))).toBeCloseTo(48);
  });

  it("applies the card-level cap last", () => {
    const card = makeCard({ rules: [{ rate: 3 }], reward_cap_brl_month: 50 });
    expect(total(card, makeProfile())).toBe(50);
  });

  it("weighs offers that are not certain", () => {
    const card = makeCard({ rules: [{ rate: 10, scope: amazon, activation: "intermittent" }] });
    expect(total(card, makeProfile({ habits: [habit()] }))).toBeCloseTo(12.5);
    expect(total(card, makeProfile({ habits: [habit({ certainty: 0.1 })] }))).toBeCloseTo(5);
  });

  it("picks the rule for the spend, investment and date of the profile", () => {
    const card = makeCard({
      rules: [
        { rate: 0.5, max_monthly_spend_brl: 3_000 },
        { rate: 1, min_monthly_spend_brl: 3_000 },
        { rate: 3, min_invested_brl: 20_000 },
        { rate: 9, valid_until: "2026-12-11" },
        { rate: 9, valid_from: "2027-01-01" },
      ],
    });
    expect(total(card, makeProfile({ avgMonthlySpendBrl: 2_000 }))).toBeCloseTo(10);
    expect(total(card, makeProfile({ avgMonthlySpendBrl: 3_000 }))).toBeCloseTo(30);
    expect(total(card, makeProfile({ avgInvestedBrl: 20_000 }))).toBeCloseTo(120);
    expect(applicableRules(card, makeProfile(), CTX)).toHaveLength(1);
  });

  it("values points by program, minus the share that expires", () => {
    const rules: Partial<EarningRule>[] = [{ kind: "points", rate: 2, unit: "pts_per_usd" }];
    const livelo = makeCard({ rules, points_program: { id: "livelo", expiry: "expires" } });
    const result = computeRewards(livelo, makeProfile(), CTX);
    expect(result.points).toBeCloseTo(1_600);
    expect(result.totalBrl).toBeCloseTo(
      1.6 * POINT_VALUES.livelo.cash_low * (1 - POINT_EXPIRY_LOSS)
    );
    const lasting = makeCard({ rules, points_program: { id: "livelo", expiry: "never" } });
    expect(pointValueBrl(lasting, "cash")).toBeGreaterThan(pointValueBrl(livelo, "cash"));
    expect(pointValueBrl(livelo, "flights")).toBeGreaterThan(pointValueBrl(livelo, "cash"));
  });

  it("treats international spend apart", () => {
    const card = makeCard({
      rules: [
        { rate: 1, scope: { type: "domestic" } },
        { rate: 2, scope: { type: "international" } },
      ],
    });
    expect(total(card, makeProfile({ monthlyInternationalSpendBrl: 1_000 }))).toBeCloseTo(50);
  });
});

describe("rewards without a published rate", () => {
  const shopping = { type: "channel", id: "shopping_app" } as const;
  const card = makeCard({
    issuer_id: "nubank",
    rules: [{ rate: 1 }, { rate: null, scope: shopping, note: "Varia por loja" }],
  });

  it("are listed, and worth nothing until the user enters the rate", () => {
    expect(unpricedRewards(card, makeProfile())).toEqual([
      { label: "Shopping no app do banco", note: "Varia por loja" },
    ]);
    const profile = makeProfile({ habits: [habit({ target: shopping })] });
    expect(total(card, profile)).toBeCloseTo(40);
    const rated = habit({ target: shopping, issuerId: "nubank", userRatePct: 4 });
    expect(total(card, { ...profile, habits: [rated] })).toBeCloseTo(55);
    expect(unpricedRewards(card, { habits: [rated] })).toEqual([]);
  });

  it("use the user's rate only on the bank they named", () => {
    const rated = habit({ target: shopping, issuerId: "inter", userRatePct: 4 });
    expect(total(card, makeProfile({ habits: [rated] }))).toBeCloseTo(40);
  });
});

describe("habitGains", () => {
  it("reports exactly the extra rate on the stated amount", () => {
    const card = makeCard({ rules: [{ rate: 1 }, { rate: 5, scope: amazon }] });
    expect(habitGains(card, makeProfile({ habits: [habit()] }), CTX)).toEqual([
      { label: "Amazon", monthlyBrl: 500, gainBrl: expect.closeTo(20) },
    ]);
  });

  it("is empty for cards without a matching rule, whose value doesn't change", () => {
    const card = makeCard({ rules: [{ rate: 1 }] });
    const profile = makeProfile({ habits: [habit()] });
    expect(habitGains(card, profile, CTX)).toEqual([]);
    expect(total(card, profile)).toBeCloseTo(total(card, makeProfile()));
  });
});

// The three properties proved in proofs/CardValue.lean, checked here on the real code.
describe("properties on 2,000 random cards and profiles", () => {
  function randomCase(seed: number) {
    const r = randomFrom(seed);
    const target = () => {
      const type = r.pick(["category", "merchant", "channel"] as const);
      const ids = { category: SPEND_CATEGORY_IDS, merchant: MERCHANT_IDS, channel: CHANNEL_IDS };
      return { type, id: r.pick(ids[type]) } as SpendHabit["target"];
    };
    const scopes: (() => EarningRule["scope"])[] = [
      () => ({ type: "all" }),
      () => ({ type: "domestic" }),
      () => ({ type: "international" }),
      target,
    ];
    const rules = Array.from({ length: Math.floor(r.number(1, 7)) }, (): Partial<EarningRule> => {
      const points = r.chance(0.4);
      return {
        kind: points ? "points" : "cashback",
        unit: points ? "pts_per_usd" : "pct",
        rate: r.number(0, 8),
        scope: r.pick(scopes)(),
        activation: r.pick(["automatic", "opt_in", "intermittent"] as const),
        cap_brl_month: r.chance(0.4) ? r.number(1, 200) : undefined,
        cap_spend_brl_month: r.chance(0.2) ? r.number(50, 5_000) : undefined,
      };
    });
    const spend = r.number(0, 30_000);
    const profile = makeProfile({
      avgMonthlySpendBrl: spend,
      monthlyInternationalSpendBrl: r.chance(0.3) ? r.number(0, spend * 1.5) : 0,
      habits: Array.from({ length: Math.floor(r.number(0, 5)) }, () => ({
        target: target(),
        monthlyBrl: r.number(0, 8_000),
        certainty: r.number(0, 1),
        source: "stated" as const,
      })),
    });
    const cap = r.chance(0.3) ? r.number(10, 500) : undefined;
    return { card: makeCard({ rules, reward_cap_brl_month: cap }), profile, cap };
  }

  it("never rewards more spend than there is, and never passes a cap", () => {
    for (let seed = 1; seed <= 2_000; seed++) {
      const { card, profile, cap } = randomCase(seed);
      const slices = spendSlices(profile);
      const sliced = slices.reduce((sum, s) => sum + s.monthlyBrl, 0);
      expect(sliced, `seed ${seed}`).toBeCloseTo(profile.avgMonthlySpendBrl, 4);

      const { lines, totalBrl } = computeRewards(card, profile, CTX);
      const rewarded = lines.reduce((sum, line) => sum + line.spendBrl, 0);
      expect(rewarded, `seed ${seed}`).toBeLessThanOrEqual(profile.avgMonthlySpendBrl + 1e-6);
      for (const rule of card.earning_rules) {
        const own = lines.filter((line) => line.rule === rule);
        const value = own.reduce((sum, line) => sum + line.valueBrl, 0);
        const spent = own.reduce((sum, line) => sum + line.spendBrl, 0);
        expect(value, `seed ${seed}`).toBeLessThanOrEqual((rule.cap_brl_month ?? Infinity) + 1e-6);
        expect(spent, `seed ${seed}`).toBeLessThanOrEqual(
          (rule.cap_spend_brl_month ?? Infinity) + 1e-6
        );
      }
      expect(totalBrl, `seed ${seed}`).toBeLessThanOrEqual((cap ?? Infinity) + 1e-6);
      expect(totalBrl).toBeGreaterThanOrEqual(0);
    }
  });

  it("never pays less when total spend grows and habits stay the same", () => {
    for (let seed = 1; seed <= 2_000; seed++) {
      const { card, profile } = randomCase(seed);
      const more = { ...profile, avgMonthlySpendBrl: profile.avgMonthlySpendBrl + 500 };
      expect(total(card, more), `seed ${seed}`).toBeGreaterThanOrEqual(total(card, profile) - 1e-6);
    }
  });
});
