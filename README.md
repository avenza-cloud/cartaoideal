# Cartão Ideal

[![CI](https://github.com/caiotheodoro/cartaoideal/actions/workflows/ci.yml/badge.svg)](https://github.com/caiotheodoro/cartaoideal/actions/workflows/ci.yml)

Plataforma open-source de comparação de cartões de crédito brasileiros — mais
de 330 cartões com tarifas, recompensas, acesso a salas VIP e regras de isenção de
anuidade estruturados, motor de pontuação de valor personalizado, comparação
lado a lado e assistente de chat com IA. Contribuições são bem-vindas em
português ou inglês.

**Documentação da aplicação:** [web/README.md](web/README.md) ·
**Como contribuir:** [CONTRIBUTING.md](CONTRIBUTING.md)

## Funcionalidades

- **Catálogo** (`/cartoes`) — mais de 330 cartões brasileiros, filtráveis por
  bandeira, segmento, tipo de recompensa, anuidade e condições de isenção.
- **Ranking personalizado** — um motor de valor (`web/lib/card-value.ts`)
  estima o valor líquido mensal de cada cartão a partir da sua renda, gasto,
  investimentos e viagens: retorno por loja e categoria com os limites de cada
  regra, pontos pelo valor de cada programa, anuidade com isenções, spread
  cambial e IOF. Roda no navegador.
- **O que considerar?** (`/perfil`) — você escreve como gasta ("uns 500 por mês
  na Amazon, tenho Prime") e um modelo de IA transforma o texto em valores por
  loja e categoria, que você confere antes de salvar. A IA só lê o texto; taxas
  e contas vêm do catálogo e do motor.
- **Comparação** (`/comparar`) — até 4 cartões lado a lado.
- **Chat com IA** (`/chat`) — assistente com tool-calling sobre o mesmo
  catálogo e motor de pontuação.
- **Correções da comunidade** — um formulário em cada página de cartão abre
  uma issue no GitHub; um workflow a transforma em pull request revisável
  contra o arquivo de dados do cartão.

## Estrutura do repositório

| Caminho | O que é |
|---|---|
| `web/` | Aplicação Next.js 16 (App Router, React 19, Tailwind 4, TypeScript) |
| `data/cards/` | **O dataset** — um arquivo JSON por cartão, validado por contrato Zod |
| `web/lib/` | Lógica de domínio: pontuação, isenções, filtros, contrato de dados |
| `scripts/` | Ferramentas de dados: build do artefato, correções, auditoria de fontes |
| `.github/workflows/` | CI, automação de issue-de-correção → PR, auditoria semanal dos dados |

## Começando

```bash
nvm use                 # Node 22 (.nvmrc)
corepack enable         # pnpm 10 (packageManager do package.json)
cd web
pnpm install
cp .env.example .env.local   # opcional — tudo degrada graciosamente
pnpm dev
```

`pnpm dev` compila o dataset por cartão no artefato de runtime automaticamente
(hook `predev`). Veja o [CONTRIBUTING.md](CONTRIBUTING.md) para a referência
completa de comandos, suítes de teste e o fluxo de edição de dados.

## Aviso legal

O Cartão Ideal é conteúdo informativo, não aconselhamento financeiro. Os dados
dos cartões podem estar incompletos ou desatualizados (cada cartão carrega um
`provenance.last_verified_date`); sempre confirme as condições no site oficial
do emissor antes de solicitar.

## Privacidade

- Seu perfil financeiro (renda, gasto, investimentos) é armazenado **apenas no
  seu navegador** (localStorage). O ranking é calculado no próprio navegador e
  não envia nada disso.
- Em "O que considerar?", só a frase que você escreve é enviada, para um modelo
  de IA no gateway OpenCode.
- O chat é diferente: cada mensagem envia também o seu perfil ao servidor e ao
  modelo de IA, para que a resposta use os seus números. Nada é gravado no
  servidor.
- Para limitar abuso das funções de IA, contamos requisições por um hash do IP,
  que expira em até um dia. O IP não é registrado.
- O Vercel Analytics coleta métricas agregadas de uso.

## Licença

- **Código:** [MIT](LICENSE).
- **Dataset** (`data/`): [CC BY 4.0](data/LICENSE) —
  atribuição "Cartão Ideal — github.com/caiotheodoro/cartaoideal". A arte dos
  cartões e as marcas de emissores/bandeiras estão excluídas (propriedade de
  seus titulares, uso nominativo).
