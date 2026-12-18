/**
 * Preços em USD por milhão de tokens.
 * Fonte oficial: https://platform.claude.com/docs/en/about-claude/pricing (conferido em 22/10/2026).
 * Os valores são ESTIMATIVAS para o painel — a fatura real é a do Console da Anthropic.
 * Se os preços mudarem, ajuste só este arquivo.
 */
export interface TokenUsage {
  /** input_tokens da API (tokens após o último breakpoint de cache). */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

interface Rates {
  input: number;
  output: number;
  cacheWrite: number; // escrita de cache de 5 min
  cacheRead: number;
}

interface ModelPricing {
  standard: Rates;
  /** Haiku 5.5 cobra mais quando o prompt passa de 100 mil tokens. */
  longPrompt?: { threshold: number; rates: Rates };
}

export const MODELS = {
  /** Tarefas rápidas e baratas (entrevista, legendas, hashtags). */
  fast: "claude-haiku-5-5",
  /** Estratégia, diagnóstico e planejamento. */
  smart: "claude-sonnet-5-5",
} as const;

export const PRICING: Record<string, ModelPricing> = {
  "claude-haiku-5-5": {
    standard: { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
    longPrompt: {
      threshold: 100_000,
      rates: { input: 0.5, output: 2.5, cacheWrite: 0.625, cacheRead: 0.05 },
    },
  },
  "claude-sonnet-5-5": {
    standard: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  },
};

/** Total de tokens consumidos pela operação (entrada + cache + saída). */
export function totalTokens(u: TokenUsage): number {
  return u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens + u.outputTokens;
}

/** Custo estimado em USD, ou null se o modelo não estiver na tabela. */
export function estimateCostUsd(model: string, u: TokenUsage): number | null {
  const p = PRICING[model];
  if (!p) return null;
  const promptTokens = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  const r = p.longPrompt && promptTokens > p.longPrompt.threshold ? p.longPrompt.rates : p.standard;
  const usd =
    (u.inputTokens * r.input +
      u.outputTokens * r.output +
      u.cacheWriteTokens * r.cacheWrite +
      u.cacheReadTokens * r.cacheRead) /
    1_000_000;
  return Math.round(usd * 1e6) / 1e6;
}
