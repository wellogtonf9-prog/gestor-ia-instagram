// Gera uma chave de 32 bytes (base64) para TOKEN_ENCRYPTION_KEY.
// Uso: node scripts/gen-key.mjs
import { randomBytes } from "node:crypto";

console.log(randomBytes(32).toString("base64"));
console.error("\nGuarde esta chave com segurança e cadastre-a assim:\n  firebase functions:secrets:set TOKEN_ENCRYPTION_KEY");
