/**
 * Cliente da "Instagram API with Instagram Login" (fluxo oficial da Meta).
 * Documentação: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login
 *
 * Segurança:
 *  - Só fala com hosts fixos da Meta, via HTTPS.
 *  - Nunca registra URLs/tokens em logs e nunca os coloca em mensagens de erro.
 *  - Nada de scraping, senha ou contorno de restrições.
 */

export class InstagramApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: number,
    public readonly subcode?: number,
  ) {
    super(message);
    this.name = "InstagramApiError";
  }
  /** Código 190 = token inválido/expirado: o usuário precisa reconectar. */
  get isAuthError(): boolean {
    return this.code === 190 || this.status === 401;
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
const SHORT_TOKEN_URL = "https://api.instagram.com/oauth/access_token";
const GRAPH_HOST = "https://graph.instagram.com";

export function buildAuthUrl(p: { appId: string; redirectUri: string; scopes: string[]; state: string }): string {
  const q = new URLSearchParams({
    client_id: p.appId,
    redirect_uri: p.redirectUri,
    response_type: "code",
    scope: p.scopes.join(","),
    state: p.state,
  });
  return `${AUTHORIZE_URL}?${q.toString()}`;
}

/** O código de autorização chega com um "#_" no final que não faz parte dele. */
export function cleanCode(code: string): string {
  return code.replace(/#_$/, "").trim();
}

export function normalizePermissions(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === "string") return raw.split(/[,\s]+/).filter(Boolean);
  return [];
}

export function createInstagramClient(fetchImpl: FetchLike = fetch, apiVersion = "v22.0") {
  const graph = `${GRAPH_HOST}/${apiVersion}`;

  async function call<T>(url: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new InstagramApiError("Falha de rede ao falar com o Instagram.", 0);
    }
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      /* corpo vazio ou não-JSON */
    }
    const err = body?.error ?? (body?.error_message ? { message: body.error_message, code: body.code } : null);
    if (!res.ok || err) {
      throw new InstagramApiError(
        typeof err?.message === "string" ? err.message : "Erro na API do Instagram.",
        res.status,
        typeof err?.code === "number" ? err.code : undefined,
        typeof err?.error_subcode === "number" ? err.error_subcode : undefined,
      );
    }
    return body as T;
  }

  return {
    /** Troca o código por um token de curta duração (≈1 hora). */
    async exchangeCode(p: { appId: string; appSecret: string; redirectUri: string; code: string }) {
      const form = new URLSearchParams({
        client_id: p.appId,
        client_secret: p.appSecret,
        grant_type: "authorization_code",
        redirect_uri: p.redirectUri,
        code: cleanCode(p.code),
      });
      const body = await call<any>(SHORT_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
      const row = Array.isArray(body?.data) ? body.data[0] : body; // a Meta já respondeu nos dois formatos
      if (!row?.access_token) throw new InstagramApiError("Resposta sem token.", 502);
      return {
        accessToken: String(row.access_token),
        userId: String(row.user_id ?? ""),
        permissions: normalizePermissions(row.permissions),
      };
    },

    /** Troca o token curto por um de longa duração (60 dias). Precisa do segredo do app: só no servidor. */
    async exchangeForLongLived(p: { appSecret: string; shortToken: string }) {
      const q = new URLSearchParams({
        grant_type: "ig_exchange_token",
        client_secret: p.appSecret,
        access_token: p.shortToken,
      });
      const body = await call<any>(`${GRAPH_HOST}/access_token?${q.toString()}`);
      if (!body?.access_token) throw new InstagramApiError("Resposta sem token.", 502);
      return { accessToken: String(body.access_token), expiresInSec: Number(body.expires_in ?? 5_183_944) };
    },

    /** Renova um token de longa duração (precisa ter ≥24h e não estar expirado). */
    async refresh(token: string) {
      const q = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token });
      const body = await call<any>(`${GRAPH_HOST}/refresh_access_token?${q.toString()}`);
      if (!body?.access_token) throw new InstagramApiError("Resposta sem token.", 502);
      return { accessToken: String(body.access_token), expiresInSec: Number(body.expires_in ?? 5_183_944) };
    },

    async getProfile(token: string) {
      const q = new URLSearchParams({
        fields: "user_id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count",
        access_token: token,
      });
      return call<{
        user_id?: string;
        id?: string;
        username?: string;
        name?: string;
        account_type?: string;
        profile_picture_url?: string;
        followers_count?: number;
        follows_count?: number;
        media_count?: number;
      }>(`${graph}/me?${q.toString()}`);
    },

    async getMedia(token: string, limit = 25) {
      const q = new URLSearchParams({
        fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count",
        limit: String(Math.min(Math.max(limit, 1), 50)),
        access_token: token,
      });
      const body = await call<{ data?: any[] }>(`${graph}/me/media?${q.toString()}`);
      return body.data ?? [];
    },
  };
}

export type InstagramClient = ReturnType<typeof createInstagramClient>;

/** Contas profissionais são as únicas elegíveis para a API de publicação. */
export function isProfessionalAccount(accountType: string | undefined): boolean {
  return accountType === "BUSINESS" || accountType === "MEDIA_CREATOR" || accountType === "CREATOR";
}
