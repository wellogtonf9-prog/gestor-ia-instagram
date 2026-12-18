import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { z } from "zod";
import { db } from "../lib/admin.js";
import { DEFAULT_SETTINGS, reapStaleReservations, settingsRef } from "../lib/budget.js";
import { parseInput, requireUser, toHttps } from "../lib/guards.js";
import { budgetSettingsInput, userSettingsInput } from "../lib/schemas.js";
import { LIMITS, REGION } from "../config.js";
import { callableOpts } from "./common.js";

/** Cria o perfil e o orçamento padrão no primeiro acesso (idempotente). */
export const ensureUserProfile = onCall(callableOpts, async (request) => {
  const uid = requireUser(request);
  try {
    const created = await db.runTransaction(async (tx) => {
      const ref = db.doc(`users/${uid}`);
      const snap = await tx.get(ref);
      if (snap.exists) return false;
      tx.set(ref, {
        email: request.auth?.token.email ?? null,
        displayName: (request.auth?.token.name as string | undefined) ?? null,
        timezone: DEFAULT_SETTINGS.timezone,
        createdAt: Timestamp.now(),
      });
      tx.set(settingsRef(db, uid), DEFAULT_SETTINGS);
      return true;
    });
    return { created };
  } catch (e) {
    throw toHttps(e);
  }
});

export const updateUserSettings = onCall(callableOpts, async (request) => {
  const uid = requireUser(request);
  const input = parseInput(userSettingsInput, request.data);
  try {
    if (input.timezone) {
      parseInput(budgetSettingsInput, { timezone: input.timezone }); // valida o fuso
      await settingsRef(db, uid).set({ timezone: input.timezone }, { merge: true });
    }
    await db.doc(`users/${uid}`).set({ ...input, updatedAt: Timestamp.now() }, { merge: true });
    return { ok: true };
  } catch (e) {
    throw toHttps(e);
  }
});

/** Define limites e prioridades de IA. A validação (faixas, mensal ≥ diário) é feita aqui, no servidor. */
export const updateBudgetSettings = onCall(callableOpts, async (request) => {
  const uid = requireUser(request);
  const input = parseInput(budgetSettingsInput, request.data);
  try {
    // Mensal ≥ diário também contra o valor já salvo.
    const current = (await settingsRef(db, uid).get()).data();
    const daily = input.dailyLimitTokens ?? current?.dailyLimitTokens ?? DEFAULT_SETTINGS.dailyLimitTokens;
    const monthly = input.monthlyLimitTokens !== undefined ? input.monthlyLimitTokens : (current?.monthlyLimitTokens ?? null);
    if (monthly != null && monthly < daily) {
      throw new HttpsError("invalid-argument", "O limite mensal deve ser maior ou igual ao diário.");
    }
    await settingsRef(db, uid).set(input, { merge: true });
    return { ok: true };
  } catch (e) {
    throw toHttps(e);
  }
});

/** Exclusão de conta: apaga dados, tokens, arquivos e o usuário do Auth. Exige login recente. */
export const deleteAccount = onCall({ ...callableOpts, timeoutSeconds: 300 }, async (request) => {
  const uid = requireUser(request);
  parseInput(z.object({ confirm: z.literal("EXCLUIR") }), request.data);
  const authTime = Number((request.auth?.token as { auth_time?: number }).auth_time ?? 0);
  if (Date.now() / 1000 - authTime > 300) {
    throw new HttpsError("permission-denied", "Por segurança, entre novamente antes de excluir a conta.", {
      reason: "recent-login",
    });
  }
  try {
    await db.recursiveDelete(db.doc(`users/${uid}`));
    await db.doc(`secrets/${uid}`).delete();
    const links = await db.collection("igAccounts").where("uid", "==", uid).get();
    await Promise.all(links.docs.map((d) => d.ref.delete()));
    await getStorage()
      .bucket()
      .deleteFiles({ prefix: `users/${uid}/`, force: true })
      .catch((e) => console.error("Falha ao apagar arquivos", { name: (e as Error).name }));
    await getAuth().deleteUser(uid);
    return { ok: true };
  } catch (e) {
    throw toHttps(e);
  }
});

/** Libera reservas de tokens esquecidas (função que caiu entre reservar e acertar). */
export const reapReservations = onSchedule(
  { schedule: "every 15 minutes", region: REGION, timeoutSeconds: 120 },
  async () => {
    const n = await reapStaleReservations(db, new Date(), LIMITS.reservationMaxAgeMs);
    if (n > 0) console.log(`Reservas expiradas liberadas: ${n}`);
  },
);
