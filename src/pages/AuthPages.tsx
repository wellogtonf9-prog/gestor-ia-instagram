import { useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword } from "firebase/auth";
import { Bot } from "lucide-react";
import { auth, firebaseConfigured } from "../lib/firebase";
import { useAuth } from "../auth/AuthContext";
import { Alert, Button, Card, Field, Input } from "../components/ui";
import { authErrorMessage, passwordIssue } from "../lib/utils";

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-2 text-xl font-bold">
          <Bot className="h-7 w-7 text-brand" aria-hidden="true" /> Gestor IA de Instagram
        </div>
        <Card>
          <h1 className="mb-5 text-xl font-bold">{title}</h1>
          {!firebaseConfigured && (
            <div className="mb-4">
              <Alert tone="danger" title="Configuração ausente">Preencha o arquivo .env (veja .env.example) e reinicie.</Alert>
            </div>
          )}
          {children}
        </Card>
      </div>
    </main>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function Login() {
  const { user } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email)) return setError("Informe um e-mail válido.");
    setBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      nav((loc.state as { from?: string } | null)?.from ?? "/", { replace: true });
    } catch (err) {
      setError(authErrorMessage((err as { code?: string }).code));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title="Entrar">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="E-mail">{(a) => <Input {...a} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
        <Field label="Senha" error={error}>{(a) => <Input {...a} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}</Field>
        <Button type="submit" loading={busy} className="w-full">Entrar</Button>
      </form>
      <p className="mt-4 text-sm"><Link className="text-brand underline" to="/recuperar-senha">Esqueci minha senha</Link></p>
      <p className="mt-2 text-sm text-muted">Não tem conta? <Link className="text-brand underline" to="/cadastro">Criar conta</Link></p>
    </Shell>
  );
}

export function Register() {
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!EMAIL_RE.test(email)) next.email = "Informe um e-mail válido.";
    const pw = passwordIssue(password);
    if (pw) next.password = pw;
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await sendEmailVerification(cred.user).catch(() => undefined);
    } catch (err) {
      setErrors({ form: authErrorMessage((err as { code?: string }).code) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title="Criar conta">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="E-mail" error={errors.email}>{(a) => <Input {...a} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
        <Field label="Senha" hint="Mínimo de 10 caracteres, com letras e números." error={errors.password}>{(a) => <Input {...a} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}</Field>
        {errors.form && <Alert tone="danger">{errors.form}</Alert>}
        <Button type="submit" loading={busy} className="w-full">Criar conta</Button>
      </form>
      <p className="mt-4 text-sm text-muted">Já tem conta? <Link className="text-brand underline" to="/entrar">Entrar</Link></p>
    </Shell>
  );
}

export function ResetPassword() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email)) return setError("Informe um e-mail válido.");
    setBusy(true);
    setError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch {
      /* resposta genérica de propósito: não revela se o e-mail existe */
    }
    setDone(true);
    setBusy(false);
  };
  return (
    <Shell title="Recuperar senha">
      {done ? (
        <Alert tone="success">Se esse e-mail estiver cadastrado, você receberá um link para redefinir a senha.</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="E-mail" error={error}>{(a) => <Input {...a} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
          <Button type="submit" loading={busy} className="w-full">Enviar link</Button>
        </form>
      )}
      <p className="mt-4 text-sm"><Link className="text-brand underline" to="/entrar">Voltar ao login</Link></p>
    </Shell>
  );
}
