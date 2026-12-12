import { z } from "zod";
import { habitsSchema, subscriptionsSchema } from "@/lib/habits";

/** User-profile contract of /api/chat, the only route that receives a profile. */
export const preferencesSchema = z.object({
  wantsLounge: z.boolean().default(false),
  prefersCashback: z.boolean().default(false),
  prefersPoints: z.boolean().default(false),
  prefersInvestback: z.boolean().default(false),
});

export const profileSchema = z.object({
  monthlySalaryBrl: z.number().nonnegative(),
  avgMonthlySpendBrl: z.number().nonnegative(),
  avgInvestedBrl: z.number().nonnegative().default(0),
  monthlyInternationalSpendBrl: z.number().nonnegative().optional(),
  currentPrimaryCardId: z.string().optional(),
  currentPrimaryCardName: z.string().optional(),
  travelFrequency: z.enum(["none", "occasional", "frequent"]).default("none"),
  habits: habitsSchema.optional(),
  subscriptions: subscriptionsSchema.optional(),
  loungeVisitValueBrl: z.number().nonnegative().max(10_000).optional(),
  preferences: preferencesSchema,
});
