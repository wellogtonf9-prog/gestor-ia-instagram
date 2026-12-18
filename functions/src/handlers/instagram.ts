import { createHash, randomBytes } from "node:crypto";
import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db } from "../lib/admin.js";
import {
  APP_URL,
  INSTAGRAM_API_VERSION,
  INSTAGRAM_APP_ID,
  INSTAGRAM_APP_SECRET,
  INSTAGRAM_REDIRECT_URI,
  INSTAGRAM_SCOPES,
  LIMITS,
  REGION,
  TOKEN_ENCRYPTION_KEY,
} from "../config.js";
import { decryptToken, encryptToken, parseKey } from "../lib/crypto.js";
import { requireUser, toHttps } from "../lib/guards.js";
import {
  buildAuthUrl,
  createInstagramClient,
  InstagramApiError,
  isProfessionalAccount,
} from "../lib/instagram.js";
import { enforceRateLimit } from "../lib/rateLimit.js";
import { callableOpts } from "./common.js";

const STATE_TTL_MS = 10 * 60 * 1000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

class LinkedElsewhere extends Error {}

/** 1) O app pede a URL oficial de autorização. O "state" amarra o retorno ao usuário (proteção contra CSRF). */
export const getInstagramAuthUrl = onCall(callableOpts, async (request) => {
  const uid = requireUser(request, { verified: true });
  const appId = INSTAGRAM_APP_ID.value();
  if (!appId) {
    throw new HttpsError("failed-precondition", "A integração com o Instagram ainda não foi configurada pelo administrador.");
  }
  try {
    const state = randomBytes(32).toString("hex");
    await db.doc(`oauthStates/${sha256(state)}`).set({
      uid,
      createdAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() + STATE_TTL_MS),
    });
    const url = buildAuthUrl({
      appId,
      redirectUri: INSTAGRAM_REDIRECT_URI.value(),
      scopes: INSTAGRAM_SCOPES.value().split(",").map((s) => s.trim()).filter(Boolean),
      state,
    });
    return { url };
  } catch (e) {
    throw toHttps(e);
  }
});

/** Consome o state (uso único). Devolve o uid ou null se for inválido/expirado. */
async function consumeState(state: string): Promise<string | null> {
  const ref = db.doc(`oauthStates/${sha256(state)}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    tx.delete(ref);
    const d = snap.data()!;
    if ((d.expiresAt as Timestamp).toMillis() < Date.now()) return null;
    return d.uid as string;
  });
}

/** 2) A Meta redireciona o navegador para cá depois da autorização. */
export const instagramCallback = onRequest(
  { region: REGION, secrets: [INSTAGRAM_APP_SECRET, TOKEN_ENCRYPTION_KEY], maxInstances: 5, cors: false },
  async (req, res) => {
    const back = (status: string) => {
      res.redirect(302, `${APP_URL.value()}/instagram?status=${status}`);
    };
    if (req.method !== "GET") {
      res.status(405).send("Method Not Allowed");
      return;
    }
    const { code, state, error } = req.query;
    if (error) return back("denied");
    if (typeof code !== "string" || typeof state !== "string" || state.length < 32 || state.length > 200) {
      return back("invalid");
    }
    try {
      const uid = await consumeState(state);
      if (!uid) return back("state");

      const ig = createInstagramClient(fetch, INSTAGRAM_API_VERSION.value());
      const short = await ig.exchangeCode({
        appId: INSTAGRAM_APP_ID.value(),
        appSecret: INSTAGRAM_APP_SECRET.value(),
        redirectUri: INSTAGRAM_REDIRECT_URI.value(),
        code,
      });
      const long = await ig.exchangeForLongLived({ appSecret: INSTAGRAM_APP_SECRET.value(), shortToken: short.accessToken });
      const profile = await ig.getProfile(long.accessToken);

      if (!isProfessionalAccount(profile.account_type)) return back("not_professional");

      const igUserId = String(profile.user_id ?? profile.id ?? short.userId);
      const key = parseKey(TOKEN_ENCRYPTION_KEY.value());
      const now = Date.now();
      const expiresAt = Timestamp.fromMillis(now + long.expiresInSec * 1000);

      await db.runTransaction(async (tx) => {
        const linkRef = db.doc(`igAccounts/${igUserId}`);
        const secretRef = db.doc(`secrets/${uid}`);
        const [link, secret] = await Promise.all([tx.get(linkRef), tx.get(secretRef)]);
        if (link.exists && link.data()?.uid !== uid) throw new LinkedElsewhere();
        const oldId = secret.data()?.instagram?.igUserId as string | undefined;
        if (oldId && oldId !== igUserId) tx.delete(db.doc(`igAccounts/${oldId}`));

        tx.set(
          secretRef,
          {
            instagram: {
              tokenEnc: encryptToken(long.accessToken, key, uid), // AES-256-GCM, amarrado ao usuário
              igUserId,
              issuedAt: Timestamp.fromMillis(now),
              expiresAt,
            },
          },
          { merge: true },
        );
        tx.set(linkRef, { uid, linkedAt: Timestamp.fromMillis(now) });
        // Metadados públicos (sem token) que o app pode ler.
        tx.set(db.doc(`users/${uid}/integrations/instagram`), {
          status: "connected",
          igUserId,
          username: profile.username ?? null,
          name: profile.name ?? null,
          accountType: profile.account_type ?? null,
          profilePictureUrl: profile.profile_picture_url ?? null,
          followersCount: profile.followers_count ?? null,
          followsCount: profile.follows_count ?? null,
          mediaCount: profile.media_count ?? null,
          permissions: short.permissions,
          connectedAt: Timestamp.fromMillis(now),
          tokenExpiresAt: expiresAt,
        });
      });
      return back("connected");
    } catch (e) {
      if (e instanceof LinkedElsewhere) return back("already_linked");
      const ie = e as InstagramApiError;
      console.error("Falha no callback do Instagram", { name: ie?.name, status: ie?.status, code: ie?.code });
      return back("error");
    }
  },
);

/** Lê e decifra o token do usuário (só no servidor). */
async function loadToken(uid: string): Promise<{ token: string; igUserId: string }> {
  const snap = await db.doc(`secrets/${uid}`).get();
  const ig = snap.data()?.instagram;
  if (!ig?.tokenEnc) throw new HttpsError("failed-precondition", "Conecte sua conta do Instagram primeiro.");
  const key = parseKey(TOKEN_ENCRYPTION_KEY.value());
  return { token: decryptToken(ig.tokenEnc, key, uid), igUserId: ig.igUserId };
}

async function markNeedsReauth(uid: string) {
  await db.doc(`users/${uid}/integrations/instagram`).set({ status: "needs_reauth" }, { merge: true });
}

/** Busca perfil e publicações recentes e guarda um retrato para a IA analisar. */
export const syncInstagram = onCall({ ...callableOpts, secrets: [TOKEN_ENCRYPTION_KEY] }, async (request) => {
  const uid = requireUser(request);
  try {
    await enforceRateLimit(db, uid, "sync", LIMITS.syncPerHour, 3600);
    const { token } = await loadToken(uid);
    const ig = createInstagramClient(fetch, INSTAGRAM_API_VERSION.value());
    let profile, media;
    try {
      profile = await ig.getProfile(token);
      media = await ig.getMedia(token, 25);
    } catch (e) {
      if (e instanceof InstagramApiError && e.isAuthError) {
        await markNeedsReauth(uid);
        throw new HttpsError("failed-precondition", "Sua conexão com o Instagram expirou. Reconecte a conta.", {
          reason: "needs_reauth",
        });
      }
      throw e;
    }
    const now = Timestamp.now();
    await Promise.all([
      db.doc(`users/${uid}/instagramData/snapshot`).set({ profile, media, fetchedAt: now }),
      db.doc(`users/${uid}/integrations/instagram`).set(
        {
          username: profile.username ?? null,
          name: profile.name ?? null,
          profilePictureUrl: profile.profile_picture_url ?? null,
          followersCount: profile.followers_count ?? null,
          followsCount: profile.follows_count ?? null,
          mediaCount: profile.media_count ?? null,
          lastSyncAt: now,
          status: "connected",
        },
        { merge: true },
      ),
    ]);
    return { mediaCount: media.length };
  } catch (e) {
    throw toHttps(e);
  }
});

/** Remove token, vínculos e dados sincronizados. (Para revogar também na Meta: Instagram → Configurações → Apps e sites.) */
export const disconnectInstagram = onCall(callableOpts, async (request) => {
  const uid = requireUser(request);
  try {
    const secret = await db.doc(`secrets/${uid}`).get();
    const igUserId = secret.data()?.instagram?.igUserId as string | undefined;
    const batch = db.batch();
    batch.set(db.doc(`secrets/${uid}`), { instagram: FieldValue.delete() }, { merge: true });
    batch.delete(db.doc(`users/${uid}/integrations/instagram`));
    batch.delete(db.doc(`users/${uid}/instagramData/snapshot`));
    if (igUserId) batch.delete(db.doc(`igAccounts/${igUserId}`));
    await batch.commit();
    return { ok: true };
  } catch (e) {
    throw toHttps(e);
  }
});

/** Renova diariamente os tokens que vencem em até 10 dias (o token de longa duração dura 60 dias). */
export const refreshInstagramTokens = onSchedule(
  {
    schedule: "every day 04:00",
    timeZone: "America/Sao_Paulo",
    region: REGION,
    secrets: [TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 300,
  },
  async () => {
    const key = parseKey(TOKEN_ENCRYPTION_KEY.value());
    const ig = createInstagramClient(fetch, INSTAGRAM_API_VERSION.value());
    const now = Date.now();
    const snap = await db
      .collection("secrets")
      .where("instagram.expiresAt", "<", Timestamp.fromMillis(now + 10 * 24 * 3600 * 1000))
      .limit(200)
      .get();
    for (const doc of snap.docs) {
      const uid = doc.id;
      const data = doc.data().instagram;
      if (!data?.tokenEnc) continue;
      const issuedAt = (data.issuedAt as Timestamp).toMillis();
      if (now - issuedAt < 24 * 3600 * 1000) continue; // só renova tokens com mais de 24h
      try {
        const token = decryptToken(data.tokenEnc, key, uid);
        const r = await ig.refresh(token);
        const expiresAt = Timestamp.fromMillis(now + r.expiresInSec * 1000);
        await db.doc(`secrets/${uid}`).set(
          { instagram: { tokenEnc: encryptToken(r.accessToken, key, uid), issuedAt: Timestamp.fromMillis(now), expiresAt } },
          { merge: true },
        );
        await db.doc(`users/${uid}/integrations/instagram`).set(
          { tokenExpiresAt: expiresAt, lastRefreshAt: Timestamp.fromMillis(now), status: "connected" },
          { merge: true },
        );
      } catch (e) {
        if (e instanceof InstagramApiError && e.isAuthError) await markNeedsReauth(uid);
        console.error("Falha ao renovar token", { uid, name: (e as Error).name });
      }
    }
  },
);
