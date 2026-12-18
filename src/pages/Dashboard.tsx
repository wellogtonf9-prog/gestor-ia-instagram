import { Link } from "react-router-dom";
import { CalendarDays, Gauge, Camera, Search, Sparkles } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useBudget, useDocData } from "../hooks/firestore";
import { Alert, Badge, Card, PageHeader, ProgressBar } from "../components/ui";
import type { BusinessProfileDoc, IntegrationDoc } from "../lib/types";
import { formatNumber, formatPercent } from "../lib/utils";

export function Dashboard() {
  const { user } = useAuth();
  const uid = user!.uid;
  const { summary } = useBudget();
  const ig = useDocData<IntegrationDoc>(`users/${uid}/integrations/instagram`);
  const profile = useDocData<BusinessProfileDoc>(`users/${uid}/business/profile`);

  return (
    <>
      <PageHeader title="Painel" description="Visão geral do seu gestor de Instagram com IA." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Gauge className="h-5 w-5 text-brand" aria-hidden="true" /> Tokens de hoje</h2>
          <p className="mb-2 text-sm tabular-nums">{formatNumber(summary.used)} de {formatNumber(summary.limit)} ({formatPercent(summary.ratio)})</p>
          <ProgressBar ratio={summary.ratio} level={summary.level} label="Tokens de IA usados hoje" />
          <Link to="/uso-ia" className="mt-3 inline-block text-sm text-brand underline">Gerenciar limite</Link>
        </Card>
        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Camera className="h-5 w-5 text-brand" aria-hidden="true" /> Instagram</h2>
          {ig.data?.status === "connected" ? (
            <p className="text-sm">Conectado como <strong>@{ig.data.username}</strong> <Badge tone="success">Ativo</Badge></p>
          ) : ig.data?.status === "needs_reauth" ? (
            <Alert tone="warning">Reconexão necessária.</Alert>
          ) : (
            <p className="text-sm text-muted">Nenhuma conta conectada.</p>
          )}
          <Link to="/instagram" className="mt-3 inline-block text-sm text-brand underline">Abrir conexão</Link>
        </Card>
        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Sparkles className="h-5 w-5 text-brand" aria-hidden="true" /> Estratégia</h2>
          <p className="text-sm text-muted">{profile.data?.interviewComplete ? "Entrevista concluída. Veja ou edite seu diagnóstico." : "Responda à entrevista para gerar o diagnóstico do seu perfil."}</p>
          <Link to="/estrategia" className="mt-3 inline-block text-sm text-brand underline">Ir para estratégia</Link>
        </Card>
        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><CalendarDays className="h-5 w-5 text-muted" aria-hidden="true" /><Search className="h-5 w-5 text-muted" aria-hidden="true" /> Em construção</h2>
          <p className="text-sm text-muted">Inteligência de mercado, calendário editorial, criação e publicação de posts ainda não foram implementados.</p>
        </Card>
      </div>
    </>
  );
}
