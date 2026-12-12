// Facts that appear in more than one place in a card file must agree. Each
// check returns a message per contradiction; an empty list means consistent.

const norm = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function brlAmounts(text) {
  return [...String(text).matchAll(/R\$\s*([\d.]+(?:,\d+)?)/gi)]
    .map((m) => Number(m[1].replace(/\./g, "").replace(",", ".")))
    .filter((n) => Number.isFinite(n));
}

const close = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01);

function feeMatches(fee, text) {
  const amounts = brlAmounts(text);
  if (amounts.length === 0) return true;
  return amounts.some((n) => close(n, fee) || close(n * 12, fee));
}

const characteristics = (card, key) => (card.characteristics ?? []).filter((c) => c.key === key);
const textOf = (c) => `${c.value} ${c.details ?? ""}`;

export function findContradictions(card) {
  const problems = [];
  const facets = card.facets_numeric_or_special;
  const fee = facets.annual_fee_brl_best_estimate;
  const rules = card.earning_rules ?? [];
  const rated = rules.filter((r) => r.rate !== null);

  if (typeof fee === "number" && fee > 0) {
    const texts = [
      ...characteristics(card, "annual_fee").map(textOf),
      ...characteristics(card, "annual_fee_detail").map(textOf),
      ...(card.benefit_groups.fees ?? []).filter((line) => /^anuidade:/i.test(line)),
    ];
    for (const text of texts) {
      if (!feeMatches(fee, text)) problems.push(`anuidade ${fee} difere do texto "${text.trim()}"`);
    }
  }

  const lounge = card.lounge_access;
  if (lounge.unlimited && typeof lounge.annual_visits === "number") {
    problems.push(`sala VIP marcada como ilimitada e com ${lounge.annual_visits} visitas/ano`);
  }
  if (!lounge.unlimited && typeof lounge.annual_visits === "number") {
    if (characteristics(card, "lounge_visits").some((c) => /^ilimitad/.test(norm(c.value)))) {
      problems.push(`${lounge.annual_visits} visitas/ano, mas o texto diz ilimitadas`);
    }
  }

  for (const key of ["minimum_income_brl_best_estimate", "minimum_investment_brl_best_estimate"]) {
    const inFacets = facets[key];
    const inEligibility = card.eligibility?.[key];
    if (inFacets !== undefined && inEligibility !== undefined && inFacets !== inEligibility) {
      problems.push(`${key}: ${inFacets} nos facets, ${inEligibility} na elegibilidade`);
    }
  }

  if ((card.fee_waiver_rules ?? []).length > 0) {
    const denies = characteristics(card, "fee_waiver").some((c) => /^nao (ha|informad)/.test(norm(c.value)));
    if (denies) problems.push("há regra de isenção, mas o texto diz que não há");
  }

  const pays = (kind) => rules.some((r) => r.kind === kind);
  if (card.facets_boolean.earn_points_or_miles !== pays("points")) {
    problems.push("earn_points_or_miles não bate com earning_rules");
  }
  if (card.reward_return.has_cashlike_return && !pays("cashback")) {
    const convertible = /convert|troca|resgat|credito na fatura|desconto na fatura/.test(
      norm(card.reward_return.earning_summary)
    );
    if (!convertible) problems.push("has_cashlike_return sem regra de cashback");
  }
  if (pays("points") && !card.points_program) problems.push("regra de pontos sem points_program");

  // The sentence people read must carry the rates the engine uses.
  const summary = card.reward_return.earning_summary;
  for (const rule of rated) {
    const shown = rule.unit === "pts_per_brl" ? [rule.rate, rule.rate * 100] : [rule.rate];
    const found = [...summary.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
    if (!shown.some((value) => found.some((n) => Math.abs(n - value) < 0.001))) {
      problems.push(`taxa ${rule.rate} (${rule.scope.id ?? rule.scope.type}) ausente de earning_summary`);
    }
  }
  return problems;
}
