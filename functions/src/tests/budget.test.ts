import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  BudgetExceededError,
  chargeService,
  dayKey,
  DEFAULT_SETTINGS,
  ServiceLimitError,
  reapStaleReservations,
  releaseReservation,
  reserveTokens,
  settleReservation,
} from "../lib/budget.js";
import { FakeFirestore } from "./fakeFirestore.js";

const UID = "u1";
const NOW = new Date("2026-10-22T15:00:00Z"); // 12:00 em São Paulo
const DAY = "2026-10-22";
const usage = (input: number, output: number) => ({ inputTokens: input, outputTokens: output, cacheReadTokens: 0, cacheWriteTokens: 0 });

function setup(settings: Record<string, unknown> = {}) {
  const fake = new FakeFirestore();
  const db = fake as unknown as Firestore;
  fake.store.set(`users/${UID}/aiBudget/settings`, { data: { ...DEFAULT_SETTINGS, ...settings }, version: 1 });
  return { fake, db };
}
const day = (fake: FakeFirestore, key = DAY) => fake.read(`users/${UID}/aiUsage/${key}`) ?? {};

describe("dayKey", () => {
  it("usa o fuso do usuário para virar o dia", () => {
    const t = new Date("2026-10-23T01:30:00Z");
    expect(dayKey(t, "America/Sao_Paulo")).toBe("2026-10-22");
    expect(dayKey(t, "UTC")).toBe("2026-10-23");
  });
});

describe("reserveTokens", () => {
  it("reserva dentro do limite e soma as reservas", async () => {
    const { fake, db } = setup({ dailyLimitTokens: 10_000 });
    await reserveTokens(db, UID, { estimate: 3000, priority: "high", taskType: "t", now: NOW });
    await reserveTokens(db, UID, { estimate: 2000, priority: "high", taskType: "t", now: NOW });
    expect(day(fake).reservedTokens).toBe(5000);
    expect(fake.read(`users/${UID}/aiUsage/2026-10`)?.reservedTokens).toBe(5000);
  });

  it("bloqueia quando passaria do limite e informa o que resta", async () => {
    const { db } = setup({ dailyLimitTokens: 10_000 });
    await reserveTokens(db, UID, { estimate: 9000, priority: "high", taskType: "t", now: NOW });
    const err = await reserveTokens(db, UID, { estimate: 1500, priority: "high", taskType: "t", now: NOW }).catch((e) => e);
    expect(err).toBeInstanceOf(BudgetExceededError);
    expect(err.info).toMatchObject({ scope: "day", limit: 10_000, used: 9000, requested: 1500, remaining: 1000 });
  });

  it("aplica tetos por prioridade (baixa 70%, normal 90%, alta 100%)", async () => {
    const { db } = setup({ dailyLimitTokens: 10_000 });
    const tryIt = (estimate: number, priority: "high" | "normal" | "low") =>
      reserveTokens(db, UID, { estimate, priority, taskType: "t", now: NOW });
    await expect(tryIt(7001, "low")).rejects.toBeInstanceOf(BudgetExceededError);
    await expect(tryIt(9001, "normal")).rejects.toBeInstanceOf(BudgetExceededError);
    await expect(tryIt(7000, "low")).resolves.toBeTruthy();
    await expect(tryIt(2000, "normal")).resolves.toBeTruthy(); // 9000 no total
    await expect(tryIt(1000, "high")).resolves.toBeTruthy(); // 10000 — só a prioridade alta chega a 100%
    await expect(tryIt(1, "high")).rejects.toBeInstanceOf(BudgetExceededError);
  });

  it("respeita o limite mensal mesmo trocando de dia", async () => {
    const { db } = setup({ dailyLimitTokens: 5000, monthlyLimitTokens: 1000 });
    const r = await reserveTokens(db, UID, { estimate: 600, priority: "high", taskType: "t", now: NOW });
    await settleReservation(db, UID, r.reservationId, usage(300, 300), { model: "claude-haiku-5-5", taskType: "t", priority: "high", now: NOW });
    const nextDay = new Date("2026-10-23T15:00:00Z");
    const err = await reserveTokens(db, UID, { estimate: 600, priority: "high", taskType: "t", now: nextDay }).catch((e) => e);
    expect(err).toBeInstanceOf(BudgetExceededError);
    expect(err.info.scope).toBe("month");
  });

  it("rejeita estimativa inválida", async () => {
    const { db } = setup();
    await expect(reserveTokens(db, UID, { estimate: 0, priority: "high", taskType: "t" })).rejects.toThrow();
    await expect(reserveTokens(db, UID, { estimate: NaN, priority: "high", taskType: "t" })).rejects.toThrow();
  });
});

describe("CONCORRÊNCIA — operações paralelas não ultrapassam o limite", () => {
  it("30 reservas simultâneas de 1.000 com limite de 10.000: exatamente 10 passam", async () => {
    const { fake, db } = setup({ dailyLimitTokens: 10_000 });
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, () => reserveTokens(db, UID, { estimate: 1000, priority: "high", taskType: "t", now: NOW })),
    );
    const ok = results.filter((r) => r.status === "fulfilled");
    const denied = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(10);
    expect(denied).toHaveLength(20);
    for (const d of denied) expect((d as PromiseRejectedResult).reason).toBeInstanceOf(BudgetExceededError);
    expect(day(fake).reservedTokens).toBe(10_000);
    // Prova de que as transações realmente se intercalaram e foram repetidas por conflito:
    expect(fake.conflicts).toBeGreaterThan(0);
  });

  it("CONTROLE NEGATIVO: uma reserva ingênua (lê fora da transação) estoura o limite neste mesmo cenário", async () => {
    const { fake, db } = setup({ dailyLimitTokens: 10_000 });
    const ref = db.doc(`users/${UID}/aiUsage/${DAY}`);
    const naiveReserve = async (estimate: number) => {
      const snap = await ref.get(); // leitura SEM transação
      const used = (snap.data()?.reservedTokens ?? 0) as number;
      if (used + estimate > 10_000) return false;
      await ref.set({ reservedTokens: used + estimate }, { merge: true }); // escrita sobre dado possivelmente velho
      return true;
    };
    const results = await Promise.all(Array.from({ length: 30 }, () => naiveReserve(1000)));
    const admitted = results.filter(Boolean).length;
    // Se o harness realmente intercala, a versão ingênua admite MAIS de 10 (ou perde incrementos).
    expect(admitted).toBeGreaterThan(10);
    expect(fake.read(`users/${UID}/aiUsage/${DAY}`)?.reservedTokens).toBeLessThan(admitted * 1000); // incrementos perdidos
  });

  it("acertos simultâneos trocam todas as reservas pelo consumo real, sem perder nem duplicar", async () => {
    const { fake, db } = setup({ dailyLimitTokens: 10_000 });
    const reservations = await Promise.all(
      Array.from({ length: 10 }, () => reserveTokens(db, UID, { estimate: 1000, priority: "high", taskType: "t", now: NOW })),
    );
    await Promise.all(
      reservations.map((r) =>
        settleReservation(db, UID, r.reservationId, usage(200, 300), { model: "claude-haiku-5-5", taskType: "t", priority: "high", now: NOW }),
      ),
    );
    const d = day(fake);
    expect(d.reservedTokens).toBe(0);
    expect(d.totalTokens).toBe(5000);
    expect(d.inputTokens).toBe(2000);
    expect(d.outputTokens).toBe(3000);
    expect(d.operations).toBe(10);
  });
});

describe("settleReservation", () => {
  it("troca a reserva pelo uso real e registra o log com custo estimado", async () => {
    const { fake, db } = setup();
    const r = await reserveTokens(db, UID, { estimate: 3000, priority: "normal", taskType: "diagnosis", now: NOW });
    const res = await settleReservation(db, UID, r.reservationId, usage(1000, 500), {
      model: "claude-sonnet-5-5",
      taskType: "diagnosis",
      taskId: "abc",
      priority: "normal",
      now: NOW,
    });
    expect(res).toMatchObject({ settled: true, actualTokens: 1500 });
    // Sonnet 5.5: 1000 in × $2/MTok + 500 out × $10/MTok = 0.002 + 0.005
    expect(res.costUsd).toBeCloseTo(0.007, 6);
    const d = day(fake);
    expect(d).toMatchObject({ totalTokens: 1500, reservedTokens: 0, inputTokens: 1000, outputTokens: 500 });
    const log = fake.read(`users/${UID}/aiUsageLog/${r.reservationId}`)!;
    expect(log).toMatchObject({ model: "claude-sonnet-5-5", taskType: "diagnosis", taskId: "abc", totalTokens: 1500, usageSource: "api" });
  });

  it("é idempotente: acertar duas vezes não conta em dobro", async () => {
    const { fake, db } = setup();
    const r = await reserveTokens(db, UID, { estimate: 2000, priority: "high", taskType: "t", now: NOW });
    const meta = { model: "claude-haiku-5-5", taskType: "t", priority: "high" as const, now: NOW };
    await settleReservation(db, UID, r.reservationId, usage(100, 100), meta);
    const second = await settleReservation(db, UID, r.reservationId, usage(100, 100), meta);
    expect(second).toMatchObject({ settled: false, reason: "settled" });
    expect(day(fake).totalTokens).toBe(200);
  });

  it("modelo sem preço cadastrado: custo nulo (não inventa valor) mas conta os tokens", async () => {
    const { fake, db } = setup();
    const r = await reserveTokens(db, UID, { estimate: 500, priority: "high", taskType: "t", now: NOW });
    const res = await settleReservation(db, UID, r.reservationId, usage(10, 10), { model: "modelo-desconhecido", taskType: "t", priority: "high", now: NOW });
    expect(res.costUsd).toBeNull();
    expect(day(fake).totalTokens).toBe(20);
  });

  it("dispara cada alerta uma única vez por dia", async () => {
    const { fake, db } = setup({ dailyLimitTokens: 1000, alertThresholds: [0.5, 0.8, 1] });
    const step = async (n: number) => {
      const r = await reserveTokens(db, UID, { estimate: n, priority: "high", taskType: "t", now: NOW });
      return settleReservation(db, UID, r.reservationId, usage(n, 0), { model: "claude-haiku-5-5", taskType: "t", priority: "high", now: NOW });
    };
    expect((await step(520)).firedAlerts).toEqual([0.5]);
    expect((await step(30)).firedAlerts).toEqual([]); // 550: nada novo
    expect((await step(270)).firedAlerts).toEqual([0.8]); // 820
    expect((await step(180)).firedAlerts).toEqual([1]); // 1000
    const notifications = [...fake.store.keys()].filter((k) => k.startsWith(`users/${UID}/notifications/`));
    expect(notifications).toHaveLength(3);
    expect(day(fake).alertsFired.sort()).toEqual([0.5, 0.8, 1]);
  });
});

describe("releaseReservation", () => {
  it("devolve a reserva e impede acerto posterior", async () => {
    const { fake, db } = setup();
    const r = await reserveTokens(db, UID, { estimate: 4000, priority: "high", taskType: "t", now: NOW });
    expect(await releaseReservation(db, UID, r.reservationId)).toBe(true);
    expect(day(fake).reservedTokens).toBe(0);
    expect(await releaseReservation(db, UID, r.reservationId)).toBe(false); // já liberada
    const s = await settleReservation(db, UID, r.reservationId, usage(1, 1), { model: "claude-haiku-5-5", taskType: "t", priority: "high", now: NOW });
    expect(s.settled).toBe(false);
    expect(day(fake).totalTokens ?? 0).toBe(0);
  });
});

describe("reapStaleReservations", () => {
  it("libera só as reservas antigas, uma única vez", async () => {
    const { fake, db } = setup({ dailyLimitTokens: 10_000 });
    const old = await reserveTokens(db, UID, { estimate: 3000, priority: "high", taskType: "t", now: new Date(NOW.getTime() - 20 * 60_000) });
    const fresh = await reserveTokens(db, UID, { estimate: 1000, priority: "high", taskType: "t", now: new Date(NOW.getTime() - 60_000) });
    expect(await reapStaleReservations(db, NOW, 10 * 60_000)).toBe(1);
    expect(fake.read(`users/${UID}/aiReservations/${old.reservationId}`)?.status).toBe("expired");
    expect(fake.read(`users/${UID}/aiReservations/${fresh.reservationId}`)?.status).toBe("pending");
    expect(day(fake).reservedTokens).toBe(1000);
    expect(await reapStaleReservations(db, NOW, 10 * 60_000)).toBe(0);
  });
});

describe("chargeService (imagens separadas dos tokens)", () => {
  it("tem limite próprio e não mexe nos contadores de tokens", async () => {
    const { fake, db } = setup({ imageDailyLimitUnits: 3 });
    await chargeService(db, UID, { service: "images", units: 2, costUsd: 0.08, now: NOW });
    await expect(chargeService(db, UID, { service: "images", units: 2, costUsd: 0.08, now: NOW })).rejects.toBeInstanceOf(ServiceLimitError);
    const d = day(fake);
    expect(d.services.images).toEqual({ units: 2, costUsd: 0.08 });
    expect(d.totalTokens).toBeUndefined();
  });

  it("com o limite padrão (0) a geração de imagens fica desativada", async () => {
    const { db } = setup();
    await expect(chargeService(db, UID, { service: "images", units: 1, costUsd: 0.04, now: NOW })).rejects.toBeInstanceOf(ServiceLimitError);
  });
});
