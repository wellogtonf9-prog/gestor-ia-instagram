// Varredura simples de segredos nos arquivos que IRIAM para o git (respeita o .gitignore).
// Uso: npm run scan-secrets      → sai com código 1 se encontrar algo suspeito.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();

function listFiles() {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
    return out.split("\n").filter(Boolean);
  } catch {
    throw new Error("Rode dentro de um repositório git (git init) para respeitar o .gitignore.");
  }
}

const RULES = [
  { name: "Chave da Anthropic", re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: "Chave privada PEM", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "Token do Instagram/Facebook", re: /\b(?:IGQ[A-Za-z0-9_-]{30,}|EAA[A-Za-z0-9]{40,})\b/ },
  { name: "Conta de serviço do Google", re: /"type"\s*:\s*"service_account"/ },
  {
    name: "Atribuição de segredo com valor literal",
    re: /\b(?:app_?secret|client_?secret|api_?key|access_?token|encryption_?key|password)\b["']?\s*[:=]\s*["'][A-Za-z0-9+/=_-]{24,}["']/i,
  },
];
// A chave web do Firebase (AIza…) é pública por desenho, mas só deve aparecer em .env.* — nunca em código.
const FIREBASE_WEB_KEY = /AIza[0-9A-Za-z_-]{35}/;

const findings = [];
for (const file of listFiles()) {
  const abs = join(root, file);
  if (!existsSync(abs) || statSync(abs).size > 1_000_000) continue;
  if (/\.(png|jpe?g|webp|ico|woff2?|lock)$/.test(file) || file.endsWith("package-lock.json")) continue;
  const text = readFileSync(abs, "utf8");
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const r of RULES) if (r.re.test(line)) findings.push(`${relative(root, abs)}:${i + 1}  ${r.name}`);
    if (FIREBASE_WEB_KEY.test(line) && !/(^|\/)\.env/.test(file)) findings.push(`${file}:${i + 1}  Chave web do Firebase fora de .env (use import.meta.env)`);
  });
}

if (findings.length) {
  console.error("⚠ Possíveis segredos encontrados:\n" + findings.map((f) => "  - " + f).join("\n"));
  process.exit(1);
}
console.log("✓ Nenhum segredo encontrado nos arquivos que iriam para o git.");
