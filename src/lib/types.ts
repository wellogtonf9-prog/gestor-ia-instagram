import type { Timestamp } from "firebase/firestore";

export type Priority = "high" | "normal" | "low";

export interface BudgetSettings {
  dailyLimitTokens: number;
  monthlyLimitTokens: number | null;
  alertThresholds: number[];
  timezone: string;
  imageDailyLimitUnits: number;
  taskPriorities: Record<string, Priority>;
}

/** Mesmos padrões do servidor (functions/src/lib/budget.ts) — usados só até o documento existir. */
export const DEFAULT_BUDGET: BudgetSettings = {
  dailyLimitTokens: 30_000,
  monthlyLimitTokens: null,
  alertThresholds: [0.5, 0.8, 1],
  timezone: "America/Sao_Paulo",
  imageDailyLimitUnits: 0,
  taskPriorities: { interview: "high", diagnosis: "normal", content: "normal", research: "low" },
};

export interface UsageDoc {
  totalTokens?: number;
  reservedTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  operations?: number;
  costUsdEstimated?: number;
  services?: { images?: { units: number; costUsd: number } };
}

export interface UsageLog {
  id: string;
  at: Timestamp;
  taskType: string;
  model: string;
  priority: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsdEstimated: number | null;
  usageSource: string;
}

export interface IntegrationDoc {
  status: "connected" | "needs_reauth";
  igUserId: string;
  username: string | null;
  name: string | null;
  accountType: string | null;
  profilePictureUrl: string | null;
  followersCount: number | null;
  followsCount: number | null;
  mediaCount: number | null;
  permissions: string[];
  connectedAt?: Timestamp;
  tokenExpiresAt?: Timestamp;
  lastSyncAt?: Timestamp;
}

export interface BusinessFields {
  nicho?: string;
  oferta?: string;
  publicoAlvo?: string;
  localizacao?: string;
  objetivo?: string;
  tipoPerfil?: "pessoal" | "comercial" | "profissional" | "criador";
  diferencial?: string;
  tomDeVoz?: string;
  referencias?: string[];
  frequenciaDesejada?: string;
  ofertaAtual?: string;
  materiaisDisponiveis?: string;
  assuntosEvitar?: string;
  orcamentoFerramentas?: string;
}

export interface BusinessProfileDoc {
  fields?: BusinessFields;
  interviewComplete?: boolean;
  updatedAt?: Timestamp;
}

export interface DiagnosisDoc {
  markdown: string;
  generatedAt?: Timestamp;
  edited?: boolean;
  model?: string;
  basedOn?: { instagram: boolean; mediaCount: number };
}

export interface ConversationDoc {
  messages: { role: "user" | "assistant"; content: string; at: string }[];
}

export interface NotificationDoc {
  id: string;
  type: string;
  message: string;
  read: boolean;
  createdAt: Timestamp;
}

export interface FieldMeta {
  key: keyof BusinessFields;
  label: string;
  required: boolean;
  multiline?: boolean;
  hint?: string;
}

/** Campos do perfil de negócio (os obrigatórios são os mesmos do servidor). */
export const PROFILE_FIELDS: FieldMeta[] = [
  { key: "nicho", label: "Nicho", required: true },
  { key: "oferta", label: "O que você oferece", required: true, multiline: true },
  { key: "publicoAlvo", label: "Público-alvo", required: true, multiline: true },
  { key: "objetivo", label: "Objetivo principal", required: true },
  { key: "tomDeVoz", label: "Tom de voz", required: true },
  { key: "frequenciaDesejada", label: "Frequência de publicação", required: true },
  { key: "localizacao", label: "Localização do público", required: false },
  { key: "diferencial", label: "Diferencial da marca", required: false, multiline: true },
  { key: "ofertaAtual", label: "Oferta ou produto a promover agora", required: false, multiline: true },
  { key: "materiaisDisponiveis", label: "Imagens, vídeos e materiais próprios", required: false },
  { key: "assuntosEvitar", label: "Assuntos a evitar", required: false },
  { key: "orcamentoFerramentas", label: "Orçamento para ferramentas externas", required: false },
];

export const INTERVIEW_GREETING =
  "Olá! Eu sou o seu estrategista de Instagram. Vou fazer algumas perguntas rápidas para entender o seu negócio e montar uma estratégia sob medida. Para começar: qual é o seu nicho e o que você oferece ou pretende divulgar?";

export const TASK_LABELS: Record<string, string> = {
  interview: "Entrevista",
  diagnosis: "Diagnóstico",
  content: "Criação de conteúdo",
  research: "Pesquisa de mercado",
};
