import { useEffect, useMemo, useState } from "react";
import { collection, doc, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "../lib/firebase";
import { useAuth } from "../auth/AuthContext";
import { DEFAULT_BUDGET, type BudgetSettings, type UsageDoc } from "../lib/types";
import { dayKey, usageSummary } from "../lib/utils";

/**
 * Assina um documento em tempo real.
 * data === undefined → carregando · null → não existe · objeto → existe.
 */
export function useDocData<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data: T | null | undefined; error: string | null }>({
    path,
    data: undefined,
    error: null,
  });

  useEffect(() => {
    if (!path) return;
    return onSnapshot(
      doc(db, path),
      (snap) => setState({ path, data: snap.exists() ? (snap.data() as T) : null, error: null }),
      (err) => setState({ path, data: null, error: err.code }),
    );
  }, [path]);

  // Ao trocar de caminho, não devolve dado do caminho anterior.
  const current = state.path === path ? state : { data: undefined, error: null };
  return { data: path ? current.data : null, loading: Boolean(path) && current.data === undefined, error: current.error };
}

export function useCollectionData<T extends { id: string }>(path: string | null, orderField: string, max: number) {
  const [state, setState] = useState<{ path: string | null; data: T[] | undefined; error: string | null }>({ path, data: undefined, error: null });

  useEffect(() => {
    if (!path) return;
    const q = query(collection(db, path), orderBy(orderField, "desc"), limit(max));
    return onSnapshot(
      q,
      (snap) => setState({ path, data: snap.docs.map((d) => ({ id: d.id, ...d.data() }) as unknown as T), error: null }),
      (err) => setState({ path, data: [], error: err.code }),
    );
  }, [path, orderField, max]);

  const current = state.path === path ? state : { data: undefined, error: null };
  return { data: path ? current.data : [], loading: Boolean(path) && current.data === undefined, error: current.error };
}

/** Orçamento de IA em tempo real: limites, consumo do dia/mês e resumo pronto para a tela. */
export function useBudget() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const settingsDoc = useDocData<BudgetSettings>(uid ? `users/${uid}/aiBudget/settings` : null);
  const settings: BudgetSettings = useMemo(() => ({ ...DEFAULT_BUDGET, ...(settingsDoc.data ?? {}) }), [settingsDoc.data]);

  // Recalcula a chave do dia a cada minuto (virada de dia com a página aberta).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const key = useMemo(() => dayKey(new Date(), settings.timezone), [settings.timezone, tick]);

  const day = useDocData<UsageDoc>(uid ? `users/${uid}/aiUsage/${key}` : null);
  const month = useDocData<UsageDoc>(uid ? `users/${uid}/aiUsage/${key.slice(0, 7)}` : null);

  return {
    settings,
    day: day.data ?? null,
    month: month.data ?? null,
    dayKey: key,
    loading: settingsDoc.loading || day.loading,
    summary: usageSummary(settings, day.data ?? null),
  };
}
