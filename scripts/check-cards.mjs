#!/usr/bin/env node
// Validates card files on their own: schema, canonical format, contradictions.
//   node scripts/check-cards.mjs                 every card
//   node scripts/check-cards.mjs itau-azul brb-  only ids starting with these
//   --fix-format rewrites the matching files in canonical format
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serializeCard } from "./lib/canonical-json.mjs";
import { findContradictions } from "./lib/card-consistency.mjs";
import "./lib/load-engine.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const { CardFacetSchema } = await import(
  pathToFileURL(join(repoRoot, "web", "lib", "card-schema.ts")).href
);

const cardsDir = join(repoRoot, "data", "cards");
const args = process.argv.slice(2);
const fixFormat = args.includes("--fix-format");
const prefixes = args.filter((a) => !a.startsWith("--"));

let checked = 0;
let failed = 0;
for (const file of readdirSync(cardsDir).sort()) {
  const id = basename(file, ".json");
  if (prefixes.length > 0 && !prefixes.some((p) => id.startsWith(p))) continue;
  checked += 1;
  const path = join(cardsDir, file);
  const raw = readFileSync(path, "utf8");
  const problems = [];
  try {
    const card = JSON.parse(raw);
    if (card.card_stable_id !== id) problems.push("nome do arquivo difere de card_stable_id");
    const parsed = CardFacetSchema.safeParse(card);
    if (parsed.success) problems.push(...findContradictions(card));
    else problems.push(...parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
    if (raw !== serializeCard(card)) {
      if (fixFormat) writeFileSync(path, serializeCard(card));
      else problems.push("formato não canônico (use --fix-format)");
    }
  } catch (error) {
    problems.push(`JSON inválido: ${error.message}`);
  }
  if (problems.length > 0) {
    failed += 1;
    console.log(`✗ ${id}`);
    for (const problem of problems) console.log(`    ${problem}`);
  }
}
console.log(`${checked - failed}/${checked} cartões sem problema`);
process.exitCode = failed > 0 ? 1 : 0;
