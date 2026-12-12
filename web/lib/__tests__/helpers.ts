import type { CatalogCard, EarningRule, FeeWaiverRule, UserProfile } from "@/types/cards";

/** A no-frills card for engine tests, so they don't break when real prices change. */
export function makeCard({
  fee = 0,
  rules = [],
  waivers,
  lounge,
  fx = 4,
  ...overrides
}: {
  fee?: number | null;
  rules?: Partial<EarningRule>[];
  waivers?: FeeWaiverRule[];
  lounge?: Partial<CatalogCard["lounge_access"]>;
  fx?: number;
} & Partial<CatalogCard> = {}): CatalogCard {
  return {
    card_stable_id: "test-card",
    display_name: "Cartão de Teste",
    issuer_raw: "Banco Teste",
    issuer_id: "banco-teste",
    network_primary: "Visa",
    variant_band: "Platinum",
    market_segment_guess: "upper_mass",
    ranking_position: 1,
    media: { card_art_url: "" },
    reward_return: { has_cashlike_return: true, earning_summary: "teste", subtypes: [] },
    lounge_access: { has_lounge_access: false, unlimited: false, summary: "", ...lounge },
    facets_boolean: { earn_points_or_miles: false },
    facets_numeric_or_special: {
      annual_fee_brl_best_estimate: fee,
      fx_spread_pct: fx,
      official_forex_or_iof_note: "unknown",
      minimum_income_brl_best_estimate: "unknown",
      minimum_investment_brl_best_estimate: "unknown",
    },
    fee_waiver_rules: waivers,
    characteristics: [],
    ...overrides,
    earning_rules: rules.map((rule) => makeRule(rule)),
  } as CatalogCard;
}

export function makeRule(rule: Partial<EarningRule> = {}): EarningRule {
  return {
    kind: "cashback",
    rate: 1,
    unit: "pct",
    scope: { type: "all" },
    activation: "automatic",
    ...rule,
  } as EarningRule;
}

export function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    monthlySalaryBrl: 10_000,
    avgMonthlySpendBrl: 4_000,
    avgInvestedBrl: 0,
    monthlyInternationalSpendBrl: 0,
    travelFrequency: "none",
    preferences: {
      wantsLounge: false,
      prefersCashback: false,
      prefersPoints: false,
      prefersInvestback: false,
    },
    ...overrides,
  };
}

/** Small seeded generator, so a failing random case can be replayed. */
export function randomFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
  return {
    number: (min: number, max: number) => min + next() * (max - min),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    chance: (p: number) => next() < p,
  };
}
