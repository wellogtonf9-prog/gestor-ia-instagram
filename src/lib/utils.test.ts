import { describe, expect, it } from "vitest";
import { budgetLevel, dayKey, isInstagramAuthUrl, passwordIssue, usageSummary } from "./utils";

describe("utils", () => {
  it("níveis do orçamento", () => {
    expect(budgetLevel(0.5)).toBe("ok");
    expect(budgetLevel(0.75)).toBe("attention");
    expect(budgetLevel(0.95)).toBe("critical");
    expect(budgetLevel(1)).toBe("exhausted");
  });
  it("resumo considera reservado no disponível", () => {
    const s = usageSummary({ dailyLimitTokens: 1000 }, { totalTokens: 300, reservedTokens: 200 });
    expect(s).toMatchObject({ used: 300, reserved: 200, available: 500, ratio: 0.3 });
    expect(usageSummary({ dailyLimitTokens: 1000 }, null).available).toBe(1000);
  });
  it("só aceita a URL oficial de autorização do Instagram", () => {
    expect(isInstagramAuthUrl("https://www.instagram.com/oauth/authorize?client_id=1")).toBe(true);
    expect(isInstagramAuthUrl("https://evil.com/oauth/authorize")).toBe(false);
    expect(isInstagramAuthUrl("http://www.instagram.com/oauth/authorize")).toBe(false);
    expect(isInstagramAuthUrl("https://www.instagram.com.evil.com/oauth/authorize")).toBe(false);
    expect(isInstagramAuthUrl("javascript:alert(1)")).toBe(false);
  });
  it("regras de senha", () => {
    expect(passwordIssue("curta1")).not.toBeNull();
    expect(passwordIssue("apenasletrasaqui")).not.toBeNull();
    expect(passwordIssue("senhaforte12345")).toBeNull();
  });
  it("chave do dia respeita o fuso", () => {
    const d = new Date("2026-10-22T02:30:00Z");
    expect(dayKey(d, "America/Sao_Paulo")).toBe("2026-10-21");
    expect(dayKey(d, "UTC")).toBe("2026-10-22");
  });
});
