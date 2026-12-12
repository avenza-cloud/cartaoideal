#!/usr/bin/env node
/**
 * Counts chat answers given without looking cards up, which is when the model
 * invents them. Run it against a local server before changing the chat model:
 *   LLM_DAILY_CALLS=900 pnpm start
 *   node scripts/eval-chat.mjs http://127.0.0.1:3000 20
 */
const base = process.argv[2] ?? "http://127.0.0.1:3000";
const runs = Number(process.argv[3] ?? 20);
const BATCH = 5;

const profile = {
  monthlySalaryBrl: 8000,
  avgMonthlySpendBrl: 4000,
  avgInvestedBrl: 5000,
  monthlyInternationalSpendBrl: 0,
  travelFrequency: "none",
  preferences: {
    wantsLounge: false,
    prefersCashback: false,
    prefersPoints: false,
    prefersInvestback: false,
  },
};

// Each entry is a conversation, alternating user and assistant.
const CONVERSATIONS = [
  ["Qual o melhor cartão para o meu perfil?"],
  ["Qual cartão dá mais cashback pra mim?"],
  ["Vale a pena o Ultravioleta pra mim?"],
  ["Qual cartão ter para viajar com sala VIP?"],
  [
    "Qual o melhor cartão para o meu perfil?",
    "O Amazon Prime lidera para você.",
    "E se eu gastar R$10 mil por mês?",
  ],
  ["obrigado!"],
];

let calls = 0;
async function ask(turns) {
  calls += 1;
  const response = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // One address per call, so the per-person limit stays out of the way.
      "x-forwarded-for": `10.9.${Math.floor(calls / 250)}.${calls % 250}`,
    },
    body: JSON.stringify({
      id: `eval-${calls}`,
      profile,
      messages: turns.map((text, i) => ({
        id: `m${i}`,
        role: i % 2 ? "assistant" : "user",
        parts: [{ type: "text", text }],
      })),
    }),
  });
  const events = (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)));
  return {
    failed: !response.ok || events.some((event) => event.type === "error"),
    lookedUp: events.some((event) => event.type === "tool-input-available"),
    text: events.map((event) => (event.type === "text-delta" ? event.delta : "")).join(""),
  };
}

let bad = 0;
for (const turns of CONVERSATIONS) {
  const answers = [];
  while (answers.length < runs) {
    const size = Math.min(BATCH, runs - answers.length);
    answers.push(...(await Promise.all(Array.from({ length: size }, () => ask(turns)))));
  }
  const skipped = answers.filter((answer) => !answer.lookedUp);
  const failed = answers.filter((answer) => answer.failed);
  bad += new Set([...skipped, ...failed]).size;
  console.log(`${turns.at(-1)}\n  no lookup ${skipped.length}/${runs}, errors ${failed.length}`);
  for (const { text } of skipped.slice(0, 2)) console.log(`  > ${text.slice(0, 200)}`);
}
process.exit(bad ? 1 : 0);
