import { describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { runClaudeTask, mapAnthropicError, estimateInputTokens, type ClaudeClient } from "../lib/claude.js";
import { BudgetExceededError, DEFAULT_SETTINGS, dayKey } from "../lib/budget.js";
import { toHttps } from "../lib/guards.js";
import { FakeFirestore } from "./fakeFirestore.js";

const UID = "u1";
function setup(settings: Record<string, unknown> = {}) {
  const fake = new FakeFirestore();
  fake.store.set(`users/${UID}/aiBudget/settings`, { data: { ...DEFAULT_SETTINGS, ...settings }, version: 1 });
  return { fake, db: fake as unknown as Firestore };
}
const today = () => dayKey(new Date(), DEFAULT_SETTINGS.timezone);
const task = (over: Record<string, unknown> = {}) => ({
  uid: UID,
  taskType: "interview",
  model: "claude-haiku-5-5",
  system: "sistema",
  messages: [{ role: "user" as const, content: "olá" }],
  maxTokens: 500,
  ...over,
});
const okClient = (input: number, output: number): ClaudeClient & { create: ReturnType<typeof vi.fn> } => {
  const create = vi.fn(async () => ({
    content: [{ type: "text", text: "resposta" }],
    usage: { input_tokens: input, output_tokens: output },
    stop_reason: "end_turn",
  }));
  return { messages: { create }, create } as never;
};

describe("runClaudeTask", () => {
  it("contabiliza o uso REAL devolvido pela API (não a estimativa)", async () => {
    const { fake, db } = setup();
    const client = okClient(120, 80);
    const r = await runClaudeTask({ db, client }, task());
    expect(r.text).toBe("resposta");
    expect(r.totalTokens).toBe(200);
    const day = fake.read(`users/${UID}/aiUsage/${today()}`)!;
    expect(day.totalTokens).toBe(200);
    expect(day.reservedTokens).toBe(0); // a reserva (estimativa maior) foi trocada pelo real
    expect(client.create).toHaveBeenCalledOnce();
    expect(client.create.mock.calls[0][0]).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 500 });
  });

  it("não chama a API quando o orçamento não comporta a operação", async () => {
    const { db } = setup({ dailyLimitTokens: 1000 });
    const client = okClient(1, 1);
    await expect(runClaudeTask({ db, client }, task({ maxTokens: 900, system: "x".repeat(900) }))).rejects.toBeInstanceOf(BudgetExceededError);
    expect(client.create).not.toHaveBeenCalled();
  });

  it("se a API falhar, devolve a reserva e não consome nada", async () => {
    const { fake, db } = setup();
    const client = { messages: { create: vi.fn().mockRejectedValue(Object.assign(new Error("boom"), { status: 500 })) } } as never;
    await expect(runClaudeTask({ db, client }, task())).rejects.toBeInstanceOf(HttpsError);
    const day = fake.read(`users/${UID}/aiUsage/${today()}`)!;
    expect(day.reservedTokens).toBe(0);
    expect(day.totalTokens ?? 0).toBe(0);
  });

  it("usa a prioridade configurada para o tipo de tarefa (baixa para quando passa de 70%)", async () => {
    const { db } = setup({ dailyLimitTokens: 2000, taskPriorities: { research: "low" } });
    const client = okClient(1, 1);
    // reserva ≈ 50 + 1500 de saída = ~1555 > 70% de 2000 (1400) → bloqueada por ser de baixa prioridade
    await expect(runClaudeTask({ db, client }, task({ taskType: "research", maxTokens: 1500 }))).rejects.toBeInstanceOf(BudgetExceededError);
    // a mesma operação com prioridade alta passa
    await expect(runClaudeTask({ db, client }, task({ taskType: "research", maxTokens: 1500, priority: "high" }))).resolves.toBeTruthy();
  });

  it("10 chamadas paralelas ao Claude nunca passam do limite diário", async () => {
    const { fake, db } = setup({ dailyLimitTokens: 5000 });
    const client = okClient(300, 200); // 500 reais por chamada; reserva estimada ~ 550
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => runClaudeTask({ db, client }, task({ priority: "high" }))));
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const day = fake.read(`users/${UID}/aiUsage/${today()}`)!;
    expect(day.totalTokens).toBe(ok * 500);
    expect(day.totalTokens).toBeLessThanOrEqual(5000);
    expect(day.reservedTokens).toBe(0);
    expect(client.create).toHaveBeenCalledTimes(ok); // só chamou a API para o que foi autorizado
  });
});

describe("mapAnthropicError / toHttps", () => {
  it("limite de gasto da conta Anthropic (429 sem retry) vira mensagem clara", () => {
    const e = mapAnthropicError({ status: 429, error: { error: { details: { error_code: "enforced_spend_limit_reached" } } } });
    expect(e.code).toBe("resource-exhausted");
    expect(e.message).toMatch(/gasto mensal/);
  });
  it("limite de gasto configurado no Console (400) é reconhecido", () => {
    const e = mapAnthropicError({ status: 400, message: "You have reached your specified API usage limits. ..." });
    expect(e.code).toBe("resource-exhausted");
  });
  it("erros desconhecidos não vazam detalhes internos", () => {
    const e = mapAnthropicError({ status: 500, message: "chave sk-ant-123 inválida" });
    expect(e.code).toBe("internal");
    expect(e.message).not.toContain("sk-ant");
  });
  it("toHttps entrega ao app os números do orçamento", () => {
    const e = toHttps(new BudgetExceededError({ scope: "day", limit: 10_000, used: 9000, requested: 1500, remaining: 1000 }));
    expect(e.code).toBe("resource-exhausted");
    expect(e.details).toMatchObject({ reason: "budget", remaining: 1000, limit: 10_000 });
  });
  it("toHttps esconde erros inesperados", () => {
    const e = toHttps(new Error("senha do banco: 123"));
    expect(e.code).toBe("internal");
    expect(e.message).not.toContain("senha");
  });
});

describe("estimateInputTokens", () => {
  it("é conservadora (≈3 caracteres por token)", () => {
    expect(estimateInputTokens("a".repeat(300), [{ content: "b".repeat(300) }])).toBe(250);
  });
});
