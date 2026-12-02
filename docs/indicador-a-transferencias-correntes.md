# Indicador A (IBGE): "Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)"

## Status: implementado em 14/11/2026 (autorizado explicitamente pelo usuário) — **calculado**, ano de referência **2025**

**Commit e envio concluídos:** o código, os testes e a documentação do indicador A foram aprovados pelo usuário e entraram no commit local **`bc55696`** (14/11/2026), enviado ao repositório privado `GrupoASA-samti/cap-verify` junto com os commits das etapas 5 (`da8b894`) e 6 (`d5a9b19`); o GitHub recebeu o mesmo hash da `main` local. A planilha do indicador A foi **conferida visualmente no Excel pelo usuário em 14/11/2026** (ver "Validação"). O **indicador B** continua **pendente e independente** (ver o fim deste arquivo).

## O que é e como é obtido

| Item | Valor |
|---|---|
| Rótulo oficial (página do IBGE Cidades) | "Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)" |
| Rótulo do mesmo indicador na API do Panorama (pesquisa 10058, indicador 60048) | "Transferências correntes **brutas** (Percentual em relação às receitas correntes brutas realizadas)" (uma palavra a mais) |
| Fórmula | `transferências correntes brutas realizadas ÷ total das receitas correntes brutas realizadas × 100` |
| Nota oficial do IBGE (indicador 60048) | "Não inclui transferências intraorçamentárias" |
| Numerador | API do IBGE, pesquisa **21** ("Finanças públicas"), indicador **165612** "Transferências correntes" (R$) |
| Denominador | pesquisa **21**, indicador **28144** "Receitas orçamentárias brutas realizadas > Correntes" (R$) |
| Período | **2025** (publicado pelo IBGE em 30/07/2026) |
| Fonte original | Siconfi (Finbra), Secretaria do Tesouro Nacional, repassada pelo IBGE |
| Código do município na API | **6 dígitos**, sem o dígito verificador (`2313302` → `231330`) |
| URL (uma só chamada, os dois componentes) | `https://servicodados.ibge.gov.br/api/v1/pesquisas/21/periodos/2025/indicadores/165612\|28144/resultados/231330` |
| Resultado | percentual **calculado** (2 casas) + o valor sem arredondar (`valorSemArredondar`) + os dois componentes |

**É identificado como calculado.** Para 2025 a API do IBGE **não** serve o percentual pronto (a série do indicador 60048 termina em 2024; o período 2025 devolve HTTP 400). Por isso o campo diz: "calculado a partir dos componentes oficiais do IBGE (a API não fornece o percentual pronto para 2025)".

## Tauá-CE (2313302), 2025

- Transferências correntes: **R$ 412.518.643,81** · Total das receitas correntes: **R$ 478.576.619,30**
- **412.518.643,81 ÷ 478.576.619,30 × 100 = 86,1970 %** → **86,20 %** (a página do IBGE Cidades mostra **86,2 %**).
- Conferência cruzada: a soma dos componentes da receita corrente de Tauá em 2025 (R$ 478.576.619,30) mais a receita de capital (R$ 9.750.000,00) bate com o total de receitas realizadas (R$ 488.326.619,30) exibido no IBGE Cidades.

## Evidência de que a fórmula e os componentes são compatíveis (verificada em 14/11/2026, sem alterar nada)

1. **A mesma conta reproduz o indicador já publicado.** Em **2024**, calculando `165612 ÷ 28144 × 100` para **todos** os municípios com valor publicado no indicador 60048 (5.415), a diferença máxima foi **0,005 ponto** (só o arredondamento), com **0 divergências** acima disso. Há um teste com rede que refaz isso numa amostra (`tests/rede/transferencias-correntes.test.js`).
2. **A mesma fonte**: o indicador 60048 cita o Siconfi/Finbra (Receitas orçamentárias realizadas); a pesquisa 21 cita o Siconfi/Finbra (período 2025: "Acesso em: jul. 2026").
3. **Cobertura em 2025** (medida na API): 5.439 municípios com os dois componentes numéricos e denominador > 0; **132 sem numerador** e **129 sem denominador** (sem o dado). Nenhum com denominador ≤ 0, numerador negativo ou numerador maior que o denominador. *(Esses números contam as 5.571 localidades da lista do IBGE, inclusive Brasília e Fernando de Noronha, que não têm prefeitura no projeto. Para os 5.569 municípios selecionáveis, ver "Auditoria de cobertura de 2025", abaixo: 130 sem numerador e 127 sem denominador.)*

## Regras (o que o código garante)

`src/connectors/ibge/transferencias-correntes.js` (isolado: não importa nenhum outro conector).

- **Sem dado, `indisponivel` com motivo**: componente ausente (não vem na resposta ou o município não aparece), repetido (ambíguo), sem valor, não numérico (`-`, `...`, vazio, notação científica, vírgula), **negativo**; **denominador ≤ 0**; **numerador maior que o denominador** (incompatível); HTTP diferente de 200; falha de rede ou tempo (30 s); resposta que não é JSON ou lista; código com menos ou mais de 7 dígitos; ano inválido.
- **Nunca usa outro ano.** Se 2025 não existir para o município, o motivo diz "Não houve substituição por outro ano" e o valor fica vazio. O ano é o parâmetro `ano` (padrão `ANO_DE_REFERENCIA = 2025`); trocar de ano é uma **decisão explícita**, não acontece sozinho (por exemplo quando o IBGE publicar 2026).
- **Nunca zero por ausência.** Um `0` só aparece se a fonte informou `0` (numerador 0 com denominador positivo = 0 %).
- **Só a origem oficial (desde 01/12/2026):** a requisição passa por `src/connectors/ibge/origem-oficial.js` (host exato `servicodados.ibge.gov.br`, caminho `/api/v1/pesquisas/21/…`, só `https`; redirecionamento manual, cada destino validado, máx. 3). Fora da regra = `indisponivel` ("recusada por segurança"), sem requisição ao destino e sem trocar de ano. Não executado contra o IBGE real (só testes simulados).
- **Uma única chamada** por município, sem repetição automática; o indicador nunca derruba a consulta do município (as outras fontes seguem).
- **Rastreabilidade em cada resultado:** rótulo oficial, rótulo na API do Panorama, ano, método ("calculado"), fórmula, fonte, URL exata, data de coleta (UTC), código de 6 dígitos, pesquisa, e para cada componente: indicador, rótulo, unidade e valor.

## Onde aparece

- **Consulta do município** (`consultarMunicipio` → `indicadores.percentualTransferenciasCorrentes`; `src/app/consolidar.js`): bloco IBGE com **4 campos**: população, o percentual e os dois componentes (cada um com referência, fonte, URL e coleta). Em "Detalhes" do bloco: fórmula, método, código de 6 dígitos e o rótulo na API do Panorama. Sem dado de 2025, o bloco IBGE fica "parcial" e o campo traz o motivo.
- **Interface** (`src/app/public/app.js`): percentual com 2 casas ("86,20%"), componentes em reais ("R$ 412.518.643,81").
- **Excel** (`src/app/exportar-excel.js`):
  - **Resumo**: 4 colunas novas no lugar da antiga "IBGE — % transferências correntes (pendente de definição)": o percentual (calculado), a referência, o numerador (R$) e o denominador (R$). Sem dado = célula **vazia**.
  - **Detalhes**: 3 linhas por município (percentual, numerador, denominador), com status, motivo, referência, fonte (inclui a fórmula), coleta e URL.
  - **Fontes e notas**: explica o indicador A (calculado, componentes, fórmula, ano) e o B (pendente).

## Validação (14/11/2026)

- `npm.cmd test`: **303** passando (eram 277): 26 testes novos entre o conector (cálculo, ausência, valores inválidos, ambiguidade, erros de API, sem troca de ano), o consolidador e o Excel.
- `npm.cmd run test:rede`: **30** passando (eram 27): Tauá 2025 ≈ 86,2 %, Epitaciolândia (1200252, sem o numerador de 2025) como indisponível, e a fórmula contra o indicador publicado em 2024 (19 municípios da amostra). Só a API pública do IBGE; **nada do Google**.
- Interface conferida no navegador do app com Tauá (valores, referências, fonte, URL, rótulos); Excel real gerado e relido (`read-excel-file`): Tauá 86,2 / R$ 412.518.643,81 / R$ 478.576.619,30; Epitaciolândia com células vazias e motivo.
- **Excel conferido visualmente pelo usuário (confirmação informada em 14/11/2026):** o usuário abriu o arquivo exportado no Excel de verdade e confirmou as **4 colunas novas do Resumo** (percentual calculado, referência, numerador e denominador) e os **dados do indicador A na aba Detalhes** (percentual, numerador e denominador, com status, motivo, referência, fonte, URL e coleta). **Este registro vem da confirmação do usuário:** o assistente não abre o Excel e não registrou qual arquivo foi aberto nem os valores vistos; a conferência feita por código (releitura com `read-excel-file`) está na linha anterior.
- `npm audit`: **0**. Nenhuma dependência instalada. CAPAG, CAUC, Siconfi e o conector do Google **não foram alterados**.

## Auditoria de cobertura de 2025 (17/11/2026)

Auditoria **somente de leitura** (nenhum código, dado, `.env` ou conector alterado; sem teste, sem servidor, sem Google). Escopo: os **5.569 municípios com prefeitura selecionáveis** no projeto (os 5.571 da lista do IBGE, menos Brasília e Fernando de Noronha). Os números valem para as consultas de **17/11/2026** e podem mudar quando o IBGE atualizar a pesquisa.

**Atenção às três coisas distintas** (nenhuma substitui a outra):
- **Indicador A de 2025:** *calculado* aqui a partir dos dois componentes (165612 ÷ 28144). A API não serve o percentual pronto para 2025.
- **Indicador pronto de 2024** (Panorama, indicador 60048): série já publicada pelo IBGE; serviu só de prova de que a fórmula está certa. O aplicativo **não** o usa no lugar de 2025.
- **Indicador B histórico:** continua **pendente e independente** (ver o fim deste arquivo); nada aqui o toca.

### Resultado

| Classe | Municípios |
|---|---|
| **Percentual calculável em 2025** | **5.439** (97,7 %) |
| **Indisponível por falta de dado na fonte** | **130** (2,3 %) |
| · só o numerador (transferências correntes) ausente | 3 (Epitaciolândia-AC, Confins-MG, Peabiru-PR) |
| · numerador e denominador ausentes | 127 (exemplos: Manoel Urbano-AC, Borba-AM, Iracema-RR, Acará-PA) |
| Valor inválido (não numérico ou negativo) | 0 |
| Denominador zero ou negativo | 0 |
| Transferências maiores que as receitas correntes | 0 |
| Componente repetido (ambíguo) | 0 |
| Outro motivo | 0 |

Entre os 5.439 calculáveis: percentual mínimo 22,7 % (Guaratuba-PR), mediana 87,3 %, máximo 98,8 %, nenhum acima de 100 %; o menor denominador é R$ 20,3 milhões (Ronda Alta-RS). Nos 130, "ausente" quer dizer que a API do IBGE não devolve o componente daquele município no período 2025.

### Os 130 casos: o que o Siconfi mostra (só diagnóstico)

Para entender **por que** faltam os 130, consultou-se no Siconfi (API aberta do Tesouro) o **extrato de entregas** de 2025 da Prefeitura de cada um (1 chamada por município). **O Siconfi foi usado só para diagnosticar a ausência. Ele não preenche, não substitui nem complementa o dado do IBGE no aplicativo**: o conector IBGE continua devolvendo `indisponivel` com motivo, e o conector do IBGE não importa nenhum outro conector.

| Situação no extrato do Siconfi | Municípios |
|---|---|
| Nenhuma DCA ("Balanço Anual") da Prefeitura no extrato de 2025 (exemplos: Borba-AM, Nova Olinda do Norte-AM, Anapu-PA) | **57** |
| DCA da Prefeitura com situação **posterior** ao corte de 30/07/2026 (exemplos: Manoel Urbano-AC, homologada em 12/08/2026; Iracema-RR, 02/09/2026) | **63** |
| DCA da Prefeitura com situação **anterior** ao corte, mas **sem** os componentes no IBGE (exemplos: Epitaciolândia-AC, Confins-MG, Curral Novo do Piauí-PI) | **10** |

Ressalvas:
- A data é a do **último status** registrado no extrato, não necessariamente a da primeira entrega.
- O corte (30/07/2026) é a data de publicação do período 2025 pelo IBGE, já registrada acima. O grupo "posterior" é **compatível com** o IBGE ainda não ter incorporado a DCA, o que **não foi confirmado** pelo IBGE.
- As contagens do Siconfi são de 17/11/2026. Nenhum valor do Siconfi entra no aplicativo.

### Os 130 e o ano de 2024 (informativo, sem substituição)

Dos 130 sem percentual em 2025, **88** têm os dois componentes publicados em **2024** e **42** não têm. **Isso não vira alternativa**: o aplicativo **nunca** usa 2024 no lugar de 2025 (regra do conector). Registrado só para dimensionar o que o IBGE publicou.

### Epitaciolândia-AC (1200252): caso atípico, possivelmente incompleto

- **No IBGE:** o denominador de 2025 (total das receitas correntes, indicador 28144) é **R$ 132,01** (texto `"132.01"`, unidade R$, multiplicador 1, a mesma unidade de Tauá e do resto do Brasil) e o numerador (transferências correntes, 165612) está **ausente** (`null`). De 2013 a 2024 o denominador vai de R$ 22,2 milhões a R$ 95,56 milhões. URL: `https://servicodados.ibge.gov.br/api/v1/pesquisas/21/periodos/all/indicadores/165612|28144/resultados/120025`.
- **No Siconfi:** o extrato da **DCA 2025, Anexo I-C** (receitas) da Prefeitura mostra o **mesmo valor, R$ 132,01**, em apenas 7 linhas (receitas correntes, receita patrimonial, valores mobiliários, juros e correções, remuneração de depósitos bancários e os totais). Em 2024 o mesmo anexo tem 110 linhas, com receitas correntes de R$ 95.561.773,19 e transferências de R$ 86.255.715,34, **iguais** às do IBGE. A DCA da Prefeitura consta como entregue (status "HO", 08/05/2026). URLs: `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/dca?an_exercicio=2025&no_anexo=DCA-Anexo%20I-C&id_ente=1200252` e `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/extrato_entregas?id_ente=1200252&an_referencia=2025`.
- **Interpretação:** o valor é o **publicado pelas duas fontes**. **Não é problema de unidade nem de interpretação do conector.** O conector leu `"132.01"` corretamente e deixou o percentual **indisponível** pela ausência do numerador (regra correta). Pela ordem de grandeza e pelo número de linhas, o caso é **atípico e possivelmente incompleto**; **nem o IBGE nem o Siconfi declaram isso**, é uma leitura deste projeto, sem confirmação oficial.
- **Nada foi corrigido nem substituído.** O aplicativo continua mostrando o que a fonte informa. Casos parecidos entre os 3 sem só o numerador: Confins-MG (denominador R$ 76.110,40, 12 linhas no Anexo I-C) e Peabiru-PR (R$ 5.832.982,78, 16 linhas); **não foi verificado** se também são DCA parciais.
- **Sem limite arbitrário.** Não foi criado nenhum limite de denominador "pequeno demais". Hoje isso não muda nenhum resultado: entre os 5.439 calculáveis o menor denominador é R$ 20,3 milhões. A decisão de criar um alerta de plausibilidade é do usuário e **não foi implementada**.

### Metodologia e fontes (sem guardar base nacional)

- **Lote:** a API do IBGE aceita várias localidades por chamada. Foram **56 chamadas** de 100 municípios cada (códigos de 6 dígitos, únicos nos 5.569), mais 1 chamada para a lista de municípios e 2 chamadas em lote para o período de 2024 (só dos 130 sem percentual). Sem milhares de chamadas individuais.
  - `https://servicodados.ibge.gov.br/api/v1/localidades/municipios`
  - `https://servicodados.ibge.gov.br/api/v1/pesquisas/21/periodos/2025/indicadores/165612|28144/resultados/{cód6}|{cód6}|…` (100 por chamada; o mesmo para `2024`)
- **Classificação:** as mesmas regras do conector (ausente, repetido, sem valor, não numérico ou negativo, denominador ≤ 0, numerador maior que o denominador).
- **Siconfi (só diagnóstico, cerca de 140 chamadas à API aberta do Tesouro: 1 por município dos 130, mais a amostra e Epitaciolândia):** `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/extrato_entregas?id_ente={cód7}&an_referencia=2025` e, para Epitaciolândia e alguns casos de amostra, `…/tt/dca?an_exercicio=2025&no_anexo=DCA-Anexo%20I-C&id_ente={cód7}` (e 2024, para comparar).
- **Nada foi salvo no projeto.** Os scripts foram rodados fora do repositório e a base nacional existiu só em memória; este documento guarda apenas os totais e alguns exemplos.

## Não verificado / atenção

- **Valores suspeitos na fonte**: Epitaciolândia (1200252) tem, no IBGE, total de receitas correntes de **R$ 132,01** em 2025 e nenhum valor de transferências. O aplicativo mostra o que a fonte informa e deixa o percentual indisponível; não corrige a fonte. A investigação (o mesmo valor aparece na DCA do Siconfi; caso atípico e possivelmente incompleto) está em "Auditoria de cobertura de 2025", acima.
- A página do IBGE Cidades mostra 2025, mas a API do Panorama (60048) só até 2024: a série pronta e a calculada podem divergir por revisões do IBGE. Não se compara 2025 com o indicador pronto porque ele não existe para 2025.
- O IBGE pode revisar os componentes; o valor de Tauá foi conferido em 14/11/2026.

## Indicador B — continua pendente e independente

"Percentual das receitas oriundas de fontes externas": **não** foi implementado, **não** tem campo nem coluna, e **nada** o preenche com o valor do A.

Resultado da investigação de 14/11/2026 (leitura de fontes oficiais, sem alterar nada):
- Esse rótulo **não existe como indicador** em nenhuma das 94 pesquisas da API de pesquisas do IBGE.
- Na página atual de Tauá no IBGE Cidades, o texto da seção Economia chama o mesmo valor do indicador A de "percentual de receitas externas" (86,2 %, mesmas posições: 131º de 184 no estado e 2949º de 5570 no país). Isso indica que o IBGE usa essa expressão como texto descritivo **do mesmo número do A**, mas **não** é uma definição oficial publicada e **não** prova que o rótulo antigo "Percentual das receitas oriundas de fontes externas" era o mesmo indicador.
- Não foi localizada, em fonte primária, a origem do rótulo antigo (definição, período, fonte). **Pendente:** o usuário informar onde o viu (página, ano, arquivo).
- **Atualização de 16/11/2026** (só documentação; não muda o indicador A): o rótulo aparece associado a **2015** e ao **BSPN 2015** em reprodução secundária; a planilha oficial "Planilhas BSPN 2017 - Série 2013-2017" traz só dados agregados por esfera (sem o B, fórmula, memória de cálculo nem Tauá); as planilhas individualizadas do BSPN 2015 não foram localizadas. **B segue pendente e independente do A.** Detalhes, links, hash do arquivo inspecionado e o que falta para retomar: `docs/pendencias-indicadores-ibge.md`.
