<div align="center">

# 🤖 Gestor IA de Instagram

**Plataforma para gerenciar perfis de Instagram com ajuda de IA, usando a API oficial da Meta.**

![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Firebase](https://img.shields.io/badge/Firebase-FFCA28?logo=firebase&logoColor=white) ![Claude API](https://img.shields.io/badge/Claude%20API-D97757?logo=anthropic&logoColor=white)

<img src="docs/tela.png" alt="Tela do Gestor IA de Instagram" width="85%">

</div>

---


React + Vite + Tailwind no front; Firebase (Auth, Firestore, Functions v2, Hosting) no back; Claude (Anthropic) como IA; Instagram API oficial (Instagram Login).

## Status honesto
| Pronto e testado (unitário/mocks) | Escrito, **não testado** de ponta a ponta | Não implementado |
|---|---|---|
| Orçamento de tokens (reserva→chamada→ajuste, concorrência), criptografia de token, OAuth state, cliente Instagram (mock), utilitários do front | Cloud Functions rodando de verdade, regras do Firestore/Storage (`npm run test:rules`), chamadas reais à Anthropic e à Meta, telas no navegador | Inteligência de mercado, calendário, criação/aprovação/publicação de posts, métricas avançadas (alcance/salvamentos), provedor de imagens |

## 1. Configuração
1. `npm install && (cd functions && npm install)`
2. `.env` (raiz): copie `.env.example` (config **pública** do Firebase; já preenchida localmente). Opcional: `VITE_RECAPTCHA_SITE_KEY` (App Check).
3. `functions/.env`: copie `functions/.env.example` e preencha `INSTAGRAM_APP_ID`, `APP_URL`.
4. Segredos (nunca no front, nunca no git):
   ```
   npm run gen-key      # gera TOKEN_ENCRYPTION_KEY
   firebase functions:secrets:set ANTHROPIC_API_KEY
   firebase functions:secrets:set INSTAGRAM_APP_SECRET
   firebase functions:secrets:set TOKEN_ENCRYPTION_KEY
   ```
5. Console Anthropic: crie uma chave dedicada e defina um **limite de gasto no workspace** (segunda barreira além do limite por usuário).
6. Firebase Console: ative Auth por e-mail/senha; crie políticas **TTL** em `rateLimits.expiresAt` e `oauthStates.expiresAt`; restrinja a API key web aos seus domínios; (recomendado) ative App Check e `ENFORCE_APP_CHECK=true`.
7. App Meta (Instagram API com Instagram Login): redirect URI `https://SEU-PROJETO.web.app/instagramCallback`; adicione contas de teste. Para outros usuários é preciso App Review/Acesso Avançado.

## 2. Rodar / verificar
`npm run check` (typecheck + testes + build + varredura de segredos) · `npm run test:rules` (precisa de Java + emulador, localmente).

## 3. Deploy
`firebase deploy --only firestore,storage,functions,hosting` (índices primeiro: `firestore:indexes`).

## Segurança
Firestore: clientes só leem os próprios dados; toda escrita passa pelas Functions. Tokens do Instagram criptografados (AES-256-GCM, uid como AAD) em coleção inacessível ao cliente. Headers (CSP, HSTS, X-Frame-Options) no Hosting. E-mail verificado exigido para IA e conexão. `.env`/segredos no `.gitignore`; `npm run scan-secrets` bloqueia vazamentos.

## Limitações conhecidas
Desconectar apaga o token local mas não revoga na Meta (remova o app em Configurações do Instagram). Escopo `manage_insights` e limite de publicações precisam ser confirmados na documentação atual da Meta.
