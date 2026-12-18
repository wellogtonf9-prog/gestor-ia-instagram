import { Timestamp, type Firestore } from "firebase-admin/firestore";

export class RateLimitError extends Error {
  constructor(public readonly bucket: string) {
    super(`Muitas solicitações em "${bucket}". Tente novamente mais tarde.`);
    this.name = "RateLimitError";
  }
}

/**
 * Limite por usuário em janela fixa (proteção contra abuso, independente do orçamento de tokens).
 * Os documentos expiram sozinhos se você ativar a política TTL em `expiresAt` (ver README).
 */
export async function enforceRateLimit(
  db: Firestore,
  uid: string,
  bucket: string,
  max: number,
  windowSec: number,
  now: Date = new Date(),
): Promise<void> {
  const windowId = Math.floor(now.getTime() / (windowSec * 1000));
  const ref = db.doc(`rateLimits/${uid}_${bucket}_${windowId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count: number = snap.data()?.count ?? 0;
    if (count >= max) throw new RateLimitError(bucket);
    tx.set(ref, {
      uid,
      bucket,
      count: count + 1,
      expiresAt: Timestamp.fromMillis((windowId + 2) * windowSec * 1000),
    });
  });
}
