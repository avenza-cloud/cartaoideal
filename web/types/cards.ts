// Facets — flattened format for filtering, LLM calls, and scoring.
// Data shapes derive from the Zod contract in lib/card-schema.ts (the single
// source of truth, validated over the whole catalog in CI); this module
// re-exports them so existing import paths keep working.
import type { z } from "zod";
import type {
  BenefitGroupKeySchema,
  BenefitGroupsSchema,
  CardAvailabilityStatusSchema,
  CardCharacteristicSchema,
  CardEligibilityFacetSchema,
  CardFacetSchema,
  CardFacetsBooleanSchema,
  CardFacetsNumericSchema,
  CardMediaSchema,
  EarningRuleSchema,
  FacetsFileSchema,
  FacetsMetaSchema,
  FeeWaiverRuleCategorySchema,
  FeeWaiverRuleSchema,
  LoungeAccessSchema,
  MarketSegmentSchema,
  PointsProgramIdSchema,
  RewardReturnSchema,
} from "@/lib/card-schema";
import type { SpendTarget, Subscription } from "@/lib/spend-targets";

export type CardFacetsNumeric = z.infer<typeof CardFacetsNumericSchema>;
export type CardFacetsBoolean = z.infer<typeof CardFacetsBooleanSchema>;
export type CardMedia = z.infer<typeof CardMediaSchema>;
export type RewardReturn = z.infer<typeof RewardReturnSchema>;
export type LoungeAccess = z.infer<typeof LoungeAccessSchema>;
export type CardAvailabilityStatus = z.infer<typeof CardAvailabilityStatusSchema>;
export type CardEligibilityFacet = z.infer<typeof CardEligibilityFacetSchema>;
export type BenefitGroupKey = z.infer<typeof BenefitGroupKeySchema>;
export type BenefitGroups = z.infer<typeof BenefitGroupsSchema>;
export type CardCharacteristic = z.infer<typeof CardCharacteristicSchema>;
export type FeeWaiverRuleCategory = z.infer<typeof FeeWaiverRuleCategorySchema>;
export type FeeWaiverRule = z.infer<typeof FeeWaiverRuleSchema>;
export type EarningRule = z.infer<typeof EarningRuleSchema>;
export type PointsProgramId = z.infer<typeof PointsProgramIdSchema>;
export type MarketSegment = z.infer<typeof MarketSegmentSchema>;
export type CardFacet = z.infer<typeof CardFacetSchema>;
export type FacetsMeta = z.infer<typeof FacetsMetaSchema>;
export type FacetsFile = z.infer<typeof FacetsFileSchema>;

// Scoring types
export type TravelFrequency = "none" | "occasional" | "frequent";

/**
 * The part of a card the browser needs to rank and list it. The build script
 * writes exactly these fields to public/cards-index.json; detail pages and the
 * chat keep the full record on the server.
 */
export type CatalogCard = Pick<
  CardFacet,
  | "card_stable_id"
  | "display_name"
  | "issuer_raw"
  | "issuer_id"
  | "network_primary"
  | "variant_band"
  | "market_segment_guess"
  | "ranking_position"
  | "earning_rules"
  | "reward_cap_brl_month"
  | "reward_cap_unpublished"
  | "points_program"
  | "optional_addons"
  | "fee_waiver_rules"
  | "characteristics"
> & {
  media: Pick<CardFacet["media"], "card_art_url">;
  reward_return: Pick<
    CardFacet["reward_return"],
    "has_cashlike_return" | "earning_summary" | "subtypes"
  >;
  lounge_access: Pick<
    CardFacet["lounge_access"],
    | "has_lounge_access"
    | "annual_visits"
    | "unlimited"
    | "programs"
    | "summary"
    | "policy_varies_by_issuer"
    | "condition_monthly_spend_brl"
    | "condition_investment_brl"
    | "condition_logic"
  >;
  eligibility?: Pick<
    NonNullable<CardFacet["eligibility"]>,
    | "availability_status"
    | "minimum_income_brl_best_estimate"
    | "minimum_investment_brl_best_estimate"
    | "recommendation_blocking_unknowns"
    | "minimums_logic"
    | "limit_is_deposit"
    | "required_investment_yield_pct_cdi"
    | "requires_bank_account_claim"
  >;
  facets_boolean: Pick<CardFacet["facets_boolean"], "earn_points_or_miles">;
  facets_numeric_or_special: Pick<
    CardFacet["facets_numeric_or_special"],
    | "annual_fee_brl_best_estimate"
    | "fx_spread_pct"
    | "minimum_income_brl_best_estimate"
    | "minimum_investment_brl_best_estimate"
    | "monthly_fee_brl_after_intro_official_hint"
    | "official_forex_or_iof_note"
  >;
};

/** One thing the user told us about how they spend. Confirmed by them, kept in the browser. */
export interface SpendHabit {
  target: SpendTarget;
  monthlyBrl: number;
  /** 1 = always; lower when the user said "às vezes" about an offer. */
  certainty: number;
  source: "stated" | "estimated";
  /** Bank whose app the habit refers to ("shopping do Nubank"). */
  issuerId?: string;
  /** Rate the user sees in the bank's app, for rewards with no published rate. */
  userRatePct?: number;
}

export interface UserProfile {
  monthlySalaryBrl: number;
  avgMonthlySpendBrl: number;
  avgInvestedBrl: number;
  // Base da compra internacional antes de IOF e spread; o motor adiciona esse custo.
  monthlyInternationalSpendBrl?: number;
  currentPrimaryCardId?: string;
  currentPrimaryCardName?: string;
  travelFrequency: TravelFrequency;
  habits?: SpendHabit[];
  subscriptions?: Subscription[];
  /** What one lounge visit is worth to the user. Counts only with `wantsLounge`. */
  loungeVisitValueBrl?: number;
  preferences: {
    wantsLounge: boolean;
    prefersCashback: boolean;
    prefersPoints: boolean;
    prefersInvestback: boolean;
  };
}

export interface ScoreBreakdown {
  eligibilityMet: boolean;
  feeAffordability: number;
  rewardsMatch: number;
  travelBenefits: number;
  segmentFit: number;
}

export interface HabitGain {
  label: string;
  monthlyBrl: number;
  gainBrl: number;
}

export type CardScoreMode = "default" | "profile";

export interface CardValueAssumptions {
  /** Commercial USD-BRL rate (buy side), refreshed hourly. */
  usdBrl: number;
  iof: number;
  loungeVisitValueBrl: number;
  cdiAnnual: number;
}

export interface CardValueComponent {
  key: string;
  label: string;
  valueBrl: number;
  normalizedContribution: number;
  explanation: string;
  dataQualityNote?: string;
}

export interface CardValueScore {
  card: CatalogCard;
  mode: CardScoreMode;
  eligible: boolean;
  eligibilityReasons: string[];
  score0To100: number;
  rankReason: string;
  feeAppliedReason: string;
  roiMultiple: number | null;
  feeBurdenPctOfAnnualSpend: number | null;
  scoreDrivers: string[];
  /**
   * The number that decides: monthly reward in cash terms, minus fee and
   * international costs. Ranking, verdict and comparison all use it.
   */
  decisionMonthlyValueBrl: number;
  /** Same number with the lowest and highest cash price found for the points. */
  decisionLowBrl: number;
  decisionHighBrl: number;
  /** Overlaps the range of the card right above it in the ranking. */
  tiedWithPrevious: boolean;
  /** Same number if the points are used on flights. Equal to the decision for cashback. */
  flightMonthlyValueBrl: number;
  /** False when the fee is not published: ranked last, never shown as free. */
  feeKnown: boolean;
  effectiveMonthlyFeeBrl: number;
  effectiveAnnualFeeBrl: number;
  grossRewardMonthlyBrl: number;
  flightRewardMonthlyBrl: number;
  pointsMonthly: number;
  /** Lounge visits this profile would use in a year. */
  loungeVisitsPerYear: number;
  /** What those visits are worth a month at the reference price. */
  loungeReferenceMonthlyBrl: number;
  /** Part of it counted in the decision: zero unless the user values lounges. */
  perksMonthlyValueBrl: number;
  internationalMonthlyCostBrl: number;
  /** Yield given up a month on money the card requires to be invested. */
  requiredInvestmentCostMonthlyBrl: number;
  habitGains: HabitGain[];
  unpricedRewards: { label: string; note?: string }[];
  breakEvenMonthlySpendBrl: number | null;
  verdict: string;
  components: CardValueComponent[];
  assumptions: CardValueAssumptions;
  dataQualityNotes: string[];
}

export interface CardScore {
  card: CatalogCard;
  totalScore: number;
  breakdown: ScoreBreakdown;
  valueScore?: CardValueScore;
}

// Filter params for the /api/cards endpoint
export interface CardFilters {
  segment?: MarketSegment;
  network?: string;
  lounge?: boolean;
  cashback?: boolean;
  points?: boolean;
  investback?: boolean;
  rewardReturn?: boolean;
  zeroFee?: boolean;
  maxFee?: number;
  search?: string;
  feeWaiverByInvestment?: boolean;
}
