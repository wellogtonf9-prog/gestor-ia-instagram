/**
 * TESTES DAS REGRAS DE SEGURANÇA (Firestore e Storage).
 * Precisam do emulador do Firebase:   npm run test:rules
 * ⚠ Estes testes foram escritos mas NÃO puderam ser executados no ambiente em que o projeto foi gerado
 *   (o emulador não baixa lá). Rode-os na sua máquina antes do primeiro deploy.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { getBytes, ref, uploadBytes } from "firebase/storage";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
    storage: { rules: readFileSync("storage.rules", "utf8"), host: "127.0.0.1", port: 9199 },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const seed: Record<string, object> = {
      "users/alice": { email: "alice@exemplo.com" },
      "users/bob": { email: "bob@exemplo.com" },
      "users/alice/aiBudget/settings": { dailyLimitTokens: 30000 },
      "users/alice/aiUsage/2026-10-22": { totalTokens: 100 },
      "users/alice/aiUsageLog/x": { totalTokens: 100 },
      "users/alice/integrations/instagram": { status: "connected" },
      "users/alice/instagramData/snapshot": { media: [] },
      "users/alice/business/profile": { fields: {} },
      "users/alice/conversations/interview": { messages: [] },
      "users/alice/notifications/n1": { read: false, message: "oi", type: "ai_budget" },
      "users/alice/aiReservations/r1": { status: "pending" },
      "users/bob/aiUsageLog/y": { totalTokens: 5 },
      "secrets/alice": { instagram: { tokenEnc: "v1.x.y.z" } },
      "igAccounts/123": { uid: "alice" },
      "oauthStates/abc": { uid: "alice" },
      "rateLimits/alice_ai_1": { count: 1 },
    };
    for (const [path, data] of Object.entries(seed)) await setDoc(doc(db, path), data);
  });
});

afterAll(async () => {
  await env?.cleanup();
});

describe("Firestore — leitura", () => {
  const readable = [
    "users/alice",
    "users/alice/aiBudget/settings",
    "users/alice/aiUsage/2026-10-22",
    "users/alice/aiUsageLog/x",
    "users/alice/integrations/instagram",
    "users/alice/instagramData/snapshot",
    "users/alice/business/profile",
    "users/alice/conversations/interview",
    "users/alice/notifications/n1",
  ];
  it.each(readable)("o dono lê %s", async (path) => {
    await assertSucceeds(getDoc(doc(env.authenticatedContext("alice").firestore(), path)));
  });
  it.each(readable)("visitante anônimo NÃO lê %s", async (path) => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), path)));
  });
  it.each(readable)("outro usuário (bob) NÃO lê %s", async (path) => {
    await assertFails(getDoc(doc(env.authenticatedContext("bob").firestore(), path)));
  });
  it("não dá para listar a coleção de outro usuário", async () => {
    await assertFails(getDocs(collection(env.authenticatedContext("alice").firestore(), "users/bob/aiUsageLog")));
  });
});

describe("Firestore — coleções internas ficam fechadas até para o dono", () => {
  it.each(["secrets/alice", "igAccounts/123", "oauthStates/abc", "rateLimits/alice_ai_1", "users/alice/aiReservations/r1"])(
    "NÃO lê %s",
    async (path) => {
      await assertFails(getDoc(doc(env.authenticatedContext("alice").firestore(), path)));
    },
  );
  it.each(["secrets/alice", "igAccounts/999", "oauthStates/zzz", "rateLimits/q", "users/alice/aiReservations/r2"])(
    "NÃO escreve em %s",
    async (path) => {
      await assertFails(setDoc(doc(env.authenticatedContext("alice").firestore(), path), { uid: "alice" }));
    },
  );
});

describe("Firestore — o cliente nunca escreve dados de negócio", () => {
  it.each([
    ["users/alice", { email: "outro@x.com" }],
    ["users/alice/aiBudget/settings", { dailyLimitTokens: 999999999 }], // inflar o próprio limite
    ["users/alice/aiUsage/2026-10-22", { totalTokens: 0 }], // zerar o consumo
    ["users/alice/aiUsageLog/novo", { totalTokens: 1 }],
    ["users/alice/integrations/instagram", { status: "connected", username: "falso" }], // forjar conexão
    ["users/alice/instagramData/snapshot", { media: ["falso"] }],
    ["users/alice/business/profile", { fields: { nicho: "x" } }],
    ["users/alice/conversations/interview", { messages: [] }],
  ])("não grava em %s", async (path, data) => {
    await assertFails(setDoc(doc(env.authenticatedContext("alice").firestore(), path), data));
  });
  it("não cria documento de usuário para si", async () => {
    await assertFails(setDoc(doc(env.authenticatedContext("carol").firestore(), "users/carol"), { email: "c@x.com" }));
  });
  it("não apaga o próprio perfil", async () => {
    await assertFails(deleteDoc(doc(env.authenticatedContext("alice").firestore(), "users/alice")));
  });
});

describe("Firestore — notificações", () => {
  const n = () => doc(env.authenticatedContext("alice").firestore(), "users/alice/notifications/n1");
  it("o dono pode marcar como lida", async () => {
    await assertSucceeds(updateDoc(n(), { read: true }));
  });
  it("não pode alterar o texto nem outros campos", async () => {
    await assertFails(updateDoc(n(), { message: "adulterada" }));
    await assertFails(updateDoc(n(), { read: true, type: "outro" }));
  });
  it("não pode criar nem apagar", async () => {
    const db = env.authenticatedContext("alice").firestore();
    await assertFails(setDoc(doc(db, "users/alice/notifications/novo"), { read: false }));
    await assertFails(deleteDoc(n()));
  });
  it("outro usuário não pode marcar como lida", async () => {
    await assertFails(updateDoc(doc(env.authenticatedContext("bob").firestore(), "users/alice/notifications/n1"), { read: true }));
  });
});

describe("Storage", () => {
  const bytes = (n: number) => new Uint8Array(n);
  const file = (uid: string, ctxUid: string | null, path: string) => {
    const ctx = ctxUid ? env.authenticatedContext(ctxUid) : env.unauthenticatedContext();
    return ref(ctx.storage(), `users/${uid}/${path}`);
  };
  it("o dono envia JPEG pequeno para a própria pasta", async () => {
    await assertSucceeds(uploadBytes(file("alice", "alice", "uploads/a.jpg"), bytes(1024), { contentType: "image/jpeg" }));
  });
  it("não envia para a pasta de outro usuário", async () => {
    await assertFails(uploadBytes(file("bob", "alice", "uploads/a.jpg"), bytes(1024), { contentType: "image/jpeg" }));
  });
  it("recusa tipos não permitidos (PDF, HTML) e arquivos acima de 10 MB", async () => {
    await assertFails(uploadBytes(file("alice", "alice", "uploads/a.pdf"), bytes(1024), { contentType: "application/pdf" }));
    await assertFails(uploadBytes(file("alice", "alice", "uploads/a.html"), bytes(1024), { contentType: "text/html" }));
    await assertFails(uploadBytes(file("alice", "alice", "uploads/grande.jpg"), bytes(11 * 1024 * 1024), { contentType: "image/jpeg" }));
  });
  it("não escreve em generated/ (só o servidor)", async () => {
    await assertFails(uploadBytes(file("alice", "alice", "generated/x.jpg"), bytes(10), { contentType: "image/jpeg" }));
  });
  it("lê só o próprio arquivo; anônimo e outro usuário não leem", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), "users/alice/uploads/seed.jpg"), bytes(10), { contentType: "image/jpeg" });
    });
    await assertSucceeds(getBytes(file("alice", "alice", "uploads/seed.jpg")));
    await assertFails(getBytes(file("alice", "bob", "uploads/seed.jpg")));
    await assertFails(getBytes(file("alice", null, "uploads/seed.jpg")));
  });
  it("caminhos fora de users/ são bloqueados", async () => {
    await assertFails(uploadBytes(ref(env.authenticatedContext("alice").storage(), "publico/x.jpg"), bytes(10), { contentType: "image/jpeg" }));
  });
});
