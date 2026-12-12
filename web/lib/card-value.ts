import {
  ANNUAL_TRIPS_BY_TRAVEL_FREQUENCY,
  DEFAULT_FX_SPREAD,
  DEFAULT_VALUE_ASSUMPTIONS,
  FALLBACK_LOUNGE_VISITS_PREMIUM,
  FALLBACK_LOUNGE_VISITS_STANDARD,
  ISSUER_FX_SPREAD,
  MAX_FX_SPREAD,
  POINT_VALUES,
} from "@/lib/assumptions";
import {
  describeFeeWaiverCondition,
  evaluateFeeWaiver,
  feeWaiverRulesForCard,
} from "@/lib/fee-waiver";
import {
  computeRewards,
  habitGains,
  unpricedRewards,
  type PointBasis,
  type RewardResult,
} from "@/lib/rewards";
import { SUBSCRIPTIONS, type Subscription } from "@/lib/spend-targets";
import type {
  CardCharacteristic,
  CatalogCard,
  CardScoreMode,
  CardValueAssumptions,
  CardValueComponent,
  CardValueScore,
  UserProfile,
} from "@/types/cards";

/** Ordem canônica: elegíveis, depois anuidade conhecida, depois valor de decisão. */
export function compareCardValueScores(a: CardValueScore, b: CardValueScore): number {
  if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
  if (a.feeKnown !== b.feeKnown) return a.feeKnown ? -1 : 1;
  return b.decisionMonthlyValueBrl - a.decisionMonthlyValueBrl;
}

/**
 * Score 0–100 = percentil do valor de decisão entre os cartões elegíveis do
 * conjunto. Segue sempre a ordem do ranking; inelegíveis recebem 0.
 * Espera a lista já ordenada por `compareCardValueScores`.
 */
export function applyPercentileScores(sorted: CardValueScore[]): CardValueScore[] {
  const eligible = sorted.filter((s) => s.eligible);
  const n = eligible.length;
  return sorted.map((s) => {
    if (!s.eligible) return { ...s, score0To100: 0 };
    if (n <= 1) return { ...s, score0To100: 100 };
    // Empates recebem o mesmo percentil (o do primeiro com aquele valor).
    const firstIndex = eligible.findIndex(
      (e) => e.feeKnown === s.feeKnown && e.decisionMonthlyValueBrl === s.decisionMonthlyValueBrl
    );
    return { ...s, score0To100: Math.round(100 * (1 - firstIndex / (n - 1))) };
  });
}

export { DEFAULT_VALUE_ASSUMPTIONS } from "@/lib/assumptions";

export const DEFAULT_SCORING_PROFILE: UserProfile = {
  monthlySalaryBrl: 8000,
  avgMonthlySpendBrl: 3000,
  avgInvestedBrl: 0,
  monthlyInternationalSpendBrl: 0,
  travelFrequency: "occasional",
  preferences: {
    wantsLounge: false,
    prefersCashback: false,
    prefersPoints: false,
    prefersInvestback: false,
  },
};

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function characteristicsByKey(card: CatalogCard, key: string): CardCharacteristic[] {
  return (card.characteristics ?? []).filter((item) => item.key === key);
}

function parseBrlAmounts(text: string): number[] {
  return [...text.matchAll(/R\$\s*([\d.]+(?:,\d+)?)/gi)]
    .map((match) => Number(match[1].replace(/\./g, "").replace(",", ".")))
    .filter((value) => Number.isFinite(value));
}

function formatBrl(value: number): string {
  return `R$${value.toLocaleString("pt-BR")}`;
}

function getMinimumInvestment(card: CatalogCard): number | "unknown" {
  const facet = card.facets_numeric_or_special.minimum_investment_brl_best_estimate;
  if (typeof facet === "number") return facet;
  return card.eligibility?.minimum_investment_brl_best_estimate ?? "unknown";
}

function getMinimumIncome(card: CatalogCard): number | "unknown" {
  const facet = card.facets_numeric_or_special.minimum_income_brl_best_estimate;
  if (typeof facet === "number") return facet;
  return card.eligibility?.minimum_income_brl_best_estimate ?? "unknown";
}

function evaluateEligibility(
  card: CatalogCard,
  profile: UserProfile
): { eligible: boolean; reasons: string[]; notes: string[] } {
  const reasons: string[] = [];
  const notes: string[] = [];
  const minInvestment = getMinimumInvestment(card);
  const minIncome = getMinimumIncome(card);
  const availability = card.eligibility?.availability_status ?? "unknown";

  const lacksInvestment =
    typeof minInvestment === "number" && profile.avgInvestedBrl < minInvestment;
  const lacksIncome = typeof minIncome === "number" && profile.monthlySalaryBrl < minIncome;
  const eitherIsEnough =
    card.eligibility?.minimums_logic === "any" &&
    typeof minInvestment === "number" &&
    typeof minIncome === "number";
  const meetsMinimums = eitherIsEnough
    ? !(lacksInvestment && lacksIncome)
    : !lacksInvestment && !lacksIncome;

  if (eitherIsEnough && !meetsMinimums) {
    reasons.push(
      `Exige renda mensal de ${formatBrl(minIncome)} ou ${formatBrl(minInvestment)} investidos.`
    );
  } else if (!eitherIsEnough) {
    if (lacksInvestment) {
      reasons.push(`Exige investimento mínimo de ${formatBrl(minInvestment)}.`);
    }
    if (lacksIncome) reasons.push(`Exige renda mensal mínima de ${formatBrl(minIncome)}.`);
  }

  if (availability === "unavailable") {
    reasons.push("Produto marcado como indisponível/descontinuado.");
  } else if (availability === "invite_only") {
    notes.push(
      "Produto disponível apenas por convite; sugerido como referência, não como elegibilidade garantida."
    );
  } else if (availability === "private_or_segment_restricted") {
    const hasStructuredGate = typeof minInvestment === "number" || typeof minIncome === "number";
    if (!hasStructuredGate || !meetsMinimums) {
      reasons.push("Produto marcado como restrito a segmento/private banking.");
    } else {
      notes.push(
        "Produto restrito a segmento/private banking; elegibilidade final pode depender de convite/análise do emissor."
      );
    }
  }

  const blocksOnUnknown =
    card.eligibility?.recommendation_blocking_unknowns === true &&
    minInvestment === "unknown" &&
    minIncome === "unknown";
  if (blocksOnUnknown) {
    if (availability === "invite_only" || availability === "private_or_segment_restricted") {
      notes.push(
        "Elegibilidade crítica não estruturada; mantenha como sugestão restrita para análise manual."
      );
    } else {
      reasons.push("Elegibilidade crítica não estruturada; removido de recomendações automáticas.");
    }
  }

  if (card.eligibility?.requires_bank_account_claim === true) {
    notes.push("Exige conta/correntista no emissor; o perfil atual não coleta esse dado.");
  }

  return { eligible: reasons.length === 0, reasons, notes };
}

function parseConditionalAmount(text: string, pattern: RegExp): number | null {
  const match = pattern.exec(normalizeText(text));
  if (!match?.[1]) return null;
  const parsed = Number(match[1].replace(/\./g, "").replace(",", "."));
  const suffix = match[2] ?? "";
  const multiplier = /milh/.test(suffix) ? 1_000_000 : /mil/.test(suffix) ? 1_000 : 1;
  return Number.isFinite(parsed) ? parsed * multiplier : null;
}

function parseSpendThreshold(text: string): number | null {
  const value = parseConditionalAmount(
    text,
    /(?:gasto|fatura|compras|despesas)[^\d]*(?:mensal|mes|m[eê]s)?[^\d]*(\d[\d.]*,\d{2}|\d[\d.]*)(?:\s*(milhoes|milhao|mil))?/
  );
  return value === null ? null : value;
}

function parseInvestmentThreshold(text: string): number | null {
  return parseConditionalAmount(
    text,
    /(?:invest|patrimonio|aplicac)[^\d]*(\d[\d.]*,\d{2}|\d[\d.]*)(?:\s*(milhoes|milhao|mil))?/
  );
}

function parseAmountBeforeKeyword(text: string, keywordPattern: string): number | null {
  const normalized = normalizeText(text);
  const match = new RegExp(
    `r\\$\\s*(\\d[\\d.]*,\\d{2}|\\d[\\d.]*)(?:\\s*(milhoes|milhao|mil))?[^.;|]{0,80}${keywordPattern}`
  ).exec(normalized);
  if (!match?.[1]) return null;
  const parsed = Number(match[1].replace(/\./g, "").replace(",", "."));
  const suffix = match[2] ?? "";
  const multiplier = /milh/.test(suffix) ? 1_000_000 : /mil/.test(suffix) ? 1_000 : 1;
  return Number.isFinite(parsed) ? parsed * multiplier : null;
}

function parseSpendThresholdAnyOrder(text: string): number | null {
  return (
    parseAmountBeforeKeyword(text, "(?:gasto|fatura|compras|despesas)") ?? parseSpendThreshold(text)
  );
}

function parseInvestmentThresholdAnyOrder(text: string): number | null {
  return (
    parseAmountBeforeKeyword(text, "(?:invest|patrimonio|aplicac)") ??
    parseInvestmentThreshold(text)
  );
}

// ─── Anuidade ──────────────────────────────────────────────────────────────

export interface AnnualFeeBase {
  /** Anuidade nominal anual usada como base do cálculo (0 quando desconhecida). */
  baseAnnualFeeBrl: number;
  /** Verdadeiro quando há valor numérico ou um valor lido com segurança do texto da anuidade. */
  known: boolean;
  note?: string;
}

function annualFeeTexts(card: CatalogCard): string[] {
  return [
    ...characteristicsByKey(card, "annual_fee"),
    ...characteristicsByKey(card, "annual_fee_detail"),
  ].map((item) => `${item.value} ${item.details ?? ""}`);
}

/** Lê "R$ 1.155/ano" ou "12x de R$ 96,25" do texto da anuidade. Mensal sem anual vira ×12. */
function annualFeeFromText(card: CatalogCard): number | null {
  const texts = annualFeeTexts(card);
  const amounts = texts.flatMap((text) => parseBrlAmounts(text)).filter((n) => n > 0);
  if (amounts.length === 0) return null;
  const joined = normalizeText(texts.join(" "));
  const monthlyOnly = /\/\s*mes|por mes|mensal/.test(joined) && !/ano|anual|\d+x/.test(joined);
  const max = Math.max(...amounts);
  return monthlyOnly ? max * 12 : max;
}

/**
 * Anuidade base do cartão e se ela é conhecida. `null`, "unknown" e
 * "variable_pricing_claim" só viram anuidade conhecida quando o texto da
 * anuidade traz o valor; senão `known` é falso e o cartão nunca é "grátis".
 */
export function resolveAnnualFeeBase(card: CatalogCard): AnnualFeeBase {
  const raw = card.facets_numeric_or_special.annual_fee_brl_best_estimate;
  if (typeof raw === "number" && raw > 0) return { baseAnnualFeeBrl: raw, known: true };

  const fromText = annualFeeFromText(card);
  if (typeof raw === "number") {
    // Facet R$0 com isenção por gasto: a anuidade cobrada está no texto.
    const hasSpendWaiver = feeWaiverRulesForCard(card).some(
      (rule) => rule.category === "monthly_spend" && typeof rule.threshold_brl === "number"
    );
    if (hasSpendWaiver && fromText !== null) {
      return {
        baseAnnualFeeBrl: fromText,
        known: true,
        note: "Anuidade base inferida dos campos textuais (facet numérico inconsistente com regra de isenção por gasto).",
      };
    }
    return { baseAnnualFeeBrl: 0, known: true };
  }

  if (fromText !== null) {
    return {
      baseAnnualFeeBrl: fromText,
      known: true,
      note: `Anuidade não estruturada; usado o valor do texto da anuidade (${formatBrl(roundMoney(fromText))}/ano).`,
    };
  }
  const monthlyHint = card.facets_numeric_or_special.monthly_fee_brl_after_intro_official_hint;
  if (typeof monthlyHint === "number" && monthlyHint > 0) {
    return {
      baseAnnualFeeBrl: monthlyHint * 12,
      known: true,
      note: `Anuidade não estruturada; usada a mensalidade oficial (${formatBrl(monthlyHint)} × 12).`,
    };
  }
  return {
    baseAnnualFeeBrl: 0,
    known: false,
    note: "Anuidade não informada: o cálculo usa R$0, o cartão não é tratado como gratuito e fica abaixo dos cartões com anuidade conhecida.",
  };
}

function uniqueConditions(rules: Parameters<typeof describeFeeWaiverCondition>[0][]): string {
  return [...new Set(rules.map(describeFeeWaiverCondition))].join(" ou ");
}

function computeEffectiveAnnualFee(
  card: CatalogCard,
  profile: UserProfile
): { annualFee: number; feeKnown: boolean; reason: string; notes: string[] } {
  const base = resolveAnnualFeeBase(card);
  const notes: string[] = base.note ? [base.note] : [];
  if (!base.known) {
    return {
      annualFee: 0,
      feeKnown: false,
      reason: "Anuidade não informada pelo emissor; não tratada como gratuita.",
      notes,
    };
  }
  if (base.baseAnnualFeeBrl <= 0) {
    return { annualFee: 0, feeKnown: true, reason: "Sem anuidade.", notes };
  }

  let nominalFee = base.baseAnnualFeeBrl;
  const conditionalAnnualFee = characteristicsByKey(card, "annual_fee_condition")
    .map((item) => `${item.value} ${item.details ?? ""}`)
    .find((text) => /correntista/i.test(text));
  if (conditionalAnnualFee && card.eligibility?.requires_bank_account_claim === true) {
    const accountHolderFee = Math.min(...parseBrlAmounts(conditionalAnnualFee));
    if (
      Number.isFinite(accountHolderFee) &&
      accountHolderFee > 0 &&
      accountHolderFee < nominalFee
    ) {
      nominalFee = accountHolderFee;
      notes.push("Anuidade de correntista aplicada por condição estruturada.");
    }
  }

  // Mesma avaliação usada pelas badges e pelo chat (lib/fee-waiver.ts).
  const rules = feeWaiverRulesForCard(card);
  const waiver = evaluateFeeWaiver(rules, nominalFee, profile);
  const effectiveFee = waiver.effectiveAnnualFee;
  if (waiver.appliedRules.length > 0) {
    const conditions = waiver.appliedRules.map(describeFeeWaiverCondition).join(" e ");
    notes.push(
      effectiveFee === 0
        ? `Isenção de anuidade aplicada: o perfil atende ${conditions}.`
        : `Desconto de anuidade aplicado: o perfil atende ${conditions}.`
    );
  } else if (waiver.unmetRules.length > 0) {
    const grouped = waiver.unmetRules.some((rule) => (rule.min_conditions ?? 1) > 1);
    notes.push(
      grouped
        ? `Isenção exige cumprir ${Math.max(...rules.map((r) => r.min_conditions ?? 1))} critérios (${uniqueConditions(rules.filter((r) => (r.min_conditions ?? 1) > 1))}); o perfil não atende, anuidade cheia aplicada.`
        : `Isenção/desconto exige ${uniqueConditions(waiver.unmetRules)}; o perfil não atende, anuidade cheia aplicada.`
    );
  } else if (waiver.notEvaluableRules.length > 0 || waiver.unknownEffectRules.length > 0) {
    notes.push(
      "Há condição de isenção que o perfil não permite avaliar (assinatura, chave Pix, limite ou desconto sem valor); anuidade cheia aplicada."
    );
  }

  const reason =
    effectiveFee === 0
      ? `Anuidade de R$${roundMoney(base.baseAnnualFeeBrl).toLocaleString("pt-BR")} isenta pela condição que o perfil atende.`
      : effectiveFee < base.baseAnnualFeeBrl
        ? `Anuidade efetiva de R$${roundMoney(effectiveFee).toLocaleString("pt-BR")} após regra estruturada.`
        : "Sem regra de isenção atendida por este perfil; anuidade cheia aplicada.";

  return { annualFee: effectiveFee, feeKnown: true, reason, notes };
}

// ─── Câmbio ────────────────────────────────────────────────────────────────

function issuerSpreadFallback(card: CatalogCard): number {
  return ISSUER_FX_SPREAD[card.issuer_id] ?? DEFAULT_FX_SPREAD;
}

/** Textos que falam de câmbio: a nota de IOF/câmbio e a característica `forex_spread`. */
function forexTexts(card: CatalogCard): string[] {
  return [
    card.facets_numeric_or_special.official_forex_or_iof_note,
    ...characteristicsByKey(card, "forex_spread").map(
      (item) => `${item.label} ${item.value} ${item.details ?? ""}`
    ),
  ].filter((text) => text.trim() !== "" && text.trim() !== "unknown");
}

// A palavra spread/ágio colada ao percentual: "spread internacional 0%", "0% de spread".
const EXPLICIT_SPREAD_PATTERNS = [
  /(?:spread|[aá]gio)\b[^\d%.;|]{0,30}?(\d+(?:[,.]\d+)?)\s*%/i,
  /(\d+(?:[,.]\d+)?)\s*%\s*(?:de\s+)?(?:spread|[aá]gio)\b/i,
];

/**
 * Spread cambial do cartão, em fração (0,04 = 4%), sempre em [0, MAX_FX_SPREAD].
 * Ordem: `fx_spread_pct` nos dados → frase explícita de spread → fallback do emissor.
 */
export function fxSpreadForCard(card: CatalogCard): {
  spread: number;
  source: "facet" | "text" | "issuer_fallback";
  note?: string;
} {
  const facet = card.facets_numeric_or_special.fx_spread_pct;
  if (typeof facet === "number" && Number.isFinite(facet)) {
    return { spread: clamp(facet / 100, 0, MAX_FX_SPREAD), source: "facet" };
  }
  for (const text of forexTexts(card)) {
    for (const pattern of EXPLICIT_SPREAD_PATTERNS) {
      const match = pattern.exec(text);
      if (!match) continue;
      const value = Number(match[1].replace(",", ".")) / 100;
      if (Number.isFinite(value) && value >= 0 && value <= MAX_FX_SPREAD) {
        return { spread: value, source: "text" };
      }
    }
  }
  return {
    spread: issuerSpreadFallback(card),
    source: "issuer_fallback",
    note: "Spread cambial do cartão não informado; usado o valor típico do emissor.",
  };
}

function effectiveIofRate(card: CatalogCard, assumptions: CardValueAssumptions): number {
  const text = normalizeText(forexTexts(card).join(" "));
  // Some banks refund part of the tax: "IOF efetivo de 1,1%".
  const refunded = text.match(/iof efetivo de (\d+(?:[.,]\d+)?)\s*%/);
  if (refunded) return Number(refunded[1].replace(",", ".")) / 100;
  if (/iof\s*zero|zero\s*(?:de\s*)?iof|\b0\s*%\s*(?:de\s*)?iof|sem\s+iof/.test(text)) return 0;
  return assumptions.iof;
}

// ─── Benefícios de viagem ──────────────────────────────────────────────────

/** Viagens de avião por ano pela frequência declarada; "não viajo" = 0. */
function estimateAnnualTravelDemand(profile: UserProfile): number {
  return ANNUAL_TRIPS_BY_TRAVEL_FREQUENCY[profile.travelFrequency ?? "none"];
}

function fallbackAnnualLoungeCap(card: CatalogCard): { visits: number; note: string } {
  const variant = normalizeText(card.variant_band);
  const segment = card.market_segment_guess;
  const visits =
    /black|infinite|centurion/.test(variant) || segment === "ultra_premium" || segment === "premium"
      ? FALLBACK_LOUNGE_VISITS_PREMIUM
      : FALLBACK_LOUNGE_VISITS_STANDARD;
  return {
    visits,
    note: `Acessos VIP sem limite anual estruturado; usado fallback conservador de ${visits} acesso${visits === 1 ? "" : "s"}/ano para ${card.variant_band}.`,
  };
}

function estimateAnnualLoungeVisits(
  profile: UserProfile,
  card: CatalogCard
): { visits: number; note?: string } {
  if (!card.lounge_access.has_lounge_access) return { visits: 0 };

  const demand = estimateAnnualTravelDemand(profile);
  if (demand <= 0) return { visits: 0 };
  if (typeof card.lounge_access.annual_visits === "number") {
    return { visits: Math.min(demand, card.lounge_access.annual_visits) };
  }

  if (card.lounge_access.unlimited) {
    const programsNorm = normalizeText((card.lounge_access.programs ?? []).join(" "));
    const hasGlobalNetwork =
      /(loungekey|priority pass|visa airport companion|dragon\s*pass|mastercard airport|centurion|brb vip)/.test(
        programsNorm
      );
    if (!hasGlobalNetwork) {
      return {
        visits: Math.min(demand, FALLBACK_LOUNGE_VISITS_STANDARD),
        note: `Acesso ilimitado só em salas de um banco, companhia ou aeroporto; contamos ${FALLBACK_LOUNGE_VISITS_STANDARD} uso por ano.`,
      };
    }
    return { visits: demand };
  }

  const fallback = fallbackAnnualLoungeCap(card);
  return {
    visits: Math.min(demand, fallback.visits),
    note: fallback.note,
  };
}

function loungeConditionText(card: CatalogCard): string {
  return [
    card.lounge_access.summary,
    ...characteristicsByKey(card, "lounge_visits").map(
      (item) => `${item.value} ${item.details ?? ""}`
    ),
  ].join(" ");
}

function hasLoungeGate(
  card: CatalogCard,
  profile: UserProfile
): { allowed: boolean; note?: string } {
  if (!card.lounge_access.has_lounge_access) return { allowed: false };

  const la = card.lounge_access;
  const spendThreshold =
    la.condition_monthly_spend_brl ?? parseSpendThresholdAnyOrder(loungeConditionText(card));
  const investmentThreshold =
    la.condition_investment_brl ?? parseInvestmentThresholdAnyOrder(loungeConditionText(card));
  const isOr = la.condition_logic === "or";
  const hasGate = spendThreshold !== null || investmentThreshold !== null;
  if (!hasGate) return { allowed: true };

  const passesSpend = spendThreshold === null || profile.avgMonthlySpendBrl >= spendThreshold;
  const passesInvestment =
    investmentThreshold === null || profile.avgInvestedBrl >= investmentThreshold;

  const passes = isOr ? passesSpend || passesInvestment : passesSpend && passesInvestment;
  if (passes) return { allowed: true };

  if (isOr) {
    return {
      allowed: false,
      note: `Benefício de sala VIP não valorizado porque exige ${spendThreshold !== null ? `gasto mensal de ${formatBrl(spendThreshold)}` : ""}${spendThreshold !== null && investmentThreshold !== null ? " ou " : ""}${investmentThreshold !== null ? `investimento de ${formatBrl(investmentThreshold)}` : ""}.`,
    };
  }

  const missing = [
    spendThreshold !== null && !passesSpend ? `gasto mensal de ${formatBrl(spendThreshold)}` : null,
    investmentThreshold !== null && !passesInvestment
      ? `investimento de ${formatBrl(investmentThreshold)}`
      : null,
  ].filter(Boolean);

  return {
    allowed: false,
    note: `Benefício de sala VIP não valorizado porque exige ${missing.join(" e ")}.`,
  };
}

function makeComponent(
  key: string,
  label: string,
  valueBrl: number,
  explanation: string,
  dataQualityNote?: string
): CardValueComponent {
  return {
    key,
    label,
    valueBrl: roundMoney(valueBrl),
    normalizedContribution: clamp(valueBrl / 300, -1, 1),
    explanation,
    dataQualityNote,
  };
}

/** "R$1.234,5" / "-R$13,17": sinal fora do símbolo. */
function signedBrl(value: number): string {
  const rounded = roundMoney(value);
  return `${rounded < 0 ? "-" : ""}R$${Math.abs(rounded).toLocaleString("pt-BR")}`;
}

interface RewardChoice {
  result: RewardResult;
  addons: Subscription[];
  addonCostMonthly: number;
}

/**
 * Rewards with and without each paid extra the card offers (e.g. Clube Smiles).
 * The extra is charged only when the card is worth more with it, and is free
 * for people who already subscribe.
 */
function bestRewards(
  card: CatalogCard,
  profile: UserProfile,
  assumptions: CardValueAssumptions,
  basis: PointBasis
): RewardChoice {
  const context = { usdBrl: assumptions.usdBrl, basis };
  let best: RewardChoice = {
    result: computeRewards(card, profile, context),
    addons: [],
    addonCostMonthly: 0,
  };
  for (const addon of card.optional_addons ?? []) {
    if (profile.subscriptions?.includes(addon.subscription)) continue;
    const result = computeRewards(card, profile, {
      ...context,
      extraSubscriptions: [addon.subscription],
    });
    const gain = result.totalBrl - addon.monthly_cost_brl;
    if (gain > best.result.totalBrl - best.addonCostMonthly) {
      best = { result, addons: [addon.subscription], addonCostMonthly: addon.monthly_cost_brl };
    }
  }
  return best;
}

/** Yield given up on money the card requires in a product that pays below CDI. */
function requiredInvestmentCost(card: CatalogCard, assumptions: CardValueAssumptions): number {
  const required = getMinimumInvestment(card);
  const yieldPct = card.eligibility?.required_investment_yield_pct_cdi;
  if (typeof required !== "number" || yieldPct === undefined || yieldPct >= 100) return 0;
  return (required * assumptions.cdiAnnual * (1 - yieldPct / 100)) / 12;
}

/**
 * Value of a card for a profile, in reais a month. `decisionMonthlyValueBrl` is
 * the number that ranks: rewards in cash terms, minus fee and international
 * costs. Lounges count only when the user says they would pay for them, and the
 * value of points used on flights is reported beside it, never inside it.
 *
 * `score0To100` here is the percentile in a set of one card. For the score shown
 * on screen use `scoreCardValues` or `scoreCardInContext`.
 */
export function scoreCardValue(
  card: CatalogCard,
  declared: UserProfile = DEFAULT_SCORING_PROFILE,
  mode: CardScoreMode = "profile",
  assumptions: CardValueAssumptions = DEFAULT_VALUE_ASSUMPTIONS
): CardValueScore {
  // On a secured card nobody spends more than what they left deposited.
  const limited =
    card.eligibility?.limit_is_deposit && declared.avgMonthlySpendBrl > declared.avgInvestedBrl;
  const profile = limited
    ? { ...declared, avgMonthlySpendBrl: Math.max(0, declared.avgInvestedBrl) }
    : declared;
  const eligibility = evaluateEligibility(card, profile);
  const fee = computeEffectiveAnnualFee(card, profile);
  const feeMonthly = fee.annualFee / 12;
  const totalSpend = Math.max(0, profile.avgMonthlySpendBrl);

  const cash = bestRewards(card, profile, assumptions, "cash");
  const cashLow = bestRewards(card, profile, assumptions, "cash_low");
  const cashHigh = bestRewards(card, profile, assumptions, "cash_high");
  const flights = bestRewards(card, profile, assumptions, "flights");
  const net = (choice: RewardChoice) => choice.result.totalBrl - choice.addonCostMonthly;

  const annualTrips = estimateAnnualTravelDemand(profile);
  const loungeGate =
    annualTrips > 0 ? hasLoungeGate(card, profile) : { allowed: false as const, note: undefined };
  const lounge = loungeGate.allowed
    ? estimateAnnualLoungeVisits(profile, card)
    : { visits: 0, note: undefined };
  const visitValue = profile.loungeVisitValueBrl ?? assumptions.loungeVisitValueBrl;
  const loungeReference = (lounge.visits * visitValue) / 12;
  const perks = profile.preferences.wantsLounge ? loungeReference : 0;

  // International spend is part of total spend, never more than it.
  const declaredInternational = Math.max(0, profile.monthlyInternationalSpendBrl ?? 0);
  const internationalSpend = Math.min(declaredInternational, totalSpend);
  const spread = fxSpreadForCard(card);
  const iof = effectiveIofRate(card, assumptions);
  const internationalCost = internationalSpend * ((1 + spread.spread) * (1 + iof) - 1);
  const investmentCost = requiredInvestmentCost(card, assumptions);

  const costs = feeMonthly + internationalCost + investmentCost;
  const valueWith = (choice: RewardChoice) => roundMoney(net(choice) + perks - costs);
  const decision = valueWith(cash);
  const flightValue = Math.max(decision, valueWith(flights));

  // Fee and perks are fixed; rewards and international cost scale with spend.
  const variableRate = totalSpend > 0 ? (cash.result.totalBrl - internationalCost) / totalSpend : 0;
  const fixedGap = feeMonthly + investmentCost + cash.addonCostMonthly - perks;
  const breakEven = !fee.feeKnown
    ? null
    : fixedGap <= 0
      ? 0
      : variableRate > 0
        ? roundMoney(fixedGap / variableRate)
        : null;

  const hasRatedRule = card.earning_rules.some((rule) => rule.rate !== null);
  const points = cash.result.points;
  const program = POINT_VALUES[card.points_program?.id ?? "bank_program"];
  const brlText = (value: number) => roundMoney(value).toLocaleString("pt-BR");
  const pointPrice =
    program.cash_low === program.cash_high
      ? `R$${brlText(program.cash_low)}`
      : `R$${brlText(program.cash_low)} a R$${brlText(program.cash_high)}`;
  const addonNotes = cash.addons.map(
    (id) =>
      `${SUBSCRIPTIONS[id].label}: somados ${formatBrl(cash.addonCostMonthly)}/mês, porque a taxa maior compensa a assinatura.`
  );
  const missingRateNote =
    !hasRatedRule && card.earning_rules.length > 0
      ? "O emissor não publica a taxa de retorno; o cálculo considera R$0."
      : undefined;

  const dataQualityNotes = [
    ...eligibility.notes,
    ...fee.notes,
    ...addonNotes,
    missingRateNote,
    limited
      ? `O limite deste cartão é o valor que você deixa depositado; a conta usa até ${formatBrl(profile.avgMonthlySpendBrl)} de gasto por mês, o que você informou ter investido.`
      : undefined,
    card.reward_cap_unpublished
      ? "O retorno tem um teto mensal que o emissor mostra só no app. A conta não desconta esse teto, então o valor real pode ser menor."
      : undefined,
    points > 0 && program.basis === "estimated"
      ? `Não há cotação direta para ${program.label}; usado o valor da Livelo como referência.`
      : undefined,
    loungeGate.note,
    lounge.note,
    declaredInternational > internationalSpend
      ? `Gasto internacional informado (${formatBrl(declaredInternational)}) maior que o gasto total; limitado a ${formatBrl(internationalSpend)}.`
      : undefined,
    internationalSpend > 0 ? spread.note : undefined,
  ].filter((note): note is string => Boolean(note));

  const rewardText =
    points > 0
      ? `${Math.round(points).toLocaleString("pt-BR")} pontos/mês (${program.label}, ${pointPrice} por mil em dinheiro${
          card.points_program?.expiry === "never" ? "" : ", já descontados os que costumam expirar"
        }).`
      : cash.result.totalBrl > 0
        ? "Cashback sobre o gasto, regra por regra."
        : (missingRateNote ?? "Sem retorno para este gasto.");
  const loungeText =
    lounge.visits === 0
      ? "Nenhum acesso a sala VIP para este perfil."
      : profile.preferences.wantsLounge
        ? `${brlText(lounge.visits)} acessos/ano × ${formatBrl(visitValue)} ÷ 12.`
        : `${brlText(lounge.visits)} acessos/ano disponíveis. Fora da conta, porque você não disse que pagaria por sala VIP.`;

  const components = [
    makeComponent(
      "rewards",
      "Retorno estimado",
      net(cash),
      rewardText,
      missingRateNote ?? addonNotes[0]
    ),
    makeComponent("perks", "Sala VIP", perks, loungeText, loungeGate.note ?? lounge.note),
    makeComponent(
      "fee",
      "Mensalidade efetiva",
      -feeMonthly,
      fee.feeKnown
        ? "Anuidade dividida por 12, após isenções."
        : "Anuidade não informada: considerada R$0 no cálculo, pode ser maior.",
      fee.feeKnown ? undefined : "Anuidade não informada pelo emissor."
    ),
    makeComponent(
      "international",
      "Custo internacional",
      -internationalCost,
      "IOF e spread cambial sobre o gasto internacional.",
      internationalSpend > 0 ? spread.note : undefined
    ),
  ];
  if (investmentCost > 0) {
    components.push(
      makeComponent(
        "required_investment",
        "Rendimento que você deixa de ganhar",
        -investmentCost,
        "O cartão exige dinheiro em um produto que rende menos que o CDI."
      )
    );
  }

  const scoreDrivers = [
    `Valor esperado: ${signedBrl(decision)}/mês`,
    ...(flightValue - decision >= 1
      ? [`Se usar os pontos em passagens: ${signedBrl(flightValue)}/mês`]
      : []),
    fee.feeKnown
      ? `Anuidade efetiva: R$${brlText(fee.annualFee)}/ano`
      : "Anuidade: não informada (calculada como R$0, pode ser maior)",
    `Retorno: R$${brlText(net(cash))}/mês`,
    ...(internationalCost > 0 ? [`Custo internacional: -R$${brlText(internationalCost)}/mês`] : []),
  ];

  const rankReason = !eligibility.eligible
    ? `Bloqueado por elegibilidade: ${eligibility.reasons.join(" ")}`
    : !fee.feeKnown
      ? `Anuidade não informada: listado depois dos cartões com anuidade conhecida. Sem contar a anuidade, valor esperado de ${signedBrl(decision)}/mês.`
      : decision >= 0
        ? `Valor esperado de ${signedBrl(decision)}/mês após anuidade e custos.`
        : `Custa ${signedBrl(-decision)}/mês a mais do que devolve, após anuidade e custos.`;
  const verdict = !eligibility.eligible
    ? "Não elegível com o perfil informado."
    : !fee.feeKnown
      ? "Anuidade não informada: confirme o custo com o emissor antes de decidir."
      : decision > 0 && totalSpend > 0 && decision / totalSpend >= 0.01
        ? "Forte candidato para este perfil."
        : decision >= 0
          ? "Pode compensar, dependendo do uso real."
          : "Custa mais do que devolve neste perfil.";

  return {
    card,
    mode,
    eligible: eligibility.eligible,
    eligibilityReasons: eligibility.reasons,
    score0To100: eligibility.eligible ? 100 : 0,
    rankReason,
    feeAppliedReason: fee.reason,
    roiMultiple: fee.annualFee > 0 ? roundMoney((decision * 12) / fee.annualFee) : null,
    feeBurdenPctOfAnnualSpend:
      totalSpend > 0 ? roundMoney((fee.annualFee / (totalSpend * 12)) * 100) : null,
    scoreDrivers,
    decisionMonthlyValueBrl: decision,
    decisionLowBrl: Math.min(decision, valueWith(cashLow)),
    decisionHighBrl: Math.max(decision, valueWith(cashHigh)),
    tiedWithPrevious: false,
    flightMonthlyValueBrl: flightValue,
    feeKnown: fee.feeKnown,
    effectiveMonthlyFeeBrl: roundMoney(feeMonthly),
    effectiveAnnualFeeBrl: roundMoney(fee.annualFee),
    grossRewardMonthlyBrl: roundMoney(net(cash)),
    flightRewardMonthlyBrl: roundMoney(Math.max(net(cash), net(flights))),
    pointsMonthly: Math.round(points),
    loungeVisitsPerYear: lounge.visits,
    loungeReferenceMonthlyBrl: roundMoney(loungeReference),
    perksMonthlyValueBrl: roundMoney(perks),
    internationalMonthlyCostBrl: roundMoney(internationalCost),
    requiredInvestmentCostMonthlyBrl: roundMoney(investmentCost),
    habitGains: habitGains(card, profile, {
      usdBrl: assumptions.usdBrl,
      basis: "cash",
      extraSubscriptions: cash.addons,
    }),
    unpricedRewards: unpricedRewards(card, profile),
    breakEvenMonthlySpendBrl: breakEven,
    verdict,
    components,
    assumptions,
    dataQualityNotes,
  };
}

/** Marks cards whose price range overlaps the one right above: too close to call. */
function markTies(sorted: CardValueScore[]): CardValueScore[] {
  return sorted.map((score, i) => {
    const above = sorted[i - 1];
    const tied =
      above !== undefined &&
      above.eligible === score.eligible &&
      above.feeKnown === score.feeKnown &&
      score.decisionHighBrl >= above.decisionLowBrl;
    return tied ? { ...score, tiedWithPrevious: true } : score;
  });
}

/** Pontua, ordena (`compareCardValueScores`) e aplica o score percentil. */
export function scoreCardValues(
  cards: CatalogCard[],
  profile: UserProfile = DEFAULT_SCORING_PROFILE,
  mode: CardScoreMode = "profile",
  assumptions: CardValueAssumptions = DEFAULT_VALUE_ASSUMPTIONS
): CardValueScore[] {
  return applyPercentileScores(
    markTies(
      cards
        .map((card) => scoreCardValue(card, profile, mode, assumptions))
        .sort(compareCardValueScores)
    )
  );
}

/**
 * Score de um cartão no contexto de um catálogo: mesmo percentil, valor e
 * ordem que o cartão tem em `scoreCardValues(allCards, …)`. Use em telas de
 * detalhe, comparação e chat para o cartão mostrar o mesmo score em todo lugar.
 */
export function scoreCardInContext(
  card: CatalogCard,
  allCards: CatalogCard[],
  profile: UserProfile = DEFAULT_SCORING_PROFILE,
  assumptions: CardValueAssumptions = DEFAULT_VALUE_ASSUMPTIONS,
  mode: CardScoreMode = "profile"
): CardValueScore {
  const inCatalog = allCards.some((c) => c.card_stable_id === card.card_stable_id);
  const pool = inCatalog ? allCards : [...allCards, card];
  const scored = scoreCardValues(pool, profile, mode, assumptions);
  return scored.find((s) => s.card.card_stable_id === card.card_stable_id) as CardValueScore;
}
