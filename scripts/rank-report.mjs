#!/usr/bin/env node
// Scores the whole catalog for fixed reference profiles, so a change to data
// or engine can be judged by the ranks it moves.
//   node scripts/rank-report.mjs --save before.json
//   node scripts/rank-report.mjs --against before.json
import { readFileSync, writeFileSync } from "node:fs";
import { loadCatalog, loadEngine } from "./lib/load-engine.mjs";

const USD_BRL = 5.74; // fixed on purpose: reports must not move with the dollar

const profile = (salary, spend, invested, travel, international = 0) => ({
  monthlySalaryBrl: salary,
  avgMonthlySpendBrl: spend,
  avgInvestedBrl: invested,
  monthlyInternationalSpendBrl: international,
  travelFrequency: travel,
  spendingCategories: [],
  preferences: {
    wantsLounge: false,
    prefersCashback: false,
    prefersPoints: false,
    prefersInvestback: false,
  },
});

const PROFILES = {
  "2k/800 none": profile(2000, 800, 0, "none"),
  "3k/1.5k none": profile(3000, 1500, 0, "none"),
  "5k/2.5k none": profile(5000, 2500, 5000, "none"),
  "5k/2.5k occasional": profile(5000, 2500, 5000, "occasional"),
  "8k/4k none": profile(8000, 4000, 0, "none"),
  "8k/4k occasional (launch post)": profile(8000, 4000, 0, "occasional"),
  "8k/4k occasional, 30k invested": profile(8000, 4000, 30000, "occasional"),
  "12k/7k occasional, intl 500": profile(12000, 7000, 50000, "occasional", 500),
  "15k/8k none, 100k invested": profile(15000, 8000, 100000, "none"),
  "25k/12k frequent, intl 1.5k": profile(25000, 12000, 100000, "frequent", 1500),
  "40k/20k frequent, intl 3k": profile(40000, 20000, 500000, "frequent", 3000),
  "80k/35k frequent, intl 8k": profile(80000, 35000, 2000000, "frequent", 8000),
};

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

const engine = await loadEngine();
const cards = loadCatalog();
const assumptions = { ...engine.DEFAULT_VALUE_ASSUMPTIONS };
for (const key of ["usdBrl", "ptaxBrlPerUsd"]) if (key in assumptions) assumptions[key] = USD_BRL;

const report = Object.fromEntries(
  Object.entries(PROFILES).map(([name, p]) => [
    name,
    engine
      .scoreCardValues(cards, p, "profile", assumptions)
      .map((s) => [s.card.card_stable_id, s.decisionMonthlyValueBrl, s.eligible]),
  ])
);

const save = option("--save");
if (save) writeFileSync(save, JSON.stringify(report));

const against = option("--against");
const before = against ? JSON.parse(readFileSync(against, "utf8")) : null;
for (const [name, rows] of Object.entries(report)) {
  console.log(`\n## ${name}`);
  const old = before ? new Map(before[name].map(([id, v, ok], i) => [id, { v, ok, rank: i + 1 }])) : null;
  if (old) {
    const changed = rows.filter(([id, v, ok]) => {
      const o = old.get(id);
      return !o || o.ok !== ok || Math.abs(o.v - v) >= 0.01;
    });
    const top = new Set(before[name].slice(0, 10).map(([id]) => id));
    const kept = rows.slice(0, 10).filter(([id]) => top.has(id)).length;
    console.log(`${changed.length} cards changed value; ${kept}/10 of the old top 10 kept`);
  }
  rows.slice(0, 10).forEach(([id, v], i) => {
    const o = old?.get(id);
    const was = old ? (o ? ` (was #${o.rank}, ${o.v})` : " (new)") : "";
    console.log(`${String(i + 1).padStart(2)}. ${id} ${v}${was}`);
  });
}
