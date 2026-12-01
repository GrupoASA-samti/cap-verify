# Etapa 4 — Conector CAPAG (Tesouro Transparente / CKAN)

## Status: revisão 4 **validada por execução em 06/11/2026**

Execução real para Tauá (2313302): `status: "ok"`, `classificacaoCapag: "B"`,
`referenciaArquivo: "01/09/2026"`, `exercicioOuAnoBase: 2025`; os quatro
rótulos de A–D conferem (`confere: true`); linha 1066 da matriz, Tauá/CE; o
bloco Y–AB aparece só no diagnóstico, com o mesmo valor "B". A matriz começa
na coluna A (A–D = índices 0–3; Y–AB = 24–27), o que também ficou confirmado.
O texto abaixo é o da época em que a revisão foi escrita, antes dessa execução.

O que a execução real anterior (feita por você) mostrou:

- A planilha foi baixada e lida; a aba "Prévia da CAPAG" tem **dois blocos**
  com a mesma estrutura — colunas **A–D** e colunas **Y–AB** — cada um com
  Código Município Completo, Nome_Município, UF e CAPAG.
- Para Tauá (2313302, nome Tauá, UF CE), os dois blocos mostram CAPAG "B".
- O conector ficou `indisponivel` porque tratava os dois blocos como
  candidatos equivalentes.
- A descrição do recurso confirmou: referência do arquivo 01/09/2026,
  ano-base 2025 e classificação de Tauá "B" (segundo seu relato).

A **revisão 4** (este documento) usa **o bloco documentado pelos metadados
oficiais (A–D)**, confere os cabeçalhos reais desse bloco antes de usá-lo e
mantém o bloco Y–AB só no diagnóstico. Eu não executei nada: nem o Node, nem
o exemplo, nem `npm`.

## O que foi alterado nesta revisão

- **`src/connectors/capag/planilha.js`** — reescrito.
- `docs/etapa-04-capag.md` (este documento) e `README.md`.

**Não alterados:** `index.js` e `ckan.js` do conector CAPAG (a descrição do
recurso, a referência do arquivo e o ano-base já funcionam como confirmado),
`package.json` e dependências, o exemplo, e os conectores IBGE e Siconfi.

## Bloco documentado (A–D) e blocos adicionais

Os metadados oficiais da aba "Prévia da Capag" definem o bloco: coluna A =
**Código Município Completo** (código IBGE), B = **Nome_Município**, C =
**UF**, D = **CAPAG** (nota atribuída à capacidade de pagamento).

1. **Conferência antes de usar.** O conector compara, uma a uma, as quatro
   células reais do cabeçalho em A–D com esses rótulos. A comparação ignora
   maiúsculas, acentos e pontuação (`Nome_Município` = `NOME MUNICIPIO`), mas
   exige o mesmo texto. O resultado fica em
   `diagnostico.confirmacaoDoBlocoDocumentado`:

   ```json
   [
     { "papel": "codigo", "letra": "A", "rotuloEncontrado": "Código Município Completo", "rotuloNosMetadados": "Código Município Completo", "confere": true },
     { "papel": "nome",   "letra": "B", "rotuloEncontrado": "Nome_Município", "rotuloNosMetadados": "Nome_Município", "confere": true },
     { "papel": "uf",     "letra": "C", "rotuloEncontrado": "UF", "rotuloNosMetadados": "UF", "confere": true },
     { "papel": "capag",  "letra": "D", "rotuloEncontrado": "CAPAG", "rotuloNosMetadados": "CAPAG", "confere": true }
   ]
   ```
   (exemplo ilustrativo, não é a saída real)

2. **Se algum rótulo não bater**, o resultado é `indisponivel`, com o que foi
   encontrado e o que era esperado em cada coluna — e **nenhum outro bloco é
   escolhido automaticamente**, mesmo que exista um bloco com a estrutura
   correta em outro lugar. Esses outros blocos aparecem em
   `diagnostico.blocosComAEstruturaDocumentada`.

3. **Blocos adicionais (como Y–AB)** com a mesma estrutura **não causam
   ambiguidade**. Em `diagnostico.blocosAdicionais` aparece cada um, com as
   colunas e rótulos, a(s) linha(s) do município nesse bloco, nome e UF da
   linha, o valor CAPAG e `igualAoBlocoDocumentado` (verdadeiro, falso, ou
   `null` se o município não foi encontrado de forma única nele). São apenas
   listados; nunca usados. As colunas "CAPAG" fora do bloco documentado
   também aparecem em `diagnostico.colunasCapagForaDoBlocoDosMetadados`.

A posição documentada (A–D) é tratada como "as quatro primeiras colunas da
tabela", pelo índice na matriz que a biblioteca devolve; as letras do
diagnóstico (A, B, … Y, AB) supõem que a matriz comece na coluna A. Isso
concorda com o que você relatou (A–D e Y–AB), mas não foi verificado de forma
independente.

## Como a linha de Tauá é confirmada

Dentro do bloco documentado, a linha é a **única** cuja coluna A tem o código
procurado, tratado como **texto de 7 dígitos** mesmo se a célula for
numérica. Zero ou mais de uma linha → `indisponivel`. Depois:

1. **Nome**: a célula do nome deve estar preenchida.
2. **UF**: sigla válida **e coerente com os dois primeiros dígitos do código**
   (código de UF do IBGE; 23 = CE).
3. **Nome e UF esperados**: se `nomeEsperado`/`ufEsperada` forem informados,
   devem bater com a linha. O exemplo usa Tauá/CE como padrão **só** para o
   código 2313302; para outros códigos, passe-os como argumentos
   (`node exemplos/consultar-capag.js 2304400 Fortaleza CE`) ou deixe sem.

Qualquer falha vira `indisponivel`, com `motivo`,
`diagnostico.municipioNaPlanilha` e `diagnostico.confirmacaoDoMunicipio`.

## Referência do arquivo x ano-base x classificação

Três campos independentes, sem alteração nesta revisão:

| Campo | Origem | Esperado para este arquivo |
|---|---|---|
| `classificacaoCapag` | coluna CAPAG (D) do bloco documentado, na linha validada | "B" para Tauá |
| `referenciaArquivo` (+ `referenciaArquivoIso`, `referenciaArquivoOrigem`) | data `dd/mm/aaaa` única lida do nome do recurso no CKAN (ou, na falta dela, da descrição) | "01/09/2026" |
| `exercicioOuAnoBase` (+ `exercicioOuAnoBaseObservacao`) | descrição do recurso no CKAN (`description`) | 2025 |

O ano-base nunca vem do nome do arquivo nem de rótulos de coluna.
`nomeDoRecurso`, `dataArquivo` (data de atualização exposta pelo CKAN),
`descricaoDoRecurso`, `formatoRecurso`, `fonte`, `dataColeta` e `urlRecurso`
continuam no resultado.

## Campos do `diagnostico`

`abasNoArquivo`, `abaUsada`, `linhasNaAba`, `linhaCabecalhoProvavel`,
`cabecalhoEmDuasLinhas`, `cabecalhoReconhecido` (rótulos "A: …", "B: …"),
`confirmacaoDoBlocoDocumentado`, `blocoDosMetadados`,
`rotulosReconhecidos`, `municipioEncontrado`, `linhaDoMunicipio`,
`municipioNaPlanilha`, `confirmacaoDoMunicipio`, `totalDeLinhasDeDados` e,
conforme o caso, `blocosAdicionais`, `observacaoBlocosAdicionais`,
`colunasCapagForaDoBlocoDosMetadados`, `observacaoColunasForaDoBloco`,
`blocosComAEstruturaDocumentada`, `primeirasLinhas`,
`amostraDeCodigosDoBloco`, `linhasDoMunicipio` e `aviso`.

`linhaCabecalhoProvavel` e `linhaDoMunicipio` são posições na matriz
devolvida pela biblioteca (a partir de 1); só coincidem com o número da linha
no Excel se a matriz começar na linha 1, o que não verifiquei.

## Biblioteca e recurso (sem mudanças)

`read-excel-file` `^9.0.0`, interface de Node, que lê todas as abas e aceita
`Buffer`; não lê `.xls` legado. `npm audit` com 0 vulnerabilidades e a leitura
do arquivo foram confirmados por você. Dataset "Capacidade de Pagamento de
Municípios" (id `9ff93162-409e-48b5-91d9-cf645a47fdfc`); o recurso é o de
atualização mais recente segundo o CKAN, nunca escolhido pelo ano no nome.
Aba usada: "Prévia da CAPAG" (interpretação minha do pedido; me avise se
quiser a aba "Capag Ano Base").

## Alteração na etapa 3 da aplicação web (contexto compartilhado)

Autorizada pelo usuário em 07/11/2026, só para permitir reaproveitar o arquivo
nacional entre vários municípios. Novos: `lerPlanilhaCapag(url)` (planilha.js) e
`carregarContextoCapag()` (index.js); `extrairClassificacaoCapag(..., { planilha })`
e `buscarClassificacaoCapag(codigo, { contexto })` aceitam o arquivo já lido.
**Sem contexto, nada mudou.** A saída de Tauá, sem e com contexto, ficou idêntica à
anterior (exceto `dataColeta`, que com contexto é a coleta do arquivo). Detalhes em
`docs/app-web-etapa-03.md`.

## Alteração de 01/12/2026: downloads só da origem oficial

Pedida pelo usuário. A URL da planilha vem dos metadados do CKAN; agora toda requisição do conector (API e planilha) passa por
`src/connectors/capag/origem-oficial.js`: só `https`, host exato `www.tesourotransparente.gov.br`, porta padrão, sem credenciais,
caminho só da API `package_show` ou dos recursos deste dataset, e redirecionamentos conferidos um a um (`redirect: 'manual'`, no
máximo 3 saltos; destino fora da regra é recusado sem requisição). URL recusada = `indisponivel` com o motivo. Com resposta direta
(HTTP 200), o comportamento é o mesmo de antes; a leitura da planilha não mudou. **Não foi executado contra o Tesouro real nesta
alteração** (só testes simulados). Detalhes em `docs/kit-lgpd-produto.md` (Fase 7).

## O que não foi confirmado por execução

- Tudo desta revisão: nada foi executado por mim.
- Se os quatro rótulos reais em A–D são **exatamente** os dos metadados após a
  normalização (você os listou com esses nomes, mas não vi o arquivo). Se
  algum divergir, o resultado diz qual — não escolhe outro bloco.
- Se a matriz devolvida pela biblioteca começa na coluna A.
- O conteúdo do bloco Y–AB (o que ele representa na planilha).

## Como rodar

No PowerShell, dentro de `C:\Users\samuel.ittner\Desktop\Projeto` (nada novo
a instalar):

```
node exemplos/consultar-capag.js
```

## O que copiar para mim

- **`status: "ok"`**: o JSON completo — confira `classificacaoCapag`,
  `referenciaArquivo`, `exercicioOuAnoBase`,
  `diagnostico.confirmacaoDoBlocoDocumentado` (todos `confere: true`),
  `diagnostico.municipioNaPlanilha`, `diagnostico.confirmacaoDoMunicipio` e
  `diagnostico.blocosAdicionais`.
- **`"indisponivel"`**: o JSON completo — principalmente `motivo`,
  `diagnostico.confirmacaoDoBlocoDocumentado` e
  `diagnostico.cabecalhoReconhecido`.

## Histórico de revisões

A numeração das pastas de backup não coincide com a das revisões do código.

- **Revisão 1** — (biblioteca `xlsx`) cabeçalho procurado pelo conteúdo,
  código IBGE normalizado para 7 dígitos. Não localizou com segurança as
  colunas nem a linha de Tauá. Superada.
- **Revisão 2** — troca de `xlsx` por `read-excel-file`; novo algoritmo de
  aba/cabeçalho/colunas com diagnóstico. Resultado real: `npm audit` com 0
  vulnerabilidades, arquivo lido, Tauá encontrado, duas colunas "CAPAG" (ambas
  "B") geravam `indisponivel`. Backup: `etapa-04-capag-revisao-01`.
- **Revisão 3** — bloco (código, nome, UF, CAPAG consecutivos) para resolver
  a duplicidade de colunas; confirmação da linha por código/nome/UF; ano-base
  lido da descrição do recurso; referência do arquivo separada. Resultado
  real: a planilha tem **dois** blocos completos (A–D e Y–AB); como ambos
  eram candidatos equivalentes, o resultado era `indisponivel`. Backup:
  `etapa-04-capag-revisao-02`.
- **Revisão 4** — usa o bloco documentado pelos metadados (A–D), confere os
  rótulos reais antes de usá-lo, mantém blocos adicionais (Y–AB) só no
  diagnóstico, e retorna `indisponivel` — sem trocar de bloco — se A–D não
  corresponder aos metadados. Backup: `etapa-04-capag-revisao-03`.
