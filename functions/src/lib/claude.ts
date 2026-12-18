import { HttpsError } from "firebase-functions/v2/https";
import type { Firestore } from "firebase-admin/firestore";
import {
  mergeSettings,
  releaseReservation,
  reserveTokens,
  settingsRef,
  settleReservation,
  type BudgetSettings,
  type Priority,
} from "./budget.js";
import type { TokenUsage } from "./pricing.js";

/** Subconjunto da API de mensagens usado aqui — facilita testar com um cliente falso. */
export interface ClaudeClient {
  messages: {
    create(params: {
      model: string;
      max_tokens: number;
      system: string;
      messages: { role: "user" | "assistant"; content: string }[];
    }): Promise<{
      content: { type: string; text?: string }[];
      usage: {
        input_tokens: number;
        output_tokens: number;
        cache_creation_input_tokens?: number | null;
        cache_read_input_tokens?: number | null;
      };
      stop_reason?: string | null;
    }>;
  };
}

export interface ClaudeTask {
  uid: string;
  taskType: string;
  taskId?: string;
  model: string;
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  maxTokens: number;
  priority?: Priority;
}

export interface ClaudeResult {
  text: string;
  usage: TokenUsage;
  costUsd: number | null;
  totalTokens: number;
  stopReason: string | null;
}

/** Estimativa conservadora de tokens de entrada (~3 caracteres por token em português). */
export function estimateInputTokens(system: string, messages: { content: string }[]): number {
  const chars = system.length + messages.reduce((n, m) => n + m.content.length, 0);
  return Math.ceil(chars / 3) + 50;
}

/**
 * Executa UMA chamada ao Claude sob o orçamento do usuário:
 * reserva → chama a API → acerta com o uso real (ou libera se falhar).
 */
export async function runClaudeTask(
  deps: { db: Firestore; client: ClaudeClient },
  task: ClaudeTask,
): Promise<ClaudeResult> {
  const { db, client } = deps;

  let priority = task.priority;
  if (!priority) {
    const s = await settingsRef(db, task.uid).get();
    const settings: BudgetSettings = mergeSettings(s.data() as Partial<BudgetSettings> | undefined);
    priority = settings.taskPriorities[task.taskType] ?? "normal";
  }

  const estimate = estimateInputTokens(task.system, task.messages) + task.maxTokens;
  const reservation = await reserveTokens(db, task.uid, { estimate, priority, taskType: task.taskType });

  let response;
  try {
    response = await client.messages.create({
      model: task.model,
      max_tokens: task.maxTokens,
      system: task.system,
      messages: task.messages,
    });
  } catch (err) {
    await releaseReservation(db, task.uid, reservation.reservationId).catch(() => undefined);
    throw mapAnthropicError(err);
  }

  const usage: TokenUsage = {
    inputTokens: response.usage.input_tokens ?? 0,
    outputTokens: response.usage.output_tokens ?? 0,
    cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
  };

  // A chamada já consumiu tokens: tenta acertar até 3 vezes antes de desistir.
  let settled;
  let lastErr: unknown;
  for (let i = 0; i < 3 && !settled; i++) {
    try {
      settled = await settleReservation(db, task.uid, reservation.reservationId, usage, {
        model: task.model,
        taskType: task.taskType,
        taskId: task.taskId,
        priority,
      });
    } catch (e) {
      lastErr = e;
    }
  }
  if (!settled) {
    // Não derruba a resposta já paga; a reserva expira pela rotina de limpeza.
    console.error("Falha ao registrar consumo", { uid: task.uid, taskType: task.taskType, err: String(lastErr) });
  }

  const text = response.content
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("");
  const total = usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return {
    text,
    usage,
    costUsd: settled?.costUsd ?? null,
    totalTokens: total,
    stopReason: response.stop_reason ?? null,
  };
}

/** Converte erros da API/orçamento em erros seguros para o cliente (sem vazar detalhes internos). */
export function mapAnthropicError(err: unknown): HttpsError {
  const e = err as { status?: number; message?: string; error?: { error?: { details?: { error_code?: string } } } };
  if (e?.status === 429) {
    const code = e.error?.error?.details?.error_code;
    if (code === "enforced_spend_limit_reached") {
      return new HttpsError("resource-exhausted", "O limite de gasto mensal da conta Anthropic foi atingido.");
    }
    return new HttpsError("resource-exhausted", "A API do Claude está limitando as requisições. Tente em instantes.");
  }
  if (e?.status === 400 && typeof e.message === "string" && e.message.includes("You have reached your specified")) {
    return new HttpsError("resource-exhausted", "O limite de gasto configurado no Console da Anthropic foi atingido.");
  }
  console.error("Erro na API do Claude", { status: e?.status });
  return new HttpsError("internal", "Não foi possível consultar a IA agora. Tente novamente.");
}
