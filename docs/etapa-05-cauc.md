# Etapa 5 — Conector CAUC (Tesouro Transparente / CKAN)

## Status: implementado e **executado por mim em 06/11/2026** (Tauá-CE)

A execução real devolveu `status: "ok"` para Tauá (2313302): linha única
confirmada por código, nome e UF; 28 itens do extrato lidos, 27 com data de
validade e 1 "Desabilitado". Nada foi validado fora de Tauá, e a leitura de
semestres/anos de outras datas não foi exercitada (ver "O que não foi
confirmado").

## O que é o CAUC

CAUC = Serviço Auxiliar de Informações para Transferências Voluntárias, do
Tesouro Nacional. Cada item do extrato é um **requisito fiscal** exigido para
celebrar instrumentos de transferência de recursos do Governo Federal. Os
dados abertos são atualizados todo dia útil e se referem ao **CNPJ principal**
do município. Eles **não substituem** a consulta ao extrato diário do CAUC
(aviso da própria descrição do dataset).

## Fonte e como foi confirmada

- Dataset CKAN **"CAUC"**, id `72b5f371-0c35-4613-8076-c99c821a6410`
  (`https://www.tesourotransparente.gov.br/ckan/dataset/72b5f371-0c35-4613-8076-c99c821a6410`).
- Quatro recursos (confirmados por `package_search` e `package_show`):
  "Metadados CAUC Estados e DF" (PDF), "Metadados CAUC Municípios" (PDF),
  "Relatório da situação dos estados e do DF no CAUC" (CSV) e
  **"Relatório da situação dos municípios no CAUC" (CSV)** — o usado aqui.
- O recurso é escolhido por ser o **único CSV cujo nome cita "municípios"**
  (e não "estados"/"DF"); se houver zero ou mais de um, o conector devolve
  `indisponivel` com a lista de recursos. Nunca por ano ou data no nome.
- Metadados oficiais lidos integralmente (PDF de 3 páginas): periodicidade
  diária, divulgação em dias úteis, fonte "CAUC", colunas A–AI e o
  significado dos valores.

## Estrutura do CSV (conferida no arquivo real)

- Separador `;`, campos entre aspas, **codificação Windows-1252** (não UTF-8).
  O conector tenta UTF-8 estrito e cai para Windows-1252, registrando a usada
  em `diagnostico.codificacao`.
- Linhas 1–3: `Data da Pesquisa`, `Tipo de Ente`, `Abrangência`. Linha 4:
  cabeçalho. Depois, 5.569 linhas de municípios e, no fim, uma **legenda**
  "Código do Itens / Exigência" (40 linhas, ignoradas como dado).
- O cabeçalho é localizado pelo conteúdo (UF / Nome do Ente Federado / Código
  IBGE), sem posição fixa.
- Colunas: UF, Nome do Ente Federado, Código IBGE, Código SIAFI, Região,
  População, Fonte e 28 itens (1.1 a 5.7).

## O que significa cada valor (metadados oficiais)

| Valor no CSV | Significado oficial | `situacao` no resultado |
|---|---|---|
| uma data (`dd/mm/aa`) | O cumprimento é apresentado pela **data de validade** da informação | `data-de-validade` |
| `!` | Não foi possível ao CAUC obter a informação de comprovação de cumprimento | `sem-comprovacao` |
| `Desabilitado` | Informação do item indisponível na data da consulta (vale para todos os entes) | `desabilitado` |

Qualquer outro valor vira `valor-nao-reconhecido`; célula vazia vira `vazio`.

**O conector não decide se o município está "regular" ou "irregular".** Ele
devolve, por item, o valor original, a classificação do tipo de valor e, para
datas, `dataDeValidade` (ISO) e `validadeJaPassada` (comparação factual com a
`dataDaPesquisa`; não é interpretação jurídica). Ano de 2 dígitos é lido como
2000 + aa (`30/01/27` → 2027-01-30); isso é uma suposição minha, coerente com
todas as datas vistas.

## O que o resultado traz

`status`, `codigoIbge`, `nome`, `uf`, `codigoSiafi`, `regiao`,
`populacaoCauc` (+ observação), `fontePopulacaoCauc`, `dataDaPesquisa`,
`tipoDeEnte`, `abrangencia`, `significadoDosValores`, `resumo` (contagens por
`situacao`), `itens[]` (item, grupo I–V, descrição oficial, valor original,
situação, data de validade), e rastreabilidade: `nomeDoRecurso`,
`dataArquivo` (atualização exposta pelo CKAN), `formatoRecurso`, `urlRecurso`,
`urlMetadados`, `fonte`, `dataColeta` e `diagnostico`.

`diagnostico`: `codificacao`, `linhaDoCabecalho`, `totalDeLinhasDeDados`,
`linhasDepoisDoCabecalhoForaDaTabela`, `colunasNaoReconhecidas`,
`itensDoMetadadoAusentesNoCsv`, `itensDaLegendaSemColunaNoCsv`,
`municipioNaPlanilha` e `confirmacaoDoMunicipio`.

## Confirmação da linha do município

Linha **única** com o código de 7 dígitos; nome preenchido; UF coerente com os
dois primeiros dígitos do código; e, se informados, nome/UF esperados. Qualquer
falha vira `indisponivel` com `motivo` e diagnóstico. O exemplo usa Tauá/CE como
padrão só para 2313302. Testado com código inexistente (9999999), nome
esperado errado e código inválido: os três devolvem `indisponivel` com motivo.

## Isolamento (regras do projeto)

- Tudo em `src/connectors/cauc/` (`ckan.js`, `csv.js`, `itens.js`,
  `index.js`) e `exemplos/consultar-cauc.js`. Nenhum outro conector foi
  alterado nem é importado.
- **CAUC é só complementar**: não preenche lacunas do Transferegov, não se mistura
  com CAPAG nem com Siconfi. A população do CSV do CAUC (Tauá: 55.755) é
  devolvida só como `populacaoCauc`, **diferente da estimativa do IBGE (65.035)**;
  não substitui nem corrige a do IBGE.
- Sem dependências novas (`fetch` nativo, Node 18+).

## Alteração na etapa 3 da aplicação web (contexto compartilhado)

Autorizada pelo usuário em 07/11/2026. Novo: `carregarContextoCauc()` (descobre o
recurso, baixa e lê o CSV nacional; nunca lança) e `buscarSituacaoCauc(codigo,
{ contexto })`. **Sem contexto, nada mudou**; a saída de Tauá, sem e com contexto,
ficou idêntica à anterior (exceto `dataColeta`). Com 7 testes offline em
`tests/unitarios/cauc-contexto.test.js` (CSV sintético). Detalhes em
`docs/app-web-etapa-03.md`. Em 07/11/2026 apareceu o **primeiro caso real de `!`**:
Boa Esperança do Norte tem 6 itens sem comprovação; validade vencida ainda não.

## Alteração de 01/12/2026: downloads só da origem oficial

Pedida pelo usuário. A URL do CSV vem dos metadados do CKAN; agora toda requisição do conector (API e CSV) passa por
`src/connectors/cauc/origem-oficial.js`: só `https`, host exato `www.tesourotransparente.gov.br`, porta padrão, sem credenciais,
caminho só da API `package_show` ou dos recursos deste dataset, e redirecionamentos conferidos um a um (`redirect: 'manual'`, no
máximo 3 saltos; destino fora da regra é recusado sem requisição). URL recusada = `indisponivel` com o motivo. Com resposta direta
(HTTP 200, como o download real observado em 06/11/2026), o comportamento é o mesmo de antes. **Não foi executado contra o Tesouro
real nesta alteração** (só testes simulados). Detalhes em `docs/kit-lgpd-produto.md` (Fase 7).

## O que não foi confirmado

- Só Tauá foi executado. Outros municípios, em especial com `!` ou com datas
  vencidas, não foram vistos: o tratamento segue os metadados, mas não foi
  exercitado com dados reais.
- Os itens **4.3** ("Regularidade quanto à Concessão de Incentivos Fiscais") e
  **5.8** (destinação mínima de recursos para a constituição do Fundeb) constam
  na legenda do CSV, mas **não têm coluna** no arquivo nem constam nos
  metadados; por isso não são retornados (aparecem em
  `diagnostico.itensDaLegendaSemColunaNoCsv`).
- A descrição oficial de cada item foi copiada dos metadados (PDF) sem acentos,
  para seguir o padrão do projeto; a legenda do CSV tem o texto acentuado.
- A coluna "Fonte" (da população) veio vazia para Tauá (`fontePopulacaoCauc:
  null`).
- Não há tratamento de CNPJs secundários: o arquivo cobre só o CNPJ principal.

## Como rodar

```
node exemplos/consultar-cauc.js
node exemplos/consultar-cauc.js 2304400 Fortaleza CE
```

Também: `npm.cmd run consultar:cauc -- 2313302`.

## Resultado real de Tauá (06/11/2026, arquivo atualizado em 06/11/2026 11:10)

Data da pesquisa 06/11/2026; SIAFI 1567; região NE. Item 1.3 (FGTS):
`Desabilitado`. Demais 27 itens com data de validade, de 06/11/2026
(vários itens, como 1.2, 1.4, 1.5, 2.1.x, 3.5, 3.6, 3.7 e 5.2) a 30/04/2027
(3.3 e 4.1). Nenhum `!`.
