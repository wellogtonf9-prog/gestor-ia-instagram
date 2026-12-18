import { LIMITS } from "../config.js";
import { sanitizeProfileUpdates, type BusinessProfile } from "./schemas.js";

export type Msg = { role: "user" | "assistant"; content: string; at: string };

/** Interpreta a resposta JSON do modelo; se vier fora do formato, usa o texto como resposta e ignora atualizações. */
export function parseInterviewOutput(text: string): { reply: string; updates: BusinessProfile } {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(cleaned.slice(start, end + 1));
      if (typeof obj.reply === "string" && obj.reply.trim()) {
        return { reply: obj.reply.trim().slice(0, 3000), updates: sanitizeProfileUpdates(obj.profile_updates) };
      }
    } catch {
      /* cai no fallback */
    }
  }
  return { reply: cleaned.slice(0, 3000) || "Desculpe, pode repetir?", updates: {} };
}

/** Monta as mensagens da API: precisa começar por "user" e terminar na mensagem nova. */
export function buildApiMessages(history: Msg[], userMessage: string) {
  const window = history.slice(-LIMITS.historyMessages).map((m) => ({ role: m.role, content: m.content }));
  if (window.length === 0 || window[0].role === "assistant") {
    window.unshift({ role: "user", content: "Olá, vamos começar." });
  }
  window.push({ role: "user", content: userMessage });
  return window;
}
