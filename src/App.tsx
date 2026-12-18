import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { RequireAuth } from "./auth/RequireAuth";
import { Layout } from "./components/Layout";
import { Login, Register, ResetPassword } from "./pages/AuthPages";
import { Dashboard } from "./pages/Dashboard";
import { Strategy } from "./pages/Strategy";
import { AiUsage } from "./pages/AiUsage";
import { InstagramPage } from "./pages/InstagramPage";
import { Account } from "./pages/Account";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/entrar" element={<Login />} />
          <Route path="/cadastro" element={<Register />} />
          <Route path="/recuperar-senha" element={<ResetPassword />} />
          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="estrategia" element={<Strategy />} />
              <Route path="instagram" element={<InstagramPage />} />
              <Route path="uso-ia" element={<AiUsage />} />
              <Route path="conta" element={<Account />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
