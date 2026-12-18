/** Funções puras (testadas em utils.test.ts). */
import type { BudgetSettings, UsageDoc } from "./types";

const nf = new Intl.NumberFormat("pt-BR");

export const formatNumber = (n: number) => nf.format(Math.round(n));

export function formatPercent(ratio: number, digits = 1): string {
  return `${(ratio * 100).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

/** Valores pequenos (frações de centavo) mostram 4 casas, para não aparecer "US$ 0,00" em chamadas baratas. */
export function formatUsd(v: number | null | undefined): string {
  if (v == null) return "—";
  const digits = v > 0 && v < 0.01 ? 4 : 2;
  return `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** Chave do dia (YYYY-MM-DD) no fuso informado — idêntica à usada no servidor. */
export function dayKey(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export type BudgetLevel = "ok" | "attention" | "critical" | "exhausted";

export function budgetLevel(ratio: number): BudgetLevel {
  if (ratio >= 1) return "exhausted";
  if (ratio >= 0.9) return "critical";
  if (ratio >= 0.7) return "attention";
  return "ok";
}

export interface UsageSummary {
  limit: number;
  used: number;
  /** Operações em andamento (reservado antes da resposta da IA). */
  reserved: number;
  available: number;
  ratio: number;
  level: BudgetLevel;
}

export function usageSummary(settings: Pick<BudgetSettings, "dailyLimitTokens">, day: UsageDoc | null): UsageSummary {
  const limit = settings.dailyLimitTokens;
  const used = Math.max(0, day?.totalTokens ?? 0);
  const reserved = Math.max(0, day?.reservedTokens ?? 0);
  const ratio = limit > 0 ? used / limit : 0;
  return { limit, used, reserved, available: Math.max(0, limit - used - reserved), ratio, level: budgetLevel(ratio) };
}

/** Só redireciona o navegador para a página oficial de autorização do Instagram. */
export function isInstagramAuthUrl(u: string): boolean {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && x.hostname === "www.instagram.com" && x.pathname === "/oauth/authorize";
  } catch {
    return false;
  }
}

const AUTH_MESSAGES: Record<string, string> = {
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/user-not-found": "E-mail ou senha incorretos.",
  "auth/invalid-email": "Digite um e-mail válido.",
  "auth/email-already-in-use": "Este e-mail já tem cadastro. Tente entrar ou recuperar a senha.",
  "auth/weak-password": "Escolha uma senha mais forte.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
  "auth/network-request-failed": "Sem conexão. Verifique sua internet.",
  "auth/requires-recent-login": "Por segurança, confirme sua senha novamente.",
  "auth/user-disabled": "Esta conta foi desativada.",
};

export function authErrorMessage(code: string | undefined): string {
  return (code && AUTH_MESSAGES[code]) || "Não foi possível concluir. Tente novamente.";
}

/** Mensagem amigável para erros das funções (o servidor já devolve texto em português). */
export function callableErrorMessage(e: unknown): string {
  const err = e as { code?: string; message?: string };
  if (err?.code?.startsWith("auth/")) return authErrorMessage(err.code);
  if (err?.code === "functions/unauthenticated") return "Sua sessão expirou. Entre novamente.";
  if (err?.code === "functions/unavailable" || err?.code === "functions/deadline-exceeded") {
    return "O servidor demorou a responder. Tente de novo.";
  }
  if (err?.code?.startsWith("functions/") && err.message && !/^internal$/i.test(err.message)) return err.message;
  return "Algo deu errado. Tente novamente.";
}

/** Valida a senha do cadastro (mais exigente que o mínimo do Firebase). */
export function passwordIssue(pw: string): string | null {
  if (pw.length < 10) return "Use pelo menos 10 caracteres.";
  if (!/[a-z]/i.test(pw) || !/\d/.test(pw)) return "Combine letras e números.";
  return null;
}

export const INSTAGRAM_STATUS_MESSAGES: Record<string, { tone: "success" | "warning" | "danger"; text: string }> = {
  connected: { tone: "success", text: "Instagram conectado com sucesso." },
  denied: { tone: "warning", text: "Você cancelou a autorização. Nada foi conectado." },
  not_professional: {
    tone: "danger",
    text: "Esta conta não é profissional. No Instagram, mude para conta Comercial ou Criador de conteúdo e tente de novo.",
  },
  already_linked: { tone: "danger", text: "Esta conta do Instagram já está conectada a outro usuário da plataforma." },
  state: { tone: "danger", text: "O pedido de conexão expirou ou é inválido. Comece de novo." },
  invalid: { tone: "danger", text: "Resposta inválida do Instagram. Tente conectar novamente." },
  error: { tone: "danger", text: "Não foi possível concluir a conexão. Tente novamente em instantes." },
};
