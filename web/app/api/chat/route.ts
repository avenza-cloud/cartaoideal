import {
  streamText,
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  pruneMessages,
  toUIMessageStream,
} from "ai";
import { chatLlm, llmConfigured, noReasoning, sessionHeaders } from "@/lib/ai-model";
import { z } from "zod";
import { createCardTools, SYSTEM_PROMPT, toToolProfile } from "@/lib/ai-tools";
import { getValueAssumptionsWithLiveUsd } from "@/lib/exchange-rate";
import { profileSchema } from "@/lib/profile-schema";
import { apiError } from "@/lib/api-error";
import { llmLimit } from "@/lib/rate-limit";
import { spendTargetLabel } from "@/lib/spend-targets";
import { logEvent } from "@/lib/log";
import type { UserProfile } from "@/types/cards";

export const runtime = "nodejs";

// What one request may cost: the recent turns, questions of a sensible size and
// a short answer. The client trims too; these caps are for everyone else.
const MAX_BODY_BYTES = 300_000;
const MAX_MESSAGES = 12;
const MAX_QUESTION_CHARS = 2_000;
const MAX_OUTPUT_TOKENS = 700;

const messageSchema = z
  .looseObject({
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.looseObject({ type: z.string() })).max(60),
  })
  .refine(
    ({ role, parts }) =>
      role !== "user" ||
      parts.every(
        (part) =>
          part.type === "text" &&
          typeof part.text === "string" &&
          part.text.length <= MAX_QUESTION_CHARS
      )
  );

const bodySchema = z.object({
  id: z.string().max(100).optional(),
  messages: z
    .array(messageSchema)
    .min(1)
    .max(60)
    .refine((messages) => messages.at(-1)?.role === "user"),
  profile: profileSchema.nullish(),
});

function profileContext(profile: UserProfile | null | undefined): string {
  if (!profile) return "";
  const t = toToolProfile(profile);
  const brl = (v: number) => v.toLocaleString("pt-BR");
  const habits = profile.habits?.length
    ? `\n- hábitos: ${profile.habits.map((h) => `${spendTargetLabel(h.target)} R$${brl(h.monthlyBrl)}/mês`).join(", ")}`
    : "";
  return `\n\nPerfil salvo do usuário para cálculos personalizados:\n- renda mensal: R$${brl(t.monthlySalaryBrl)}\n- gasto mensal no cartão: R$${brl(t.avgMonthlySpendBrl)}\n- investimentos: R$${brl(t.avgInvestedBrl)}\n- gasto internacional mensal: R$${brl(t.monthlyInternationalSpendBrl)}\n- viagens: ${t.travelFrequency}\n- preferências: cashback=${t.prefersCashback}, pontos=${t.prefersPoints}, lounge=${t.wantsLounge}${habits}\n- cartão atual: ${profile.currentPrimaryCardName ?? profile.currentPrimaryCardId ?? "não informado"}`;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  if (!llmConfigured) return apiError("not_configured", "O assistente está indisponível.");

  const start = Date.now();
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) {
    return apiError("invalid_input", "Conversa muito longa. Comece uma nova.");
  }
  const parsed = bodySchema.safeParse(parseJson(raw));
  if (!parsed.success) return apiError("invalid_input", "Corpo da requisição inválido.");
  const { id, profile } = parsed.data;

  const blocked = await llmLimit(req, "chat", { perMinute: 10, perDay: 40 });
  if (blocked) return blocked;

  // Keep whole turns: the window must open with a question.
  const recent = parsed.data.messages.slice(-MAX_MESSAGES);
  const messages = recent.slice(recent.findIndex((message) => message.role === "user"));
  // Same live USD-BRL (commercial rate) the ranking uses, so both
  // quote the same numbers.
  const assumptions = await getValueAssumptionsWithLiveUsd();

  const tools = createCardTools(profile as UserProfile | null, assumptions);
  const result = streamText({
    model: chatLlm,
    providerOptions: noReasoning,
    headers: sessionHeaders(id ?? crypto.randomUUID()),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    instructions: `${SYSTEM_PROMPT}${profileContext(profile as UserProfile | null)}`,
    // Old tool results are whole card lists; the answers already sum them up.
    messages: pruneMessages({
      messages: await convertToModelMessages(
        messages as unknown as Parameters<typeof convertToModelMessages>[0]
      ),
      toolCalls: "before-last-2-messages",
    }),
    tools,
    stopWhen: isStepCount(5),
    // Look up first, then answer: without this the model sometimes invents cards.
    prepareStep: ({ stepNumber }) => (stepNumber === 0 ? { toolChoice: "required" } : {}),
    onStepEnd({ toolCalls }) {
      for (const tc of toolCalls ?? []) {
        // Tool inputs derive from the user's financial profile — log names only.
        logEvent("/api/chat", { tool: tc.toolName });
      }
    },
    onEnd({ usage }) {
      logEvent("/api/chat", { tokens: usage?.totalTokens ?? null, ms: Date.now() - start });
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream, tools }),
  });
}
