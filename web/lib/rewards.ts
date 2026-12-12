import { POINT_EXPIRY_LOSS, POINT_VALUES, RULE_ACTIVATION } from "@/lib/assumptions";
import {
  MERCHANTS,
  SPEND_CATEGORIES,
  SPEND_CATEGORY_IDS,
  spendTargetLabel,
  type SpendTarget,
  type Subscription,
} from "@/lib/spend-targets";
import type { CatalogCard, EarningRule, HabitGain, SpendHabit, UserProfile } from "@/types/cards";

/**
 * Turns monthly spend into reward money. Spend is cut into slices (a store, a
 * category, international, everything else) that never add up to more than the
 * total; each slice then goes to the card's best-paying rule until that rule's
 * cap is reached, and the rest falls to the next best.
 */

export interface SpendSlice {
  target: SpendTarget | null;
  international: boolean;
  monthlyBrl: number;
  /** Chance that a special rate really applies to this spend (0–1). */
  certainty: number;
  /** Where the number came from: the user, or the national average split. */
  source: "stated" | "estimated";
  issuerId?: string;
  userRatePct?: number;
}

/** What a point is worth: turned into cash (low/high) or used on flights. */
export type PointBasis = "cash" | "cash_low" | "cash_high" | "flights";

export interface RewardLine {
  rule: EarningRule;
  slice: SpendSlice;
  spendBrl: number;
  valueBrl: number;
  points: number;
}

export interface RewardResult {
  totalBrl: number;
  points: number;
  lines: RewardLine[];
}

export interface RewardContext {
  usdBrl: number;
  basis: PointBasis;
  /** Subscriptions counted as held, on top of the ones in the profile. */
  extraSubscriptions?: Subscription[];
  today?: string;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** R$ per point for this card, after the share of points people let expire. */
export function pointValueBrl(card: CatalogCard, basis: PointBasis): number {
  const program = POINT_VALUES[card.points_program?.id ?? "bank_program"];
  const perThousand = {
    cash_low: program.cash_low,
    cash_high: program.cash_high,
    cash: (program.cash_low + program.cash_high) / 2,
    flights: (program.flight_low + program.flight_high) / 2,
  }[basis];
  const kept = card.points_program?.expiry === "never" ? 1 : 1 - POINT_EXPIRY_LOSS;
  return (perThousand / 1000) * kept;
}

/** Rules this profile can use today: tier, investment, dates, subscriptions. */
export function applicableRules(
  card: CatalogCard,
  profile: UserProfile,
  context: RewardContext
): EarningRule[] {
  const spend = Math.max(0, profile.avgMonthlySpendBrl);
  const invested = Math.max(0, profile.avgInvestedBrl);
  const investedUsd = invested / context.usdBrl;
  const today = context.today ?? todayIso();
  const held = new Set([...(profile.subscriptions ?? []), ...(context.extraSubscriptions ?? [])]);
  return card.earning_rules.filter(
    (rule) =>
      spend >= (rule.min_monthly_spend_brl ?? 0) &&
      spend < (rule.max_monthly_spend_brl ?? Infinity) &&
      invested >= (rule.min_invested_brl ?? 0) &&
      invested < (rule.max_invested_brl ?? Infinity) &&
      investedUsd >= (rule.min_invested_usd ?? 0) &&
      investedUsd < (rule.max_invested_usd ?? Infinity) &&
      today >= (rule.valid_from ?? "") &&
      today <= (rule.valid_until ?? "9999-12-31") &&
      (rule.requires ?? []).every((id) => held.has(id))
  );
}

/**
 * Spend slices for a profile. Stated habits come first and are scaled down if
 * they exceed domestic spend; what is left follows the national average split.
 */
export function spendSlices(profile: UserProfile): SpendSlice[] {
  const total = Math.max(0, profile.avgMonthlySpendBrl);
  const international = Math.min(Math.max(0, profile.monthlyInternationalSpendBrl ?? 0), total);
  const domestic = total - international;
  const slices: SpendSlice[] = [];
  if (international > 0) {
    slices.push({
      target: null,
      international: true,
      monthlyBrl: international,
      certainty: 1,
      source: "stated",
    });
  }

  const habits = (profile.habits ?? []).filter((habit) => habit.monthlyBrl > 0);
  const stated = habits.reduce((sum, habit) => sum + habit.monthlyBrl, 0);
  const scale = stated > domestic && stated > 0 ? domestic / stated : 1;
  for (const habit of habits) slices.push(sliceFromHabit(habit, scale));

  const rest = domestic - stated * scale;
  if (rest <= 0) return slices;
  // A category the user described is already covered; don't estimate it again.
  const described = new Set(
    habits.map((habit) =>
      habit.target.type === "merchant" ? MERCHANTS[habit.target.id].category : habit.target.id
    )
  );
  // Shares are of all domestic spend, so describing one habit doesn't move the
  // estimate for the others, unless there isn't enough spend left to cover them.
  const open = SPEND_CATEGORY_IDS.filter(
    (id) => SPEND_CATEGORIES[id].defaultShare > 0 && !described.has(id)
  );
  const wanted = open.reduce((sum, id) => sum + domestic * SPEND_CATEGORIES[id].defaultShare, 0);
  const fit = wanted > rest ? rest / wanted : 1;
  let assigned = 0;
  for (const id of open) {
    const monthlyBrl = domestic * SPEND_CATEGORIES[id].defaultShare * fit;
    slices.push({
      target: { type: "category", id },
      international: false,
      monthlyBrl,
      certainty: 1,
      source: "estimated",
    });
    assigned += monthlyBrl;
  }
  slices.push({
    target: null,
    international: false,
    monthlyBrl: Math.max(0, rest - assigned),
    certainty: 1,
    source: "estimated",
  });
  return slices;
}

function sliceFromHabit(habit: SpendHabit, scale: number): SpendSlice {
  return {
    target: habit.target,
    international: false,
    monthlyBrl: habit.monthlyBrl * scale,
    certainty: Math.min(1, Math.max(0, habit.certainty)),
    source: "stated",
    issuerId: habit.issuerId,
    userRatePct: habit.userRatePct,
  };
}

function ruleCovers(rule: EarningRule, slice: SpendSlice): boolean {
  const { scope } = rule;
  if (scope.type === "all") return true;
  if (slice.international) return scope.type === "international";
  if (scope.type === "domestic") return true;
  if (scope.type === "international" || !slice.target) return false;
  if (scope.type === slice.target.type && scope.id === slice.target.id) return true;
  return (
    scope.type === "category" &&
    slice.target.type === "merchant" &&
    MERCHANTS[slice.target.id].category === scope.id
  );
}

const isSpecific = (rule: EarningRule) =>
  rule.scope.type === "category" || rule.scope.type === "merchant" || rule.scope.type === "channel";

/** Rate in use: the published one, or the one the user read in the bank's app. */
function rateFor(rule: EarningRule, slice: SpendSlice, card: CatalogCard): number {
  if (rule.rate !== null) return rule.rate;
  const sameIssuer = !slice.issuerId || slice.issuerId === card.issuer_id;
  return isSpecific(rule) && sameIssuer ? (slice.userRatePct ?? 0) : 0;
}

export function computeRewards(
  card: CatalogCard,
  profile: UserProfile,
  context: RewardContext
): RewardResult {
  const rules = applicableRules(card, profile, context);
  const perPoint = pointValueBrl(card, context.basis);
  const pointsPerBrl = (rule: EarningRule, rate: number) =>
    rule.unit === "pts_per_usd" ? rate / context.usdBrl : rule.unit === "pts_per_brl" ? rate : 0;
  const valuePerBrl = (rule: EarningRule, rate: number) =>
    rule.unit === "pct" ? rate / 100 : pointsPerBrl(rule, rate) * perPoint;

  // Spend each rule can still take before its cap, shared by all slices.
  const room = new Map<EarningRule, number>();
  const lines: RewardLine[] = [];
  // Specific slices first, so a capped store rule isn't used up by an estimate.
  const slices = spendSlices(profile).sort(
    (a, b) => Number(b.source === "stated") - Number(a.source === "stated")
  );

  for (const slice of slices) {
    const options = rules
      .filter((rule) => ruleCovers(rule, slice))
      .map((rule) => {
        const rate = rateFor(rule, slice, card);
        return { rule, rate, value: valuePerBrl(rule, rate) };
      })
      .filter((option) => option.value > 0)
      .sort((a, b) => b.value - a.value);

    let left = slice.monthlyBrl;
    for (const { rule, rate, value } of options) {
      if (left <= 0) break;
      if (!room.has(rule)) {
        room.set(
          rule,
          Math.min(
            rule.cap_spend_brl_month ?? Infinity,
            rule.cap_brl_month === undefined ? Infinity : rule.cap_brl_month / value
          )
        );
      }
      // Uncertain offers take only their expected share; the rest earns the next rate.
      const chance = isSpecific(rule)
        ? Math.min(slice.certainty, RULE_ACTIVATION[rule.activation])
        : 1;
      const spendBrl = Math.min(left * chance, room.get(rule) ?? 0);
      if (spendBrl <= 0) continue;
      room.set(rule, (room.get(rule) ?? 0) - spendBrl);
      left -= spendBrl;
      lines.push({
        rule,
        slice,
        spendBrl,
        valueBrl: spendBrl * value,
        points: spendBrl * pointsPerBrl(rule, rate),
      });
    }
  }

  const sum = lines.reduce((total, line) => total + line.valueBrl, 0);
  const totalBrl = Math.min(sum, card.reward_cap_brl_month ?? Infinity);
  return { totalBrl, points: lines.reduce((total, line) => total + line.points, 0), lines };
}

/**
 * Extra reais each stated habit brings on this card, compared with spending the
 * same money without a store or category rule.
 */
export function habitGains(
  card: CatalogCard,
  profile: UserProfile,
  context: RewardContext
): HabitGain[] {
  const habits = profile.habits ?? [];
  if (habits.length === 0) return [];
  const full = computeRewards(card, profile, context).totalBrl;
  return habits.flatMap((habit) => {
    const without = habits.map((h) => (h === habit ? { ...h, certainty: 0 } : h));
    const gainBrl = full - computeRewards(card, { ...profile, habits: without }, context).totalBrl;
    if (gainBrl < 0.005) return [];
    return [{ label: spendTargetLabel(habit.target), monthlyBrl: habit.monthlyBrl, gainBrl }];
  });
}

/** Rewards with no published rate, except those whose rate the user entered. */
export function unpricedRewards(
  card: CatalogCard,
  profile: Pick<UserProfile, "habits">
): { label: string; note?: string }[] {
  const slices = (profile.habits ?? []).map((habit) => sliceFromHabit(habit, 1));
  return card.earning_rules.flatMap((rule) => {
    if (rule.rate !== null) return [];
    if (slices.some((slice) => ruleCovers(rule, slice) && rateFor(rule, slice, card) > 0))
      return [];
    const { scope } = rule;
    const label =
      scope.type === "category" || scope.type === "merchant" || scope.type === "channel"
        ? spendTargetLabel(scope as SpendTarget)
        : "Retorno geral";
    return [{ label, note: rule.note }];
  });
}
