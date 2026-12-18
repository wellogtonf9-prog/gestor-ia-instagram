import { useState, type FormEvent } from "react";
import { EmailAuthProvider, reauthenticateWithCredential, signOut } from "firebase/auth";
import { auth } from "../lib/firebase";
import { useAuth } from "../auth/AuthContext";
import { api } from "../lib/api";
import { Alert, Button, Card, Field, Input, PageHeader, Select } from "../components/ui";
import { authErrorMessage, callableErrorMessage } from "../lib/utils";

const ZONES = ["America/Sao_Paulo", "America/Manaus", "America/Fortaleza", "America/Cuiaba", "America/Rio_Branco", "America/Noronha", "UTC"];

export function Account() {
  const { user } = useAuth();
  const [name, setName] = useState(user?.displayName ?? "");
  const [tz, setTz] = useState("America/Sao_Paulo");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [delErr, setDelErr] = useState<string | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.updateUserSettings({ displayName: name.trim() || undefined, timezone: tz });
      setMsg({ tone: "success", text: "Dados salvos." });
    } catch (err) {
      setMsg({ tone: "danger", text: callableErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmText !== "EXCLUIR") return setDelErr('Digite EXCLUIR para confirmar.');
    setDelBusy(true);
    setDelErr(null);
    try {
      await reauthenticateWithCredential(auth.currentUser!, EmailAuthProvider.credential(user!.email!, pw));
      await api.deleteAccount({ confirm: "EXCLUIR" });
      await signOut(auth).catch(() => undefined);
    } catch (err) {
      const code = (err as { code?: string }).code;
      setDelErr(code?.startsWith("auth/") ? authErrorMessage(code) : callableErrorMessage(err));
    } finally {
      setDelBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Conta" description={user?.email ?? ""} />
      <div className="space-y-4">
        <Card>
          <form onSubmit={save} className="space-y-4">
            <Field label="Nome">{(a) => <Input {...a} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="name" />}</Field>
            <Field label="Fuso horário" hint="Define quando o limite diário de tokens é zerado.">
              {(a) => <Select {...a} value={tz} onChange={(e) => setTz(e.target.value)}>{ZONES.map((z) => <option key={z}>{z}</option>)}</Select>}
            </Field>
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
            <Button type="submit" loading={busy}>Salvar</Button>
          </form>
        </Card>
        <Card>
          <Button variant="secondary" onClick={() => signOut(auth)}>Sair da conta</Button>
        </Card>
        <Card>
          <h2 className="mb-1 font-semibold text-danger">Excluir conta</h2>
          <p className="mb-4 text-sm text-muted">Apaga seu login, perfil, diagnóstico, histórico de uso e o token do Instagram. Não pode ser desfeito.</p>
          <form onSubmit={remove} className="space-y-4">
            <Field label="Senha atual">{(a) => <Input {...a} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required />}</Field>
            <Field label='Digite "EXCLUIR" para confirmar' error={delErr}>{(a) => <Input {...a} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" required />}</Field>
            <Button type="submit" variant="danger" loading={delBusy}>Excluir minha conta</Button>
          </form>
        </Card>
      </div>
    </>
  );
}
