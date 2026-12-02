# Etapa 3 — Conector Siconfi (% despesa com pessoal, % DCL/RCL, % DCL/RCL ajustada)

## Status: em validação pelo usuário — revisão 2 ainda não testada

Duas rodadas de execução real já encontraram problemas e levaram a
correções:

- **Revisão 1**: a linha "% da DCL sobre a RCL (III/RCL)" sem ajuste não
  existe no anexo — só a versão ajustada é publicada como percentual
  pronto. Corrigido calculando o percentual sem ajuste a partir de linhas
  brutas.
- **Revisão 2**: mesmo com a correção acima, o cálculo continuava
  indisponível porque cada linha (DCL, RCL, % ajustada) aparece **uma vez
  por coluna de período** ("SALDO DO EXERCÍCIO ANTERIOR", "Até o 1º
  Quadrimestre", "Até o 2º Quadrimestre", "Até o 3º Quadrimestre") — o
  filtro exigia uma única linha por `conta`, sem considerar a coluna, e
  por isso sempre encontrava várias correspondências. Corrigido para
  também filtrar pela coluna do período efetivamente consultado.

A revisão 2 **não foi executada por mim** — foi escrita a partir da
descrição do problema e das colunas informadas pelo usuário. Precisa ser
validada na próxima execução (ver "Como rodar" e "O que copiar para mim").

## O que foi implementado

Em `src/connectors/siconfi/`:

- **`rgf.js`** — acesso cru ao endpoint RGF do Siconfi. Não interpreta nada:
  só busca as linhas de um anexo para um município, descobrindo o período
  mais recente com dados publicados. Não alterado em nenhuma revisão.
- **`despesaPessoal.js`** — extrai o percentual de despesa total com
  pessoal sobre a RCL ajustada, a partir do RGF-Anexo 01, com o rótulo
  oficial preservado (`conta`/`coluna` da linha usada). Não alterado em
  nenhuma revisão — já retornava `"ok"` corretamente nas execuções reais.
- **`dividaConsolidada.js`** — **reescrito nas revisões 1 e 2.** Retorna
  dois indicadores separados a partir do RGF-Anexo 02: `percentualDclSobreRcl`
  (calculado) e `percentualDclSobreRclAjustada` (extraído), ambos agora
  filtrados também pela coluna do período consultado. Ver detalhes abaixo.
- **`index.js`** — `consultarIndicadoresFiscais(codigoIbge)` junta os três
  indicadores num único objeto plano. Não alterado na revisão 2.

Mais `exemplos/consultar-indicadores-fiscais.js` e este documento. O
conector IBGE (`src/connectors/ibge/`) não foi tocado em nenhuma revisão, e
este conector não importa nada dele.

## Documentação oficial consultada

- Portal de documentação: `https://apidatalake.tesouro.gov.br/docs/siconfi/`
- Guia de Implementação de Anexos do Siconfi (exercício 2026), que define,
  para Municípios / RGF / Poder Executivo, quais anexos existem em cada
  quadrimestre.
- Metadados oficiais dos campos de resposta do RGF (campos: `exercicio`,
  `periodo`, `periodicidade`, `instituicao`, `cod_ibge`, `uf`, `poder`,
  `populacao`, `anexo`, `rotulo`, `coluna`, `cod_conta`, `conta`, `valor`).
- Documentação do pacote R `tesouror` (um wrapper de terceiros, mas que
  documenta fielmente os parâmetros oficiais da API, incluindo o
  comportamento de `co_esfera` como opcional).
- Duas execuções reais fornecidas pelo usuário (Tauá-CE, 2026, 2º
  quadrimestre): a primeira confirmou a existência de linhas brutas de DCL
  e RCL e da linha "% da DCL sobre a RCL AJUSTADA (III/VI)"; a segunda
  confirmou que o anexo tem três colunas de período por linha ("SALDO DO
  EXERCÍCIO ANTERIOR", "Até o 1º Quadrimestre", "Até o 2º Quadrimestre").

## Endpoint, parâmetros e por que cada um foi escolhido

```
GET https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf
```

| Parâmetro | Valor usado | Por quê |
|---|---|---|
| `co_tipo_demonstrativo` | `RGF` | Não `RGF Simplificado` — esse é só o Anexo 06 (resumido), sem as colunas percentuais que precisamos |
| `no_anexo` | `RGF-Anexo 01` ou `RGF-Anexo 02` | Nomes confirmados na lista oficial de anexos válidos (`RGF-Anexo 01, 02, 03, 04, 06`) e pela execução real |
| `co_poder` | `E` (Executivo) | Segundo o Guia de Implementação, só o Poder Executivo publica os Anexos 01 e 02 **completos**; os Demais Poderes só publicam uma versão reduzida do Anexo 01, sem Anexo 02 |
| `co_esfera` | **omitido** | A própria documentação da API descreve esse parâmetro como opcional e alerta que, filtrando por esfera, uma consulta a um ente específico pode retornar vazia — a orientação é omiti-lo, o que fizemos |
| `id_ente` | código IBGE do município | Identificador do ente, confirmado como o mesmo código de 7 dígitos usado no conector IBGE |
| `an_exercicio`, `in_periodicidade`, `nr_periodo` | descobertos dinamicamente | `rgf.js` tenta períodos do ano corrente para trás até encontrar resposta não vazia; confirmado funcionando na execução real (exercício 2026, 2º quadrimestre) |

## Relatório, anexo e campos de cada indicador

| Indicador | Anexo | Como é obtido | Linha (`conta`) | Coluna (`coluna`) |
|---|---|---|---|---|
| `percentualDespesaComPessoal` | RGF-Anexo 01 | Extraído diretamente | contém "DESPESA TOTAL COM PESSOAL" | contém "RCL AJUSTADA" (sem filtro de período — já funcionava sem ambiguidade nas execuções reais) |
| `percentualDclSobreRcl` | RGF-Anexo 02 | **Calculado**: `DCL ÷ RCL × 100` | DCL: contém "DIVIDA CONSOLIDADA LIQUIDA", sem "%" (valor bruto). RCL: contém "RECEITA CORRENTE LIQUIDA", sem "AJUSTADA" e sem "%" (valor bruto) | a coluna correspondente ao período consultado (ver mapeamento abaixo) |
| `percentualDclSobreRclAjustada` | RGF-Anexo 02 | Extraído diretamente, **sem cálculo** | contém "DCL SOBRE A RCL" **e** "AJUSTADA" | a mesma coluna do período consultado |

### Mapeamento de período → coluna (revisão 2)

| `periodicidade` | `periodo` | Coluna esperada | Confirmado por execução? |
|---|---|---|---|
| `Q` | 1 | "Até o 1º Quadrimestre" | Não — só o período 2 foi testado |
| `Q` | 2 | "Até o 2º Quadrimestre" | **Sim** |
| `Q` | 3 | "Até o 3º Quadrimestre" | Não |
| `S` | 1 | "Até o 1º Semestre" | **Não** — por analogia ao padrão de `Q`, nunca visto |
| `S` | 2 | "Até o 2º Semestre" | **Não** — por analogia ao padrão de `Q`, nunca visto |

A comparação ignora acentos, maiúsculas/minúsculas e o caractere ordinal
(º/°/ª), para não depender de qual exatamente a API usa. Se a coluna real
não bater com o mapeamento (especialmente para `S`, nunca confirmado), o
indicador cai em `"indisponivel"` com a lista de colunas realmente
encontradas no anexo (`motivo` + `linhasCandidatas`) — nunca escolhe uma
coluna arbitrária.

O exercício/período de referência não é fixado no código — é descoberto
dinamicamente por `rgf.js` (não alterado) e devolvido em cada resultado
(`exercicio`, `periodicidade`, `periodo`).

Os valores de DCL e RCL usados no cálculo são preservados no resultado
(`dcl`, `rcl`), junto com `conta` e `coluna` de cada linha de origem
(`contaDcl`, `colunaDcl`, `contaRcl`, `colunaRcl`) — rastreabilidade
completa até a fonte bruta, não só o percentual final.

## Por que dois indicadores de DCL/RCL, e por que um é calculado

O Siconfi **não publica** uma linha percentual pronta de "DCL sobre a RCL"
sem ajuste. O que existe são:

- Duas linhas **brutas** (valores em R$), repetidas uma vez por coluna de
  período: a Dívida Consolidada Líquida (item III) e a Receita Corrente
  Líquida (item IV).
- Uma linha de **percentual pronto**, também repetida por coluna, mas
  calculada com uma RCL *ajustada* diferente (item VI): "% da DCL sobre a
  RCL AJUSTADA (III/VI)".

Por isso:

1. **`percentualDclSobreRcl`** é calculado aqui, no conector, como
   `DCL (III) / RCL (IV) * 100`, usando os dois valores brutos da mesma
   coluna de período. O sinal é preservado como veio (negativo continua
   negativo).
2. **`percentualDclSobreRclAjustada`** é extraído diretamente da linha
   oficial da mesma coluna, sem nenhum cálculo — é exatamente o que a
   fonte publicou.

Os dois **nunca se misturam nem se substituem**. Este conector não define
nem calcula o que é "RCL ajustada" (item VI): isso é repassado como a
fonte publicou, sem suposição sobre a metodologia de ajuste.

Caso real de referência (Tauá-CE, 2026, coluna "Até o 2º Quadrimestre"):
DCL = -55.932.863,00, RCL = 486.548.617,17 → `percentualDclSobreRcl` ≈
-11,50% (calculado); `percentualDclSobreRclAjustada` = -12,30% (linha
oficial, mesma coluna, valor diferente porque usa outro denominador).
Despesa com pessoal: 38,02% sobre a RCL ajustada (não ligado à mudança
desta revisão).

## Quando um valor vem como "indisponível"

Cada indicador só retorna `status: "ok"` quando as linhas necessárias são
identificadas sem ambiguidade (exatamente uma correspondência de
`conta`+`coluna`). Caso contrário:

```json
{
  "status": "indisponivel",
  "valor": null,
  "motivo": "...",
  "linhasCandidatas": [ { "conta": "...", "coluna": "...", "valor": "..." }, ... ]
}
```

Casos cobertos:

- Falta a linha de DCL, a de RCL, ou ambas na coluna do período —
  `percentualDclSobreRcl` fica indisponível, dizendo qual componente
  faltou, sem afetar `percentualDclSobreRclAjustada`.
- A coluna esperada para a periodicidade/período não está mapeada (hoje:
  qualquer `S`, já que nunca foi confirmada) — ambos os indicadores ficam
  indisponíveis, com a lista de colunas realmente presentes no anexo.
- Mais de uma linha ainda bate com `conta`+`coluna` (não deveria acontecer,
  mas não é escolhida silenciosamente).

`linhasCandidatas` traz todas as linhas do anexo (todas as colunas), para
conferência manual.

## Alteração de 01/12/2026: requisições só da origem oficial

Pedida pelo usuário. Toda requisição do conector passa por `src/connectors/siconfi/origem-oficial.js`: só `https`,
host exato `apidatalake.tesouro.gov.br`, porta padrão, sem credenciais, caminho exato `/ords/siconfi/tt/rgf` (os
parâmetros vão na query); redirecionamentos manuais, cada destino validado antes da requisição seguinte (máx. 3).
Fora da regra = erro com o motivo, sem requisição ao destino. Com resposta direta, o comportamento é o mesmo de antes.
**Não executado contra a API real nesta alteração** (só testes simulados): se a API redirecionar de fato (por exemplo,
para o caminho com barra no fim), a consulta passa a falhar e o destino só entra com evidência. Detalhes em
`docs/kit-lgpd-produto.md` (Fase 7).

## O que ainda não foi confirmado por execução direta

- Esta revisão 2 em si — nenhuma chamada foi feita por mim.
- Se o mapeamento de coluna para periodicidade semestral (`S`) está
  correto — é só uma suposição por analogia ao padrão de `Q`.
- Se o envelope de paginação da API é de fato `{ "items": [...] }` (padrão
  ORDS) — consistente com as execuções reais terem funcionado, mas não
  inspecionado literalmente.
- Se o comportamento se mantém em outros municípios/exercícios, onde a
  redação de `conta`/`coluna` pode variar.

## Como rodar

```
node exemplos/consultar-indicadores-fiscais.js 2313302
```

Também disponível via `npm run consultar:siconfi -- 2313302`.

## O que copiar para mim

- **Se os três indicadores vierem `"ok"`:** o JSON completo. Confira se
  `percentualDclSobreRcl.valor` fica perto de -11,50%, se
  `percentualDclSobreRclAjustada.valor` continua -12,30%, e se
  `colunaDcl`/`colunaRcl`/`coluna` mostram "Até o 2º Quadrimestre" (ou o
  período que a API retornar como mais recente no momento da execução).
- **Se algum vier `"indisponivel"`:** o `motivo` e o `linhasCandidatas` —
  principalmente se o `motivo` mencionar periodicidade `S` sem
  mapeamento, ou se as colunas reais tiverem um texto diferente do
  esperado (por exemplo, sem o "Até o", ou com abreviação diferente).
- **Se der erro de rede/HTTP:** o texto completo do erro, que inclui a URL
  chamada.

## Histórico de revisões

- **Revisão 1** — a versão original presumia uma linha "% da DCL sobre a
  RCL (III/RCL)" sem ajuste, que não existe no anexo. Corrigido para
  calcular `percentualDclSobreRcl` a partir das linhas brutas de DCL e RCL,
  e extrair `percentualDclSobreRclAjustada` separadamente da linha oficial
  ajustada, sem misturar os dois. `despesaPessoal.js` e `rgf.js` não foram
  alterados.
- **Revisão 2** — mesmo após a revisão 1, o cálculo continuava
  indisponível porque cada `conta` aparece uma vez por coluna de período
  (saldo anterior, 1º/2º/3º quadrimestre), e o filtro não considerava a
  coluna. Corrigido para exigir também que a coluna bata com o período
  efetivamente consultado (`periodoEncontrado`), com um mapeamento
  periodicidade→coluna explícito e uma saída clara de "indisponível"
  quando esse mapeamento não existe (hoje, qualquer período semestral).
  `despesaPessoal.js`, `rgf.js` e `index.js` não foram alterados.
