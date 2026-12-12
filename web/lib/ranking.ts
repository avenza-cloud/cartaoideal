import { scoreCardValues } from "@/lib/card-value";
import type {
  CardScoreMode,
  CardValueAssumptions,
  CardValueScore,
  CatalogCard,
  UserProfile,
} from "@/types/cards";

/** best: all cards by value. cashback / points: only cards that pay that way. */
export type RankingView = "best" | "cashback" | "points";

export interface CurrentCard {
  /** Position among eligible cards for this profile; null when not eligible. */
  rank: number | null;
  score: CardValueScore;
}

export interface Ranking {
  /** Every card, ineligible ones last, in ranking order. */
  all: CardValueScore[];
  eligible: CardValueScore[];
  current: CurrentCard | null;
}

export function rankCards(
  cards: CatalogCard[],
  profile: UserProfile,
  assumptions: CardValueAssumptions,
  mode: CardScoreMode = "profile"
): Ranking {
  const all = scoreCardValues(cards, profile, mode, assumptions);
  const eligible = all.filter((score) => score.eligible);
  const score = all.find((s) => s.card.card_stable_id === profile.currentPrimaryCardId);
  const index = score ? eligible.indexOf(score) : -1;
  return {
    all,
    eligible,
    current: score ? { rank: index >= 0 ? index + 1 : null, score } : null,
  };
}

/** The view the stated preference asks for; mixed preferences keep the full list. */
export function defaultView({ preferences }: UserProfile): RankingView {
  const cashback = preferences.prefersCashback || preferences.prefersInvestback;
  if (preferences.prefersPoints && !cashback) return "points";
  if (cashback && !preferences.prefersPoints) return "cashback";
  return "best";
}

/**
 * Filters a ranking to one kind of reward. Points are ordered by what they are
 * worth on flights, which is how people who collect them use them.
 */
export function applyView(scores: CardValueScore[], view: RankingView): CardValueScore[] {
  if (view === "best") return scores;
  if (view === "cashback") {
    return scores.filter((s) => s.grossRewardMonthlyBrl > 0 && s.pointsMonthly === 0);
  }
  return scores
    .filter((s) => s.pointsMonthly > 0)
    .sort(
      (a, b) =>
        Number(b.feeKnown) - Number(a.feeKnown) || b.flightMonthlyValueBrl - a.flightMonthlyValueBrl
    );
}
