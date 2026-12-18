import { onCall, HttpsError } from "firebase-functions/v2/https";
import { Timestamp } from "firebase-admin/firestore";
import { db } from "../lib/admin.js";
import { ANTHROPIC_API_KEY, LIMITS } from "../config.js";
import { runClaudeTask } from "../lib/claude.js";
import { enforceRateLimit } from "../lib/rateLimit.js";
import { parseInput, requireUser, toHttps } from "../lib/guards.js";
import { MODELS } from "../lib/pricing.js";
import {
  diagnosisSystem,
  diagnosisUser,
  INTERVIEW_GREETING,
  interviewSystem,
  type MediaItem,
} from "../lib/prompts.js";
import {
  interviewTurnInput,
  missingRequired,
  saveBusinessInput,
  type BusinessProfile,
} from "../lib/schemas.js";
import { buildApiMessages, parseInterviewOutput, type Msg } from "../lib/interview.js";
import { callableOpts, makeClaudeClient } from "./common.js";

/** Entrevista inicial: uma rodada de conversa com o Claude (modelo rápido). */
export const interviewTurn = onCall(
  { ...callableOpts, secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120 },
  async (request) => {
    const uid = requireUser(request, { verified: true });
    const { message } = parseInput(interviewTurnInput, request.data);
    try {
      await enforceRateLimit(db, uid, "ai", LIMITS.aiCallsPerHour, 3600);

      const convRef = db.doc(`users/${uid}/conversations/interview`);
      const profRef = db.doc(`users/${uid}/business/profile`);
      const [convSnap, profSnap] = await Promise.all([convRef.get(), profRef.get()]);
      const nowIso = new Date().toISOString();
      const history: Msg[] = convSnap.exists
        ? ((convSnap.data()?.messages as Msg[]) ?? [])
        : [{ role: "assistant", content: INTERVIEW_GREETING, at: nowIso }];
      const profile = (profSnap.data()?.fields ?? {}) as BusinessProfile;

      const result = await runClaudeTask(
        { db, client: makeClaudeClient() },
        {
          uid,
          taskType: "interview",
          model: MODELS.fast,
          system: interviewSystem(profile),
          messages: buildApiMessages(history, message),
          maxTokens: LIMITS.maxOutputTokens.interview,
        },
      );

      const { reply, updates } = parseInterviewOutput(result.text);
      const merged: BusinessProfile = { ...profile, ...updates };
      const missing = missingRequired(merged);

      const messages: Msg[] = [
        ...history,
        { role: "user", content: message, at: nowIso },
        { role: "assistant", content: reply, at: new Date().toISOString() },
      ].slice(-60) as Msg[];
      await Promise.all([
        convRef.set({ messages, updatedAt: Timestamp.now() }),
        profRef.set(
          { fields: merged, interviewComplete: missing.length === 0, updatedAt: Timestamp.now() },
          { merge: true },
        ),
      ]);

      return { reply, missing, interviewComplete: missing.length === 0, tokensUsed: result.totalTokens };
    } catch (e) {
      throw toHttps(e);
    }
  },
);

/** Diagnóstico inicial (modelo mais capaz), usando a entrevista e — se houver — os dados sincronizados do Instagram. */
export const generateDiagnosis = onCall(
  { ...callableOpts, secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 180 },
  async (request) => {
    const uid = requireUser(request, { verified: true });
    try {
      await enforceRateLimit(db, uid, "diagnosis", LIMITS.diagnosisPerHour, 3600);

      const [profSnap, igSnap] = await Promise.all([
        db.doc(`users/${uid}/business/profile`).get(),
        db.doc(`users/${uid}/instagramData/snapshot`).get(),
      ]);
      const profile = (profSnap.data()?.fields ?? {}) as BusinessProfile;
      const missing = missingRequired(profile);
      if (missing.length > 0) {
        throw new HttpsError("failed-precondition", "Conclua a entrevista antes de gerar o diagnóstico.", { missing });
      }

      const ig = igSnap.exists
        ? {
            username: igSnap.data()?.profile?.username as string | undefined,
            followersCount: igSnap.data()?.profile?.followers_count as number | undefined,
            mediaCount: igSnap.data()?.profile?.media_count as number | undefined,
            media: (igSnap.data()?.media ?? []) as MediaItem[],
          }
        : null;

      const result = await runClaudeTask(
        { db, client: makeClaudeClient() },
        {
          uid,
          taskType: "diagnosis",
          model: MODELS.smart,
          system: diagnosisSystem(),
          messages: [{ role: "user", content: diagnosisUser(profile, ig) }],
          maxTokens: LIMITS.maxOutputTokens.diagnosis,
        },
      );

      await db.doc(`users/${uid}/business/diagnosis`).set({
        markdown: result.text,
        generatedAt: Timestamp.now(),
        model: MODELS.smart,
        edited: false,
        basedOn: { instagram: ig !== null, mediaCount: ig?.media.length ?? 0 },
      });
      return { markdown: result.text, tokensUsed: result.totalTokens, costUsdEstimated: result.costUsd };
    } catch (e) {
      throw toHttps(e);
    }
  },
);

/** Salva edições do usuário no perfil de negócio e/ou no diagnóstico. */
export const saveBusinessDocument = onCall(callableOpts, async (request) => {
  const uid = requireUser(request);
  const input = parseInput(saveBusinessInput, request.data);
  try {
    const writes: Promise<unknown>[] = [];
    if (input.profile) {
      const ref = db.doc(`users/${uid}/business/profile`);
      const current = ((await ref.get()).data()?.fields ?? {}) as BusinessProfile;
      const merged = { ...current, ...input.profile };
      writes.push(
        ref.set(
          { fields: merged, interviewComplete: missingRequired(merged).length === 0, updatedAt: Timestamp.now() },
          { merge: true },
        ),
      );
    }
    if (input.diagnosisMarkdown !== undefined) {
      writes.push(
        db
          .doc(`users/${uid}/business/diagnosis`)
          .set({ markdown: input.diagnosisMarkdown, edited: true, editedAt: Timestamp.now() }, { merge: true }),
      );
    }
    await Promise.all(writes);
    return { ok: true };
  } catch (e) {
    throw toHttps(e);
  }
});
