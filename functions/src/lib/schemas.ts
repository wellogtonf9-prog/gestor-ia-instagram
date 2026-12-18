import { z } from "zod";

const short = (max = 600) => z.string().trim().max(max);

/** Campos do perfil de negócio coletados na entrevista. Todos opcionais; os marcados * são obrigatórios p/ o diagnóstico. */
export const businessProfileSchema = z
  .object({
    nicho: short(),
    oferta: short(),
    publicoAlvo: short(),
    localizacao: short(),
    objetivo: short(),
    tipoPerfil: z.enum(["pessoal", "comercial", "profissional", "criador"]),
    diferencial: short(),
    tomDeVoz: short(),
    referencias: z.array(short(80)).max(10),
    frequenciaDesejada: short(200),
    ofertaAtual: short(),
    materiaisDisponiveis: short(),
    assuntosEvitar: short(),
    orcamentoFerramentas: short(200),
  })
  .partial()
  .strict();

export type BusinessProfile = z.infer<typeof businessProfileSchema>;

export const REQUIRED_PROFILE_FIELDS: (keyof BusinessProfile)[] = [
  "nicho",
  "oferta",
  "publicoAlvo",
  "objetivo",
  "tomDeVoz",
  "frequenciaDesejada",
];

export function missingRequired(p: BusinessProfile): string[] {
  return REQUIRED_PROFILE_FIELDS.filter((k) => {
    const v = p[k];
    return v === undefined || (typeof v === "string" && v.trim() === "");
  });
}

/** Filtra o que o modelo devolveu: mantém só campos válidos conhecidos (ignora o resto). */
export function sanitizeProfileUpdates(raw: unknown): BusinessProfile {
  if (typeof raw !== "object" || raw === null) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const single = businessProfileSchema.safeParse({ [key]: value });
    if (single.success) Object.assign(out, single.data);
  }
  return out as BusinessProfile;
}

export const interviewTurnInput = z.object({ message: z.string().trim().min(1).max(2000) });

export const saveBusinessInput = z
  .object({
    profile: businessProfileSchema.optional(),
    diagnosisMarkdown: z.string().max(30_000).optional(),
  })
  .refine((v) => v.profile !== undefined || v.diagnosisMarkdown !== undefined, "nada para salvar");

const priority = z.enum(["high", "normal", "low"]);

export const budgetSettingsInput = z
  .object({
    dailyLimitTokens: z.number().int().min(1_000).max(5_000_000),
    monthlyLimitTokens: z.number().int().min(1_000).max(100_000_000).nullable(),
    alertThresholds: z.array(z.number().min(0.1).max(1)).min(1).max(5),
    imageDailyLimitUnits: z.number().int().min(0).max(1000),
    taskPriorities: z.record(z.string(), priority),
    timezone: z.string().max(64),
  })
  .partial()
  .refine(
    (v) => v.monthlyLimitTokens == null || v.dailyLimitTokens == null || v.monthlyLimitTokens >= v.dailyLimitTokens,
    "o limite mensal deve ser maior ou igual ao diário",
  )
  .refine((v) => {
    if (!v.timezone) return true;
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: v.timezone });
      return true;
    } catch {
      return false;
    }
  }, "fuso horário inválido");

export const userSettingsInput = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    timezone: z.string().max(64),
  })
  .partial();
