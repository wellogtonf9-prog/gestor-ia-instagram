import { NavLink, Outlet } from "react-router-dom";
import { signOut } from "firebase/auth";
import { Bot, Gauge, Camera, LayoutDashboard, LogOut, Settings, Sparkles } from "lucide-react";
import { auth } from "../lib/firebase";
import { useBudget } from "../hooks/firestore";
import { formatNumber } from "../lib/utils";
import { Button, ProgressBar } from "./ui";
import { EmailVerificationBanner } from "../auth/RequireAuth";

const NAV = [
  { to: "/", label: "Painel", Icon: LayoutDashboard, end: true },
  { to: "/estrategia", label: "Estratégia", Icon: Sparkles },
  { to: "/instagram", label: "Instagram", Icon: Camera },
  { to: "/uso-ia", label: "Uso de IA", Icon: Gauge },
  { to: "/conta", label: "Conta", Icon: Settings },
];

function MiniBudget() {
  const { summary, loading } = useBudget();
  if (loading) return null;
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="mb-2 text-xs font-medium text-muted">
        Tokens hoje: {formatNumber(summary.used)} / {formatNumber(summary.limit)}
      </p>
      <ProgressBar ratio={summary.ratio} level={summary.level} label="Tokens de IA usados hoje" showStatus={false} />
    </div>
  );
}

export function Layout() {
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors duration-150 ${
      isActive ? "bg-brand-soft text-brand" : "text-text hover:bg-surface-2"
    }`;
  return (
    <div className="min-h-dvh bg-bg lg:grid lg:grid-cols-[260px_1fr]">
      <a href="#conteudo" className="skip-link">Pular para o conteúdo</a>
      <aside className="hidden flex-col gap-6 border-r border-border bg-surface p-4 lg:flex">
        <div className="flex items-center gap-2 px-2 pt-2 text-lg font-bold">
          <Bot className="h-6 w-6 text-brand" aria-hidden="true" /> Gestor IA
        </div>
        <nav aria-label="Principal" className="flex flex-col gap-1">
          {NAV.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={link}>
              <Icon className="h-5 w-5" aria-hidden="true" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3">
          <MiniBudget />
          <Button variant="ghost" className="w-full justify-start" onClick={() => signOut(auth)}>
            <LogOut className="h-5 w-5" aria-hidden="true" /> Sair
          </Button>
        </div>
      </aside>
      <main id="conteudo" tabIndex={-1} className="mx-auto w-full max-w-5xl px-4 pb-28 pt-6 sm:px-6 lg:pb-10">
        <EmailVerificationBanner />
        <Outlet />
      </main>
      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {NAV.map(({ to, label, Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${isActive ? "text-brand" : "text-muted"}`
            }
          >
            <Icon className="h-5 w-5" aria-hidden="true" /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
