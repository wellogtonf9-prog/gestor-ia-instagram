import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import type { ZodType } from "zod";
import { BudgetExceededError, ServiceLimitError } from "./budget.js";
import { RateLimitError } from "./rateLimit.js";

/** Converte erros internos (orçamento, limite, etc.) em erros seguros para o cliente. */
export function toHttps(err: unknown): HttpsError {
  if (err instanceof HttpsError) return err;
  if (err instanceof BudgetExceededError) {
    return new HttpsError(
      "resource-exhausted",
      err.info.scope === "day"
        ? "O orçamento diário de IA não comporta esta operação. Aumente o limite em “Uso de IA e Tokens” ou tente amanhã."
        : "O orçamento mensal de IA não comporta esta operação.",
      { reason: "budget", ...err.info },
    );
  }
  if (err instanceof RateLimitError) {
    return new HttpsError("resource-exhausted", "Muitas solicitações seguidas. Aguarde um pouco e tente de novo.", {
      reason: "rate_limit",
    });
  }
  if (err instanceof ServiceLimitError) {
    return new HttpsError("resource-exhausted", "O limite diário deste serviço foi atingido.", { reason: "service" });
  }
  console.error("Erro inesperado", { name: (err as Error)?.name });
  return new HttpsError("internal", "Algo deu errado. Tente novamente.");
}

/** Exige usuário autenticado. Com `verified`, exige e-mail confirmado (recursos que custam dinheiro). */
export function requireUser(request: CallableRequest, opts: { verified?: boolean } = {}): string {
  if (!request.auth) throw new HttpsError("unauthenticated", "Faça login para continuar.");
  if (opts.verified && request.auth.token.email_verified !== true) {
    throw new HttpsError("failed-precondition", "Confirme seu e-mail para usar este recurso.");
  }
  return request.auth.uid;
}

/** Valida a entrada com zod; nunca devolve detalhes internos. */
export function parseInput<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    const where = first?.path?.length ? ` (${first.path.join(".")})` : "";
    throw new HttpsError("invalid-argument", `Dados inválidos${where}.`);
  }
  return r.data;
}
