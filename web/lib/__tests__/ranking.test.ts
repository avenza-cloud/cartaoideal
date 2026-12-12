import { describe, expect, it } from "vitest";
import { DEFAULT_VALUE_ASSUMPTIONS } from "@/lib/card-value";
import { applyView, defaultView, rankCards } from "@/lib/ranking";
import { makeCard, makeProfile } from "./helpers";

const cashback = makeCard({ card_stable_id: "cashback", rules: [{ rate: 1 }] });
const points = (id: string, rate: number, program: "livelo" | "azul_fidelidade") =>
  makeCard({
    card_stable_id: id,
    rules: [{ kind: "points", rate, unit: "pts_per_usd" }],
    points_program: { id: program, expiry: "never" },
  });
const cards = [cashback, points("livelo", 2, "livelo"), points("azul", 2.2, "azul_fidelidade")];
const ids = (scores: { card: { card_stable_id: string } }[]) =>
  scores.map((s) => s.card.card_stable_id);

describe("ranking views", () => {
  const { eligible } = rankCards(cards, makeProfile(), DEFAULT_VALUE_ASSUMPTIONS);

  it("cashback shows only cards that pay in cash", () => {
    expect(ids(applyView(eligible, "cashback"))).toEqual(["cashback"]);
  });

  it("points shows only points cards, best value on flights first", () => {
    expect(ids(applyView(eligible, "points"))).toEqual(["livelo", "azul"]);
  });

  it("a single stated preference picks the view; mixed or none keeps everything", () => {
    const prefer = (p: object) =>
      defaultView(makeProfile({ preferences: { ...makeProfile().preferences, ...p } }));
    expect(prefer({ prefersPoints: true })).toBe("points");
    expect(prefer({ prefersCashback: true })).toBe("cashback");
    expect(prefer({ prefersPoints: true, prefersCashback: true })).toBe("best");
    expect(prefer({})).toBe("best");
  });
});

describe("current card", () => {
  it("comes with its position, or none when the profile doesn't qualify", () => {
    const rank = (id: string) =>
      rankCards(
        [
          ...cards,
          makeCard({
            card_stable_id: "private",
            eligibility: { minimum_income_brl_best_estimate: 99_999 } as never,
          }),
        ],
        makeProfile({ currentPrimaryCardId: id }),
        DEFAULT_VALUE_ASSUMPTIONS
      ).current;
    expect(rank("cashback")?.rank).toBe(1);
    expect(rank("private")).toMatchObject({ rank: null, score: { eligible: false } });
    expect(rank("gone")).toBeNull();
  });
});
