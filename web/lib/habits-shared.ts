import type { SpendHabit } from "@/types/cards";
import type { Subscription } from "@/lib/spend-targets";

/** What the habits field and POST /api/habits agree on. */
export const HABITS_MAX_CHARS = 500;

export interface HabitsReply {
  habits: SpendHabit[];
  subscriptions: Subscription[];
  /** Parts of the sentence that match nothing the engine can count. */
  ignored: string[];
}
