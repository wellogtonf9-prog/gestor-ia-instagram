import { defineSecret, defineString } from "firebase-functions/params";

/**
 * SEGREDOS — ficam no Google Secret Manager (nunca em arquivo versionado, nunca no frontend).
 *   firebase functions:secrets:set ANTHROPIC_API_KEY
 *   firebase functions:secrets:set INSTAGRAM_APP_SECRET
 *   firebase functions:secrets:set TOKEN_ENCRYPTION_KEY   (32 bytes em base64: openssl rand -base64 32)
 * Para o emulador local, use functions/.secret.local (ignorado pelo git).
 */
export const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
export const INSTAGRAM_APP_SECRET = defineSecret("INSTAGRAM_APP_SECRET");
export const TOKEN_ENCRYPTION_KEY = defineSecret("TOKEN_ENCRYPTION_KEY");

/** CONFIGURAÇÃO NÃO SECRETA — vem de functions/.env (ver functions/.env.example). */
export const INSTAGRAM_APP_ID = defineString("INSTAGRAM_APP_ID", { default: "" });
export const INSTAGRAM_REDIRECT_URI = defineString("INSTAGRAM_REDIRECT_URI", {
  default: "https://instagram-7eb6f.web.app/instagramCallback",
});
export const INSTAGRAM_SCOPES = defineString("INSTAGRAM_SCOPES", {
  default:
    "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_insights",
});
export const INSTAGRAM_API_VERSION = defineString("INSTAGRAM_API_VERSION", { default: "v22.0" });
export const APP_URL = defineString("APP_URL", { default: "https://instagram-7eb6f.web.app" });

export const REGION = "us-central1";

/** Origens autorizadas a chamar as funções callable (CORS). */
export const CORS_ORIGINS = [
  "https://instagram-7eb6f.web.app",
  "https://instagram-7eb6f.firebaseapp.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

/** Ative com ENFORCE_APP_CHECK=true em functions/.env depois de configurar o App Check. */
export const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === "true";

export const LIMITS = {
  /** Tamanho máximo da mensagem do usuário na entrevista. */
  messageChars: 2000,
  /** Mensagens do histórico enviadas ao Claude a cada turno. */
  historyMessages: 20,
  /** Chamadas de IA por usuário por hora (proteção contra abuso, além do orçamento de tokens). */
  aiCallsPerHour: 40,
  diagnosisPerHour: 5,
  syncPerHour: 10,
  /** Reservas de tokens pendentes há mais que isso são liberadas pela rotina de limpeza. */
  reservationMaxAgeMs: 10 * 60 * 1000,
  /** Teto de tokens de saída por tarefa — nenhuma chamada pode ultrapassar isso. */
  maxOutputTokens: { interview: 700, diagnosis: 3500 } as Record<string, number>,
};
