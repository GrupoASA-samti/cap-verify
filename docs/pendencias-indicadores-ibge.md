# Pendências: dois indicadores financeiros do IBGE (indicadores distintos)

## Status

- **Item A: IMPLEMENTADO em 14/11/2026** (calculado a partir dos componentes oficiais do IBGE para 2025,
  por autorização expressa do usuário). Detalhes, fórmula, evidências e validação em
  [`docs/indicador-a-transferencias-correntes.md`](indicador-a-transferencias-correntes.md). Tauá 2025: 86,2 %.
- **Item B: continua PENDENTE e independente.** Investigação de 14/11/2026: o rótulo "Percentual das receitas
  oriundas de fontes externas" **não existe como indicador** nas 94 pesquisas da API do IBGE; a página atual do
  IBGE Cidades chama o valor do A de "percentual de receitas externas" só no texto descritivo. A origem do rótulo
  antigo **não foi localizada em fonte primária**. Nada o preenche e ele não tem campo nem coluna.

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
