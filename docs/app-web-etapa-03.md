# Aplicação web — Etapa 3: consulta em lote com progresso e cache dos arquivos nacionais

## Status: implementado e validado em 07/11/2026 (testes unitários, testes com rede e interface)

Escopo, conforme autorizado: **consulta em lote dos municípios selecionados, com
progresso, e cache dos arquivos nacionais de CAPAG e CAUC.** A refatoração dos
conectores CAPAG e CAUC foi **autorizada explicitamente** pelo usuário para esta
etapa. Nada é consultado nem gravado para "todos os municípios" automaticamente:
o lote só roda quando o usuário clica, só para os selecionados (no máximo 30).

## Parâmetros (o plano proposto antes de alterar código)

| Item | Valor |
|---|---|
| **Onde fica o cache** | Só em **memória**. Nenhum dado do arquivo nacional é gravado em disco. |
| **Validade do cache** | A cada **15 min** consulta-se só os metadados do recurso no CKAN (~0,2 s). Enquanto o **id e a data de atualização** do recurso forem os mesmos, o arquivo é reaproveitado. **Teto de 24 h**: depois disso, baixa de novo. |
| **Revalidação falha** | Usa a cópia (dentro do teto) e **avisa**, com a data real de coleta do arquivo. Nova tentativa de revalidar em 60 s. |
| **Versão nova no CKAN, download falha** | Usa a cópia anterior (dentro do teto) e avisa. |
| **Falha de rede ao carregar** | **3 tentativas**, esperando 1 s e 3 s. A falha fica guardada por **30 s** para o lote não martelar o portal. |
| **Arquivo sem a estrutura esperada** | Sem tentativas (não adianta repetir); o motivo do conector vai para a célula, e fica guardado 30 s. |
| **Carregamentos simultâneos** | Compartilham a mesma execução (um único download). |
| **Concorrência** | **2 municípios por vez**, com **300 ms** entre o início de um e o do seguinte. |
| **Tamanho** | Máximo de **30 municípios por lote**; **um lote por vez** (409 se já houver um). |
| **Tempo por fonte** | 120 s por fonte (como antes) e 180 s para carregar o arquivo nacional. |
| **Isolamento** | Cada fonte é isolada (uma falha só marca a própria célula como indisponível) e cada município também (um erro nunca interrompe os demais). |
| **Cancelar** | Os municípios que ainda não começaram ficam "cancelado"; os que já estavam em andamento terminam. Se o pedido chega depois de todos terem começado, o lote termina como "concluído". |
| **Retenção** | Os últimos 5 lotes, em memória. |

O contexto em cache é **congelado** (`Object.freeze` em profundidade): como é
compartilhado entre consultas, qualquer tentativa de alterá-lo gera erro em vez
de corromper outro município.

### Na tela (16/12/2026)

Só a página mudou; o limite de 30, o servidor e as rotas são os mesmos. Teste:
`tests/unitarios/fluxo-de-uso-diario.test.js` (passou em 16/12/2026; tela não conferida em navegador).

- **Mais de 30 selecionados:** aparece "Quais consultar agora", com a lista em partes de até 30
  ("31 a 45: de … a …"). Antes o botão ficava desativado e era preciso remover municípios da seleção
  salva. Cada parte é um lote e gera a sua planilha; a seleção não muda. Nada roda sozinho.
- **Resultado não exportado:** começar outro lote pergunta antes, porque a tela mostra um lote por vez.
  Fechar ou recarregar com lote em andamento ou não exportado também pergunta. "Exportado" vale só para
  a página aberta: depois de recarregar, um lote já exportado volta a ser tratado como não exportado.

## O que mudou

### Conectores (refatoração mínima, compatível)
- **CAPAG:** `lerPlanilhaCapag(url)` (baixa e lê o XLSX; a parte pesada) em
  `planilha.js`; `extrairClassificacaoCapag(..., { planilha })` aceita a planilha
  já lida; `carregarContextoCapag()` em `index.js`; `buscarClassificacaoCapag(codigo,
  { contexto })` aceita o contexto.
- **CAUC:** `carregarContextoCauc()` (descobre o recurso, baixa e lê o CSV; nunca
  lança, devolve `{ ok, falhaDeRede, ... }`) e `buscarSituacaoCauc(codigo,
  { contexto })`.
- **Sem contexto, o comportamento é o de sempre** (cada chamada descobre e baixa).
  **Com contexto**, `dataColeta` passa a ser a data em que o **arquivo** foi
  coletado (não a da consulta). Dados, fontes e status retornados não mudaram.
- **Comparação antes/depois (Tauá):** a saída de CAPAG e CAUC, sem e com contexto,
  é **idêntica** à capturada antes da refatoração (exceto `dataColeta`).
- IBGE e Siconfi **não foram alterados**; continuam consultados por município.

### Camada da aplicação (`src/app/`)
- `cache-fontes.js`: o cache descrito acima (com relógio e esperas injetáveis,
  para testar sem rede).
- `consolidar.js`: agora `criarConsultor(dependencias)`; CAPAG e CAUC usam o
  contexto em cache e o bloco informa a **origem do arquivo** ("baixado agora" /
  "reaproveitado do cache"), a data de coleta e qualquer aviso do cache. Isso vale
  também para a consulta por código, que passa a reaproveitar o arquivo.
- `lote.js`: gerenciador de lotes (validação, concorrência, espaçamento,
  cancelamento, progresso).
- `server.js`: rotas novas e proteções (abaixo). `public/`: painel "Consulta em
  lote dos selecionados".

### API (local)
- `GET /api/lotes` → `{ limites, atual }` (lote em andamento ou o último; a tela
  usa isso para **retomar** o acompanhamento ao recarregar).
- `POST /api/lotes` com `{ "codigos": ["2313302", ...] }` → 202 + snapshot.
- `GET /api/lotes/:id` → progresso: estado, `concluidos`/`total`, e por município o
  estado e o status de cada fonte (sem o resultado completo, para ser leve);
  inclui o estado dos arquivos nacionais em cache.
- `GET /api/lotes/:id/municipios/:codigo` → resultado completo do município.
- `POST /api/lotes/:id/cancelar`.
- Validação: lista não vazia; cada código com 7 dígitos **em texto**; código tem
  que existir na lista do IBGE; **unidades sem prefeitura (Brasília e Noronha) são
  recusadas**; repetidos são tratados uma vez; máximo de 30.
- **Proteções do POST:** exige `Content-Type: application/json` (um formulário ou
  `text/plain` de outro site leva 415), `Origin` (se houver) tem que ser esta mesma
  aplicação (403), corpo de até 20 KB (413). Continua só em 127.0.0.1 e com
  validação de `Host`.

### Interface
Botão "Consultar selecionados (N)", barra de progresso, tabela município × fonte
(aguardando / consultando… / ok / indisponível / cancelado / erro, com o motivo no
tooltip), "Cancelar lote", "Ver detalhes" por município (reaproveita os blocos da
consulta por código) e a linha "Arquivos nacionais em cache — CAPAG/CAUC:
coletado em …, baixado N vez(es), reaproveitado M vez(es)".

## Como rodar

```
npm.cmd run web          # aplicação em http://127.0.0.1:3000
npm.cmd test             # testes unitários (sem rede)
npm.cmd run test:rede    # testes COM rede: 1 município e um lote pequeno
```
Os testes usam o executor nativo `node:test` (sem dependências novas). Os testes
com rede **não** rodam em `npm.cmd test`, para ninguém sobrecarregar as APIs por
engano: fazem poucas requisições (1 município, um lote de 3 e um de 2).

## Resultados executados (07/11/2026)

**Testes unitários: 49 de 49** (cache: reuso, revalidação, mudança no CKAN, queda na
revalidação, teto de 24 h, tentativas e esperas de 1 s/3 s, falha guardada por 30 s,
falha estrutural sem repetir, contexto congelado; lote: concorrência máxima 2,
espaçamento entre inícios, falha de um município isolada, fonte indisponível no
resumo, validação, repetidos, um lote por vez, cancelamento, retenção; consolidador:
blocos separados, valores e referências preservados, falha isolada por fonte,
município fora do CAPAG sem valor inventado; CAUC offline com CSV sintético
Windows-1252: contexto compartilhado, `!`, "Desabilitado", validade vencida).

**Testes com rede: 3 de 3.** Tauá com as 4 fontes (11,0 s, incluindo o download dos
dois arquivos nacionais). Lote de 3 municípios (Tauá, Sobral e Boa Esperança do
Norte) em **13,8 s**, com **29 requisições no total (IBGE 9, Siconfi 16, CKAN 2) e
apenas 1 download da planilha do CAPAG e 1 do CSV do CAUC**. Antes, cada município
baixava os dois arquivos (cerca de 11 s só nisso, por município). Lote seguinte com
falha forçada no Siconfi de Sobral: só aquela célula ficou indisponível, o resto
seguiu e **nenhum arquivo nacional foi baixado de novo**.

**Comparação de saída dos conectores (Tauá):** idêntica antes/depois da refatoração,
sem e com contexto. Com contexto, 5 municípios fizeram **0 chamadas de rede**
(13 ms no total).

**Interface (navegador do app, servidor com cache frio):** selecionados Tauá,
Sobral, Boa Esperança do Norte, São Paulo e Fortaleza (selecionados gravando a
seleção no navegador e recarregando).
- **Cancelamento:** iniciei o lote e cancelei 1 s depois. Tauá e Sobral (já em
  andamento) terminaram `ok`; os outros 3 ficaram "cancelado"; o lote ficou
  "cancelado" e o botão de iniciar voltou.
- **Lote completo:** 5 de 5 concluídos; só o CAPAG de Boa Esperança do Norte
  indisponível (código ausente da planilha, com o motivo e sem valor); os arquivos
  nacionais baixados **1 vez** e reaproveitados **5 vezes**.
- Recarregar a página **retomou** o último lote; "Ver detalhes" abriu os blocos de
  cada município. Sem erros no console.
- Endpoints: lista vazia, código inválido, código como número, inexistente,
  Brasília/Noronha, 31 códigos, JSON inválido, formulário/`text/plain`, `Origin` de
  outro site, corpo gigante, `Host` falso, métodos não permitidos e lote
  inexistente: todos recusados com a mensagem certa, sem criar lote.

## Achados durante a validação

- **Primeiro caso real de "!" no CAUC:** Boa Esperança do Norte tem **6 itens com
  `!`** (sem comprovação), 21 com data de validade e 1 "Desabilitado". Validade já
  vencida ainda **não** apareceu em dado real (só no teste sintético).
- **A referência do Siconfi varia por município:** no mesmo lote, Tauá aparece com
  o 2º quadrimestre de 2026 e Boa Esperança do Norte com "Até o 3º Quadrimestre"
  (**de 2025**, esclarecido na etapa 4).
- *(Correção posterior, etapa 4)* O espaçamento entre inícios passou a valer sobre o
  início **real** (antes era sobre horários agendados e podia encurtar com
  temporizadores atrasados).
  Cada campo mostra a sua referência; não existe uma data única para o lote.
- **Defeito de tela corrigido (vinha da etapa 1):** a lista "Detalhes" de cada bloco
  saía como texto "[object HTMLElement]" porque a função que monta os elementos só
  achatava um nível de lista. Não tinha sido percebido porque a seção fica
  recolhida. Corrigido (`flat(Infinity)`) e conferido.
- **Rótulo do lote cancelado (corrigido):** um pedido de cancelamento que chegava
  depois de todos terem começado marcava o lote como "cancelado" mesmo com os 5
  concluídos. Agora só fica "cancelado" se algum município deixou de ser consultado
  (teste incluído).
- O texto do painel de selecionados ainda dizia que o lote "vem na etapa 3";
  atualizado.

## O que não foi confirmado

- Lote maior que 5 municípios **não foi rodado** (o limite de 30 só foi testado na
  validação, não com 30 consultas reais) e não medi o limite de requisições das APIs
  do Siconfi e do IBGE. A concorrência de 2 com 300 ms é uma escolha prudente, não um
  limite documentado.
- Os prazos do cache (15 min, 24 h, 30 s) foram testados com **relógio simulado**; na
  prática só vi o caso "arquivo reaproveitado" e o "baixado agora".
- **Sem persistência em disco:** ao reiniciar o servidor, os dois arquivos
  nacionais são baixados de novo (cerca de 11 s na primeira consulta). Foi escolha
  deliberada (não gravar dados nacionais); dá para mudar numa etapa própria.
- IBGE e Siconfi não têm tentativas automáticas nem espera progressiva: uma queda
  vira "indisponível" na célula, e o lote precisa ser repetido à mão.
- O tempo limite de 120 s por fonte não cancela a requisição de fundo, só
  desiste de esperar.
- O CAPAG não tem teste offline do XLSX (não há arquivo sintético); a leitura real
  foi validada pela comparação com a saída anterior e pelos testes com rede.
- O portal do Tesouro já falhou de forma intermitente nesta máquina (registrado na
  etapa 2). Os testes com rede podem falhar por isso; os de unidade não dependem
  dele.
- Não testei a tela em celular nem com leitor de tela.

## Segurança desta etapa

- Servidor só em 127.0.0.1; `Host` validado; POST só em `/api/lotes`, com
  `Content-Type` JSON e `Origin` local; corpo limitado; nenhum campo de URL.
- Nada do arquivo nacional é gravado em disco; os resultados do lote ficam em
  memória e se perdem ao encerrar o servidor.
- Os textos das fontes continuam entrando na página só com `textContent`.
- Sem dependências novas; `npm audit` com 0 vulnerabilidades.

## Próxima etapa

Etapa 4: exportação para Excel (precisa de uma biblioteca de escrita de planilhas,
dependência nova que depende da sua aprovação, por causa do `npm audit`).
