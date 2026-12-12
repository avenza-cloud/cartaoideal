import overrides from "@/data/generated/card_overrides.json";

/**
 * Card-specific business data that used to be hardcoded in TS. Lives in
 * data/card_overrides.json so a catalog regeneration or data PR can keep it in
 * sync; lib/__tests__/card-overrides.test.ts asserts every referenced
 * card_stable_id exists in the catalog. The file is tiny and non-secret, so
 * client bundles may include it (card-value.ts runs client-side on prop-fed
 * cards).
 */
export interface CuratedPopularEntry {
  card_stable_id: string;
  description_pt: string;
}

export const CURATED_POPULAR: CuratedPopularEntry[] = overrides.curated_popular;

/** Every card id referenced by overrides — used by the referential-integrity test. */
export const ALL_OVERRIDE_CARD_IDS: string[] = [
  ...overrides.curated_popular.map((c) => c.card_stable_id),
];
