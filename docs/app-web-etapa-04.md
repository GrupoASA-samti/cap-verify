# Aplicação web — Etapa 4: exportação para Excel

> **REMOVIDA em 22/12/2026, a pedido do usuário.** O aplicativo não gera, baixa nem lista planilhas: os resultados consultados ficam só
> na tela e na memória. Planilhas já geradas continuam na pasta `exportacoes/`, e o aviso dos arquivos com mais de 90 dias continua.
> O texto abaixo é o registro histórico.

## Status: implementado e validado em 07/11/2026 (testes unitários, testes com rede e interface)

> **Atualização de 21/12/2026:** o arquivo agora tem **9 abas**: entraram "Transferegov (consulta)" e "Transferegov registros", e o
> Resumo ganhou 6 colunas da consulta. Veja [`etapa-06-transferegov.md`](etapa-06-transferegov.md), "Na planilha".

> **Atualização da etapa 5 (07/11/2026):** o arquivo agora tem **7 abas**. "Transferegov
> (manual)" passou a ter **1 linha por município** (a conferência manual vigente, ou "não
> conferido" e vazio), e há a nova aba "Transferegov ocorrências". As células amarelas
> de preenchimento manual descritas abaixo foram **substituídas** por esses dados reais
> registrados na aplicação. Veja [`app-web-etapa-05.md`](app-web-etapa-05.md). O texto
> abaixo descreve a etapa 4 como foi entregue.

Escopo, conforme aprovado: exportar os resultados de um **lote terminado** para um
arquivo `.xlsx`, com as fontes e os status separados, sem inventar valores
ausentes, com o `exportacoes/` fora do Git. Não há exportação de consulta única:
um município sozinho se exporta como um lote de 1.

## Dependência nova (aprovada pelo usuário)

- **`write-excel-file` 4.1.1**, instalada com **versão fixa** (`--save-exact`).
- **1 pacote adicionado** (o que se previa). A única dependência dela, `fflate`, já
  existia (vem da `read-excel-file`) e foi reaproveitada (0.8.3, "deduped").
- `npm audit`: **0 vulnerabilidades**. Licença MIT; mesmo mantenedor da
  `read-excel-file` (já usada). Sem scripts de instalação. Exige Node 18 ou mais.
- Alternativa descartada: `exceljs` (193 pacotes, 2 alertas moderados no `uuid`).
- Como a API da biblioteca mudou entre versões maiores, **não atualizar sem testar**.

## O que foi feito

### Arquivos novos (`src/app/`)
- `exportar-excel.js` — `montarPlanilhas(lote, resultados)`: **pura** (sem rede,
  sem disco, sem a biblioteca); monta as abas como dados de células. `gerarBuffer`
  entrega as abas à biblioteca. `neutralizarTexto` protege contra fórmulas.
- `exportacoes.js` — grava sem sobrescrever e valida nomes de arquivo.
- `lote.js`: novo `obterResultados(id)`.
- `server.js`: `POST /api/lotes/:id/exportar` e `GET /api/exportacoes/:nome`.
- Interface: botão **"Exportar para Excel"** no painel do lote (visível depois do
  primeiro lote; ativo só com o lote terminado e ao menos um município consultado),
  com a mensagem "Arquivo salvo em exportacoes\… (N KB)" e o link "Baixar de novo".

### O arquivo (6 abas)
| Aba | Conteúdo |
|---|---|
| **Resumo** | Uma linha por município (inclui os com erro e os cancelados). Colunas agrupadas por fonte, cada uma com o **seu status**: IBGE (população, referência, `% transferências correntes` sempre vazia, pendente de definição na etapa 4; **desde 14/11/2026** são 4 colunas do indicador A calculado, ver `docs/indicador-a-transferencias-correntes.md`); Siconfi (despesa com pessoal, DCL/RCL calculado, DCL/RCL ajustada, e o período de cada um); CAPAG (classificação, referência do arquivo, ano-base); CAUC (data da pesquisa e contagens: com validade, `!`, desabilitados, validade já passada); Transferegov e Rotas: só o status "pendente"; e a lista de fontes indisponíveis. |
| **Detalhes** | Formato longo, uma linha por campo e por município: fonte, campo, valor, unidade, **status**, **motivo**, **referência**, descrição da fonte, **coleta (UTC, ISO 8601)** e **URL de origem** (só `https`). Uma fonte que falhou inteira vira a linha "(fonte inteira)" com o motivo. |
| **CAUC itens** | Um município × um item (28 por município): grupo, requisito, **valor original**, tipo de valor, data de validade (data de verdade), validade já passada, data da pesquisa, atualização do arquivo, coleta e URL. Sem dados do CAUC: uma linha com o motivo, sem itens inventados. **Não conclui "regular/irregular".** |
| **Transferegov (manual)** | 3 linhas por município (quantidade, situação, datas). Status **"pendente — conferência manual"**, motivo e como conferir. As colunas "valor informado", "fonte do dado manual", "data da conferência", "responsável" e "observações" saem **vazias e destacadas em amarelo**. **O CAUC não preenche nada aqui.** |
| **Rotas (pendente)** | 2 linhas por município (km e minutos). Status "pendente", todas as células de valor vazias, motivo "ainda não implementado (etapa 6)". Nada é estimado. |
| **Fontes e notas** | Data/hora da exportação (UTC e local), lote (id, estado, contagens, municípios com estado, duração e erro), recursos usados (CAPAG: nome, referência, ano-base, coleta; CAUC: data da pesquisa, atualização, coleta; IBGE e Siconfi), "dados enviados a serviços externos: nenhum" e os avisos (CAUC não substitui o extrato diário, CAPAG não é irregularidade, DCL/RCL são índices distintos, referência varia por município, vazio = sem valor, Brasília e Noronha não são consultadas). |

Cabeçalho em negrito e congelado nas 5 abas de dados, larguras definidas, duas
primeiras colunas congeladas. Números com formato (`0.00` para %, `#,##0` para
população); o valor **não é arredondado** no arquivo, só exibido.

### Valores ausentes
- Fonte indisponível, pendente, cancelada ou com erro: a célula do valor fica
  **vazia** (nunca 0, nunca "N/A"). O status é uma coluna de **texto** (a cor de
  fundo só reforça) e o motivo vem ao lado.

### Fórmulas (defesa em profundidade)
- Todo texto é gravado com **tipo texto explícito e formato `@`**. Nenhuma célula
  usa o tipo `'Formula'`. Conferido no XML: **nenhum elemento `<f>`** em nenhuma
  aba, nem com texto como `=HYPERLINK(...)`.
- Texto que comece com `=`, `+`, `-`, `@`, TAB ou CR (também depois de espaços) ganha
  um **apóstrofo visível** na frente, só nesses casos. O valor original continua
  intacto no JSON.
- Removo caracteres de controle e corto texto acima de 32.767 caracteres, com a
  marca "[texto truncado]". URLs só entram se começarem com `https://`, como
  texto (a biblioteca não tem links; não uso `HYPERLINK`).

### Onde salva, nunca sobrescrever e Git
- Pasta `exportacoes/` na raiz do projeto (ou `EXPORT_DIR`, caminho absoluto, usado
  nos testes). Nome: `consulta-prefeituras_AAAA-MM-DD_HHMMSS_lote-<id>.xlsx`
  (hora local).
- Arquivo criado em modo exclusivo (`wx`): se o nome existir, usa `_2`, `_3`…
  **Nunca sobrescreve nem apaga** exportações anteriores (testado, inclusive com
  8 exportações simultâneas no mesmo segundo e com um arquivo antigo já existente).
- `.gitignore`: `exportacoes/` **e** `*.xlsx`; testado com `git check-ignore`.
- Download: só por nome, com padrão estrito (`^[A-Za-z0-9][A-Za-z0-9_.-]{0,120}\.xlsx$`),
  dentro da pasta; `../`, caminho absoluto, `%2e%2e`, outra extensão ou pasta dão
  400/404.
- `POST /exportar`: exige `Content-Type: application/json` (415), `Origin` local
  (403); lote inexistente (404); lote em andamento (409) ou sem nenhum município
  consultado (409).

## Resultados executados (07/11/2026)

- **`npm.cmd test`: 86 de 86** (49 anteriores + 37 novos), sem rede, **5 rodadas
  seguidas sem falha**.
  - `exportar-excel.test.js` (19): abas e colunas, valores por fonte, vazios (nunca
    zero), erro e cancelado, "(fonte inteira)", 28 itens do CAUC, `!`, desabilitado,
    validade vencida, pendências vazias, nada do CAUC no Transferegov, nenhuma
    fórmula, texto malicioso (`=HYPERLINK`, `+cmd`, `@SUM`, `-2+3`, TAB, CR, espaços
    antes do sinal), truncamento, entradas não alteradas.
  - `exportacoes.test.js` (9): nome, nunca sobrescrever, simultâneas, pasta
    inexistente, nomes de download recusados, `EXPORT_DIR`, e Git ignorando.
  - `exportar-arquivo.test.js` (9): arquivo `.xlsx` real **lido de volta** com a
    `read-excel-file`, XML inspecionado (sem `<f>`, painel congelado, células manuais
    vazias e destacadas), **nenhuma chamada de rede** na geração (fetch, sockets e
    http/https bloqueados), tamanho (lote de 30: menos de 1 MB).
- **`npm.cmd run test:rede`: 5 de 5** (3 da etapa 3 + 2 novos): servidor real em
  porta temporária e pasta temporária, lote real de Tauá e Boa Esperança do Norte,
  exportar durante o lote (409), exportar depois (201), segunda exportação sem
  sobrescrever, download com os mesmos bytes do arquivo, leitura do arquivo, e as
  proteções (415, 403, 404, nomes de arquivo).
- **Interface:** lote de Tauá, Boa Esperança do Norte e Sobral; clique em "Exportar
  para Excel" gerou `exportacoes\consulta-prefeituras_2026-11-07_094233_lote-….xlsx`
  (20 KB) com o link de download; um segundo clique gerou outro arquivo sem
  sobrescrever o primeiro. Sem erros no console.
- **Arquivo gerado pela tela, lido de volta:** 6 abas, Resumo com 3 linhas, Detalhes
  com 27, CAUC itens com 84 (3 × 28), Transferegov com 9 e Rotas com 6. Tauá:
  população 65.035, despesa com pessoal 38,02, DCL/RCL -11,4958 e -12,3, CAPAG B,
  CAUC 27 com validade e 1 desabilitado. Boa Esperança do Norte: CAPAG
  **indisponível, sem classificação nem ano-base, com o motivo** (código ausente da
  planilha), e CAUC com 21 itens com validade, **6 com `!`** (3.2.3, 3.3, 5.1, 5.5,
  5.6 e 5.7) e 1 desabilitado. Células manuais do Transferegov e valores de rota:
  todos vazios. Nenhuma fórmula no arquivo.
- `npm audit`: 0 vulnerabilidades.

## Achados durante a validação

- **O Siconfi de Boa Esperança do Norte é do 3º quadrimestre de 2025**
  (despesa com pessoal 22,53; DCL/RCL -36,50), enquanto Tauá e Sobral estão no 2º
  quadrimestre de 2026. É a referência de cada município, e as colunas "Período"
  existem justamente por isso. (Na doc da etapa 3 eu tinha escrito só "3º
  quadrimestre", sem o ano.)
- **Defeito de espaçamento do lote (etapa 3) corrigido:** um teste de tempo real
  falhou uma vez (dois inícios com 45 ms em vez de 60 ms). A causa era real: o
  intervalo era calculado sobre horários agendados, e um temporizador atrasado (carga
  alta) aproximava dois inícios. Agora o intervalo vale entre os inícios **reais**, e a
  checagem e o registro acontecem sem `await` no meio. Estável: 15 de 15 no arquivo
  de lote e 5 de 5 na suíte inteira.

## O que não foi confirmado

- **Não abri o arquivo no Microsoft Excel** (nem no LibreOffice). Validei lendo de
  volta com a `read-excel-file` e inspecionando o ZIP/XML. Peço que **você abra um
  arquivo de `exportacoes\`** e confirme que está legível, com cores, larguras,
  cabeçalho congelado e a aba "Transferegov (manual)" com as células amarelas
  vazias.
- O apóstrofo de neutralização aparece de verdade na célula (só nos textos que
  começam com `=`, `+`, `-` ou `@`); nos dados reais de hoje isso não ocorreu.
- Horários de coleta vão como texto UTC (ISO 8601), não como data/hora do Excel.
- Exportação só de lotes: não há botão para a consulta por código (um município
  sozinho = lote de 1).
- Exportações antigas nunca são apagadas pelo programa; limpar a pasta é manual.
- A pasta `exportacoes/` guarda a lista de municípios consultados (pode revelar
  interesse comercial). O projeto não está dentro do OneDrive (o Desktop não é
  redirecionado), mas se isso mudar, os arquivos poderiam ser sincronizados.
- Não testei a tela em celular nem com leitor de tela.

## Lista de exportações anteriores na tela (14/12/2026; `exportacoes-lista-na-tela.test.js` passou em 16/12/2026, tela não conferida)

- **Para quê:** baixar de novo uma planilha já gerada, mesmo depois de fechar e reabrir o aplicativo.
- **Onde:** painel do lote, área "Exportações anteriores (N)", **recolhida por padrão** e escondida quando não há nenhuma.
- **O que mostra:** as **20 mais recentes**, da mais nova para a mais antiga, e quantas outras existem. A **data e a hora são as da geração do
  arquivo** (identificam a exportação; não são de consulta municipal) e aparecem nas duas visualizações; o **nome do arquivo** só na
  detalhada.
- **Mais antigas (16/12/2026):** com mais de 20 planilhas, o botão **"Mostrar todas (N)"** lista o restante e "Mostrar só as 20 mais
  recentes" recolhe de novo. Usa a lista já carregada, sem pedido a mais, e não é guardado. Teste: `fluxo-de-uso-diario.test.js`
  (passou em 16/12/2026; tela não conferida).
- **Atualização:** ao abrir a página e depois de cada exportação.
- **Sem rota nova:** usa `GET /api/exportacoes` (só nome e data, por `readdir` e `stat`) e o download `GET /api/exportacoes/:nome`, que já
  existiam. O conteúdo das planilhas não é aberto nem interpretado; o download entrega os bytes do arquivo como estão.
- **Aviso na área:** "Baixar" cria outra cópia, possivelmente fora da pasta acompanhada pelo aviso de 90 dias. **O destino do download
  não foi verificado** e a tela não afirma onde o navegador salva.
- **Se a lista falhar:** a área fica escondida e a tela avisa que não pôde carregá-la.
- **Não faz:** apagar, renomear ou abrir a pasta.
- **Relatórios da busca de dados pessoais (15/12/2026, Kit LGPD, Fase 5; `exportacoes-relatorios-na-tela.test.js` passou em 16/12/2026,
  7 de 7, e a suíte inteira no candidato 0.3.0; seguem sem validação o `.cmd` em pacote real e a tela no navegador):** a mesma pasta pode ter arquivos
  `busca-dados-pessoais_*.json`, gravados pela ferramenta de linha de comando. `GET /api/exportacoes` passou a devolver `tipo` em cada item
  (`planilha` ou `relatorio-de-busca`), **só pelo nome e pela data**: o conteúdo não é aberto. Eles entram no total e no aviso dos 90 dias
  (que então separa planilhas e relatórios), **não entram na lista "Exportações anteriores"** e **não têm download nem rota nova**. Sem
  exclusão. Ver `docs/kit-lgpd-produto.md` (Fase 5).
- **Nome do arquivo também fora da lista (mesma data):** o aviso dos 90 dias e a mensagem após exportar só mostram o nome na visualização
  detalhada. Na simplificada, o aviso lista data e idade (duas exportações do mesmo dia ficam iguais ali) e a mensagem diz "Arquivo salvo
  em exportacoes (N KB)", ainda com o link "Baixar de novo". Só apresentação: servidor, rotas e arquivos não mudaram.
- Testes: `tests/unitarios/exportacoes-lista-na-tela.test.js` (inclui os dois pontos acima, nos dois modos). O pacote instalado 0.2.0 não
  tem a lista nem esse ajuste.

## Segurança desta etapa

- Nada é enviado a serviços externos pela exportação: geração 100% local (testada
  com a rede bloqueada). A instalação da biblioteca contatou o registro do npm uma vez.
- `exportacoes/` e `*.xlsx` fora do Git; download só por nome estrito; `POST` só
  com JSON e origem local; sem URLs fornecidas pelo usuário.
- Texto de fonte externa nunca vira fórmula (tipo texto, formato `@`, apóstrofo,
  sem `<f>` no XML).

## Próxima etapa

Etapa 5: campos manuais (irregularidades do Transferegov) dentro da aplicação, com
origem, data e responsável; reaproveita o formato da aba "Transferegov (manual)".

**Trilha à parte (pendente, sem ordem de início):** os dois indicadores financeiros
do IBGE, distintos, registrados em `docs/pendencias-indicadores-ibge.md`. *(Atualização de
14/11/2026: o **item A** foi implementado e a coluna "IBGE — % transferências correntes (pendente de
definição)" do Resumo foi substituída por 4 colunas calculadas; ver
`docs/indicador-a-transferencias-correntes.md`.)* Quando o **item B** ("Percentual das receitas oriundas de fontes
externas") for confirmado, ele terá **coluna própria** no Excel, sem reaproveitar essa.
