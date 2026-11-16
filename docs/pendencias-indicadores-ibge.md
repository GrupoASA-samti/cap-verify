# Pendências: dois indicadores financeiros do IBGE (indicadores distintos)

## Status

- **Item A: IMPLEMENTADO em 14/11/2026** (calculado a partir dos componentes oficiais do IBGE para 2025,
  por autorização expressa do usuário). Detalhes, fórmula, evidências e validação em
  [`docs/indicador-a-transferencias-correntes.md`](indicador-a-transferencias-correntes.md). Tauá 2025: 86,2 %.
- **Item B: continua PENDENTE e independente.** Investigação de 14/11/2026: o rótulo "Percentual das receitas
  oriundas de fontes externas" **não existe como indicador** nas 94 pesquisas da API do IBGE; a página atual do
  IBGE Cidades chama o valor do A de "percentual de receitas externas" só no texto descritivo. A origem do rótulo
  antigo **não foi localizada em fonte primária**. Nada o preenche e ele não tem campo nem coluna.
  **Atualização de 16/11/2026** (investigação documentada em "Investigação de 16/11/2026 (indicador B)", abaixo):
  o rótulo aparece associado a **2015** e à citação do **BSPN 2015** só em **reprodução secundária**; a planilha
  oficial do Tesouro inspecionada traz **só dados agregados por esfera** (sem o B, sem fórmula, sem memória de
  cálculo, sem Tauá); as planilhas individualizadas do BSPN 2015 **não foram localizadas**. **B continua pendente
  e independente, sem substituir pelo A.**

*(Histórico: os dois itens foram registrados em 07/11/2026, a pedido do usuário, sem nenhuma fonte inspecionada;
os rótulos abaixo são os que o usuário informou. O texto abaixo é o registro original e vale, para o item B, até
nova ordem.)*

## Regra principal

Os dois são tratados como **indicadores distintos** até que a fonte oficial prove o
contrário. Isso quer dizer:

- **não** considerar um equivalente ao outro (nem "o mesmo, com outro nome");
- **não** calcular um a partir do outro, nem de dados do Siconfi, CAPAG ou CAUC;
- **não** preencher um com o valor do outro, nem reaproveitar a coluna de um para o outro;
- cada um terá **campo, coluna, status, fonte, referência e data de coleta próprios**;
- sem valor seguro: `indisponivel` ou `pendente` com motivo. **Nunca zero, nunca estimado.**

## Os dois itens

| | **Item A** | **Item B** |
|---|---|---|
| Rótulo (como o usuário informou) | "Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)" | "Percentual das receitas oriundas de fontes externas" |
| Onde aparece (segundo o usuário) | IBGE Cidades, **atualmente** | "Referências anteriores" (a localizar) |
| Já havia registro no projeto? | **Sim**, como uma pendência única de "percentual de transferências correntes": o campo reservado `percentualTransferenciasCorrentes` no conector IBGE (status "aguardando confirmação da fonte e definição"), a chave `ibge.transferenciasCorrentes` na aplicação e a coluna "IBGE — % transferências correntes (pendente de definição)" do Excel. Esse campo reservado corresponde só ao **item A**. | **Não.** Até 07/11/2026 não havia campo, coluna nem menção a este indicador. Agora ele passa a ter registro próprio. |
| Estado | **pendente**: aguardando confirmação da definição, do período e da fonte | **pendente**: aguardando confirmação da definição, do período e da fonte |

## O que confirmar antes de implementar (para cada item, separadamente)

1. **Rótulo exato**, como publicado (texto literal), e **onde** (endereço da página, tabela ou API).
2. **Definição oficial**: o que é o numerador e o denominador (por exemplo, o que entra em
   "receitas correntes brutas realizadas" e o que a fonte chama de "fontes externas").
3. **Período de referência**: ano do dado, periodicidade, defasagem em relação a hoje e
   data de publicação ou atualização.
4. **Fonte primária**: o IBGE produz o dado ou apenas o repassa de outro órgão (por exemplo
   Tesouro Nacional)? Se repassa, de qual?
5. **Acesso automatizável**: API ou arquivo, limites de uso; ou se só dá para conferir à mão.
6. **Unidade, formato e cobertura**: percentual, casas decimais, municípios sem dado.
7. **Relação entre A e B**: só registrar se um documento oficial disser (por exemplo, um
   indicador ter sido renomeado ou descontinuado). **Sem inferência.**
8. **O item B ainda é publicado?** "Referências anteriores" pode indicar indicador
   descontinuado; nesse caso ele pode virar um dado histórico, com período próprio.

## Investigação de 16/11/2026 (indicador B): resultado

Só leitura de fontes públicas; **nenhum código, campo, coluna, dado ou conector foi alterado**, e não houve
chamada ao Google. O estado do indicador A **não** mudou.

### 1. O rótulo histórico: reprodução secundária (não é evidência primária)

- O rótulo "Percentual das receitas oriundas de fontes externas" aparece **associado ao ano de 2015** e à
  citação "Secretaria do Tesouro Nacional (STN) – Balanço do Setor Público Nacional (BSPN) 2015". Isso foi visto
  numa **reprodução secundária** (Wikipedia, verbete de Turvo-SC, seção Economia: "… [2015]", fonte citada na
  lista de referências; o valor da linha não tem marcador de nota, então a ligação com a nota do BSPN 2015 é
  **inferida pelo rótulo**). Outros espelhos de dados do IBGE Cidades seguem o mesmo padrão (observação indireta
  de resultados de busca, **não conferida por mim**; a página do IBGE Cidades deu HTTP 403 para a ferramenta).
- **Isso não é evidência primária.** Nenhum arquivo ou página do Tesouro/Siconfi lido traz esse texto.

### 2. Evidência primária do Tesouro lida (sem o rótulo)

- Notícia da **republicação** do BSPN 2015 (03/01/2017):
  <https://www.gov.br/tesouronacional/pt-br/noticias/tesouro-nacional-republica-balanco-do-setor-publico-nacional>
  A nova versão inclui 5.013 municípios e **sete indicadores contábeis**, entre eles o nível de dependência de
  transferências federais e estaduais. Diz que planilhas e memória de cálculo **individualizadas por ente**
  estão nas páginas do Tesouro Nacional e do Siconfi. **Não** contém o texto "fontes externas" e não separa
  municípios nos indicadores.
- Notícia da publicação do BSPN (30/06/2016):
  <https://www.gov.br/tesouronacional/pt-br/noticias/tesouro-nacional-publica-balanco-do-setor-publico-nacional-bspn>
  Sem planilhas nem memória de cálculo.
- Catálogo "Planilhas BSPN" (Tesouro Transparente, CKAN, dataset `planilhas-bspn`): só **2017**, **série
  2013-2017** e PCASP 2017. **Não há** a republicação de 2015 nem "Indicadores Municipais" no catálogo.
- A página do tema BSPN no Tesouro Transparente estava em **manutenção (HTTP 503)** nas tentativas de 16/11/2026,
  e o endereço antigo `tesouro.fazenda.gov.br` não resolve mais.

### 3. Planilha oficial inspecionada: dados agregados por esfera

- **Arquivo:** "Planilhas BSPN 2017 - Série 2013-2017" (formato XLSX; 2.339.490 bytes). Recurso CKAN
  `b04f98b8-ca44-4652-a693-56c90dbcee30`, dataset `d991176c-f11b-43c2-9ff3-040667071fd0`, URL
  `https://www.tesourotransparente.gov.br/ckan/dataset/d991176c-f11b-43c2-9ff3-040667071fd0/resource/b04f98b8-ca44-4652-a693-56c90dbcee30/download/bspn.xlsx`.
  **SHA-256:** `ae9b5380146fac00b030a7d916163ba6f66120a48cec6ffc643740cf1f0d84e8`. Planilha criada em 07/2018 e
  modificada em 10/2018 (metadados do arquivo); servidor informa última modificação em 24/06/2019. Baixada em
  16/11/2026 **só para inspeção**, numa pasta temporária **fora do projeto**; **não foi copiada** para o
  projeto, para `backups/` nem para o Git.
- **Conteúdo:** 25 abas ("Base de dados" 2013 a 2017; BP, DVP, Receita, Despesa e Função, cada uma em
  Consolidado, União, Estados e Municípios). A "Base de dados 2015" (cerca de 5.000 linhas) tem as colunas
  **União, Estados, Municípios, Exclusões, Consolidação e Validação**: contas contábeis **somadas por esfera**,
  **não dados individualizados de municípios**.
- **O que NÃO contém:** o indicador B; qualquer fórmula ou memória de cálculo; uma linha para **Tauá** (nem
  para qualquer município). Buscas no texto da planilha: "fontes externas" 0, "dependência" 0, "Tauá" 0.
- Por não ter dados individualizados, a planilha **não serve** como fonte do B e a inspeção foi encerrada.

### 4. Conclusão

- O BSPN 2015 **pode ter tido** planilhas individualizadas (a notícia da republicação diz que sim), mas elas
  **não foram localizadas** em fonte oficial acessível.
- **Não está provado** qual era a definição do B, nem se ele é igual ou diferente do A. O A é calculado de
  componentes do Siconfi/Finbra repassados pelo IBGE; o rótulo do B vem citando outra publicação do Tesouro
  (BSPN 2015). **Sem documentação, não se declara equivalência nem diferença de conta.** Indício: B parece
  **histórico de 2015** (ano único), sem série atualizável comprovada.
- **B permanece pendente e independente: sem campo, sem coluna, sem valor, e sem substituir pelo A.**

### 5. Para retomar

Será necessário **localizar a publicação "Indicadores Municipais – Parte 1 e 2"** (BSPN 2015, republicação) ou
**outra fonte primária** (Tesouro/Siconfi) que mostre a **fórmula** e os **dados por município** (com a linha
de Tauá, o período e a cobertura). Uma busca indireta sugeriu que esse arquivo tem uma aba chamada
"Dependencia de transferencias"; é pista **não verificada**. Só então se decide o tratamento (por exemplo, dado
histórico rotulado "2015, BSPN", ou não incluir). A decisão é do usuário.

## Como ficarão no produto (depois de confirmados)

- **Dois campos distintos**: no conector IBGE, ou em conector próprio se a fonte for outra
  (decisão do usuário), cada um com `fonte`, `dataColeta`, `urlOrigem`, ano de referência e
  status.
- **No Excel:** duas colunas separadas no "Resumo" e linhas separadas em "Detalhes", cada
  uma com a sua referência. O cabeçalho atual "IBGE — % transferências correntes (pendente
  de definição)" corresponde só ao item A e **não será reutilizado** para o item B.
- A aplicação continuará mostrando os dois como **pendentes** até a confirmação.
- Qualquer alteração em conector depende de **autorização expressa** do usuário.

## Critérios para sair de "pendente" (por item)

1. Os pontos 1 a 6 acima documentados, com a evidência (endereço e data da consulta).
2. Aprovação do usuário sobre definição, período e fonte.
3. Valor de **Tauá** conferido na fonte (valor e ano de referência).
4. Testes e documentação atualizados; backup do marco.

## Posição no roadmap

É uma **trilha própria** ("indicadores financeiros do IBGE"), fora das 8 etapas numeradas
da aplicação web. **Não iniciar sem ordem do usuário**, e a ordem entre os itens A e B
fica a critério dele. Aguarda também a conferência do usuário da exportação para Excel.
