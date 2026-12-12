"use client";

import { useCallback, useEffect, useState } from "react";
import type { CatalogCard } from "@/types/cards";

/**
 * The card index, downloaded once per visit (the browser revalidates it by
 * ETag on the next one). Ranking runs on it locally, so income, spend and
 * investments never leave the device to rank cards.
 */
let pending: Promise<CatalogCard[]> | null = null;

export function loadCatalog(): Promise<CatalogCard[]> {
  pending ??= fetch("/data/cards-index.json")
    .then(async (response) => {
      if (!response.ok) throw new Error(`cards index status ${response.status}`);
      const { cards } = (await response.json()) as { cards?: CatalogCard[] };
      if (!Array.isArray(cards)) throw new Error("cards index malformed");
      return cards;
    })
    .catch((error) => {
      pending = null; // let the next call retry
      throw error;
    });
  return pending;
}

export function useCatalog(): {
  cards: CatalogCard[] | null;
  error: boolean;
  retry: () => void;
} {
  const [cards, setCards] = useState<CatalogCard[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    void attempt;
    let cancelled = false;
    setError(false);
    loadCatalog().then(
      (loaded) => !cancelled && setCards(loaded),
      () => !cancelled && setError(true)
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { cards, error, retry };
}
