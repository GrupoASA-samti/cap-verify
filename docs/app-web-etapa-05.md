# Aplicação web — Etapa 5: conferência manual do Transferegov

> **Desde 22/12/2026 (pedido do usuário):** a tela **não tem mais** a conferência manual nem a consulta por código IBGE; `public/manual.js`
> foi apagado.
>
> **Desde a 0.8.1 (23/12/2026):** o servidor também não tem mais as rotas `/api/transferegov-manual` nem código que grave ou altere
> registros (`manual-armazenamento.js` e `manual-servico.js` apagados). Sobrou só a **leitura** (`manual-leitura.js`, com
> `manual-modelo.js`), usada pela busca de dados pessoais na linha de comando; o servidor não a carrega. Teste:
> `conferencias-removidas.test.js`. O texto abaixo é histórico.

## Status: implementado e validado em 07/11/2026 (testes unitários, testes com rede e interface)

**Aguardando aprovação do usuário para o commit.** Não foi aberto no Excel de verdade:
quem for usar deve abrir o `.xlsx` e conferir.

## O que é (e o que não é)

O Transferegov não tem API aberta com as irregularidades/inadimplências por município
(`docs/etapa-06-transferegov.md`). Esta etapa deixa **uma pessoa registrar, na aplicação,
o que conferiu à mão** no portal. Regras de ouro:

- **O aplicativo não consulta o Transferegov** (nem nenhum outro serviço, por causa desta
  etapa). Conferido por teste automático (nenhum arquivo `manual-*.js` importa conector
  nem usa rede) e por busca no código (`src/` não tem URL do Transferegov).
- **O CAUC não preenche nem substitui** esses dados, e esses dados não preenchem o CAUC.
  O conector CAUC (e IBGE, Siconfi, CAPAG) **não foi alterado**.
- **Sem registro = "não conferido"**. Isso **não** significa "sem irregularidade". Um campo
  vazio nunca vira "sem irregularidade".

## Os quatro estados

| Estado | Exige | Proíbe | Quantidade gravada |
|---|---|---|---|
| **não conferido** (padrão = ausência de registro) | — | — | vazia |
| **conferido sem ocorrência** | fonte consultada, data da conferência, responsável | lista de ocorrências, motivo de não confirmar | **0**, só por esta confirmação explícita |
| **conferido com ocorrência** | fonte, data, responsável e (quantidade ≥ 1 **ou** ≥ 1 ocorrência listada) | quantidade 0, motivo de não confirmar | a informada (na tela, se vazia e houver lista, usa-se o número de ocorrências listadas) |
| **não foi possível confirmar** | motivo, data, responsável | quantidade e ocorrências | **vazia** |

"Retirar a conferência" volta o município a "não conferido" (exige responsável e motivo) e
**preserva o histórico**: nada é apagado.

Campos: situação; quantidade; ocorrências (tipo, descrição, data de início, data de fim,
situação da ocorrência: vigente/encerrada/desconhecida); fonte ou página consultada; URL
da fonte (opcional, só `https://`, sem usuário nem senha); data da conferência (data real,
não futura); responsável (**autodeclarado**: o aplicativo não tem login); motivo de não ter
confirmado; observações. Limites e mensagens no servidor (`src/app/manual-modelo.js`); a
tela só espelha. Edição **individual**: sem edição em massa e sem importar de Excel.

### Conferência antiga (aviso visual)

Registros com **mais de 30 dias** (a contar da data da conferência; exatamente 30 não é
antigo) recebem **apenas um aviso visual** ("há N dias") na lista, na tabela do lote, no
editor e no Excel. **O aviso não altera o estado e não presume regularidade nem
irregularidade.**

## Onde ficam os dados — e o que você precisa fazer

- Arquivo `dados/transferegov-manual.json` (pasta `dados/`, ou o caminho absoluto de
  `DADOS_DIR`, usado nos testes). Formato: um registro por município, com versão e
  **histórico append-only** de revisões (quem, quando, o quê, motivo da alteração).
- Cópias de recuperação em `dados/copias/` (as 50 mais recentes; uma após cada gravação).
- **`dados/` está no `.gitignore`** (nunca vai ao Git) **e fica fora dos backups de código**
  (`backups/`): não copiei registros manuais para nenhum backup do projeto.
- **Esses dados podem conter informação comercial.**
- *(Atualizado em 30/11/2026, decisão do usuário de 28/11/2026: **não será configurado backup
  externo.**)* Os dados e as cópias de recuperação ficam **neste computador, no mesmo disco**:
  as cópias protegem de um arquivo corrompido, **não** de falha, roubo ou perda do computador.
  Se isso acontecer, os dados desta instalação **podem ser perdidos**. (Antes, este texto pedia
  para guardar uma cópia separada de `dados/` em outro local.)

### Verificação de integridade — o que o hash é e o que não é

O arquivo guarda um **SHA-256** dos registros. Ele serve **só como verificação de corrupção
acidental** (arquivo cortado, disco com defeito, edição malfeita que quebra o conteúdo).
**Não protege contra adulteração**: quem editar o arquivo e recalcular o hash passa na
verificação (há um teste que demonstra exatamente isso). Quem precisar de proteção contra
adulteração precisa de outro mecanismo (controle de acesso à pasta, assinatura, etc.).

## Como o armazenamento se protege

- **Gravação atômica**: escreve num arquivo temporário, confere, e só então renomeia sobre o
  original (com novas tentativas se o Windows segurar o arquivo por instantes).
  Medi antes de desenhar: sem isso, 19 de 60 gravações simultâneas falharam no Windows.
- **Fila** dentro do processo e **trava de arquivo** entre processos (com detecção de trava
  esquecida), mais **versão por registro**: se outra aba ou pessoa gravou antes, o servidor
  responde **409** com a versão atual e **nada é sobrescrito**. A tela mostra o conflito e
  deixa escolher entre carregar a versão atual ou manter o rascunho e revisar por cima.
- **Arquivo inválido nunca é sobrescrito**: vai para quarentena
  (`transferegov-manual.corrompido-*.json`) e o sistema restaura da cópia válida mais
  recente (com aviso na tela). **Sem cópia válida, o armazenamento fica BLOQUEADO**: leitura
  e gravação respondem 503, os selos mostram **"indisponível"** (nunca "não conferido") e a
  exportação **falha** em vez de mostrar "não conferido" por engano.
- Falhas injetadas e testadas: disco cheio no rename, `EPERM` passageiro e persistente,
  verificação pós-gravação que falha (restaura os bytes anteriores), falha ao criar cópia
  (vira aviso), travas vivas/mortas/antigas, arquivos temporários esquecidos.
- **Limitação conhecida**: no Windows não se consegue forçar a gravação do diretório
  (`fsync` de pasta dá `EPERM`); numa queda de energia no exato instante, a **última
  gravação** pode se perder. O arquivo anterior continua íntegro.
- Aviso quando o arquivo passa de 5 MB. Limite de 1.000 revisões por município (422). *(Desde 30/11/2026, a resposta traz o
  código `LIMITE_DE_REVISOES` e uma mensagem clara: a nova revisão não foi salva, o histórico foi preservado, nenhuma revisão foi
  apagada e é preciso decidir como proceder. Ver `docs/kit-lgpd-produto.md`, Fase 4, decisão 4.)*

## API (só `127.0.0.1`)

| Rota | Função |
|---|---|
| `GET /api/transferegov-manual/estado` | pronto/bloqueado, avisos, limites e rótulos |
| `GET /api/transferegov-manual?codigos=a,b,c` | selos (até 100 códigos) |
| `GET /api/transferegov-manual/:codigo` | registro vigente + histórico (até 50 revisões na resposta) |
| `PUT /api/transferegov-manual/:codigo` | grava uma revisão: `{ "versaoEsperada": n, "dados": {...} }` |

`PUT` só existe aqui; exige `Content-Type: application/json`, `Origin` local e `Host`
local, corpo de até 128 KB e esquema estrito. Respostas: 400 (formato/código), 404 (código
fora da lista do IBGE), 405, 409 (versão), 413, 415, 422 (campos inválidos, com a lista),
503 (armazenamento bloqueado). Brasília (5300108) e Fernando de Noronha (2605459) são
recusadas (sem prefeitura).

## Interface

- Painel **"Transferegov — conferência manual"** (aviso permanente de que nada é consultado
  e de que os dados e as cópias de recuperação ficam só neste computador, sem proteção contra
  falha, roubo ou perda do equipamento; até 30/11/2026 o aviso pedia uma cópia separada de `dados/`).
- Botão **Conferência** e **selo** de estado em cada município selecionado, coluna
  **"Transferegov (manual)"** na tabela do lote e bloco **"Transferegov (conferência
  manual)"** em "Ver detalhes" / consulta única.
- Formulário com as seções que aparecem conforme o estado, erros mapeados por campo,
  histórico, "Retirar conferência…" com confirmação. Todo texto entra por `textContent`
  (nunca HTML). *(Até 30/11/2026, o `localStorage` guardava o último responsável digitado, por
  conveniência; desde então o nome não é mais lembrado no navegador e a chave antiga é removida ao
  abrir o aplicativo. Ver `docs/kit-lgpd-produto.md`, Fase 4, decisão 5.)*

### Trabalho do dia a dia com os selecionados (16/12/2026)

Só a página mudou (`app.js`, `manual.js`, `index.html`, `estilo.css`): nenhuma rota, gravação, fonte ou dado novo.

- **Botão "Consultar"** em cada município selecionado e em cada resultado da busca (não precisa adicionar antes). É a mesma
  consulta do formulário por código, sem digitar o código IBGE. Uma por vez: com uma em andamento, o segundo clique só avisa. Ao
  terminar, a página vai até o resultado, **menos quando há uma conferência digitada e não salva**.
- **Resumo da conferência** acima da lista de selecionados: não conferidos, não foi possível confirmar, conferidos há mais de 30
  dias e conferidos há até 30 dias (cada município conta uma vez). Só aparece depois que o estado de todos foi lido; enquanto
  carrega ou com o armazenamento indisponível, não há contagem (o desconhecido nunca conta como "não conferido").
- **Filtro "Mostrar só os que precisam de conferência"**: esconde os conferidos (com ou sem ocorrência) há até 30 dias. **Só muda
  o que aparece na lista**: a consulta em lote, as rotas e a seleção salva continuam com todos. Não é guardado: ao recarregar, volta
  desligado.
- **"Próximo a conferir: Nome (UF)"** no editor: abre o próximo selecionado que precisa de conferência, na ordem da lista, dando
  a volta. Com texto não salvo, pergunta antes de trocar. Some quando não há outro.
- **Aviso ao fechar ou recarregar** (`beforeunload`) quando há conferência digitada e não salva, inclusive responsável ou motivo
  digitados na caixa de retirada (e, desde a revisão abaixo, com lote em andamento ou não exportado). O texto da pergunta é do
  navegador.

Testes: `tests/unitarios/fluxo-de-conferencia-na-tela.test.js`, **15 de 15** em 16/12/2026 (scripts reais da página num DOM de
mentira).

#### Revisão do fluxo completo (16/12/2026)

- **Corrigido: salvar e trocar de município antes da resposta.** A resposta do salvamento era aplicada ao editor que estivesse
  aberto: o registro do município A aparecia no formulário do B, e o "Salvar" seguinte o enviaria como conferência do B. Agora a
  resposta só mexe no formulário de onde saiu; se a pessoa já trocou ou fechou, só o selo de A muda (e uma falha aparece no painel,
  com o nome de A). O defeito foi reproduzido em teste antes da correção. **Não foi verificado se algum registro real já foi
  afetado.**
- **"Conferência" do município que já está aberto** leva ao formulário; antes oferecia descartar o que estava digitado.
- **Botão "Conferência" em cada linha da tabela do lote**, para conferir logo depois de consultar.
- As mudanças do lote e das exportações estão em `docs/app-web-etapa-03.md` e `docs/app-web-etapa-04.md`.

Testes: `tests/unitarios/fluxo-de-uso-diario.test.js`, 16 de 16; junto com os outros 14 arquivos que cobrem a tela, **172 de 172** em
16/12/2026. **Não conferido:** a tela num navegador, a pergunta do Edge ao fechar a janela do pacote e o celular. O pacote instalado
(0.2.0) não tem essas mudanças.

## Exportação para Excel (agora 7 abas)

| Aba | Mudança |
|---|---|
| Resumo | Colunas **Transferegov (manual)**: situação, ocorrências informadas, data da conferência, responsável e aviso de conferência antiga. Sem registro: "não conferido" e células vazias. |
| Detalhes | Duas linhas por município com fonte "Transferegov (conferência manual)" (situação e quantidade), ao lado das linhas das outras fontes. |
| **Transferegov (manual)** | **Agora 1 linha por município** (antes eram 3 linhas-modelo): situação, quantidades, fonte, URL, data, responsável, motivo de não confirmar, observações, registrado em, versão, aviso e nota. |
| **Transferegov ocorrências** (nova) | Uma linha por ocorrência listada (tipo, descrição, datas, situação) com a situação e o responsável da conferência. Sem ocorrências listadas: só o cabeçalho. |
| Fontes e notas | Seção sobre a conferência manual: origem, municípios por situação, contagem de conferências antigas. |

A planilha é uma **fotografia da conferência vigente** na hora da exportação; o histórico
de revisões fica só no arquivo local. Texto dos campos manuais passa pela mesma proteção
contra fórmulas (apóstrofo, tipo texto, nenhuma célula `Formula`; conferido no XML).

## Testes (07/11/2026)

- `npm.cmd test` (sem rede): **185 testes**, todos passando (eram 86): modelo e validação
  (27), armazenamento (43), serviço (21), exportação (conteúdo e arquivo real, com dados
  manuais e texto malicioso).
- `npm.cmd run test:rede` (com rede): **13 testes**, todos passando (eram 5): inclui o
  servidor real da conferência manual (validações 400/403/404/405/413/415/422, conflito 409,
  reinício do servidor, arquivo corrompido restaurado de cópia, `dados/` não exposto) e a
  exportação com uma conferência manual gravada. Usam pastas temporárias (nunca `dados/`).
- `npm audit`: 0 vulnerabilidades. **Nenhuma dependência instalada nesta etapa.**
- Interface validada no navegador do aplicativo, com pastas temporárias: os 4 estados,
  erros de validação por campo, persistência após recarregar e após reiniciar o servidor,
  conflito de versão com duas edições, retirada com histórico, aviso de 67 dias, texto
  malicioso exibido como texto (sem executar), selos na lista e no lote, exportação lida de
  volta, **modo bloqueado** (selos "indisponível", PUT 503, arquivo ruim intacto) e celular
  (375 px, sem rolagem horizontal).

## Não feito / limites

- Não abri o `.xlsx` no Excel real.
- Sem login: o responsável é texto digitado (autodeclarado).
- Sem banco de dados; sem edição em massa; sem importação de Excel; sem agendador.
- Não consulta o Transferegov, por regra.
