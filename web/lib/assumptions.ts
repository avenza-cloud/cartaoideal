import pointValues from "@/data/generated/point_values.json";
import type {
  CardValueAssumptions,
  EarningRule,
  PointsProgramId,
  TravelFrequency,
} from "@/types/cards";

/**
 * Economic parameters of the value engine. Point prices live in
 * data/point_values.json, with a source and a date for each program.
 */
export const DEFAULT_VALUE_ASSUMPTIONS: CardValueAssumptions = {
  // Used only when every live exchange-rate provider fails. PTAX on 2026-12-11.
  usdBrl: 5.74,
  // International card purchases: Decree 12.499/2025, art. 15-B, VII.
  iof: 0.035,
  // Default for people who say they would pay for a lounge; they can edit it.
  // A judgement: walk-in prices run from R$130 to R$250.
  loungeVisitValueBrl: 80,
  // CDI a year, for money a card requires to sit in a below-CDI product.
  cdiAnnual: 0.1365,
};

export interface PointValue {
  label: string;
  cash_low: number;
  cash_high: number;
  flight_low: number;
  flight_high: number;
  /** cash_out: the program pays it; resale: miles buyers; estimated: no direct quote. */
  basis: string;
  sources: string[];
}

export const POINT_VALUES: Record<PointsProgramId, PointValue> = pointValues.programs;
export const POINT_VALUES_UPDATED_AT: string = pointValues.updated_at;

/** Share of points that expire unused in Brazil (ABEMF, third quarter of 2025). */
export const POINT_EXPIRY_LOSS = 0.116;

/**
 * Chance an offer pays out when it is not automatic. A judgement: no Brazilian
 * figure exists; in the US about 40% of cardholders use card-linked offers.
 */
export const RULE_ACTIVATION: Record<EarningRule["activation"], number> = {
  automatic: 1,
  opt_in: 0.6,
  intermittent: 0.25,
};

/**
 * Round trips by air a year. IBGE: in 2025 only 19.9% of households travelled
 * at all, so "às vezes" is two flights, not six.
 */
export const ANNUAL_TRIPS_BY_TRAVEL_FREQUENCY: Record<TravelFrequency, number> = {
  none: 0,
  occasional: 2,
  frequent: 6,
};

/** Visits a year assumed when a card has lounge access but publishes no limit. */
export const FALLBACK_LOUNGE_VISITS_PREMIUM = 2;
export const FALLBACK_LOUNGE_VISITS_STANDARD = 1;

/** No issuer in Brazil charges more than about 6%; anything above this is a typo. */
export const MAX_FX_SPREAD = 0.1;

/**
 * Spread by issuer for cards without `fx_spread_pct`. Survey of May 2026:
 * passageirodeprimeira.com, "spread cobrado pelos bancos no cartão de crédito".
 */
export const ISSUER_FX_SPREAD: Record<string, number> = {
  itau: 0.055,
  bradesco: 0.053,
  santander: 0.06,
  "banco-do-brasil": 0.04,
  "caixa-economica-federal": 0.04,
  nubank: 0.04,
  inter: 0.0499,
  "c6-bank": 0.0525,
  "btg-pactual": 0.06,
  sicredi: 0.01,
  sicoob: 0,
  unicred: 0,
  cresol: 0,
};
export const DEFAULT_FX_SPREAD = 0.05;
