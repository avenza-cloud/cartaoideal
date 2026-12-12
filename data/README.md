# Dataset — Catálogo de cartões de crédito brasileiros

## Licença

O conjunto de dados estruturado neste diretório (arquivos JSON de cartões) é licenciado sob
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) como compilação própria do mantenedor.
Atribuição sugerida: **"Cartão Ideal — github.com/caiotheodoro/cartaoideal"**.

**Exclusões**: a licença cobre apenas os dados estruturados. Não cobre:

- Arte de cartões (`web/public/card-images/`) — propriedade dos emissores, usada de forma
  nominativa para identificação do produto, cada arquivo com procedência registrada em
  `media.art_provenance`. Os valores de `media.card_art_url` são caminhos absolutos do site
  (ex.: `/card-images/foo.png`) resolvidos contra `web/public/`.
- Marcas, nomes de produtos e logotipos de emissores e bandeiras — pertencem aos seus titulares.

## Procedência

Os fatos aqui compilados (tarifas, benefícios, regras de isenção, elegibilidade) foram levantados
a partir de fontes públicas — páginas oficiais de emissores e rankings/análises editoriais de
terceiros — e são **citados por URL** nos campos `source_url` / `primary_evidence_url` de cada
cartão. Nenhum texto editorial de terceiros é reproduzido literalmente neste repositório, e
nenhuma imagem de terceiros é redistribuída. O site
[passageirodeprimeira.com](https://passageirodeprimeira.com) foi uma fonte de descoberta e
ranqueamento relevante na compilação inicial e é creditado aqui; seu conteúdo permanece apenas
como citação (link), nunca como cópia.

O pipeline original de captação foi aposentado. Os arquivos por cartão neste diretório são a
única fonte de verdade, mantida por pull requests.

## Convenções

- **Sentinela `"unknown"`**: campos cujo valor não foi verificado carregam a string `"unknown"`
  (nunca `null` implícito ou campo ausente em campos obrigatórios). Consumidores devem tratar
  `"unknown"` como "não sabemos", não como "não tem".
- **Dados podem estar desatualizados**: cada cartão carrega `provenance.last_verified_date`.
  Confirme sempre as condições no site oficial do emissor antes de contratar.

## Evolução do schema

Ver `SCHEMA_CHANGELOG` abaixo. Política:

- Mudanças **aditivas** apenas: campos novos entram como opcionais.
- Valores de enum podem ser **adicionados** (bump menor de `schema_version`); nunca renomeados ou
  removidos sem bump maior acompanhado de script de migração.

### SCHEMA_CHANGELOG

- **1.0** — formato original (`cards_brazil_ai_comparison_facets.json`).
- **2.0 + aditivos (nov/2026)** — campos opcionais novos:
  `facets_numeric_or_special.fx_spread_pct` (spread cambial em pontos percentuais, 0–10; o
  motor usa este valor antes de ler texto ou cair no fallback do emissor) e
  `fee_waiver_rules[].min_conditions` (regra que é critério de um grupo "cumprir N dos
  seguintes": o efeito só vale com N regras do mesmo grupo atendidas).
- **Aditivos (dez/2026)** — retorno como regras em vez de texto:
  - `earning_rules[]`: taxa, unidade (`pct`, `pts_per_usd`, `pts_per_brl`), onde vale (tudo,
    doméstico, internacional, categoria, loja ou canal), faixas de gasto e investimento, limites,
    assinaturas exigidas, ativação e validade. `rate: null` significa que o emissor oferece o
    benefício mas não publica quanto vale; ele aparece no site e conta R$ 0.
  - `points_program`, `optional_addons[]`, `reward_cap_brl_month` e `reward_cap_unpublished` (há
    teto, mas o emissor só mostra no app).
  - `eligibility.minimums_logic` (`"any"`: renda **ou** investimento),
    `eligibility.required_investment_yield_pct_cdi` e `eligibility.limit_is_deposit` (o limite é
    o valor depositado, então o retorno não passa dele).
  - `source_claims[]` por campo: `official_issuer`, `press` ou `unverifiable`. A página do cartão
    mostra isso.
  - `provenance.last_verified_date` aceita `"unknown"`. A data de 18/11/2026 tinha sido gravada em
    todos os arquivos de uma vez; agora só tem data quem foi conferido.
