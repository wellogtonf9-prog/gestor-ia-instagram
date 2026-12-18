import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { sendEmailVerification } from "firebase/auth";
import { useAuth } from "./AuthContext";
import { Alert, Button, Spinner } from "../components/ui";
import { authErrorMessage } from "../lib/utils";

/** Bloqueia rotas privadas: sem sessão, vai para o login. */
export function RequireAuth() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner label="Carregando sessão" />;
  if (!user) return <Navigate to="/entrar" replace state={{ from: loc.pathname }} />;
  return <Outlet />;
}

export function EmailVerificationBanner() {
  const { user, emailVerified, refreshUser } = useAuth();
  const [msg, setMsg] = useState<{ tone: "success" | "danger" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user || emailVerified) return null;

  const resend = async () => {
    setBusy(true);
    try {
      await sendEmailVerification(user);
      setMsg({ tone: "success", text: "E-mail de confirmação reenviado. Verifique também o spam." });
    } catch (e) {
      setMsg({ tone: "danger", text: authErrorMessage((e as { code?: string }).code) });
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    setBusy(true);
    try {
      await refreshUser();
      setMsg({ tone: "info", text: "Ainda não consta como confirmado. Abra o link do e-mail e tente de novo." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mb-6 space-y-2">
      <Alert tone="warning" title="Confirme seu e-mail">
        Enviamos um link para {user.email}. A IA e a conexão com o Instagram só funcionam depois da confirmação.
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy} onClick={resend}>Reenviar e-mail</Button>
          <Button variant="secondary" loading={busy} onClick={check}>Já confirmei</Button>
        </div>
      </Alert>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  );
}
