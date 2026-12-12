#!/usr/bin/env node
// Compiles data/cards/*.json (source of truth, one file per card) into the
// runtime artifact web/data/generated/cards.json that the app statically
// imports, and copies data/card_overrides.json alongside it. Runs
// automatically via the predev/prebuild/pretest:unit hooks; CI also runs it
// explicitly with --check, which additionally verifies every source file is
// canonically formatted (see scripts/lib/canonical-json.mjs).
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serializeCard } from "./lib/canonical-json.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const cardsDir = join(repoRoot, "data", "cards");
const outDir = join(repoRoot, "web", "data", "generated");
const checkMode = process.argv.includes("--check");

const errors = [];
const cards = [];
for (const file of readdirSync(cardsDir).sort()) {
  if (!file.endsWith(".json")) continue;
  const raw = readFileSync(join(cardsDir, file), "utf8");
  let card;
  try {
    card = JSON.parse(raw);
  } catch (error) {
    errors.push(`${file}: JSON inválido — ${error.message}`);
    continue;
  }
  if (card.card_stable_id !== basename(file, ".json")) {
    errors.push(`${file}: nome do arquivo difere de card_stable_id ("${card.card_stable_id}")`);
  }
  if (checkMode && raw !== serializeCard(card)) {
    errors.push(
      `${file}: formato não-canônico — rode "node scripts/build-cards-artifact.mjs --format"`
    );
  }
  if (process.argv.includes("--format") && raw !== serializeCard(card)) {
    writeFileSync(join(cardsDir, file), serializeCard(card));
  }
  cards.push(card);
}

if (errors.length > 0) {
  for (const error of errors) console.error(`✗ ${error}`);
  process.exit(1);
}

// Deterministic order: ranking first, then id. Content hash instead of a
// timestamp keeps the artifact byte-identical for identical sources.
cards.sort((a, b) => {
  const ra = typeof a.ranking_position === "number" ? a.ranking_position : Infinity;
  const rb = typeof b.ranking_position === "number" ? b.ranking_position : Infinity;
  if (ra !== rb) return ra - rb;
  return a.card_stable_id.localeCompare(b.card_stable_id);
});

const content_hash = createHash("sha256")
  .update(cards.map((c) => JSON.stringify(c)).join("\n"))
  .digest("hex")
  .slice(0, 16);

const artifact = {
  facets_meta: {
    schema_version: "2.0",
    unknown_sentinel: "unknown",
    purpose: `Runtime compilation of data/cards/*.json (content ${content_hash})`,
    source: "data/cards/*.json",
  },
  cards,
};

// What the browser downloads to rank and list cards. Field list mirrors the
// CatalogCard type in web/types/cards.ts.
const CATALOG_FIELDS = [
  "card_stable_id",
  "display_name",
  "issuer_raw",
  "issuer_id",
  "network_primary",
  "variant_band",
  "market_segment_guess",
  "ranking_position",
  "reward_cap_brl_month",
  "reward_cap_unpublished",
  "points_program",
  "optional_addons",
  "fee_waiver_rules",
];
const CATALOG_NESTED = {
  media: ["card_art_url"],
  reward_return: ["has_cashlike_return", "earning_summary", "subtypes"],
  lounge_access: [
    "has_lounge_access",
    "annual_visits",
    "unlimited",
    "programs",
    "summary",
    "policy_varies_by_issuer",
    "condition_monthly_spend_brl",
    "condition_investment_brl",
    "condition_logic",
  ],
  eligibility: [
    "availability_status",
    "minimum_income_brl_best_estimate",
    "minimum_investment_brl_best_estimate",
    "recommendation_blocking_unknowns",
    "minimums_logic",
    "limit_is_deposit",
    "required_investment_yield_pct_cdi",
    "requires_bank_account_claim",
  ],
  facets_boolean: ["earn_points_or_miles"],
  facets_numeric_or_special: [
    "annual_fee_brl_best_estimate",
    "fx_spread_pct",
    "minimum_income_brl_best_estimate",
    "minimum_investment_brl_best_estimate",
    "monthly_fee_brl_after_intro_official_hint",
    "official_forex_or_iof_note",
  ],
};
// The only characteristics the engine still reads: fee, waiver, FX and lounge texts.
const CATALOG_CHARACTERISTICS = new Set([
  "annual_fee",
  "annual_fee_detail",
  "annual_fee_condition",
  "fee_waiver",
  "forex_spread",
  "lounge_visits",
]);

const pick = (source, keys) =>
  Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((k) => [k, source[k]]));

function toCatalogCard(card) {
  const slim = pick(card, CATALOG_FIELDS);
  for (const [key, fields] of Object.entries(CATALOG_NESTED)) {
    if (card[key]) slim[key] = pick(card[key], fields);
  }
  // Notes are shown only for rewards without a published rate.
  slim.earning_rules = card.earning_rules.map(
    ({ source_url: _source, verified_at: _verified, note, ...rule }) =>
      rule.rate === null ? { ...rule, note } : rule
  );
  // The engine reads description + raw_text; most cards repeat the same sentence in both.
  slim.fee_waiver_rules = card.fee_waiver_rules?.map((rule) =>
    rule.raw_text === rule.description ? { ...rule, raw_text: "" } : rule
  );
  slim.characteristics = (card.characteristics ?? [])
    .filter((item) => CATALOG_CHARACTERISTICS.has(item.key))
    .map((item) => pick(item, ["key", "label", "category", "value", "details"]));
  return slim;
}

const catalogIndex = {
  hash: content_hash,
  cards: cards
    .filter(
      (card) =>
        !card.facets_boolean.generic_article_not_single_product &&
        !card.facets_boolean.issuer_multi_entity_row
    )
    .map(toCatalogCard),
};

mkdirSync(outDir, { recursive: true });
const publicDir = join(repoRoot, "web", "public", "data");
mkdirSync(publicDir, { recursive: true });
writeFileSync(join(publicDir, "cards-index.json"), JSON.stringify(catalogIndex));
writeFileSync(join(outDir, "cards.json"), JSON.stringify(artifact));
// The app also imports these; keep the imports inside web/.
for (const file of ["card_overrides.json", "point_values.json"]) {
  copyFileSync(join(repoRoot, "data", file), join(outDir, file));
}
console.log(`built web/data/generated/cards.json — ${cards.length} cards, content ${content_hash}`);
