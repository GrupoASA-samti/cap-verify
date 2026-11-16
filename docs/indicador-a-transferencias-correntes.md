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
3. **Cobertura em 2025** (medida na API): 5.439 municípios com os dois componentes numéricos e denominador > 0; **132 sem numerador** e **129 sem denominador** (sem o dado). Nenhum com denominador ≤ 0, numerador negativo ou numerador maior que o denominador.

## Regras (o que o código garante)

`src/connectors/ibge/transferencias-correntes.js` (isolado: não importa nenhum outro conector).

- **Sem dado, `indisponivel` com motivo**: componente ausente (não vem na resposta ou o município não aparece), repetido (ambíguo), sem valor, não numérico (`-`, `...`, vazio, notação científica, vírgula), **negativo**; **denominador ≤ 0**; **numerador maior que o denominador** (incompatível); HTTP diferente de 200; falha de rede ou tempo (30 s); resposta que não é JSON ou lista; código com menos ou mais de 7 dígitos; ano inválido.
- **Nunca usa outro ano.** Se 2025 não existir para o município, o motivo diz "Não houve substituição por outro ano" e o valor fica vazio. O ano é o parâmetro `ano` (padrão `ANO_DE_REFERENCIA = 2025`); trocar de ano é uma **decisão explícita**, não acontece sozinho (por exemplo quando o IBGE publicar 2026).
- **Nunca zero por ausência.** Um `0` só aparece se a fonte informou `0` (numerador 0 com denominador positivo = 0 %).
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

## Não verificado / atenção

- **Valores suspeitos na fonte**: Epitaciolândia (1200252) tem, no IBGE, total de receitas correntes de **R$ 132,01** em 2025 e nenhum valor de transferências. O aplicativo mostra o que a fonte informa e deixa o percentual indisponível; não corrige a fonte.
- A página do IBGE Cidades mostra 2025, mas a API do Panorama (60048) só até 2024: a série pronta e a calculada podem divergir por revisões do IBGE. Não se compara 2025 com o indicador pronto porque ele não existe para 2025.
- O IBGE pode revisar os componentes; o valor de Tauá foi conferido em 14/11/2026.

## Indicador B — continua pendente e independente

"Percentual das receitas oriundas de fontes externas": **não** foi implementado, **não** tem campo nem coluna, e **nada** o preenche com o valor do A.

Resultado da investigação de 14/11/2026 (leitura de fontes oficiais, sem alterar nada):
- Esse rótulo **não existe como indicador** em nenhuma das 94 pesquisas da API de pesquisas do IBGE.
- Na página atual de Tauá no IBGE Cidades, o texto da seção Economia chama o mesmo valor do indicador A de "percentual de receitas externas" (86,2 %, mesmas posições: 131º de 184 no estado e 2949º de 5570 no país). Isso indica que o IBGE usa essa expressão como texto descritivo **do mesmo número do A**, mas **não** é uma definição oficial publicada e **não** prova que o rótulo antigo "Percentual das receitas oriundas de fontes externas" era o mesmo indicador.
- Não foi localizada, em fonte primária, a origem do rótulo antigo (definição, período, fonte). **Pendente:** o usuário informar onde o viu (página, ano, arquivo).
- **Atualização de 16/11/2026** (só documentação; não muda o indicador A): o rótulo aparece associado a **2015** e ao **BSPN 2015** em reprodução secundária; a planilha oficial "Planilhas BSPN 2017 - Série 2013-2017" traz só dados agregados por esfera (sem o B, fórmula, memória de cálculo nem Tauá); as planilhas individualizadas do BSPN 2015 não foram localizadas. **B segue pendente e independente do A.** Detalhes, links, hash do arquivo inspecionado e o que falta para retomar: `docs/pendencias-indicadores-ibge.md`.
