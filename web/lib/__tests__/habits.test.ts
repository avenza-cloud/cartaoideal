import { describe, expect, it } from "vitest";
import { HABITS_MAX_ITEMS, HABITS_PROMPT, parseHabitsReply } from "@/lib/habits";
import { CHANNEL_IDS, MERCHANT_IDS, SPEND_CATEGORY_IDS } from "@/lib/spend-targets";

const reply = (value: unknown) => parseHabitsReply(JSON.stringify(value));

describe("parseHabitsReply", () => {
  it("turns ids, amounts and frequency into habits", () => {
    const result = parseHabitsReply(
      '```json\n{"itens":[{"id":"amazon","valor_mensal":500,"frequencia":"sempre","banco":null,"taxa_pct":null},{"id":"shopping_app","valor_mensal":null,"frequencia":"as_vezes","banco":"nubank","taxa_pct":4}],"assinaturas":["amazon_prime"],"ignorado":["aluguel"]}\n```'
    );
    expect(result).toEqual({
      habits: [
        {
          target: { type: "merchant", id: "amazon" },
          monthlyBrl: 500,
          certainty: 1,
          source: "stated",
          issuerId: undefined,
          userRatePct: undefined,
        },
        {
          target: { type: "channel", id: "shopping_app" },
          monthlyBrl: 0,
          certainty: 0.5,
          source: "estimated",
          issuerId: "nubank",
          userRatePct: 4,
        },
      ],
      subscriptions: ["amazon_prime"],
      ignored: ["aluguel"],
    });
  });

  it("never lets an id, bank, subscription or number outside the contract through", () => {
    const result = reply({
      itens: [
        { id: "cassino", valor_mensal: 100 },
        { id: "uber", valor_mensal: 100, banco: "banco-falso" },
      ],
      assinaturas: ["netflix"],
    });
    expect(result?.habits).toHaveLength(1);
    expect(result?.habits[0].issuerId).toBeUndefined();
    expect(result?.subscriptions).toEqual([]);
    expect(result?.ignored).toEqual(["cassino"]);
    expect(reply({ itens: [{ id: "uber", valor_mensal: -5 }] })?.habits).toEqual([]);
  });

  it("adds up a place mentioned twice and limits the list", () => {
    const twice = reply({
      itens: [
        { id: "uber", valor_mensal: 100 },
        { id: "uber", valor_mensal: 50 },
      ],
    });
    expect(twice?.habits).toMatchObject([{ monthlyBrl: 150 }]);
    const many = reply({ itens: MERCHANT_IDS.map((id) => ({ id, valor_mensal: 1 })) });
    expect(many?.habits).toHaveLength(HABITS_MAX_ITEMS);
  });

  it("returns null for text that isn't JSON", () => {
    expect(parseHabitsReply("Claro! O melhor cartão é…")).toBeNull();
  });

  it("the prompt lists every id", () => {
    for (const id of [...MERCHANT_IDS, ...SPEND_CATEGORY_IDS, ...CHANNEL_IDS]) {
      expect(HABITS_PROMPT).toContain(`${id} = `);
    }
  });
});
