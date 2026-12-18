import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";
import type { BudgetSettings, BusinessFields } from "./types";

/** Todas as operações sensíveis passam pelas Cloud Functions: o navegador nunca grava no banco nem vê segredos. */
function call<I, O>(name: string) {
  const fn = httpsCallable<I, O>(functions, name);
  return async (data: I): Promise<O> => (await fn(data)).data;
}

export const api = {
  ensureUserProfile: call<void, { created: boolean }>("ensureUserProfile"),
  updateUserSettings: call<{ displayName?: string; timezone?: string }, { ok: boolean }>("updateUserSettings"),
  updateBudgetSettings: call<Partial<BudgetSettings>, { ok: boolean }>("updateBudgetSettings"),
  deleteAccount: call<{ confirm: "EXCLUIR" }, { ok: boolean }>("deleteAccount"),

  interviewTurn: call<{ message: string }, { reply: string; missing: string[]; interviewComplete: boolean; tokensUsed: number }>(
    "interviewTurn",
  ),
  generateDiagnosis: call<void, { markdown: string; tokensUsed: number; costUsdEstimated: number | null }>("generateDiagnosis"),
  saveBusinessDocument: call<{ profile?: BusinessFields; diagnosisMarkdown?: string }, { ok: boolean }>("saveBusinessDocument"),

  getInstagramAuthUrl: call<void, { url: string }>("getInstagramAuthUrl"),
  syncInstagram: call<void, { mediaCount: number }>("syncInstagram"),
  disconnectInstagram: call<void, { ok: boolean }>("disconnectInstagram"),
};
