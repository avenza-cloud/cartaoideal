import { createHash } from "node:crypto";
import { generateText } from "ai";
import { z } from "zod";
import { llm, llmConfigured, noReasoning, sessionHeaders } from "@/lib/ai-model";
import { apiError } from "@/lib/api-error";
import { HABITS_PROMPT, parseHabitsReply } from "@/lib/habits";
import { HABITS_MAX_CHARS, type HabitsReply } from "@/lib/habits-shared";
import { logEvent } from "@/lib/log";
import { llmLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const bodySchema = z.object({ text: z.string().trim().min(3).max(HABITS_MAX_CHARS) });

// Same sentence, same answer. Keyed by hash and kept in this instance only, so
// the text itself is never stored.
const cache = new Map<string, HabitsReply>();
const CACHE_SIZE = 500;

/** Reads a sentence about spending. Receives only that sentence, never the profile. */
export async function POST(req: Request) {
  if (!llmConfigured) return apiError("not_configured", "Leitura automática indisponível.");
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return apiError("invalid_input", `Escreva de 3 a ${HABITS_MAX_CHARS} caracteres.`);
  }
  const { text } = parsed.data;
  const key = createHash("sha256").update(text.toLowerCase()).digest("hex");
  const cached = cache.get(key);
  if (cached) return Response.json(cached);

  const blocked = await llmLimit(req, "habits", { perMinute: 5, perDay: 20 });
  if (blocked) return blocked;

  const start = Date.now();
  try {
    const { text: raw, usage } = await generateText({
      model: llm,
      instructions: HABITS_PROMPT,
      prompt: text,
      temperature: 0,
      maxOutputTokens: 800,
      maxRetries: 1,
      providerOptions: noReasoning,
      headers: sessionHeaders(key.slice(0, 32)),
      abortSignal: AbortSignal.timeout(20_000),
    });
    const reply = parseHabitsReply(raw);
    logEvent("/api/habits", {
      ok: reply !== null,
      items: reply?.habits.length ?? 0,
      tokens: usage.totalTokens ?? null,
      ms: Date.now() - start,
    });
    if (!reply) return apiError("upstream_error", "Não consegui ler o texto. Adicione à mão.");
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    cache.set(key, reply);
    return Response.json(reply);
  } catch (error) {
    logEvent("/api/habits", { error: error instanceof Error ? error.name : "unknown" });
    return apiError("upstream_error", "Não consegui ler o texto agora. Adicione à mão.");
  }
}
