import { useEffect, useRef, useState, type FormEvent } from "react";
import Markdown from "react-markdown";
import { Send } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useDocData } from "../hooks/firestore";
import { api } from "../lib/api";
import { Alert, Button, Card, Field, Input, PageHeader, Spinner, TextArea } from "../components/ui";
import { INTERVIEW_GREETING, PROFILE_FIELDS, type BusinessFields, type BusinessProfileDoc, type ConversationDoc, type DiagnosisDoc } from "../lib/types";
import { callableErrorMessage } from "../lib/utils";

type Tab = "entrevista" | "perfil" | "diagnostico";
const TABS: { id: Tab; label: string }[] = [
  { id: "entrevista", label: "Entrevista" },
  { id: "perfil", label: "Perfil" },
  { id: "diagnostico", label: "Diagnóstico" },
];

export function Strategy() {
  const [tab, setTab] = useState<Tab>("entrevista");
  return (
    <>
      <PageHeader title="Estratégia" description="A IA conhece seu negócio por meio de uma entrevista e monta o diagnóstico inicial. Tudo é editável." />
      <div role="tablist" aria-label="Seções da estratégia" className="mb-5 flex gap-1 border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`min-h-11 cursor-pointer border-b-2 px-4 text-sm font-semibold ${tab === t.id ? "border-brand text-brand" : "border-transparent text-muted hover:text-text"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "entrevista" && <Interview />}
        {tab === "perfil" && <ProfileForm />}
        {tab === "diagnostico" && <Diagnosis />}
      </div>
    </>
  );
}

function Interview() {
  const { user } = useAuth();
  const conv = useDocData<ConversationDoc>(`users/${user!.uid}/conversations/interview`);
  const profile = useDocData<BusinessProfileDoc>(`users/${user!.uid}/business/profile`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const messages = conv.data?.messages ?? [];

  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [messages.length, pending]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setPending(message);
    setText("");
    try {
      await api.interviewTurn({ message });
    } catch (err) {
      setError(callableErrorMessage(err));
      setText(message);
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  if (conv.loading) return <Spinner />;
  return (
    <Card>
      {profile.data?.interviewComplete && <div className="mb-4"><Alert tone="success">Entrevista concluída. Gere o diagnóstico na aba Diagnóstico.</Alert></div>}
      <div className="max-h-[50dvh] space-y-3 overflow-y-auto pr-1" aria-live="polite">
        <Bubble role="assistant" text={INTERVIEW_GREETING} />
        {messages.map((m, i) => <Bubble key={i} role={m.role} text={m.content} />)}
        {pending && <Bubble role="user" text={pending} />}
        {busy && <p className="text-sm text-muted">Pensando…</p>}
        <div ref={end} />
      </div>
      {error && <div className="mt-3"><Alert tone="danger">{error}</Alert></div>}
      <form onSubmit={send} className="mt-4 flex gap-2">
        <label htmlFor="msg" className="sr-only">Sua resposta</label>
        <Input id="msg" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="Digite sua resposta" disabled={busy} />
        <Button type="submit" loading={busy} aria-label="Enviar resposta"><Send className="h-4 w-4" aria-hidden="true" /></Button>
      </form>
    </Card>
  );
}

function Bubble({ role, text }: { role: "user" | "assistant"; text: string }) {
  const mine = role === "user";
  return (
    <div className={`flex ${mine ? "justify-end" : ""}`}>
      <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${mine ? "bg-brand text-on-brand" : "bg-surface-2"}`}>{text}</div>
    </div>
  );
}

function ProfileForm() {
  const { user } = useAuth();
  const profile = useDocData<BusinessProfileDoc>(`users/${user!.uid}/business/profile`);
  const [draft, setDraft] = useState<BusinessFields | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const fields: BusinessFields = draft ?? profile.data?.fields ?? {};
  if (profile.loading) return <Spinner />;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.saveBusinessDocument({ profile: fields });
      setDraft(null);
      setMsg({ tone: "success", text: "Perfil salvo." });
    } catch (err) {
      setMsg({ tone: "danger", text: callableErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        {PROFILE_FIELDS.map((f) => (
          <Field key={f.key} label={f.label + (f.required ? " *" : "")}>
            {(a) => {
              const value = String(fields[f.key] ?? "");
              const onChange = (v: string) => setDraft({ ...fields, [f.key]: v });
              return f.multiline ? (
                <TextArea {...a} value={value} maxLength={1000} onChange={(e) => onChange(e.target.value)} />
              ) : (
                <Input {...a} value={value} maxLength={500} onChange={(e) => onChange(e.target.value)} />
              );
            }}
          </Field>
        ))}
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Button type="submit" loading={busy} disabled={!draft}>Salvar perfil</Button>
      </form>
    </Card>
  );
}

function Diagnosis() {
  const { user } = useAuth();
  const diag = useDocData<DiagnosisDoc>(`users/${user!.uid}/business/diagnosis`);
  const profile = useDocData<BusinessProfileDoc>(`users/${user!.uid}/business/profile`);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
    } catch (err) {
      setError(callableErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (diag.loading) return <Spinner />;
  const ready = Boolean(profile.data?.interviewComplete);
  return (
    <Card>
      {error && <div className="mb-3"><Alert tone="danger">{error}</Alert></div>}
      {!diag.data ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">{ready ? "Tudo pronto para gerar seu diagnóstico inicial." : "Conclua a entrevista para liberar o diagnóstico."}</p>
          <Button disabled={!ready} loading={busy} onClick={() => run(() => api.generateDiagnosis())}>Gerar diagnóstico</Button>
        </div>
      ) : editing ? (
        <div className="space-y-3">
          <Field label="Diagnóstico (Markdown)">{(a) => <TextArea {...a} rows={18} value={draft} maxLength={30000} onChange={(e) => setDraft(e.target.value)} />}</Field>
          <div className="flex gap-2">
            <Button loading={busy} onClick={() => run(() => api.saveBusinessDocument({ diagnosisMarkdown: draft }), () => setEditing(false))}>Salvar</Button>
            <Button variant="secondary" onClick={() => setEditing(false)}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="prose-app"><Markdown>{diag.data.markdown}</Markdown></div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => { setDraft(diag.data!.markdown); setEditing(true); }}>Editar</Button>
            <Button variant="secondary" loading={busy} onClick={() => run(() => api.generateDiagnosis())}>Gerar novamente</Button>
          </div>
          <p className="mt-2 text-xs text-muted">Gerar novamente consome tokens e substitui o texto atual.</p>
        </>
      )}
    </Card>
  );
}
