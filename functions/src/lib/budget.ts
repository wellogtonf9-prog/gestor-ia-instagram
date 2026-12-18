import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { estimateCostUsd, totalTokens, type TokenUsage } from "./pricing.js";

/**
 * ORÇAMENTO DE TOKENS DE IA (roda só no backend).
 *
 * Como impede estouro mesmo com operações paralelas:
 *  1. ANTES de chamar o Claude, `reserveTokens` roda uma transação no Firestore que soma
 *     (consumido + reservado) e só autoriza se couber no limite. Duas chamadas simultâneas
 *     disputam o mesmo documento do dia, então o Firestore as serializa.
 *  2. DEPOIS da chamada, `settleReservation` troca a reserva pelo consumo REAL devolvido pela API.
 *  3. Se a chamada falhar, `releaseReservation` devolve a reserva.
 *  4. Reservas esquecidas (função caiu no meio) expiram em `reapStaleReservations`.
 *
 * Tokens de IA, créditos de imagem e custos da Meta NÃO se misturam: imagens têm contador
 * e limite próprios (`chargeService`).
 */

export type Priority = "high" | "normal" | "low";

/** Fração do limite diário que cada prioridade pode usar. Tarefas de baixa prioridade param antes. */
export const PRIORITY_CAP: Record<Priority, number> = { high: 1, normal: 0.9, low: 0.7 };

export interface BudgetSettings {
  dailyLimitTokens: number;
  monthlyLimitTokens: number | null;
  /** Frações (0–1) do limite diário que disparam alerta. */
  alertThresholds: number[];
  timezone: string;
  /** Limite diário de unidades de geração de imagem (0 = desativado). */
  imageDailyLimitUnits: number;
  taskPriorities: Record<string, Priority>;
}

export const DEFAULT_SETTINGS: BudgetSettings = {
  dailyLimitTokens: 30_000,
  monthlyLimitTokens: null,
  alertThresholds: [0.5, 0.8, 1],
  timezone: "America/Sao_Paulo",
  imageDailyLimitUnits: 0,
  taskPriorities: { interview: "high", diagnosis: "normal", content: "normal", research: "low" },
};

export class BudgetExceededError extends Error {
  constructor(
    public readonly info: {
      scope: "day" | "month";
      limit: number;
      used: number;
      requested: number;
      remaining: number;
    },
  ) {
    super(`Orçamento de tokens (${info.scope === "day" ? "diário" : "mensal"}) insuficiente.`);
    this.name = "BudgetExceededError";
  }
}

export class ServiceLimitError extends Error {
  constructor(public readonly service: string) {
    super(`Limite diário do serviço "${service}" atingido.`);
    this.name = "ServiceLimitError";
  }
}

// ─── Referências de documentos ──────────────────────────────────────────────

export const settingsRef = (db: Firestore, uid: string) => db.doc(`users/${uid}/aiBudget/settings`);
export const usageRef = (db: Firestore, uid: string, key: string) => db.doc(`users/${uid}/aiUsage/${key}`);
const reservationRef = (db: Firestore, uid: string, id: string) => db.doc(`users/${uid}/aiReservations/${id}`);
const logRef = (db: Firestore, uid: string, id: string) => db.doc(`users/${uid}/aiUsageLog/${id}`);

export function mergeSettings(data: Partial<BudgetSettings> | undefined): BudgetSettings {
  return { ...DEFAULT_SETTINGS, ...(data ?? {}) };
}

/** Chave do dia (YYYY-MM-DD) no fuso do usuário. */
export function dayKey(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts; // en-CA => 2026-10-22
}

// ─── Reserva ────────────────────────────────────────────────────────────────

export interface Reservation {
  reservationId: string;
  dayKey: string;
  monthKey: string;
  estimate: number;
}

export async function reserveTokens(
  db: Firestore,
  uid: string,
  opts: { estimate: number; priority: Priority; taskType: string; now?: Date },
): Promise<Reservation> {
  const estimate = Math.ceil(opts.estimate);
  if (!Number.isFinite(estimate) || estimate <= 0) throw new Error("Estimativa de tokens inválida.");
  const now = opts.now ?? new Date();
  const reservationId = db.collection(`users/${uid}/aiReservations`).doc().id;

  return db.runTransaction(async (tx) => {
    const sSnap = await tx.get(settingsRef(db, uid));
    const settings = mergeSettings(sSnap.data() as Partial<BudgetSettings> | undefined);
    const dKey = dayKey(now, settings.timezone);
    const mKey = dKey.slice(0, 7);
    const dRef = usageRef(db, uid, dKey);
    const mRef = usageRef(db, uid, mKey);
    const [dSnap, mSnap] = await Promise.all([tx.get(dRef), tx.get(mRef)]);

    const cap = PRIORITY_CAP[opts.priority] ?? PRIORITY_CAP.normal;

    const d = dSnap.data() ?? {};
    const dayUsed = (d.totalTokens ?? 0) + (d.reservedTokens ?? 0);
    const dayCap = Math.floor(settings.dailyLimitTokens * cap);
    if (dayUsed + estimate > dayCap) {
      throw new BudgetExceededError({
        scope: "day",
        limit: settings.dailyLimitTokens,
        used: dayUsed,
        requested: estimate,
        remaining: Math.max(0, dayCap - dayUsed),
      });
    }

    const m = mSnap.data() ?? {};
    if (settings.monthlyLimitTokens) {
      const monthUsed = (m.totalTokens ?? 0) + (m.reservedTokens ?? 0);
      const monthCap = Math.floor(settings.monthlyLimitTokens * cap);
      if (monthUsed + estimate > monthCap) {
        throw new BudgetExceededError({
          scope: "month",
          limit: settings.monthlyLimitTokens,
          used: monthUsed,
          requested: estimate,
          remaining: Math.max(0, monthCap - monthUsed),
        });
      }
    }

    const stamp = { updatedAt: Timestamp.fromDate(now) };
    tx.set(dRef, { period: dKey, reservedTokens: FieldValue.increment(estimate), ...stamp }, { merge: true });
    tx.set(mRef, { period: mKey, reservedTokens: FieldValue.increment(estimate), ...stamp }, { merge: true });
    tx.set(reservationRef(db, uid, reservationId), {
      estimate,
      dayKey: dKey,
      monthKey: mKey,
      priority: opts.priority,
      taskType: opts.taskType,
      status: "pending",
      createdAt: Timestamp.fromDate(now),
    });
    return { reservationId, dayKey: dKey, monthKey: mKey, estimate };
  });
}

// ─── Acerto com o consumo real ──────────────────────────────────────────────

export interface SettleMeta {
  model: string;
  taskType: string;
  taskId?: string;
  priority: Priority;
  now?: Date;
}

export interface SettleResult {
  settled: boolean;
  reason?: string;
  actualTokens?: number;
  costUsd?: number | null;
  firedAlerts?: number[];
}

export async function settleReservation(
  db: Firestore,
  uid: string,
  reservationId: string,
  usage: TokenUsage,
  meta: SettleMeta,
): Promise<SettleResult> {
  const now = meta.now ?? new Date();
  const actual = totalTokens(usage);
  const costUsd = estimateCostUsd(meta.model, usage);

  return db.runTransaction(async (tx) => {
    const rRef = reservationRef(db, uid, reservationId);
    const rSnap = await tx.get(rRef);
    if (!rSnap.exists) return { settled: false, reason: "reserva_inexistente" };
    const r = rSnap.data()!;
    if (r.status !== "pending") return { settled: false, reason: String(r.status) }; // idempotente

    const sSnap = await tx.get(settingsRef(db, uid));
    const settings = mergeSettings(sSnap.data() as Partial<BudgetSettings> | undefined);
    const dRef = usageRef(db, uid, r.dayKey);
    const mRef = usageRef(db, uid, r.monthKey);
    const dSnap = await tx.get(dRef);
    const d = dSnap.data() ?? {};

    // Alertas: dispara cada limiar uma vez por dia.
    const newTotal = (d.totalTokens ?? 0) + actual;
    const ratio = settings.dailyLimitTokens > 0 ? newTotal / settings.dailyLimitTokens : 0;
    const already: number[] = d.alertsFired ?? [];
    const fired = settings.alertThresholds.filter((t) => ratio >= t && !already.includes(t));

    const counters = {
      totalTokens: FieldValue.increment(actual),
      inputTokens: FieldValue.increment(usage.inputTokens),
      outputTokens: FieldValue.increment(usage.outputTokens),
      cacheReadTokens: FieldValue.increment(usage.cacheReadTokens),
      cacheWriteTokens: FieldValue.increment(usage.cacheWriteTokens),
      reservedTokens: FieldValue.increment(-r.estimate),
      operations: FieldValue.increment(1),
      costUsdEstimated: FieldValue.increment(costUsd ?? 0),
      updatedAt: Timestamp.fromDate(now),
    };
    tx.set(dRef, { ...counters, ...(fired.length ? { alertsFired: FieldValue.arrayUnion(...fired) } : {}) }, { merge: true });
    tx.set(mRef, counters, { merge: true });
    tx.update(rRef, { status: "settled", settledAt: Timestamp.fromDate(now), actualTokens: actual });
    tx.set(logRef(db, uid, reservationId), {
      at: Timestamp.fromDate(now),
      dayKey: r.dayKey,
      taskType: meta.taskType,
      taskId: meta.taskId ?? null,
      model: meta.model,
      priority: meta.priority,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      totalTokens: actual,
      costUsdEstimated: costUsd, // null = modelo sem preço cadastrado
      usageSource: "api", // contagem real devolvida pela API (não estimada)
    });
    for (const t of fired) {
      tx.set(db.collection(`users/${uid}/notifications`).doc(), {
        type: "ai_budget",
        threshold: t,
        dayKey: r.dayKey,
        message:
          t >= 1
            ? "Você atingiu 100% do orçamento diário de IA. Novas operações estão suspensas até amanhã."
            : `Você já usou ${Math.round(t * 100)}% do orçamento diário de IA.`,
        read: false,
        createdAt: Timestamp.fromDate(now),
      });
    }
    return { settled: true, actualTokens: actual, costUsd, firedAlerts: fired };
  });
}

// ─── Liberação ──────────────────────────────────────────────────────────────

export async function releaseReservation(
  db: Firestore,
  uid: string,
  reservationId: string,
  status: "released" | "expired" = "released",
): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const rRef = reservationRef(db, uid, reservationId);
    const rSnap = await tx.get(rRef);
    if (!rSnap.exists) return false;
    const r = rSnap.data()!;
    if (r.status !== "pending") return false;
    const dec = { reservedTokens: FieldValue.increment(-r.estimate) };
    tx.set(usageRef(db, uid, r.dayKey), dec, { merge: true });
    tx.set(usageRef(db, uid, r.monthKey), dec, { merge: true });
    tx.update(rRef, { status, releasedAt: Timestamp.now() });
    return true;
  });
}

/** Libera reservas pendentes há mais que `maxAgeMs` (função que caiu entre reservar e acertar). */
export async function reapStaleReservations(db: Firestore, now: Date, maxAgeMs: number): Promise<number> {
  const cutoff = Timestamp.fromMillis(now.getTime() - maxAgeMs);
  const snap = await db
    .collectionGroup("aiReservations")
    .where("status", "==", "pending")
    .where("createdAt", "<", cutoff)
    .limit(200)
    .get();
  let released = 0;
  for (const doc of snap.docs) {
    const uid = doc.ref.parent.parent!.id;
    if (await releaseReservation(db, uid, doc.id, "expired")) released++;
  }
  return released;
}

// ─── Serviços que não são tokens de IA (ex.: geração de imagens) ────────────

export async function chargeService(
  db: Firestore,
  uid: string,
  opts: { service: "images"; units: number; costUsd: number; now?: Date },
): Promise<void> {
  const now = opts.now ?? new Date();
  await db.runTransaction(async (tx) => {
    const sSnap = await tx.get(settingsRef(db, uid));
    const settings = mergeSettings(sSnap.data() as Partial<BudgetSettings> | undefined);
    const dKey = dayKey(now, settings.timezone);
    const dRef = usageRef(db, uid, dKey);
    const dSnap = await tx.get(dRef);
    const used = dSnap.data()?.services?.[opts.service]?.units ?? 0;
    if (used + opts.units > settings.imageDailyLimitUnits) throw new ServiceLimitError(opts.service);
    tx.set(
      dRef,
      {
        period: dKey,
        services: {
          [opts.service]: {
            units: FieldValue.increment(opts.units),
            costUsd: FieldValue.increment(opts.costUsd),
          },
        },
        updatedAt: Timestamp.fromDate(now),
      },
      { merge: true },
    );
  });
}
