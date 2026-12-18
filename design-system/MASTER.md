# Design System — Estrategista IA (painel de gestão de Instagram)

> **Origem destas decisões:** a base de dados de busca da skill `ui-ux-pro-max` (scripts e planilhas de estilos/paletas)
> **não estava disponível** no ambiente em que o projeto foi gerado — só o `SKILL.md` existia. Portanto este documento
> NÃO é um resultado de busca na base da skill: aplica as regras de prioridade do próprio guia (acessibilidade, toque,
> performance, estilo, layout responsivo, tipografia/cor, animação, formulários, navegação, gráficos) como padrão.
> Se você rodar a skill completa localmente, compare e ajuste os tokens em `src/index.css`.

## Direção
Produto: **dashboard SaaS de produtividade com IA**. Estilo: limpo, denso o bastante para dados (orçamento, métricas),
sem decoração gratuita. Fundo neutro, uma cor de marca, estados semânticos. Tema claro e escuro automático.

## Tokens (CSS variables em `src/index.css`)
| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--bg` | #f7f7fb | #0f0f1a | fundo da página |
| `--surface` | #ffffff | #181826 | cartões, barras |
| `--border` | #dcdcea | #2e2e48 | divisórias |
| `--text` | #14142b | #f2f2fa | texto principal (≥ 15:1) |
| `--muted` | #565674 | #a9a9c6 | texto secundário (≥ 6:1) |
| `--brand` | #5b3df5 | #8f80ff | ações principais |
| `--success` | #0f7a4d | #4cd694 | ok |
| `--warning` | #9a5b00 | #f2b04a | atenção (≥ 70% do orçamento) |
| `--danger` | #b42318 | #ff8a80 | erro / limite atingido |

Regra: componentes usam só tokens semânticos (`bg-surface`, `text-muted`…), nunca hex solto.
Contraste mínimo 4,5:1 para texto; 3:1 para elementos de interface.

## Tipografia
Pilha do sistema (`ui-sans-serif, system-ui…`) — sem fonte externa (mais rápido, compatível com a CSP).
Base 16 px, entrelinha 1,5. Títulos `tracking-tight`. Números de painel com `tabular-nums` para não "dançar".

## Espaço, forma e layout
- Mobile-first. Calha de 16 px; conteúdo até 1120 px. Sem rolagem horizontal.
- ≥ 1024 px: barra lateral de 240 px. < 1024 px: navegação inferior com 5 itens.
- Raio 12 px (cartões) e 10 px (controles). Sombras sutis; borda 1 px.
- Alvo de toque mínimo **44 × 44 px**, espaçamento ≥ 8 px entre alvos.

## Acessibilidade (prioridade 1)
- Foco visível em tudo (`:focus-visible`, 2 px + offset). Nada de `outline: none` sem substituto.
- Link "Ir para o conteúdo". Landmarks (`header`, `nav`, `main`). Rótulos visíveis em todos os campos.
- Erros junto do campo, com `aria-describedby` e `role="alert"`. Estado nunca só por cor: ícone + texto.
- Barra de progresso com `role="progressbar"` e valores; texto "41,7%" ao lado.
- Ícones só SVG (lucide-react), decorativos com `aria-hidden`; botões só-ícone com `aria-label`. Sem emoji como ícone.

## Movimento
150–200 ms, `ease-out`, só `opacity`/`transform`. Respeita `prefers-reduced-motion`. Estados de carregamento com
esqueleto (sem pular layout, CLS ≈ 0).

## Componentes (`src/components/ui.tsx`)
Button (primary/secondary/ghost/danger, estado `loading`), Field (label + dica + erro), Card, Alert (info/success/
warning/danger), Badge, ProgressBar, Skeleton, Spinner, PageHeader.

## Gráficos / dados
Preferir número + barra a gráfico decorativo. Legenda e rótulo de valor sempre visíveis; cor nunca é o único canal.
