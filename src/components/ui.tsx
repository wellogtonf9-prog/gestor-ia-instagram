import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";
import type { BudgetLevel } from "../lib/utils";

/* ───────── Botão ───────── */
type Variant = "primary" | "secondary" | "ghost" | "danger";
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}
const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand text-on-brand hover:bg-brand-hover",
  secondary: "border border-border bg-surface text-text hover:bg-surface-2",
  ghost: "text-text hover:bg-surface-2",
  danger: "bg-danger text-on-brand hover:opacity-90",
};
export function Button({ variant = "primary", loading = false, disabled, className = "", children, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 text-sm font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/* ───────── Campos de formulário (rótulo visível + dica + erro) ───────── */
interface FieldProps {
  label: string;
  hint?: string;
  error?: string | null;
  children: (a11y: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} role="alert" className="flex items-start gap-1.5 text-sm text-danger">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

const controlClass =
  "block min-h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-base text-text placeholder:text-muted transition-colors duration-150 aria-[invalid=true]:border-danger disabled:opacity-60";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className = "", ...p }, ref) {
  return <input ref={ref} className={`${controlClass} ${className}`} {...p} />;
});
export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({ className = "", ...p }, ref) {
  return <textarea ref={ref} className={`${controlClass} min-h-24 py-2 ${className}`} {...p} />;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className = "", ...p }, ref) {
  return <select ref={ref} className={`${controlClass} ${className}`} {...p} />;
});

/* ───────── Cartão ───────── */
export function Card({ children, className = "", as: Tag = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return <Tag className={`rounded-xl border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(20,20,43,0.04)] ${className}`}>{children}</Tag>;
}

export function PageHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/* ───────── Alertas: ícone + texto (nunca só cor) ───────── */
type Tone = "info" | "success" | "warning" | "danger";
const TONES: Record<Tone, { cls: string; Icon: typeof Info }> = {
  info: { cls: "bg-brand-soft text-text", Icon: Info },
  success: { cls: "bg-success-soft text-text", Icon: CheckCircle2 },
  warning: { cls: "bg-warning-soft text-text", Icon: AlertTriangle },
  danger: { cls: "bg-danger-soft text-text", Icon: XCircle },
};
const ICON_COLOR: Record<Tone, string> = { info: "text-brand", success: "text-success", warning: "text-warning", danger: "text-danger" };

export function Alert({ tone = "info", title, children, action }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode }) {
  const { cls, Icon } = TONES[tone];
  return (
    <div role={tone === "danger" || tone === "warning" ? "alert" : "status"} className={`flex gap-3 rounded-xl p-4 ${cls}`}>
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${ICON_COLOR[tone]}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5" : ""}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Badge({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  const bg = { info: "bg-brand-soft", success: "bg-success-soft", warning: "bg-warning-soft", danger: "bg-danger-soft" }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${bg} ${ICON_COLOR[tone]}`}>{children}</span>;
}

/* ───────── Barra de progresso acessível ───────── */
const LEVEL_BAR: Record<BudgetLevel, string> = { ok: "bg-success", attention: "bg-warning", critical: "bg-danger", exhausted: "bg-danger" };
const LEVEL_TEXT: Record<BudgetLevel, string> = {
  ok: "Dentro do orçamento",
  attention: "Atenção: acima de 70%",
  critical: "Quase no limite",
  exhausted: "Limite atingido",
};
export function ProgressBar({ ratio, level, label, showStatus = true }: { ratio: number; level: BudgetLevel; label: string; showStatus?: boolean }) {
  const pct = Math.min(100, Math.max(0, ratio * 100));
  return (
    <div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="h-3 w-full overflow-hidden rounded-full bg-surface-2"
      >
        <div className={`h-full rounded-full transition-[width] duration-300 ease-out ${LEVEL_BAR[level]}`} style={{ width: `${pct}%` }} />
      </div>
      {showStatus && <p className="mt-1.5 text-sm text-muted">{LEVEL_TEXT[level]}</p>}
    </div>
  );
}

/* ───────── Carregamento ───────── */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}
export function Spinner({ label = "Carregando" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 p-8 text-muted">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      <span>{label}…</span>
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-xl font-bold tabular-nums">{value}</dd>
      {sub && <dd className="text-xs text-muted">{sub}</dd>}
    </div>
  );
}
