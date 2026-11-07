# Regras e decisões do projeto (trazidas da memória do claude.ai)

Origem: projeto **"Confirmação de Recurso"** no claude.ai ("Quero criar uma API de
confirmação de recurso de Prefeituras do Brasil"), memória **"Consulta
Prefeituras"**, última atualização em 22/10/2026. Chat de origem: "Análise de
viabilidade para consulta de dados de prefeituras". As instruções e o contexto
do projeto no claude.ai estão vazios; tudo abaixo vem da memória.

Resumo: app para consultar dados de prefeituras brasileiras (irregularidades,
população, CAPAG, DCL/RCL, despesa com pessoal, distância à capital) e
exportar para Excel.

## Objetivo e acesso

- Aplicação para consultar informações de prefeituras brasileiras e exportar os
  resultados para Excel.
- Acesso concedido à pasta `C:\Users\samuel.ittner\Desktop\Projeto` para
  criar, alterar e mover arquivos diretamente.

## Fontes de interesse

- Transferegov (irregularidades no TCU)
- IBGE Cidades (panorama)
- Tesouro Nacional (CAPAG)
- Rota até a capital do estado (Google Maps, a avaliar)

## Campos desejados

- Município e UF
- Irregularidades/inadimplências (quantidade, situação, datas)
- População estimada (com ano)
- Percentual de transferências correntes (com definição exata do indicador)
- *(Acrescentado em 07/11/2026, a pedido do usuário)* Dois indicadores financeiros do
  IBGE, **distintos até confirmação**: (A) "Transferências correntes (Percentual em
  relação às receitas correntes brutas realizadas)", que aparece hoje no IBGE
  Cidades, e (B) "Percentual das receitas oriundas de fontes externas", de
  referências anteriores. Não tratar como equivalentes sem confirmar definição,
  período e fonte de cada um. Ver `docs/pendencias-indicadores-ibge.md`.
- Nota CAPAG
- Percentual de DCL/RCL
- Percentual de despesa com pessoal
- Distância rodoviária em km e duração até a capital estadual

## Regras gerais

- **Não confundir CAPAG com inadimplência/irregularidade.**
- **Não inventar campos nem calcular indicador sem confirmar definição e fonte.**
  O que não tiver fonte oficial automatizável fica como **pendente**, com
  alternativa manual.
- Campos sem valor seguro devem vir como `indisponivel`, com motivo. Nunca
  estimados.
- Nunca escolher silenciosamente entre candidatos ambíguos (linha, coluna ou
  bloco). Se houver ambiguidade, retornar `indisponivel` com motivo e
  diagnóstico.
- Não afirmar que uma correção foi executada ou validada sem execução real. O
  usuário roda os comandos (`npm.cmd install`, `npm.cmd audit`, exemplos).
- Não suprimir alertas do npm, não usar `npm audit fix --force` e não usar
  `xlsx` de CDN.
- Cada etapa mexe só no que foi pedido. Os conectores existentes não são
  alterados, a menos que o pedido diga.
- Cada conector fica isolado em `src/connectors/<fonte>/`.
- Cada dado retornado carrega fonte, data de coleta e URL de origem.
- Código IBGE de município é a chave e deve ser tratado como texto de 7
  dígitos.

## Decisões de escopo

- Aplicação em **JavaScript** (Node.js).
- **Transferegov** é a fonte principal de irregularidades e datas.
- **CAUC (Tesouro)** é só complementar, em campos separados. Nunca preenche
  lacunas do Transferegov.
- **IBGE Cidades** fornece população e o percentual de transferências
  correntes, exatamente como publicado.
- **Tesouro Transparente/Siconfi** fornece CAPAG e indicadores fiscais.
- Rotas: avaliar OpenRouteService e OSRM em vez de Google Maps.
- A primeira etapa foi só análise de viabilidade (relatório curto, tabela
  campo-fonte, proposta de arquitetura), sem implementar nada.

## Padrão de backup

- Ao concluir cada etapa, criar `backups/etapa-NN-nome/`.
- Sem segredos, sem dependências instaladas (`node_modules`) e sem temporários.
- Nunca sobrescrever backups anteriores.
- Se usar Git, só commit local, sem enviar a remoto.

## Etapas e decisões de cada uma

**Etapa 2, IBGE**
- Só localidades e população estimada mais recente, com fonte, data de coleta e
  URL de origem.
- Percentual de transferências correntes fica pendente, com status "aguardando
  confirmação da fonte e definição". Sem inspecionar nem presumir fórmula.
- Execução confirmada: 2313302 retornou Tauá-CE, população estimada 65.035 em
  2026. Manter a consulta SIDRA com `variaveis/allxp`.

**Etapa 3, Siconfi**
- Isolado em `src/connectors/siconfi/`. Não implementar CAPAG, CAUC,
  Transferegov, rotas nem Excel nessa etapa.
- Execução real (Tauá, 2026, 2º quadrimestre): despesa com pessoal 38,02% sobre
  a RCL ajustada; DCL -55.932.863,00; RCL 486.548.617,17; linha oficial "% da
  DCL sobre a RCL AJUSTADA (III/VI)" = -12,30%.
- Dois campos separados:
  - `percentualDclSobreRcl`: calculado como DCL ÷ RCL × 100, com as linhas
    oficiais DCL (III) e RCL (IV) do mesmo exercício/período (esperado cerca de
    -11,50% no caso acima).
  - `percentualDclSobreRclAjustada`: extraído da linha oficial, sem cálculo
    (-12,30%).
- Nunca misturar os dois e nunca converter valor negativo em positivo.
- Se faltar DCL ou RCL do mesmo período, só `percentualDclSobreRcl` fica
  indisponível, explicando o componente faltante.
- A API retorna três colunas por linha ("SALDO DO EXERCÍCIO ANTERIOR", "Até o
  1º Quadrimestre", "Até o 2º Quadrimestre"). `dividaConsolidada.js` deve
  selecionar a coluna do período consultado (Q1/Q2/Q3 → "Até o Nº
  Quadrimestre"; semestral conforme os rótulos reais da API) e usar a mesma
  coluna e exercício para DCL e RCL.
- A correção não deve alterar despesa com pessoal nem outros conectores.

**Etapa 4, CAPAG**
- Isolado em `src/connectors/capag/`, a partir do conjunto de dados abertos do
  Tesouro Transparente/CKAN.
- Confirmar antes o identificador do conjunto, os recursos e a data de
  atualização. Usar o recurso mais recente **sem escolher pelo nome do ano**.
- Retornar classificação, exercício/ano-base, referência/data do arquivo,
  fonte, data de coleta e URL.
- Se for XLSX, usar biblioteca adequada e registrar no `package.json`.
  `read-excel-file` (interface de Node, aba "Prévia da CAPAG") substituiu o
  `xlsx`, que tinha duas vulnerabilidades altas sem correção no npm.
- Não codificar nomes de coluna sem conferir os metadados. Manter CAPAG
  separada de CAUC/Transferegov/Siconfi.
- Localizar o cabeçalho pelo conteúdo textual, sem presumir primeira linha nem
  colunas fixas.
- Se houver zero ou mais de uma correspondência, retornar `indisponivel`, com
  linha de cabeçalho provável e rótulos reconhecidos no diagnóstico.
- Arquivo oficial: "Capag Municípios 2026 - 01/09/2026".
- Resultado real: `npm audit` com 0 vulnerabilidades, Tauá (2313302)
  encontrado, mas duas colunas "CAPAG", ambas "B", faziam o parser marcar
  `indisponivel`.
- Correção pedida: usar o bloco de tabela dos metadados oficiais da aba
  "Prévia da Capag" (A Código Município Completo, B Nome_Município, C UF,
  D CAPAG). Confirmar a linha de Tauá por código IBGE, nome e UF. Não escolher
  a coluna por ser a primeira e não tratar colunas duplicadas fora do bloco
  como ambiguidade equivalente.
- Ano-base (2025, para todos os municípios) vem da descrição do recurso CKAN
  "Capag Municípios 2026 - 01/09/2026", não do nome do arquivo.
- Retornar separados: referência do arquivo (01/09/2026), ano-base (2025) e
  classificação (B para Tauá, se a linha validada confirmar).
- Criar `exemplos/consultar-capag.js` sem executá-lo.

## Ainda não implementado

CAUC, Transferegov, rotas, banco de dados, agendador e exportação para Excel.

## Observação

O chat registra que a memória do projeto **não foi atualizada** depois da
revisão 4 do CAPAG (o sistema bloqueou novas gravações na conversa). A revisão
4 (bloco A–D com conferência de rótulos, Y–AB só no diagnóstico) está só nos
arquivos locais, em `docs/etapa-04-capag.md`.
