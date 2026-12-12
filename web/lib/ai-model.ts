import { createGoogle } from "@ai-sdk/google";
import { createDeepSeek } from "@ai-sdk/deepseek";
import type { LanguageModelV4, SharedV4ProviderOptions } from "@ai-sdk/provider";
import { logEvent } from "@/lib/log";

// OpenCode Go speaks the OpenAI protocol; any gateway that does can replace it
// through OPENCODE_BASE_URL. The DeepSeek provider is used only because it
// reads the `reasoning_content` field these models return.
const gateway = createDeepSeek({
  apiKey: process.env.OPENCODE_API_KEY,
  baseURL: process.env.OPENCODE_BASE_URL ?? "https://opencode.ai/inference/go/openai/v1",
  headers: { "User-Agent": "cartaoideal/1.0" },
});

const google = createGoogle({
  apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY,
});

/**
 * Try the primary model; if its request fails to start (bad key, quota,
 * outage), retry the whole call on the fallback. Mid-stream errors are not
 * retried — by then partial output has already reached the client.
 */
function withFallback(primary: LanguageModelV4, fallback: LanguageModelV4): LanguageModelV4 {
  const failover = (error: unknown) => {
    logEvent("ai-fallback", {
      from: `${primary.provider}/${primary.modelId}`,
      to: `${fallback.provider}/${fallback.modelId}`,
      error: error instanceof Error ? error.name : "unknown",
    });
  };
  return {
    specificationVersion: "v4",
    provider: primary.provider,
    modelId: primary.modelId,
    get supportedUrls() {
      return primary.supportedUrls;
    },
    async doGenerate(options) {
      try {
        return await primary.doGenerate(options);
      } catch (error) {
        failover(error);
        return fallback.doGenerate(options);
      }
    },
    async doStream(options) {
      try {
        return await primary.doStream(options);
      } catch (error) {
        failover(error);
        return fallback.doStream(options);
      }
    },
  };
}

// Picked by scripts/eval-habits.mjs on 2026-12-12, reasoning off, 60 sentences:
//   mimo-v2.6-flash      58 right, US$0.038 per 1,000 reads
//   deepseek-v4.1-flash  56 right, US$0.068
//   hy4-flash            55 right, US$0.090 (lower list price, but it barely caches)
const PRIMARY_MODEL = process.env.OPENCODE_MODEL ?? "mimo-v2.6-flash";
const FALLBACK_MODEL = process.env.OPENCODE_FALLBACK_MODEL ?? "deepseek-v4.1-flash";

// The chat must look cards up before it answers. mimo-v2.6-flash ignores
// `toolChoice: "required"` and made up cards in 9 of 60 answers, so it can't
// serve the chat, not even as a fallback.
const CHAT_MODEL = process.env.OPENCODE_CHAT_MODEL ?? "deepseek-v4.1-flash";
const CHAT_FALLBACK_MODEL = process.env.OPENCODE_CHAT_FALLBACK_MODEL ?? "hy4-flash";

export const llmConfigured = Boolean(
  process.env.OPENCODE_API_KEY ??
    process.env.GEMINI_API_KEY ??
    process.env.GOOGLE_GENERATIVE_AI_API_KEY
);

export const llm = process.env.OPENCODE_API_KEY
  ? withFallback(gateway(PRIMARY_MODEL), gateway(FALLBACK_MODEL))
  : google(process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite");

export const chatLlm = process.env.OPENCODE_API_KEY
  ? withFallback(gateway(CHAT_MODEL), gateway(CHAT_FALLBACK_MODEL))
  : llm;

/**
 * Reasoning is on by default in these models. Turning it off kept the eval
 * score and cut output tokens by ten.
 */
export const noReasoning: SharedV4ProviderOptions = {
  deepseek: { thinking: { type: "disabled" } },
};

/** The gateway routes and caches by session, so each conversation sends its own id. */
export function sessionHeaders(sessionId: string): Record<string, string> {
  return { "x-opencode-session": sessionId };
}
