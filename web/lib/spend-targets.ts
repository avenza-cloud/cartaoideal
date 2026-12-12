/**
 * Where money can be spent, as far as the value engine is concerned. Earning
 * rules on cards and spending habits on the profile both point at these ids, so
 * a habit can only ever match a rule that names the same place.
 */

/**
 * Default split of card spend, used only for category rules and only when the
 * user has not described their habits. Derived from IPCA weights (IBGE table
 * 7060, Nov 2026) without rent, utilities, health plans, school fees and public
 * transport. It is an estimate and is labelled as one in the UI.
 */
export const SPEND_CATEGORIES = {
  supermercado: { label: "Supermercado", defaultShare: 0.31 },
  restaurantes: { label: "Bares e restaurantes", defaultShare: 0.1 },
  combustivel: { label: "Combustível", defaultShare: 0.1 },
  farmacia: { label: "Farmácia", defaultShare: 0.09 },
  viagens: { label: "Viagens", defaultShare: 0.03 },
  compras_online: { label: "Compras online, roupas e casa", defaultShare: 0.13 },
  streaming: { label: "Streaming e assinaturas", defaultShare: 0 },
  entretenimento: { label: "Entretenimento", defaultShare: 0 },
  apps: { label: "Apps de entrega e transporte", defaultShare: 0 },
  telefonia: { label: "Telefonia e internet", defaultShare: 0 },
} as const;

export type SpendCategory = keyof typeof SPEND_CATEGORIES;
export const SPEND_CATEGORY_IDS = Object.keys(SPEND_CATEGORIES) as [
  SpendCategory,
  ...SpendCategory[],
];

/** A store counts for its own rules and for rules of its category. */
export const MERCHANTS = {
  amazon: { label: "Amazon", category: "compras_online" },
  mercado_livre: { label: "Mercado Livre", category: "compras_online" },
  magalu: { label: "Magalu", category: "compras_online" },
  shopee: { label: "Shopee", category: "compras_online" },
  casas_bahia: { label: "Casas Bahia", category: "compras_online" },
  renner: { label: "Renner", category: "compras_online" },
  riachuelo: { label: "Riachuelo", category: "compras_online" },
  cea: { label: "C&A", category: "compras_online" },
  netshoes: { label: "Netshoes", category: "compras_online" },
  kabum: { label: "KaBuM!", category: "compras_online" },
  disney: { label: "Disney", category: "entretenimento" },
  ifood: { label: "iFood", category: "apps" },
  uber: { label: "Uber", category: "apps" },
  noventa_e_nove: { label: "99", category: "apps" },
  pao_de_acucar: { label: "Pão de Açúcar", category: "supermercado" },
  extra: { label: "Extra", category: "supermercado" },
  carrefour: { label: "Carrefour", category: "supermercado" },
  atacadao: { label: "Atacadão", category: "supermercado" },
  assai: { label: "Assaí", category: "supermercado" },
  sams_club: { label: "Sam's Club", category: "supermercado" },
  petrobras: { label: "Postos Petrobras", category: "combustivel" },
  shell: { label: "Postos Shell", category: "combustivel" },
  ipiranga: { label: "Postos Ipiranga", category: "combustivel" },
  booking: { label: "Booking", category: "viagens" },
  latam: { label: "LATAM", category: "viagens" },
  gol: { label: "GOL", category: "viagens" },
  azul: { label: "Azul", category: "viagens" },
  vivo: { label: "Vivo", category: "telefonia" },
} as const satisfies Record<string, { label: string; category: SpendCategory }>;

export type Merchant = keyof typeof MERCHANTS;
export const MERCHANT_IDS = Object.keys(MERCHANTS) as [Merchant, ...Merchant[]];

/** How the purchase is made, when the reward depends on that and not on the store. */
export const CHANNELS = {
  shopping_app: { label: "Shopping no app do banco" },
  viagens_app: { label: "Viagens pelo app do banco" },
  carteira_app: { label: "Pagamento pela carteira do app (ex.: NuPay)" },
  antecipacao_parcelas: { label: "Antecipação de parcelas" },
} as const;

export type Channel = keyof typeof CHANNELS;
export const CHANNEL_IDS = Object.keys(CHANNELS) as [Channel, ...Channel[]];

/** Subscriptions that unlock a rate on some cards. */
export const SUBSCRIPTIONS = {
  amazon_prime: { label: "Amazon Prime" },
  meli_plus: { label: "Meli+" },
  clube_smiles: { label: "Clube Smiles" },
  clube_livelo: { label: "Clube Livelo" },
  clube_azul: { label: "Clube Azul" },
  clube_latam: { label: "Clube LATAM Pass" },
  neon_cashback: { label: "Plano cashback Neon" },
} as const;

export type Subscription = keyof typeof SUBSCRIPTIONS;
export const SUBSCRIPTION_IDS = Object.keys(SUBSCRIPTIONS) as [Subscription, ...Subscription[]];

export type SpendTarget =
  | { type: "category"; id: SpendCategory }
  | { type: "merchant"; id: Merchant }
  | { type: "channel"; id: Channel };

export function spendTargetLabel(target: SpendTarget): string {
  if (target.type === "category") return SPEND_CATEGORIES[target.id].label;
  if (target.type === "merchant") return MERCHANTS[target.id].label;
  return CHANNELS[target.id].label;
}
