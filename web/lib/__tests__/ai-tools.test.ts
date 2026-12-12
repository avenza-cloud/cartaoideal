import { describe, expect, it } from "vitest";
import { createCardTools } from "@/lib/ai-tools";
import { filterCards } from "@/lib/cards";
import { makeProfile } from "./helpers";

interface Result {
  totalEncontrado: number;
  investidoUsuario?: number;
  acessiveisAgora?: { id: string }[];
  precisamDeMaisInvestimento?: { id: string; thresholdInvestimento: number; faltam: number }[];
  cartoes?: { textoIsencao: string; regrasIsencao: { category: string }[] }[];
}

async function run(input: { userInvestedBrl?: number }, savedInvested?: number): Promise<Result> {
  const saved = savedInvested === undefined ? null : makeProfile({ avgInvestedBrl: savedInvested });
  const { execute } = createCardTools(saved).getInvestmentWaiverCards as unknown as {
    execute: (input: unknown, options: unknown) => Promise<Result>;
  };
  return execute(input, { toolCallId: "test", messages: [] });
}

const expected = filterCards({ feeWaiverByInvestment: true }).length;
const ULTRAVIOLETA = "nubank-nubank-ultravioleta-3de87a375e";

describe("getInvestmentWaiverCards", () => {
  it("puts every card in exactly one group, with the amount still missing", async () => {
    const result = await run({ userInvestedBrl: 10_000 });
    const more = result.precisamDeMaisInvestimento ?? [];
    expect(result.totalEncontrado).toBe(expected);
    expect((result.acessiveisAgora?.length ?? 0) + more.length).toBe(expected);
    for (const card of more) expect(card.faltam).toBe(card.thresholdInvestimento - 10_000);
  });

  it("moves a card to the accessible group once the minimum is met", async () => {
    const ids = (cards?: { id: string }[]) => (cards ?? []).map((card) => card.id);
    const low = await run({ userInvestedBrl: 10_000 });
    expect(ids(low.precisamDeMaisInvestimento)).toContain(ULTRAVIOLETA);
    const high = await run({ userInvestedBrl: 70_000 });
    expect(ids(high.acessiveisAgora)).toContain(ULTRAVIOLETA);
  });

  it("uses the saved profile when the amount isn't given", async () => {
    expect((await run({}, 70_000)).investidoUsuario).toBe(70_000);
  });

  it("without any amount, lists every card with its investment condition", async () => {
    const { cartoes = [] } = await run({});
    expect(cartoes).toHaveLength(expected);
    for (const card of cartoes) {
      const mentions =
        /invest/i.test(card.textoIsencao) ||
        card.regrasIsencao.some((rule) => rule.category === "investment");
      expect(mentions).toBe(true);
    }
  });
});
