import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "../lib/firebase";
import { api } from "../lib/api";

interface AuthState {
  user: User | null;
  /** true enquanto o Firebase ainda restaura a sessão. */
  loading: boolean;
  emailVerified: boolean;
  /** Recarrega o usuário e renova o token (necessário para o servidor enxergar o e-mail confirmado). */
  refreshUser: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const ensuredFor = useRef<string | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setUser(u);
        setVerified(Boolean(u?.emailVerified));
        setLoading(false);
        if (u && ensuredFor.current !== u.uid) {
          ensuredFor.current = u.uid;
          // Cria perfil e orçamento padrão no primeiro acesso (idempotente).
          api.ensureUserProfile().catch(() => {
            ensuredFor.current = null;
          });
        }
        if (!u) ensuredFor.current = null;
      }),
    [],
  );

  const refreshUser = useCallback(async () => {
    const u = auth.currentUser;
    if (!u) return;
    await u.reload();
    await u.getIdToken(true);
    setVerified(u.emailVerified);
  }, []);

  const value = useMemo(() => ({ user, loading, emailVerified: verified, refreshUser }), [user, loading, verified, refreshUser]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth fora do AuthProvider");
  return v;
}
