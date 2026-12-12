import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCardTools, resolveToolProfile } from "@/lib/ai-tools";
import {
  compareCardValueScores,
  DEFAULT_VALUE_ASSUMPTIONS,
  fxSpreadForCard,
  scoreCardInContext,
  scoreCardValue,
  scoreCardValues,
} from "@/lib/card-value";
import { getAllCards, getCardById } from "@/lib/cards";
import { evaluateFeeWaiver, extractFeeWaiverRules } from "@/lib/fee-waiver";
import { scoreCards } from "@/lib/scoring";
import type {
  CardFacet,
  CardValueAssumptions,
  CatalogCard,
  CardValueScore,
  UserProfile,
} from "@/types/cards";

const REF: UserProfile = {
  monthlySalaryBrl: 8000,
  avgMonthlySpendBrl: 3000,
  avgInvestedBrl: 50000,
  monthlyInternationalSpendBrl: 0,
  travelFrequency: "occasional",
  preferences: {
    wantsLounge: false,
    prefersCashback: false,
    prefersPoints: true,
    prefersInvestback: false,
  },
};
const A: CardValueAssumptions = { ...DEFAULT_VALUE_ASSUMPTIONS, usdBrl: 4.96 };

const ID = {
  nubankUV: "nubank-nubank-ultravioleta-3de87a375e",
  c6Black: "c6-bank-c6-mastercard-black-42584fec91",
  golSmilesInfinite: "bradesco-bradesco-gol-smiles-visa-infinite-18c34f9e87",
} as const;

function card(id: string): CardFacet {
  const found = getCardById(id);
  if (!found) throw new Error(`card ${id} missing from catalog`);
  return found;
}

function score(id: string, profile: UserProfile = REF, assumptions = A): CardValueScore {
  return scoreCardValue(card(id), profile, "profile", assumptions);
}

describe("ranking consistency", () => {
  const ranked = scoreCardValues(getAllCards(), REF, "profile", A);

  it("score never increases down the ranking", () => {
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i].score0To100).toBeLessThanOrEqual(ranked[i - 1].score0To100);
    }
  });

  it("decision value never increases within each (eligible, feeKnown) group", () => {
    for (let i = 1; i < ranked.length; i++) {
      const prev = ranked[i - 1];
      const cur = ranked[i];
      if (prev.eligible === cur.eligible && prev.feeKnown === cur.feeKnown) {
        expect(cur.decisionMonthlyValueBrl).toBeLessThanOrEqual(prev.decisionMonthlyValueBrl);
      }
    }
  });

  it("ineligible cards score exactly 0, in the list and alone", () => {
    const ineligible = ranked.filter((s) => !s.eligible);
    expect(ineligible.length).toBeGreaterThan(0);
    expect(ineligible.every((s) => s.score0To100 === 0)).toBe(true);
    expect(scoreCardValue(ineligible[0].card, REF, "profile", A).score0To100).toBe(0);
  });

  it("scoreCardInContext gives the same score and value as the full ranking", () => {
    const fromRanking = ranked.find((s) => s.card.card_stable_id === ID.c6Black)!;
    const inContext = scoreCardInContext(card(ID.c6Black), getAllCards(), REF, A);
    expect(inContext.score0To100).toBe(fromRanking.score0To100);
    expect(inContext.decisionMonthlyValueBrl).toBe(fromRanking.decisionMonthlyValueBrl);
  });

  it("scoreCards (API/chat ranking) keeps the same order and score", () => {
    const viaScoring = scoreCards(getAllCards(), REF, A);
    const eligible = ranked.filter((s) => s.eligible);
    expect(viaScoring.map((s) => s.card.card_stable_id)).toEqual(
      eligible.map((s) => s.card.card_stable_id)
    );
    expect(viaScoring.map((s) => Math.round(s.totalScore * 100))).toEqual(
      eligible.map((s) => s.score0To100)
    );
  });
});

describe("fee waivers — one evaluation for score, badges and chat", () => {
  it("text-only 'dois dos seguintes critérios' sets min_conditions", () => {
    const rules = extractFeeWaiverRules(
      "100% de isenção ao cumprir dois dos seguintes critérios: faturas acima de R$ 8 mil, investimentos acima de R$ 50 mil."
    );
    expect(rules.length).toBeGreaterThanOrEqual(2);
    expect(rules.every((r) => r.min_conditions === 2)).toBe(true);
    expect(
      evaluateFeeWaiver(rules, 1000, { avgMonthlySpendBrl: 9000, avgInvestedBrl: 0 })
        .effectiveAnnualFee
    ).toBe(1000);
    expect(
      evaluateFeeWaiver(rules, 1000, { avgMonthlySpendBrl: 9000, avgInvestedBrl: 60000 })
        .effectiveAnnualFee
    ).toBe(0);
  });

  it("partial investment waivers apply (discount_pct)", () => {
    const rules = [
      {
        category: "investment" as const,
        threshold_brl: 100_000,
        full_waiver: false,
        discount_pct: 50,
        description: "50% com R$ 100 mil investidos",
        raw_text: "x",
      },
    ];
    expect(
      evaluateFeeWaiver(rules, 1000, { avgMonthlySpendBrl: 0, avgInvestedBrl: 100_000 })
        .effectiveAnnualFee
    ).toBe(500);
    expect(
      evaluateFeeWaiver(rules, 1000, { avgMonthlySpendBrl: 0, avgInvestedBrl: 99_999 })
        .effectiveAnnualFee
    ).toBe(1000);
  });
});

describe("chat parity", () => {
  type ToolLike = { execute?: (input: unknown, options: unknown) => unknown };
  async function run<T>(t: unknown, input: unknown): Promise<T> {
    const exec = (t as ToolLike).execute;
    if (!exec) throw new Error("tool without execute");
    return (await exec(input, { toolCallId: "test", messages: [] })) as T;
  }
  interface ComparePayload {
    cards: Array<{ id: string; valorEstimado: { valorLiquidoMensal: number; pontuacao: number } }>;
    delta: { valorLiquidoMensal: number } | null;
    vencedor: { id: string } | null;
    perfilUsado: {
      gastoMensal: number;
      investido: number;
      perfilPadrao: boolean;
      dolarComercial: number;
    };
  }
  const ids = [ID.golSmilesInfinite, ID.c6Black, ID.nubankUV];

  it("compare winner equals the compareCardValueScores winner (same profile and rate)", async () => {
    const live = { ...A, usdBrl: 5.5 };
    const tools = createCardTools(REF, live);
    const out = await run<ComparePayload>(tools.compareCards, { cardIds: ids });
    const expected = ids
      .map((id) => scoreCardInContext(card(id), getAllCards(), REF, live))
      .sort(compareCardValueScores)[0];
    expect(out.vencedor?.id).toBe(expected.card.card_stable_id);
    for (const c of out.cards) {
      const s = scoreCardInContext(card(c.id), getAllCards(), REF, live);
      expect(c.valorEstimado.valorLiquidoMensal).toBe(s.decisionMonthlyValueBrl);
      expect(c.valorEstimado.pontuacao).toBe(s.score0To100);
    }
    expect(out.perfilUsado.dolarComercial).toBe(5.5);
    // O câmbio ao vivo muda o valor de quem pontua por dólar.
    expect(out.cards[0].valorEstimado.valorLiquidoMensal).not.toBe(
      score(ID.golSmilesInfinite).decisionMonthlyValueBrl
    );
  });

  it("tool input overrides the saved profile field by field", async () => {
    const resolved = resolveToolProfile({ avgMonthlySpendBrl: 10_000 }, REF);
    expect(resolved.profile.avgMonthlySpendBrl).toBe(10_000);
    expect(resolved.profile.avgInvestedBrl).toBe(50_000);
    expect(resolved.profile.preferences.prefersPoints).toBe(true);
    expect(resolved.isDefault).toBe(false);

    const tools = createCardTools(REF, A);
    const out = await run<ComparePayload>(tools.compareCards, {
      cardIds: ids,
      profile: { avgMonthlySpendBrl: 10_000 },
    });
    expect(out.perfilUsado.gastoMensal).toBe(10_000);
    expect(out.perfilUsado.investido).toBe(50_000);
    const expectedC6 = scoreCardInContext(card(ID.c6Black), getAllCards(), resolved.profile, A);
    expect(out.cards[1].valorEstimado.valorLiquidoMensal).toBe(expectedC6.decisionMonthlyValueBrl);
  });

  it("flags the default reference profile when nothing was given", async () => {
    const tools = createCardTools(null, A);
    const out = await run<ComparePayload>(tools.compareCards, { cardIds: ids });
    expect(out.perfilUsado.perfilPadrao).toBe(true);
    const rank = await run<{ erro?: string }>(tools.rankCardsForProfile, {});
    expect(rank.erro).toBe("Perfil financeiro não informado");
  });

  it("rankCardsForProfile ranks with the merged profile", async () => {
    const tools = createCardTools(REF, A);
    const out = await run<Array<{ id: string; pontuacao: number }>>(tools.rankCardsForProfile, {
      avgMonthlySpendBrl: 10_000,
    });
    const expected = scoreCards(getAllCards(), { ...REF, avgMonthlySpendBrl: 10_000 }, A).slice(
      0,
      6
    );
    expect(out.map((o) => o.id)).toEqual(expected.map((e) => e.card.card_stable_id));
  });
});

describe("catalog", () => {
  it("every card has a finite value and an FX spread between 0 and 10%", () => {
    const broken = scoreCardValues(getAllCards(), REF, "profile", A).filter((s) => {
      const { spread } = fxSpreadForCard(s.card);
      return !Number.isFinite(s.decisionMonthlyValueBrl) || spread < 0 || spread > 0.1;
    });
    expect(broken.map((s) => s.card.card_stable_id)).toEqual([]);
  });

  it("the browser index scores every card exactly like the full record", () => {
    const index = JSON.parse(readFileSync("public/data/cards-index.json", "utf8")).cards;
    const wantsLounge = { ...REF, preferences: { ...REF.preferences, wantsLounge: true } };
    const values = (cards: CatalogCard[]) =>
      scoreCardValues(cards, wantsLounge, "profile", A).map((s) => [
        s.card.card_stable_id,
        s.decisionMonthlyValueBrl,
        s.eligible,
        s.loungeVisitsPerYear,
        s.effectiveAnnualFeeBrl,
      ]);
    expect(values(index)).toEqual(values(getAllCards()));
  });
});
