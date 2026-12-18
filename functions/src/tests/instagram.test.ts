import { describe, expect, it, vi } from "vitest";
import {
  buildAuthUrl,
  cleanCode,
  createInstagramClient,
  InstagramApiError,
  isProfessionalAccount,
  normalizePermissions,
  type FetchLike,
} from "../lib/instagram.js";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const mockFetch = (res: Response | (() => Response)): FetchLike & { fn: ReturnType<typeof vi.fn> } => {
  const fn = vi.fn(async () => (typeof res === "function" ? res() : res));
  return Object.assign(fn as unknown as FetchLike, { fn });
};

describe("OAuth", () => {
  it("monta a URL oficial de autorização com state e escopos", () => {
    const u = new URL(
      buildAuthUrl({
        appId: "123",
        redirectUri: "https://app.exemplo.com/instagramCallback",
        scopes: ["instagram_business_basic", "instagram_business_content_publish"],
        state: "abc",
      }),
    );
    expect(u.origin + u.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(u.searchParams.get("client_id")).toBe("123");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("state")).toBe("abc");
    expect(u.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish");
    expect(u.searchParams.get("redirect_uri")).toBe("https://app.exemplo.com/instagramCallback");
  });
  it("remove o '#_' do final do código", () => {
    expect(cleanCode("AQD123#_")).toBe("AQD123");
    expect(cleanCode("AQD123")).toBe("AQD123");
  });
  it("normaliza permissões (texto ou lista)", () => {
    expect(normalizePermissions("a,b c")).toEqual(["a", "b", "c"]);
    expect(normalizePermissions(["a", "b"])).toEqual(["a", "b"]);
    expect(normalizePermissions(undefined)).toEqual([]);
  });
  it("só contas profissionais são elegíveis", () => {
    expect(isProfessionalAccount("BUSINESS")).toBe(true);
    expect(isProfessionalAccount("MEDIA_CREATOR")).toBe(true);
    expect(isProfessionalAccount("PERSONAL")).toBe(false);
    expect(isProfessionalAccount(undefined)).toBe(false);
  });
});

describe("cliente da API (fetch simulado)", () => {
  it("troca o código por token curto — formato com 'data' e formato antigo", async () => {
    const a = mockFetch(json({ data: [{ access_token: "SHORT", user_id: 77, permissions: "instagram_business_basic" }] }));
    const r = await createInstagramClient(a).exchangeCode({ appId: "1", appSecret: "s", redirectUri: "https://x", code: "C#_" });
    expect(r).toEqual({ accessToken: "SHORT", userId: "77", permissions: ["instagram_business_basic"] });
    const [url, init] = a.fn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.instagram.com/oauth/access_token");
    expect(init.method).toBe("POST");
    expect(String(init.body)).toContain("code=C"); // sem o #_
    expect(String(init.body)).not.toContain("%23_");

    const b = mockFetch(json({ access_token: "S2", user_id: "9", permissions: ["p"] }));
    expect((await createInstagramClient(b).exchangeCode({ appId: "1", appSecret: "s", redirectUri: "x", code: "c" })).accessToken).toBe("S2");
  });

  it("troca por token de longa duração no host da Meta", async () => {
    const f = mockFetch(json({ access_token: "LONG", token_type: "bearer", expires_in: 5183944 }));
    const r = await createInstagramClient(f).exchangeForLongLived({ appSecret: "sec", shortToken: "SHORT" });
    expect(r).toEqual({ accessToken: "LONG", expiresInSec: 5183944 });
    const url = new URL((f.fn.mock.calls[0] as [string])[0]);
    expect(url.origin + url.pathname).toBe("https://graph.instagram.com/access_token");
    expect(url.searchParams.get("grant_type")).toBe("ig_exchange_token");
  });

  it("renova o token", async () => {
    const f = mockFetch(json({ access_token: "NEW", expires_in: 100 }));
    expect(await createInstagramClient(f).refresh("OLD")).toEqual({ accessToken: "NEW", expiresInSec: 100 });
    expect((f.fn.mock.calls[0] as [string])[0]).toContain("refresh_access_token");
    expect((f.fn.mock.calls[0] as [string])[0]).toContain("ig_refresh_token");
  });

  it("busca perfil e publicações usando a versão configurada", async () => {
    const f = mockFetch(json({ user_id: "1", username: "conta", account_type: "BUSINESS" }));
    const p = await createInstagramClient(f, "v22.0").getProfile("TOK");
    expect(p.username).toBe("conta");
    expect((f.fn.mock.calls[0] as [string])[0]).toContain("https://graph.instagram.com/v22.0/me?");

    const m = mockFetch(json({ data: [{ id: "a" }, { id: "b" }] }));
    expect(await createInstagramClient(m).getMedia("TOK", 500)).toHaveLength(2);
    expect(new URL((m.fn.mock.calls[0] as [string])[0]).searchParams.get("limit")).toBe("50"); // teto de 50
  });

  it("erro 190 vira erro de autenticação (usuário precisa reconectar)", async () => {
    const f = mockFetch(json({ error: { message: "Invalid OAuth access token.", code: 190, error_subcode: 463 } }, 400));
    const err = await createInstagramClient(f).getProfile("TOK").catch((e) => e);
    expect(err).toBeInstanceOf(InstagramApiError);
    expect(err.isAuthError).toBe(true);
    expect(err.subcode).toBe(463);
  });

  it("falha de rede vira erro tratado, sem vazar a URL nem o token", async () => {
    const f: FetchLike = async () => {
      throw new Error("ECONNRESET https://graph.instagram.com/me?access_token=SEGREDO");
    };
    const err = await createInstagramClient(f).getProfile("SEGREDO").catch((e) => e);
    expect(err).toBeInstanceOf(InstagramApiError);
    expect(err.message).not.toContain("SEGREDO");
    expect(err.message).not.toContain("graph.instagram.com");
  });

  it("resposta sem token é rejeitada", async () => {
    await expect(createInstagramClient(mockFetch(json({}))).refresh("x")).rejects.toBeInstanceOf(InstagramApiError);
  });
});
