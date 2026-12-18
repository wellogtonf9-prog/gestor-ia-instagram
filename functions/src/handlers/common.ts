import Anthropic from "@anthropic-ai/sdk";
import { CORS_ORIGINS, ENFORCE_APP_CHECK, REGION, ANTHROPIC_API_KEY } from "../config.js";
import type { ClaudeClient } from "../lib/claude.js";

/** Opções comuns a todas as funções callable. */
export const callableOpts = {
  region: REGION,
  cors: CORS_ORIGINS,
  enforceAppCheck: ENFORCE_APP_CHECK,
  maxInstances: 10,
} as const;

/** Cliente do Claude. A chave vem do Secret Manager e nunca sai do servidor. */
export function makeClaudeClient(): ClaudeClient {
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 1, timeout: 90_000 });
  return client as unknown as ClaudeClient;
}
