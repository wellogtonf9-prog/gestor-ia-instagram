import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Criptografia de tokens em repouso: AES-256-GCM.
 * O AAD amarra o texto cifrado ao usuário — copiar o valor para outro usuário não decifra.
 * Formato: v1.<iv>.<tag>.<texto cifrado>   (tudo em base64)
 */
export function parseKey(keyB64: string): Buffer {
  const key = Buffer.from(keyB64.trim(), "base64");
  if (key.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY inválida: precisa ter 32 bytes em base64 (openssl rand -base64 32).");
  }
  return key;
}

export function encryptToken(plain: string, key: Buffer, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(".");
}

export function decryptToken(payload: string, key: Buffer, aad: string): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Formato de token cifrado inválido.");
  const [, iv, tag, ct] = parts;
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
}
