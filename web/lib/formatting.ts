import type { CardValueScore, CatalogCard, MarketSegment } from "@/types/cards";

export function formatFee(fee: number | string | "variable_pricing_claim" | null): string {
  if (fee === null || fee === "unknown") return "Não informada";
  if (fee === "variable_pricing_claim") return "Variável";
  if (fee === 0) return "Grátis";
  if (typeof fee === "number") return `R$ ${fee.toLocaleString("pt-BR")}`;
  return "Não informada";
}

export function segmentLabel(segment: MarketSegment): string {
  const labels: Record<MarketSegment, string> = {
    mass_or_general: "Geral",
    upper_mass: "Intermediário",
    premium: "Premium",
    ultra_premium: "Ultra Premium",
  };
  return labels[segment];
}

export function rewardReturnLabel(reward: CatalogCard["reward_return"]): string {
  const subtypes = reward.subtypes ?? [];
  if (subtypes.includes("cashback") || subtypes.includes("investback")) return "Cashback";
  if (subtypes.includes("statement_credit")) return "Crédito na fatura";
  return reward.earning_summary === "unknown" ? "Sem retorno financeiro" : reward.earning_summary;
}

export function formatBrlWhole(value: number): string {
  const rounded = Math.round(value);
  return `${rounded < 0 ? "-" : ""}R$ ${Math.abs(rounded).toLocaleString("pt-BR")}`;
}

/** "+R$ 48/mês", "-R$ 12/mês", "R$ 0/mês" */
export function formatSignedMonthly(value: number): string {
  return `${Math.round(value) > 0 ? "+" : ""}${formatBrlWhole(value)}/mês`;
}

export interface ValueLead {
  value: string;
  label: string;
  hint?: string;
  tone: "default" | "positive" | "negative";
}

/** Headline figure of a scored card, the same on every screen. */
export function valueLead(score: CardValueScore): ValueLead {
  const { decisionMonthlyValueBrl: value, flightMonthlyValueBrl: flights } = score;
  return {
    value: formatSignedMonthly(value),
    label: "valor líquido estimado",
    hint: flights - value >= 1 ? `${formatBrlWhole(flights)} usando em passagens` : undefined,
    tone: value < 0 ? "negative" : value > 0 ? "positive" : "default",
  };
}

export function loungeSummary(lounge: CatalogCard["lounge_access"]): string {
  if (!lounge.has_lounge_access) return "Sem sala VIP";
  if (lounge.policy_varies_by_issuer) return "Lounge com política variável";
  const conditional =
    /(mediante|gasto|fatura|compras|invest|necessário|necessario|acima|partir)/i.test(
      lounge.summary ?? ""
    );
  if (typeof lounge.annual_visits === "number") {
    const suffix = conditional ? " cond." : "";
    return lounge.unlimited
      ? `${lounge.annual_visits} acesso${lounge.annual_visits === 1 ? "" : "s"} + GRU`
      : `${lounge.annual_visits} acesso${lounge.annual_visits === 1 ? "" : "s"}${suffix}`;
  }
  if (lounge.unlimited) return "Acessos ilimitados";
  return "Acesso a sala VIP";
}
