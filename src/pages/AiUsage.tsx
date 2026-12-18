import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthContext";
import { useBudget, useCollectionData } from "../hooks/firestore";
import { api } from "../lib/api";
import { Alert, Button, Card, Field, Input, PageHeader, ProgressBar, Select, Skeleton, Stat } from "../components/ui";
import { TASK_LABELS, type BudgetSettings, type Priority, type UsageLog } from "../lib/types";
import { callableErrorMessage, formatNumber, formatPercent, formatUsd } from "../lib/utils";

const PRESETS = [10_000, 30_000, 50_000, 100_000];
const PRIORITY_LABEL: Record<Priority, string> = { high: "Alta", normal: "Normal", low: "Baixa" };

export function AiUsage() {
  const { user } = useAuth();
  const { settings, day, month, summary, loading } = useBudget();
  const logs = useCollectionData<UsageLog>(`users/${user!.uid}/aiUsageLog`, "at", 20);

  if (loading) return <Skeleton className="h-64 w-full" />;
  return (
    <>
      <PageHeader title="Uso de IA e Tokens" description="Defina quanto a IA pode consumir por dia. O limite é aplicado no servidor e bloqueia novas tarefas ao ser atingido." />
      <div className="space-y-4">
        <Card>
          <h2 className="mb-3 font-semibold">Hoje</h2>
          <ProgressBar ratio={summary.ratio} level={summary.level} label="Tokens de IA usados hoje" />
          <dl className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat label="Limite diário" value={formatNumber(summary.limit)} />
            <Stat label="Consumido" value={formatNumber(summary.used)} sub={formatPercent(summary.ratio)} />
            <Stat label="Disponível" value={formatNumber(summary.available)} />
            <Stat label="Reservado (em andamento)" value={formatNumber(summary.reserved)} />
            <Stat label="Entrada / saída" value={`${formatNumber(day?.inputTokens ?? 0)} / ${formatNumber(day?.outputTokens ?? 0)}`} />
            <Stat label="Operações" value={formatNumber(day?.operations ?? 0)} />
            <Stat label="Custo estimado hoje" value={formatUsd(day?.costUsdEstimated)} sub="estimativa" />
            <Stat label="Tokens no mês" value={formatNumber(month?.totalTokens ?? 0)} sub={formatUsd(month?.costUsdEstimated)} />
          </dl>
          <p className="mt-4 text-xs text-muted">Tokens vêm do uso real informado pela API da Anthropic. Custos são estimativas por tabela de preços e podem diferir da fatura. Imagens e custos da Meta são contados à parte.</p>
        </Card>

        <SettingsForm key={JSON.stringify(settings)} settings={settings} />

        <Card>
          <h2 className="mb-3 font-semibold">Últimas operações</h2>
          {logs.loading ? <Skeleton className="h-24 w-full" /> : logs.data && logs.data.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Histórico das últimas 20 operações de IA</caption>
                <thead className="text-muted">
                  <tr><th scope="col" className="py-2 pr-3">Quando</th><th scope="col" className="pr-3">Tarefa</th><th scope="col" className="pr-3">Modelo</th><th scope="col" className="pr-3 text-right">Tokens</th><th scope="col" className="text-right">Custo est.</th></tr>
                </thead>
                <tbody>
                  {logs.data.map((l) => (
                    <tr key={l.id} className="border-t border-border">
                      <td className="py-2 pr-3 whitespace-nowrap">{l.at?.toDate().toLocaleString("pt-BR")}</td>
                      <td className="pr-3">{TASK_LABELS[l.taskType] ?? l.taskType}</td>
                      <td className="pr-3">{l.model}</td>
                      <td className="pr-3 text-right tabular-nums">{formatNumber(l.totalTokens)}</td>
                      <td className="text-right tabular-nums">{formatUsd(l.costUsdEstimated)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-muted">Nenhuma operação ainda.</p>}
        </Card>
      </div>
    </>
  );
}

function SettingsForm({ settings }: { settings: BudgetSettings }) {
  const isPreset = PRESETS.includes(settings.dailyLimitTokens);
  const [choice, setChoice] = useState<string>(isPreset ? String(settings.dailyLimitTokens) : "custom");
  const [custom, setCustom] = useState(String(settings.dailyLimitTokens));
  const [monthly, setMonthly] = useState(settings.monthlyLimitTokens ? String(settings.monthlyLimitTokens) : "");
  const [prios, setPrios] = useState(settings.taskPriorities);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  useEffect(() => setMsg(null), [choice]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const daily = choice === "custom" ? Number(custom) : Number(choice);
    const m = monthly.trim() === "" ? null : Number(monthly);
    if (!Number.isInteger(daily) || daily < 1000) return setMsg({ tone: "danger", text: "O limite diário deve ser um número inteiro de pelo menos 1.000 tokens." });
    if (m !== null && (!Number.isInteger(m) || m < daily)) return setMsg({ tone: "danger", text: "O limite mensal deve ser vazio ou maior que o diário." });
    setBusy(true);
    try {
      await api.updateBudgetSettings({ dailyLimitTokens: daily, monthlyLimitTokens: m, taskPriorities: prios });
      setMsg({ tone: "success", text: "Limites salvos." });
    } catch (err) {
      setMsg({ tone: "danger", text: callableErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Configurar limites</h2>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Limite diário de tokens">
          {(a) => (
            <Select {...a} value={choice} onChange={(e) => setChoice(e.target.value)}>
              {PRESETS.map((p) => <option key={p} value={p}>{formatNumber(p)} tokens</option>)}
              <option value="custom">Personalizado</option>
            </Select>
          )}
        </Field>
        {choice === "custom" && <Field label="Valor personalizado">{(a) => <Input {...a} inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))} />}</Field>}
        <Field label="Limite mensal (opcional)" hint="Deixe vazio para não limitar por mês.">{(a) => <Input {...a} inputMode="numeric" value={monthly} onChange={(e) => setMonthly(e.target.value.replace(/\D/g, ""))} />}</Field>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Prioridade por tipo de tarefa</legend>
          <p className="mb-2 text-sm text-muted">Tarefas de prioridade baixa param antes (70% do limite), normais em 90% e altas usam 100%.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.keys(TASK_LABELS).map((t) => (
              <Field key={t} label={TASK_LABELS[t]}>
                {(a) => (
                  <Select {...a} value={prios[t] ?? "normal"} onChange={(e) => setPrios({ ...prios, [t]: e.target.value as Priority })}>
                    {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                  </Select>
                )}
              </Field>
            ))}
          </div>
        </fieldset>
        <Alert tone="info">Geração de imagens ainda não está conectada a nenhum provedor; o limite de imagens está em {settings.imageDailyLimitUnits} (desativado).</Alert>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Button type="submit" loading={busy}>Salvar limites</Button>
      </form>
    </Card>
  );
}
