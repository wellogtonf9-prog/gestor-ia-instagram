import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Camera as IgIcon, RefreshCw } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useDocData } from "../hooks/firestore";
import { api } from "../lib/api";
import { Alert, Badge, Button, Card, PageHeader, Spinner, Stat } from "../components/ui";
import type { IntegrationDoc } from "../lib/types";
import { INSTAGRAM_STATUS_MESSAGES, callableErrorMessage, formatNumber, isInstagramAuthUrl } from "../lib/utils";

const REQUIRED = ["instagram_business_basic", "instagram_business_content_publish", "instagram_business_manage_insights"];

export function InstagramPage() {
  const { user, emailVerified } = useAuth();
  const [params, setParams] = useSearchParams();
  const ig = useDocData<IntegrationDoc>(`users/${user!.uid}/integrations/instagram`);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(null);
  const status = params.get("status");
  const fromCallback = status ? INSTAGRAM_STATUS_MESSAGES[status] : null;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ tone: "danger", text: callableErrorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  const connect = () =>
    run("connect", async () => {
      const { url } = await api.getInstagramAuthUrl();
      if (!isInstagramAuthUrl(url)) throw new Error("Endereço de autorização inesperado. Conexão cancelada por segurança.");
      window.location.assign(url);
    });
  const sync = () => run("sync", async () => { const r = await api.syncInstagram(); setMsg({ tone: "success", text: `Dados atualizados (${r.mediaCount} publicações lidas).` }); });
  const disconnect = () =>
    run("disc", async () => {
      if (!window.confirm("Desconectar o Instagram? O token guardado será apagado. Para revogar também na Meta, remova o app em Configurações do Instagram.")) return;
      await api.disconnectInstagram();
      setMsg({ tone: "success", text: "Instagram desconectado." });
    });

  if (ig.loading) return <Spinner />;
  const d = ig.data;
  const missing = d ? REQUIRED.filter((p) => !d.permissions.includes(p)) : [];
  return (
    <>
      <PageHeader title="Instagram" description="Conexão oficial pela Meta. Você autoriza no próprio Instagram; sua senha nunca passa por aqui." />
      <div className="space-y-4">
        {fromCallback && (
          <Alert tone={fromCallback.tone} action={<Button variant="ghost" onClick={() => setParams({})}>Fechar</Button>}>{fromCallback.text}</Alert>
        )}
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {!d ? (
          <Card>
            <p className="mb-4 text-sm text-muted">Somente contas profissionais (Comercial ou Criador de conteúdo) podem ser conectadas.</p>
            {!emailVerified && <div className="mb-3"><Alert tone="warning">Confirme seu e-mail para conectar.</Alert></div>}
            <Button onClick={connect} loading={busy === "connect"} disabled={!emailVerified}>
              <IgIcon className="h-4 w-4" aria-hidden="true" /> Conectar meu Instagram
            </Button>
          </Card>
        ) : (
          <Card>
            <div className="mb-4 flex items-center gap-3">
              {d.profilePictureUrl && /^https:\/\//.test(d.profilePictureUrl) && (
                <img src={d.profilePictureUrl} alt="" width={56} height={56} referrerPolicy="no-referrer" className="h-14 w-14 rounded-full object-cover" />
              )}
              <div>
                <p className="font-semibold">@{d.username} {d.status === "connected" ? <Badge tone="success">Conectado</Badge> : <Badge tone="warning">Reconectar</Badge>}</p>
                <p className="text-sm text-muted">{d.name} · {d.accountType}</p>
              </div>
            </div>
            {d.status === "needs_reauth" && (
              <div className="mb-4"><Alert tone="warning" title="Autorização expirada ou revogada" action={<Button onClick={connect} loading={busy === "connect"}>Reconectar</Button>}>Reconecte para continuar sincronizando.</Alert></div>
            )}
            {missing.length > 0 && d.status === "connected" && (
              <div className="mb-4"><Alert tone="warning" title="Permissões ausentes">Faltam: {missing.join(", ")}. Algumas funções (publicar, métricas) ficarão indisponíveis até reconectar com todas as permissões.</Alert></div>
            )}
            <dl className="grid grid-cols-3 gap-4">
              <Stat label="Seguidores" value={d.followersCount == null ? "—" : formatNumber(d.followersCount)} />
              <Stat label="Seguindo" value={d.followsCount == null ? "—" : formatNumber(d.followsCount)} />
              <Stat label="Publicações" value={d.mediaCount == null ? "—" : formatNumber(d.mediaCount)} />
            </dl>
            {d.lastSyncAt && <p className="mt-3 text-xs text-muted">Última sincronização: {d.lastSyncAt.toDate().toLocaleString("pt-BR")}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={sync} loading={busy === "sync"} disabled={d.status !== "connected"}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Atualizar dados</Button>
              <Button variant="danger" onClick={disconnect} loading={busy === "disc"}>Desconectar</Button>
            </div>
          </Card>
        )}
        <p className="text-xs text-muted">Nesta versão a plataforma lê perfil e publicações. Publicar posts e métricas avançadas ainda não estão disponíveis.</p>
      </div>
    </>
  );
}
